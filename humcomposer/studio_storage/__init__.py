"""Studio archives live inside the configured ComfyUI output tree."""
import json
import os
import sqlite3
from contextlib import closing
from pathlib import Path
import re
import tempfile
from threading import Lock

from ..desktop.launchers import choose_path as _native_choice, open_directory

AUDIO_EXTENSIONS = frozenset({
    '.wav', '.mp3', '.flac', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.aif', '.aiff', '.webm', '.weba',
})
SCORE_EXTENSIONS = frozenset({'.abc', '.txt'})
SCORE_GROUPS = ('scores', 'transcriptions', 'inputScores', 'songTranscriptions')

DEFAULTS = {'output': 'HumComposer', 'scores': 'scores', 'transcriptions': 'transcriptions',
            'songs': 'songs', 'inputScores': 'song_scores/input', 'songTranscriptions': 'song_scores/transcriptions'}
_lock = Lock()


def output_root():
    import folder_paths
    return Path(folder_paths.get_output_directory()).resolve()


def relative(value):
    if not isinstance(value, str) or len(value) > 220:
        raise ValueError('Invalid folder name')
    for part in value.split('/'):
        if (not part or part.startswith('.') or part.endswith((' ', '.'))
                or re.search(r'[<>:"\\|?*\x00-\x1f]', part)
                or re.match(r'^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)', part, re.I)):
            raise ValueError('Use a relative folder name without reserved characters')
    return value


def file_stem(title, fallback):
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', title or '').strip(' .')[:80].rstrip(' .') or fallback
    if re.match(r'^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)', stem, re.I):
        stem = '_' + stem
    return stem


def reserved_name(directory, key, stem=None, extension=''):
    """Keep retry identities private while allocating readable, collision-free names."""
    index = directory / '.studio-names.sqlite'
    if directory.resolve() != directory or index.is_symlink():
        raise ValueError('Invalid Studio storage directory')
    if not isinstance(key, str) or not 0 < len(key) <= 1024:
        raise ValueError('Invalid Studio file identity')
    if stem is None:
        if not index.is_file():
            return None
        connection = sqlite3.connect(index.as_uri() + '?mode=ro', uri=True, timeout=15)
    else:
        directory.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(index, timeout=15)
    with closing(connection) as db, db:
        if stem is not None:
            db.execute('BEGIN IMMEDIATE')
            db.execute('CREATE TABLE IF NOT EXISTS names (id TEXT PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE)')
        elif not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='names'").fetchone():
            return None
        row = db.execute('SELECT name FROM names WHERE id=?', (key,)).fetchone()
        if row:
            name = relative(row[0])
            if '/' in name:
                raise ValueError('Invalid saved filename')
            return name
        if stem is None:
            return None
        number = 1
        while True:
            name = stem + (f' ({number})' if number > 1 else '') + extension
            if '/' in relative(name):
                raise ValueError('Invalid Studio filename')
            if not os.path.lexists(directory / name) and not db.execute('SELECT 1 FROM names WHERE name=?', (name,)).fetchone():
                db.execute('INSERT INTO names VALUES (?, ?)', (key, name))
                return name
            number += 1


def project_folder(directory, project_id, title):
    return reserved_name(directory, project_id, 'Project - ' + file_stem(title, 'Untitled'))


def melody_folder(value):
    if isinstance(value, str):
        base, _, child = value.rpartition('/')
        if base and re.fullmatch(r'project-[0-9a-f]{32}|Project - [^/]+', child):
            return relative(base) + '/' + relative(child)
    return relative(value)


def checked(value):
    path = output_root()
    for part in relative(value).split('/'):
        path = path / part
        if path.is_symlink() or (hasattr(path, 'is_junction') and path.is_junction()):
            raise ValueError('Output folders cannot traverse links')
    return path


def config():
    try:
        return json.loads((output_root() / '.humcomposer-folders.json').read_text('utf-8'))
    except FileNotFoundError:
        return {'folders': DEFAULTS.copy(), 'previous': []}


def folder(key, folders=None):
    folders = config()['folders'] if folders is None else folders
    return relative(folders['output']) + '/' + relative(folders[key])


def select_directory(kind, current, output, workflows, locale):
    import folder_paths
    if kind == 'projects':
        base = workflows
    elif kind == 'melodies':
        base = Path(folder_paths.get_input_directory()).resolve()
    elif kind == 'output':
        base = output_root()
    elif kind in DEFAULTS:
        base = checked(output)
    else:
        raise ValueError('Unknown folder type')
    initial = base / relative(current) if current else base
    while not initial.is_dir() and initial != initial.parent:
        initial = initial.parent
    title = ('폴더 선택' if locale == 'ko' else 'Select folder') + ' — ' + str(base)
    chosen = _native_choice(initial, title, locale)
    if not chosen:
        return None
    path = Path(chosen).resolve(strict=True)
    if not path.is_dir() or path == base or not path.is_relative_to(base):
        hint = '이 위치 아래의 하위 폴더를 선택하세요' if locale == 'ko' else 'Choose a subfolder of'
        raise ValueError(f'{hint}: {base}')
    return relative(path.relative_to(base).as_posix())


def file_location(kind, melodies=None):
    if kind == 'melodies':
        import folder_paths
        subfolder = melody_folder(melodies)
        directory = Path(folder_paths.get_input_directory()).resolve() / subfolder
        location = 'input'
        extensions = set(AUDIO_EXTENSIONS)
    elif kind in SCORE_GROUPS:
        subfolder = folder(kind)
        directory = checked(subfolder)
        location = 'output'
        extensions = set(SCORE_EXTENSIONS)
    else:
        raise ValueError('Unknown Studio file location')
    if directory.resolve() != directory:
        raise ValueError('Invalid Studio file location')
    return directory, location, subfolder, extensions


def select_file(kind, melodies, locale):
    directory, _, _, extensions = file_location(kind, melodies)
    directory.mkdir(parents=True, exist_ok=True)
    chosen = _native_choice(directory, '파일 선택' if locale == 'ko' else 'Select file', locale, extensions)
    if not chosen:
        return None
    path = Path(chosen).resolve(strict=True)
    if not path.is_file() or path.suffix.lower() not in extensions:
        raise ValueError('Unsupported file type')
    return path


def saved_files(kind, melodies=None):
    directory, location, subfolder, extensions = file_location(kind, melodies)
    files = []
    if directory.exists():
        folders = [directory]
        if kind == 'transcriptions':
            folders.extend(p for p in directory.glob('Project - *') if p.resolve() == p and p.is_dir())
        files = sorted((p.relative_to(directory).as_posix() for parent in folders for p in parent.iterdir()
                        if not p.name.startswith('.') and p.suffix.lower() in extensions and p.resolve() == p and p.is_file()), key=str.casefold)
    return {'type': location, 'subfolder': subfolder, 'files': files}


def open_containing_folder(root, filename, extensions):
    if not isinstance(filename, str) or not filename:
        raise ValueError('Missing saved file path')
    path = root.joinpath(*(relative(part) for part in filename.split('/')))
    if (path.resolve() != path or path.suffix.lower() not in extensions or not path.is_file()):
        raise ValueError('Saved file not found in the selected storage location')
    open_directory(path.parent)


def configure(values):
    if not isinstance(values, dict) or set(values) != set(DEFAULTS):
        raise ValueError('Provide all Studio output folders')
    paths = [checked(folder(key, values)) for key in DEFAULTS if key != 'output']
    if any(a == b or a in b.parents or b in a.parents for i, a in enumerate(paths) for b in paths[i+1:]):
        raise ValueError('Choose separate folders for each output type')
    if any(p.exists() and not p.is_dir() for p in paths):
        raise ValueError('A file already exists at the selected location')
    with _lock:
        old = config()
        previous = list(dict.fromkeys([*old['previous'], folder('songs', old['folders'])]))
        current = folder('songs', values)
        data = {'folders': values, 'previous': [p for p in previous if p != current]}
        root = output_root()
        root.mkdir(parents=True, exist_ok=True)
        stream = tempfile.NamedTemporaryFile(dir=root, delete=False, mode='w', encoding='utf-8')
        tmp = Path(stream.name)
        try:
            with stream:
                json.dump(data, stream, ensure_ascii=False)
            os.replace(tmp, root / '.humcomposer-folders.json')
        finally:
            tmp.unlink(missing_ok=True)
        return data
