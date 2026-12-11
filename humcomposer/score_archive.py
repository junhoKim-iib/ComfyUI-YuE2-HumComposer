"""Write complete Studio ABC results under the configured ComfyUI output directory."""
from . import studio_storage
from hashlib import sha256
import os
from pathlib import Path
import re
import sqlite3
import tempfile
from contextlib import closing


def archive_score(abc, category, run_id, label='', *, filename=''):
    return archive_score_location(abc, category, run_id, label, filename=filename)['path']


def archive_score_location(abc, category, run_id, label='', *, filename=''):
    if category not in ('transcriptions', 'scores') or not isinstance(run_id, str) or not 0 < len(run_id) <= 128:
        raise ValueError('Invalid score archive request')
    if not isinstance(abc, str) or not abc.strip():
        raise ValueError('Cannot archive an empty score')
    root = studio_storage.output_root()
    directory = studio_storage.checked(studio_storage.folder(category))
    if not directory.is_relative_to(root):
        raise ValueError('Score archive directory must be inside the ComfyUI output directory')
    directory.mkdir(parents=True, exist_ok=True)
    title = re.search(r'^T:[ \t]*([^\r\n]+)', abc, re.MULTILINE)
    name = label or (title[1].strip() if title else '') or category
    stem = studio_storage.file_stem(name, category)
    if filename:
        if (not isinstance(filename, str) or len(filename) > 100 or filename != filename.strip(' .')
                or re.search(r'[<>:"/\\|?*\x00-\x1f]', filename)
                or re.match(r'^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)', filename, re.I)):
            raise ValueError('Invalid ABC filename')
        stem = filename
    target = directory / f'{stem}.abc'
    content = abc.encode('utf-8')
    if not filename:
        legacy_stem = re.sub(r'[^\w .()-]+', '_', name)[:64].strip(' .') or category
        legacy = directory / f'{sha256(run_id.encode()).hexdigest()[:20]}_{legacy_stem}.abc'
        target = legacy if legacy.is_file() else directory / studio_storage.reserved_name(directory, run_id, stem, '.abc')
    stream = tempfile.NamedTemporaryFile(dir=directory, suffix='.tmp', delete=False)
    temporary = Path(stream.name)
    try:
        with stream:
            stream.write(content)
        suffix = 1
        while True:
            try:
                if os.name == 'nt':
                    temporary.rename(target)  # Windows rename fails if the destination exists.
                else:
                    os.link(temporary, target)
                break
            except FileExistsError:
                if not target.is_symlink() and target.is_file() and target.read_bytes() == content:
                    break
                if not filename:
                    raise ValueError('A different ABC file already exists for this run')
                suffix += 1
                target = directory / f'{stem} ({suffix}).abc'
    finally:
        temporary.unlink(missing_ok=True)
    return {'path': target.relative_to(root).as_posix(), 'absolute_path': str(target)}


def archive_melody_transcription(abc, melody_id, label, project_id='', project_name=''):
    directory = studio_storage.checked(studio_storage.folder('transcriptions'))
    if project_id:
        directory = directory / studio_storage.project_folder(directory, project_id, project_name)
        if directory.resolve() != directory:
            raise ValueError('Invalid transcription folder')
    directory.mkdir(parents=True, exist_ok=True)
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', label).strip(' .')[:90].rstrip(' .') or 'Melody'
    if re.match(r'^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)', stem, re.I):
        stem = '_' + stem
    content = abc.encode('utf-8')
    digest = sha256(content).hexdigest()
    index = directory / '.melody-transcriptions.sqlite'
    if index.is_symlink():
        raise ValueError('Invalid transcription index')
    with closing(sqlite3.connect(index, timeout=15)) as db, db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS melodies (id TEXT PRIMARY KEY, stem TEXT, name TEXT UNIQUE COLLATE NOCASE, digest TEXT)')
        row = db.execute('SELECT stem, name, digest FROM melodies WHERE id=?', (melody_id,)).fetchone()
        old = directory / row[1] if row else None
        if old and (old.parent != directory or old.is_symlink()):
            raise ValueError('Invalid transcription path')
        if old and old.exists() and sha256(old.read_bytes()).hexdigest() not in (row[2], digest):
            raise ValueError('The default transcription was edited on disk. Move the edited file to a new name before retranscribing.')
        target = old if row and row[0] == stem else directory / (stem + '.abc')
        suffix = 1
        while target != old and (os.path.lexists(target) or db.execute(
                'SELECT 1 FROM melodies WHERE name=? AND id<>?', (target.name, melody_id)).fetchone()):
            if project_id:
                raise ValueError(f'A saved transcription already uses {target.name}. Choose another melody name or move the old score.')
            suffix += 1
            target = directory / f'{stem} ({suffix}).abc'
        if not (target == old and target.exists() and digest == row[2]):
            stream = tempfile.NamedTemporaryFile(dir=directory, suffix='.tmp', delete=False)
            temporary = Path(stream.name)
            try:
                with stream:
                    stream.write(content)
                if target == old and target.exists():
                    os.replace(temporary, target)
                elif os.name == 'nt':
                    temporary.rename(target)
                else:
                    os.link(temporary, target)
            finally:
                temporary.unlink(missing_ok=True)
        db.execute('INSERT OR REPLACE INTO melodies VALUES (?,?,?,?)', (melody_id, stem, target.name, digest))
        if old and old != target:
            old.unlink(missing_ok=True)
    return {'path': target.relative_to(studio_storage.output_root()).as_posix(), 'absolute_path': str(target)}
