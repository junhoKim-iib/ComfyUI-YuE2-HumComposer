"""Delete Studio assets after checking saved workflows and their versions."""
import base64
import gzip
import hashlib
import json
import os
import re
import sqlite3
import tempfile
import uuid
import zlib
from collections import defaultdict
from contextlib import closing, contextmanager, ExitStack
from io import BytesIO
from pathlib import Path
from threading import Lock

from .. import studio_storage as storage
from . import SCORE_GROUPS as SCORES
from ..workflow import walk_workflow
from . import songs

_lock = Lock()
RECOVERY_FILE = re.compile(r'Autosave \d{4}(?:-\d{2}){4}(?: [\da-f]{8}|-\d{2}(?: \(\d+\))?)\.json', re.I)


def studio_props(graph):
    return next((n.get('properties', {}) for n in graph.get('nodes', [])
                 if n.get('type') == 'YuE2StudioControls'), {})


def strings(value):
    if isinstance(value, str):
        yield value
        if value[:1] in ('[', '{'):
            try:
                parsed = json.loads(value)
            except ValueError:
                return
            yield from strings(parsed)
    elif isinstance(value, list):
        for item in value:
            yield from strings(item)
    elif isinstance(value, dict):
        for key, item in value.items():
            if key != 'humcomposer_project_versions':
                yield from strings(key)
                yield from strings(item)


def revisions(graph):
    yield graph
    for version in (graph.get('extra') or {}).get('humcomposer_project_versions', []):
        try:
            with gzip.GzipFile(fileobj=BytesIO(base64.b64decode(version['snapshot'], validate=True))) as stream:
                raw = stream.read(64 * 1024 * 1024 + 1)
        except (ValueError, EOFError, OSError, zlib.error) as error:
            raise ValueError('Cannot verify a saved project version. No files were deleted.') from error
        if len(raw) > 64 * 1024 * 1024:
            raise ValueError('Project version is too large to check safely')
        yield json.loads(raw)


def path_key(value):
    return os.path.normcase(value.replace('\\', '/').removesuffix(' [input]').removesuffix(' [output]'))


def project_key(graph, path):
    props = studio_props(graph)
    if props.get('humcomposer_project_id'):
        return props['humcomposer_project_id']
    original = props.get('humcomposer_project_path') if RECOVERY_FILE.fullmatch(Path(path).name) else path
    return json.dumps([graph.get('id') or '', original or path], ensure_ascii=False, separators=(',', ':')) if path else None


def safe_file(root, relative):
    directory, _, name = relative.rpartition('/')
    if re.search(r'(?:^|/)(?:project-[0-9a-f]{32}|Project - [^/]+)$', directory):
        path = root / storage.melody_folder(directory) / storage.relative(name)
    else:
        path = root / storage.relative(relative)
    if not path.is_relative_to(root) or path.resolve() != path:
        raise ValueError('Invalid Studio file path')
    return path


class Catalog:
    def __init__(self, melodies):
        import folder_paths
        self.input_root = Path(folder_paths.get_input_directory()).resolve()
        self.melodies = set()
        self.files = {}
        self.groups = {}
        self.song_paths = {}
        self.titles = {}
        self.take_numbers = {}
        self.song_project_names = {}
        self.origins = {}
        self.song_scores = {}
        self.batches = {}
        output = storage.output_root()
        for group in ('melodies', *SCORES):
            listing = storage.saved_files(group, melodies)
            root = self.input_root if group == 'melodies' else output
            for name in listing['files']:
                relative = listing['subfolder'] + '/' + name
                path = safe_file(root, relative)
                self.files[path] = relative
                self.groups[group, name] = path
                if group == 'melodies':
                    self.melodies.add(path)
        for song in songs.list_songs():
            audio = song['audio']
            relative = audio['subfolder'] + '/' + audio['filename']
            path = safe_file(output, relative)
            self.files[path] = relative
            self.song_paths[song['id']] = path
            self.titles[relative] = song['title']
            if song['count'] > 1:
                self.take_numbers[path] = song['variation']
            self.song_project_names[path] = (song.get('project') or {}).get('name')
            self.origins[path] = (song.get('project') or {}).get('id')
            self.batches.setdefault(path.parent, set()).add(path)
            linked = (songs.composition_file(path), songs.transcription_file(path))
            self.song_scores[path] = {p for p in linked if p.is_file() and p.is_relative_to(output)}
            for score in self.song_scores[path]:
                self.files[score] = score.relative_to(output).as_posix()

    def references(self, graph, protect, project_path=""):
        props = studio_props(graph)
        if protect:
            values = set(strings(graph))
        else:
            values = set(props.get('humcomposer_song_files', [])) | set(props.get('humcomposer_score_files', []))
            for key in ('humcomposer_transcripts', 'humcomposer_open_scores'):
                values.update(item.get('savedPath') for item in props.get(key, {}).values() if isinstance(item, dict))
            for _, node in walk_workflow(graph):
                role = node.get('properties', {}).get('humcomposer_studio_role')
                if role in ('theme', 'bridge', 'intro'):
                    widgets = node.get('widgets_values') or []
                    named = node.get('widgets_values_named') or {}
                    source = named.get('source') if len(widgets) < 1 else widgets[0]
                    audio = named.get('audio') if len(widgets) < 2 else widgets[1]
                    if source == 'file' and isinstance(audio, str):
                        values.add(audio)
                if role == 'studio':
                    widgets = node.get('widgets_values', [])
                    assets = widgets[16] if len(widgets) > 16 else node.get('widgets_values_named', {}).get('section_assets')
                    if assets:
                        for asset in json.loads(assets) if isinstance(assets, str) else assets:
                            if isinstance(asset.get('label'), str) and asset['label'] and asset.get('file'):
                                self.titles.setdefault(asset['file'], asset['label'])
                            values.add(asset.get('file'))
                            values.update(asset.get('history', []))
        if not protect:
            # A workflow can still refer to a previous Studio input directory.
            for relative in values:
                if not isinstance(relative, str) or not re.fullmatch(r'(?:[^/]+/)+(?:(?:project-[\da-f]{32}|Project - [^/]+)/[^/]+\.(?:wav|mp3|flac|ogg|oga|opus|m4a|aac|aiff?|web[ma])|melody-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.[\da-z]{1,8})', relative, re.I):
                    continue
                path = safe_file(self.input_root, relative)
                if path.is_file():
                    self.files[path] = relative
                    self.melodies.add(path)
        paths = {path_key(v) for v in values if isinstance(v, str) and len(v) <= 1024}
        refs = {p for p, relative in self.files.items() if path_key(relative) in paths}
        owner_id = project_key(graph, project_path or props.get('humcomposer_project_path', ''))
        refs.update(p for p, owner in self.origins.items() if owner and owner == owner_id)
        tabs = [*props.get('humcomposer_open_scores', {}).values(),
                {'name': props.get('humcomposer_final_filename'), 'group': props.get('humcomposer_final_score_group'),
                 'savedPath': props.get('humcomposer_final_score_path')}]
        for tab in tabs:
            if tab.get('savedPath'):
                refs.update(p for p, relative in self.files.items() if relative == tab['savedPath'])
                continue
            path = self.groups.get((tab.get('group'), tab.get('name')))
            if path:
                refs.add(path)
        for run in props.get('humcomposer_transcription_runs', []):
            prefix = hashlib.sha256(run.encode()).hexdigest()[:20] + '_'
            directory, _, _, _ = storage.file_location('transcriptions')
            current = storage.reserved_name(directory, run)
            refs.update(p for (group, name), p in self.groups.items() if group == 'transcriptions' and (name == current or name.startswith(prefix)))
        if protect:
            # Older projects can keep just a filename or an embedded copy of a score.
            legacy_files = [p for p in self.files if not p.parent.name.startswith('Project - ')]
            refs.update(p for p in legacy_files if path_key(p.name) in paths)
            refs.update(p for song_id, p in self.song_paths.items()
                        if 'composition:' + song_id in values or 'recording:' + song_id in values)
            notation = {v.replace('\r\n', '\n') for v in values if '\n' in v and 'K:' in v}
            if notation:
                refs.update(p for p in legacy_files if p.suffix.lower() in ('.abc', '.txt')
                            and p.read_text('utf-8-sig', errors='replace') in notation)
        for audio in tuple(refs):
            refs.update(self.song_scores.get(audio, ()))
        return refs


def workflow_files(users):
    def on_error(error):
        raise error
    for user in users.iterdir():
        if not user.is_dir():
            continue
        folder = user / 'workflows'
        try:
            folder.stat()
        except FileNotFoundError:
            continue
        if folder.resolve() != folder:
            raise ValueError('Cannot check a linked workflow folder')
        for parent, dirs, files in os.walk(folder, onerror=on_error):
            for name in dirs + files:
                path = Path(parent) / name
                if path.resolve() != path:
                    raise ValueError('Cannot check a linked workflow safely')
            for name in files:
                if name.lower().endswith('.json'):
                    yield Path(parent) / name


def remove_files(files):
    staged = {}
    try:
        for path in sorted(files):
            if path.resolve() != path or not path.is_file():
                raise ValueError('Files changed. Refresh and try again.')
            temporary = path.with_name('.studio-delete-' + uuid.uuid4().hex)
            path.rename(temporary)
            staged[path] = temporary
    except BaseException:
        for path, temporary in reversed(staged.items()):
            temporary.rename(path)
        raise
    for temporary in staged.values():
        temporary.unlink()


class PreviewChanged(ValueError):
    def __init__(self, preview):
        super().__init__('Review the updated deletion preview.')
        self.preview = preview


@contextmanager
def melody_scores(data, *, deleting):
    root, _, subfolder, _ = storage.file_location('transcriptions')
    keys = set(data.get('melodyKeys', []))
    keys.add('audio:' + data['subfolder'] + '/' + data['name'])
    saved = set(data.get('transcriptionPaths', []))
    folder = storage.reserved_name(root, data['projectId']) if data.get('projectId') else None
    with ExitStack() as stack:
        linked = set()
        indexes = {}
        for directory in [root, *([root / folder] if folder else [])]:
            index = directory / '.melody-transcriptions.sqlite'
            if directory.resolve() != directory or index.is_symlink():
                raise ValueError('Invalid transcription index')
            indexed = {}
            if index.is_file():
                mode = 'rw' if deleting else 'ro'
                db = stack.enter_context(closing(sqlite3.connect(f'{index.as_uri()}?mode={mode}', uri=True)))
                db.execute('BEGIN IMMEDIATE' if deleting else 'BEGIN')
                indexed = dict(db.execute('SELECT name, id FROM melodies'))
                indexes[directory] = db
            for path in directory.iterdir() if directory.is_dir() else ():
                if path.suffix.lower() not in ('.abc', '.txt'):
                    continue
                relative = subfolder + '/' + path.relative_to(root).as_posix()
                if path.resolve() == path and path.is_file() and (indexed[path.name] in keys if path.name in indexed else relative in saved):
                    linked.add(path)
        yield linked
        if deleting:
            for directory, db in indexes.items():
                db.executemany('DELETE FROM melodies WHERE name=?', [(p.name,) for p in linked if p.parent == directory and not p.exists()])
                db.commit()


def transcription_names(linked):
    root, _, _, _ = storage.file_location('transcriptions')
    return sorted(path.relative_to(root).as_posix() for path in linked)


def preview_deletion(workflows, data):
    if data.get('kind') == 'melodies':
        with _lock, melody_scores(data, deleting=False) as linked:
            return {'transcriptions': transcription_names(linked)}
    if data.get('kind') != 'project':
        raise ValueError('Choose a project to preview')
    with _lock:
        return _delete_assets(workflows, data, preview_only=True)


def batch_metadata(batch):
    paths = (safe_file(batch, name) for name in ('song.json', 'cover.png', 'cover.webp'))
    return {path for path in paths if path.is_file()}


def delete_song(data):
    matches = []
    for song in songs.list_songs():
        if song['id'] == data.get('id'):
            relative = song['audio']['subfolder'] + '/' + song['audio']['filename']
            if data.get('path', relative) == relative:
                matches.append(relative)
    if len(matches) != 1:
        raise ValueError('Song is unavailable. Refresh the song list and try again.')
    relative = matches[0]
    audio = safe_file(storage.output_root(), relative)
    files = {audio}
    if not any(other != audio for other in audio.parent.glob('*.wav')):
        files.update(batch_metadata(audio.parent))
    remove_files(files)
    return {'deleted': 1, 'kept': 0, 'inputs': [], 'outputs': [relative]}


def delete_assets(workflows, data):
    with _lock:
        if data.get('kind') == 'song':
            return delete_song(data)
        if data.get('kind') == 'melodies' and 'deleteTranscriptions' in data:
            with melody_scores(data, deleting=True) as linked:
                if transcription_names(linked) != data['deleteTranscriptions']:
                    raise ValueError('Linked transcriptions changed. Review the files and try again.')
                return _delete_assets(workflows, data, linked=linked)
        return _delete_assets(workflows, data)


def rename_file(source, target):
    if os.name == 'nt':
        source.rename(target)
    else:
        os.link(source, target)
        try:
            source.unlink()
        except OSError:
            target.unlink()
            raise


def rename_melody(workflows, data, source, target):
    root, _, _, _ = storage.file_location('transcriptions')
    folder = storage.reserved_name(root, data['projectId']) if data.get('projectId') else None
    index = root / folder / '.melody-transcriptions.sqlite' if folder else None
    moves = [(source, target)]
    result = {}
    with ExitStack() as stack:
        db = None
        if index and index.is_file():
            if index.resolve() != index:
                raise ValueError('Invalid transcription index')
            db = stack.enter_context(closing(sqlite3.connect(index, timeout=15)))
            db.execute('BEGIN IMMEDIATE')
            key = data.get('melodyId')
            row = db.execute('SELECT name FROM melodies WHERE id=?', (key,)).fetchone()
            if row and Path(row[0]).stem.casefold() == source.stem.casefold():
                old = index.parent / storage.relative(row[0])
                new = index.parent / (target.stem + '.abc')
                if old.parent != index.parent or old.resolve() != old or new.resolve() != new:
                    raise ValueError('Invalid transcription filename')
                if old != new and os.path.lexists(new):
                    raise FileExistsError('A transcription with that name already exists.')
                if old.is_file():
                    moves.append((old, new))
                    result = {'oldScore': old.relative_to(storage.output_root()).as_posix(),
                              'newScore': new.relative_to(storage.output_root()).as_posix()}
                db.execute('UPDATE melodies SET stem=?, name=? WHERE id=?', (target.stem, new.name, key))
        _delete_assets(workflows, {**data, 'kind':'melodies'}, linked=[old for old, _ in moves[1:]], check_melody=True)
        completed = []
        try:
            for old, new in moves:
                if old.name != new.name:
                    rename_file(old, new)
                    completed.append((old, new))
            if db:
                db.commit()
        except BaseException:
            for old, new in reversed(completed):
                rename_file(new, old)
            raise
    return result


def save_melody(workflows, data, audio=None):
    directory, _, subfolder, extensions = storage.file_location('melodies', data['subfolder'])
    if not re.fullmatch(r'project-[0-9a-f]{32}', directory.name):
        if not directory.name.startswith('Project - ') or storage.reserved_name(directory.parent, data.get('projectId')) != directory.name:
            raise ValueError('Choose a Studio project melody folder.')

    def filename(value):
        if '/' in storage.relative(value) or Path(value).suffix.lower() not in extensions:
            raise ValueError('Invalid melody filename.')
        return value

    target = directory / filename(data['filename'])
    source = directory / filename(data['name']) if data.get('name') else None
    with _lock:
        if target.resolve() != target or (source and source.resolve() != source):
            raise ValueError('Invalid melody path.')
        if source and not source.is_file():
            raise ValueError('Melody file is missing.')
        if target != source and os.path.lexists(target):
            raise FileExistsError('A melody with that filename already exists.')
        if audio is None:
            if not source or source.suffix.lower() != target.suffix.lower():
                raise ValueError('Renaming must preserve the audio format.')
            scores = rename_melody(workflows, data, source, target)
            return {'file': subfolder + '/' + target.name, 'digest': data['digest'], **scores}
        if source and target != source:
            raise ValueError('An edit must update the same file.')
        if target.suffix.lower() != '.wav':
            raise ValueError('Save recordings in WAV format.')
        header = audio.read(12)
        if header[:4] != b'RIFF' or header[8:] != b'WAVE':
            raise ValueError('Invalid WAV recording.')
        directory.mkdir(parents=True, exist_ok=True)
        stream = tempfile.NamedTemporaryFile(dir=directory, prefix='.studio-audio-', delete=False)
        temporary = Path(stream.name)
        try:
            digest = hashlib.sha256()
            with stream:
                chunk = header
                while chunk:
                    stream.write(chunk)
                    digest.update(chunk)
                    chunk = audio.read(1024 * 1024)
            if source:
                _delete_assets(workflows, {**data, 'kind': 'melodies'}, check_melody=True)
                temporary.replace(source)
            elif os.name == 'nt':
                temporary.rename(target)
            else:
                os.link(temporary, target)
        finally:
            temporary.unlink(missing_ok=True)
        return {'file': subfolder + '/' + target.name, 'digest': digest.hexdigest()}


def _delete_assets(workflows, data, preview_only=False, linked=(), check_melody=False):
    kind = data.get('kind')
    if kind not in ('project', 'melodies', *SCORES):
        raise ValueError('Invalid deletion request')
    relative = data.get('project') or ''
    project = None
    if relative:
        if not relative.startswith('workflows/') or not relative.lower().endswith('.json'):
            raise ValueError('Invalid project path')
        project = safe_file(workflows, relative[len('workflows/'):])
    if kind == 'project' and (not project or not project.is_file()):
        raise ValueError('Project is unavailable')
    users = workflows.parent.parent

    def workflow_state():
        return {p: (stat.st_mtime_ns, stat.st_size) for p in workflow_files(users) for stat in (p.stat(),)}

    initial = workflow_state()
    graph = json.loads(project.read_text('utf-8-sig')) if project and project.is_file() else {}
    if project and project.is_file() and not studio_props(graph):
        raise ValueError('Not a Studio project')
    catalog = Catalog(data.get('subfolder') if kind == 'melodies' else data['melodies'])
    candidates = set()
    if kind == 'project':
        for snapshot in revisions(graph):
            candidates.update(catalog.references(snapshot, False, relative))
        current = data.get('currentProject')
        if current and studio_props(current).get('humcomposer_project_path') == relative and project_key(current, relative) == project_key(graph, relative):
            candidates.update(catalog.references(current, False, relative))
    else:
        name = data.get('name')
        if kind == 'transcriptions':
            parent = data.get('subfolder', '').removeprefix(storage.folder(kind) + '/')
            if parent != data.get('subfolder'):
                name = parent + '/' + name
        path = catalog.groups.get((kind, name))
        if path and catalog.files[path] == data.get('subfolder', '') + '/' + path.name:
            candidates.add(path)
    if not candidates and kind != 'project':
        raise ValueError('File is unavailable in the selected Studio folder')
    if kind == 'melodies' and (check_melody or 'digest' in data):
        with path.open('rb') as stream:
            checksum = hashlib.sha256()
            for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                checksum.update(chunk)
        if checksum.hexdigest() != data.get('digest'):
            raise ValueError('The melody changed on disk. Reopen the current file before editing or deleting it.')
    candidates.update(linked)

    reasons = defaultdict(set)
    related_recoveries = set()

    def protect(other, source, name, path=''):
        for index, snapshot in enumerate(revisions(other)):
            for asset in candidates & catalog.references(snapshot, True, path):
                reasons[asset].add(('history' if index and source == 'project' else source, name))

    for path in initial:
        own_unsaved_recovery = (not project and kind == 'melodies' and path.is_relative_to(workflows)
                                and 'workflows/' + path.relative_to(workflows).as_posix() == data.get('recoveryPath'))
        if not own_unsaved_recovery and (not project or path == project or path.parent != project.parent):
            continue
        if not RECOVERY_FILE.fullmatch(path.name):
            continue
        recovery = json.loads(path.read_text('utf-8-sig'))
        props = studio_props(recovery)
        if own_unsaved_recovery and data.get('projectId') and props.get('humcomposer_project_id') == data['projectId']:
            related_recoveries.add(path)
            continue
        if (props.get('humcomposer_project_path') == relative and props.get('humcomposer_project_id')
                and props['humcomposer_project_id'] == studio_props(graph).get('humcomposer_project_id')):
            related_recoveries.add(path)
            if kind == 'project':
                for snapshot in revisions(recovery):
                    candidates.update(catalog.references(snapshot, False, relative))

    for path in initial:
        if path == project or path in related_recoveries:
            continue
        other = json.loads(path.read_text('utf-8-sig'))
        if not isinstance(other, dict):
            raise ValueError('Cannot check a saved workflow')
        relative_other = '/'.join(path.relative_to(users).parts[1:])
        if path.is_relative_to(workflows):
            protect(other, 'project', path.relative_to(workflows).with_suffix('').as_posix(), relative_other)
        else:
            # Check other ComfyUI accounts without exposing their private project names.
            protect(other, 'otherUser', '', relative_other)
    for index, other in enumerate(data.get('openWorkflows', [])):
        props = studio_props(other)
        names = data.get('openWorkflowNames', [])
        name = props.get('humcomposer_project_path') or props.get('humcomposer_project_name')
        if not name and index < len(names):
            name = names[index]
        protect(other, 'open', str(name or '').removeprefix('workflows/').removesuffix('.json'))
    directly_protected = set(reasons)
    if check_melody:
        if directly_protected or workflow_state() != initial:
            raise ValueError('Melody is in use by another project or workflow. The file was preserved.')
        return
    removable = candidates - directly_protected
    if linked and directly_protected:
        removable.clear()
    if kind == 'project':
        for audio, scores in catalog.song_scores.items():
            if audio not in removable:
                for score in scores & candidates:
                    if score not in directly_protected:
                        title = catalog.titles[catalog.files[audio]]
                        owner = catalog.song_project_names[audio]
                        reasons[score].add(('song', title))
                        if owner:
                            reasons[score].add(('songProject', owner))
                removable.difference_update(scores)
    melodies = catalog.melodies
    batch_files = {}
    for batch, takes in catalog.batches.items():
        if takes <= removable:
            batch_files[batch] = batch_metadata(batch)
    if kind == 'project':
        ids = {path: ('input/' if path in melodies else 'output/') + catalog.files[path] for path in candidates}
        song_paths = set(catalog.song_paths.values())
        used_by = defaultdict(set)
        for audio in song_paths & removable:
            for score in catalog.song_scores[audio] & removable:
                used_by[score].add(ids[audio])
        items = []
        for path in sorted(candidates):
            relative_file = catalog.files[path]
            items.append({'type': 'humming' if path in melodies else 'song' if path in song_paths else 'score',
                          'path': relative_file, 'name': catalog.titles.get(relative_file) or path.name,
                          'id': ids[path], 'usedBySongs': sorted(used_by[path]),
                          'take': catalog.take_numbers.get(path), 'delete': path in removable,
                          'reasons': sorted(reasons.get(path, ()))})
        preview = {'items': items, 'autosaves': sorted(p.name for p in related_recoveries)}
        # Bind confirmation to the displayed plan and to the actual files about to be removed.
        identities = []
        all_planned = removable | {project} | related_recoveries
        for assets in batch_files.values():
            all_planned.update(assets)
        for path in sorted(all_planned):
            stat = path.stat()
            identities.append((str(path), stat.st_ino, stat.st_size, stat.st_mtime_ns))
        digest = hashlib.sha256(json.dumps([preview, identities], sort_keys=True).encode()).hexdigest()
        preview['token'] = digest
        if preview_only:
            if workflow_state() != initial:
                raise ValueError('A saved workflow changed. Refresh and try again.')
            return preview
        if data.get('previewToken') != digest:
            raise PreviewChanged(preview)
        requested = data.get('selectedFiles')
        eligible = {ids[path]: path for path in removable}
        if not isinstance(requested, list) or any(not isinstance(key, str) or key not in eligible for key in requested):
            raise ValueError('Select files from the current deletion preview.')
        selected = set(requested)
        removable = {eligible[key] for key in selected if used_by[eligible[key]] <= selected}

    inputs = sorted(catalog.files[p] for p in removable & melodies)
    outputs = sorted(catalog.files[p] for p in removable - melodies)
    kept = len(candidates - removable)
    for batch, assets in batch_files.items():
        if catalog.batches[batch] <= removable:
            removable.update(assets)
    if kind == 'project':
        removable.update(related_recoveries)
        removable.add(project)
    if workflow_state() != initial:
        raise ValueError('A saved workflow changed. Refresh and try again.')
    remove_files(removable)
    return {'deleted': len(inputs) + len(outputs), 'kept': kept, 'inputs': inputs, 'outputs': outputs}
