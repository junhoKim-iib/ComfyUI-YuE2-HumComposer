"""Publish a completed Studio audio batch and its conditioning score together."""
import base64
from datetime import datetime, timezone
from io import BytesIO
import logging
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import wave

from .. import studio_storage as storage
from ..wave_cover import cover_chunk, embed_cover

INPUT_SCORE = Path('input') / 'score.abc'


def library_root():
    return storage.checked(storage.folder('songs', storage.DEFAULTS))


def libraries(state=None):
    state = storage.config() if state is None else state
    paths = [storage.folder('songs', state['folders']), *state['previous']]
    default = storage.folder('songs', storage.DEFAULTS)
    return [(library_root() if path == default else storage.checked(path), path) for path in dict.fromkeys(paths)]


def song_file(song_id):
    if not isinstance(song_id, str) or not re.fullmatch(r'[a-f0-9]{32}/[1-9][0-9]{0,4}', song_id):
        raise ValueError('Invalid song ID')
    batch_id, variation = song_id.split('/')
    for root, _ in libraries():
        batch = _find_batch(root, batch_id)
        if batch:
            info = json.loads(_checked(batch / 'song.json').read_text('utf-8'))
            index = int(variation)
            if index <= info['count']:
                path = _checked(batch / _take_name(info, index))
                if path.is_file():
                    return path
    raise ValueError('Song is unavailable')


def _checked(path):
    if path.resolve() != path:
        raise ValueError('Invalid score file')
    return path


def _find_batch(root, batch_id):
    for name in (batch_id, storage.reserved_name(root, batch_id)):
        if name:
            target = _checked(root / name)
            manifest = _checked(target / 'song.json')
            if manifest.is_file() and json.loads(manifest.read_text('utf-8')).get('batchId', name) == batch_id:
                return target
    # Copied batches remain usable even if their library name index was left behind.
    for manifest in root.glob('*/song.json'):
        if manifest.resolve() == manifest and json.loads(manifest.read_text('utf-8')).get('batchId') == batch_id:
            return manifest.parent
    return None


def _take_name(metadata, index):
    if 'batchId' not in metadata:
        return f'{index}.wav'
    title = storage.file_stem(metadata['title'], 'Untitled')
    return (title if metadata['count'] == 1 else f'{title} - Take {index}') + '.wav'


def _publish(path, content):
    """Publish complete bytes without replacing a concurrent writer's file."""
    if path.is_file():
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
    try:
        temp.write_bytes(content)
        try:
            if os.name == 'nt':
                temp.rename(path)
            else:
                os.link(temp, path)
        except FileExistsError:
            return False
        return True
    finally:
        temp.unlink(missing_ok=True)


def _score_path(audio, relative, metadata=None, collect=False, content=None):
    batch = audio.parent
    manifest = _checked(batch / 'song.json')
    if metadata is None:
        metadata = json.loads(manifest.read_text('utf-8'))
    title = storage.file_stem(metadata['title'], 'Untitled')
    batch_id = metadata.get('batchId', batch.name)
    collection = batch.parent.parent / 'song_scores'
    destinations = metadata.get('scoreFolders')
    if destinations:
        collection = storage.checked(destinations['output']) / 'song_scores'
    previous_paths = [batch / relative, batch / relative.name]
    if relative == INPUT_SCORE:
        previous_paths.append(batch / '.input-pending')
    legacy = next((p for p in previous_paths if _checked(p).is_file()), None)
    if collect and content is None and legacy:
        content = legacy.read_bytes()
    # Both score types use the same title suffix for this song, including across retries.
    index = 1
    while True:
        stem = title if index == 1 else f'{title} ({index})'
        owner = _checked(collection / '.names' / (stem + '.id'))
        if not owner.exists():
            if content is None:
                break
            _publish(owner, batch_id.encode('ascii'))
        if owner.read_bytes() == batch_id.encode('ascii'):
            break
        index += 1
    if relative == INPUT_SCORE:
        target = _checked(collection / 'input' / (stem + '.abc'))
    else:
        variation = audio.stem
        if 'batchId' in metadata:
            variation = audio.stem.rsplit(' - Take ', 1)[-1] if metadata['count'] > 1 else '1'
        target = _checked(collection / 'transcriptions' / f'{stem} - Take {variation}.abc')
    if destinations:
        category = 'inputScores' if relative == INPUT_SCORE else 'songTranscriptions'
        target = _checked(storage.checked(storage.folder(category, destinations)) / target.name)
    if content is not None:
        if not _publish(target, content) and target.read_bytes() != content:
            raise ValueError(f'A different score already exists: {target.name}')
    return target if target.is_file() or not legacy else legacy


def composition_file(audio, metadata=None):
    return _score_path(audio, INPUT_SCORE, metadata)


def transcription_file(audio, metadata=None):
    return _score_path(audio, Path('transcriptions') / audio.with_suffix('.abc').name, metadata)


def save_transcription(audio, abc):
    relative = Path('transcriptions') / audio.with_suffix('.abc').name
    return _score_path(audio, relative, content=abc.encode('utf-8'))


def list_songs(*, collect_scores=False):
    songs = [song for root, subfolder in libraries() for song in _list_library(root, subfolder, collect_scores)]
    return sorted(songs, key=lambda song: (song['created'], -song['variation']), reverse=True)


def _decode_cover(source):
    from PIL import Image
    try:
        if not isinstance(source, str) or len(source) > 2_000_000:
            raise ValueError('Invalid cover size')
        media, _, payload = source.partition(',')
        formats = {'data:image/webp;base64': 'WEBP', 'data:image/png;base64': 'PNG'}
        image_format = formats.get(media)
        if not image_format:
            raise ValueError('Unsupported cover format')
        data = base64.b64decode(payload, validate=True)
        with Image.open(BytesIO(data), formats=[image_format]) as image:
            if max(image.size) > 512:
                raise ValueError('Invalid cover dimensions')
            image.verify()
        name = 'cover.' + image_format.lower()
        return name, data
    except (ValueError, SyntaxError, OSError, Image.DecompressionBombError):
        raise ValueError('Invalid Studio album cover') from None


def _save_cover(batch, source):
    if not source:
        return None
    try:
        name, data = _decode_cover(source)
    except ValueError:
        logging.warning('Skipping invalid Studio album cover')
        return None
    (batch / name).write_bytes(data)
    return name


def download_cover_chunk(audio, fallback):
    metadata = json.loads(_checked(audio.parent / 'song.json').read_text('utf-8'))
    if metadata.get('embeddedCover'):
        return None
    name = metadata.get('cover')
    if name in ('cover.webp', 'cover.png'):
        path = _checked(audio.parent / name)
        if path.is_file():
            return cover_chunk(path.read_bytes())
    if fallback:
        return cover_chunk(_decode_cover(fallback)[1])
    return None


def _list_library(root, subfolder, collect_scores):
    songs = []
    for manifest in root.glob('*/song.json'):
        if manifest.resolve() != manifest:
            continue
        metadata = json.loads(manifest.read_text('utf-8'))
        batch_id = metadata.get('batchId', manifest.parent.name)
        if not isinstance(batch_id, str) or not re.fullmatch('[a-f0-9]{32}', batch_id):
            continue
        cover = metadata.get('cover')
        has_cover = cover in ('cover.webp', 'cover.png') and _checked(manifest.parent / cover).is_file()
        for index in range(1, metadata['count'] + 1):
            song_id = f'{batch_id}/{index}'
            audio = manifest.parent / _take_name(metadata, index)
            if not audio.is_file() or audio.resolve() != audio:
                continue
            if collect_scores:
                _score_path(audio, INPUT_SCORE, metadata, collect=True)
                _score_path(audio, Path('transcriptions') / audio.with_suffix('.abc').name, metadata, collect=True)
            transcribed = transcription_file(audio, metadata).is_file()
            title = storage.file_stem(metadata['title'], 'Untitled')
            display = title if metadata['count'] == 1 else f'{title} - Take {index}'
            songs.append({'id': song_id, 'title': metadata['title'], 'displayTitle': display, 'created': metadata['created'],
                          'variation': index, 'count': metadata['count'], 'hasTranscription': transcribed,
                          'embeddedCover': metadata.get('embeddedCover') is True,
                          **({'project': metadata['project']} if metadata.get('project') else {}),
                          'hasScore': transcribed, 'hasCompositionScore': composition_file(audio, metadata).is_file(),
                          **({'cover': {'filename': cover, 'subfolder': f'{subfolder}/{manifest.parent.name}',
                                        'type': 'output'}} if has_cover else {}),
                          'audio': {'filename': audio.name, 'subfolder': f'{subfolder}/{manifest.parent.name}', 'type': 'output'}})
    return songs


def save_song_batch(audio, abc, run_id, album_cover='', song_title='', project_id='', project_name=''):
    batch_id = hashlib.sha256(run_id.encode()).hexdigest()[:32]
    state = storage.config()
    folders = state['folders']
    locations = libraries(state)
    root, subfolder = locations[0]
    target = None
    for source, prefix in locations:
        target = _find_batch(source, batch_id)
        if target:
            root, subfolder = source, prefix
            break
    root.mkdir(parents=True, exist_ok=True)
    count = len(audio['waveform'])
    if not count:
        raise ValueError('Cannot save an empty audio batch')
    if target is None:
        abc_title = re.search(r'^T:[ \t]*(.+)$', abc, re.MULTILINE)
        title = storage.file_stem(song_title or (abc_title[1] if abc_title else ''), 'Untitled')
        target = _checked(root / storage.reserved_name(root, batch_id, title))
        with tempfile.TemporaryDirectory(dir=root) as staging:
            batch = Path(staging) / 'batch'
            batch.mkdir()
            metadata = {'title': title, 'batchId': batch_id, 'count': count,
                        'created': datetime.now(timezone.utc).isoformat()}
            if project_id:
                metadata['project'] = {'id': project_id, 'name': project_name}
            cover = _save_cover(batch, album_cover)
            picture_tag = cover_chunk((batch / cover).read_bytes()) if cover else None
            if cover:
                metadata.update(cover=cover, embeddedCover=True)
            if folders != storage.DEFAULTS:
                metadata['scoreFolders'] = folders
            for index, waveform in enumerate(audio['waveform'], 1):
                take = batch / _take_name(metadata, index)
                with wave.open(str(take), 'wb') as stream:
                    stream.setparams((waveform.shape[0], 2, audio['sample_rate'], 0, 'NONE', 'not compressed'))
                    for chunk in waveform.split(262144, dim=-1):
                        pcm = (chunk.detach().cpu().float().clamp(-1, 1) * 32768).round().clamp(-32768, 32767)
                        stream.writeframesraw(pcm.T.contiguous().numpy().astype('<i2').tobytes())
                if picture_tag:
                    embed_cover(take, picture_tag)
            if abc.strip():
                (batch / '.input-pending').write_bytes(abc.encode('utf-8'))
            (batch / 'song.json').write_text(json.dumps(metadata, ensure_ascii=False), encoding='utf-8')
            try:
                batch.rename(target)
            except OSError:
                if not (target / 'song.json').is_file():
                    raise
    info = json.loads((target / 'song.json').read_text('utf-8'))
    if info.get('batchId', target.name) != batch_id:
        raise ValueError('Another recording already occupies this song folder.')
    pending = _checked(target / '.input-pending')
    if pending.is_file():
        try:
            content = pending.read_bytes()
        except FileNotFoundError:
            pass  # A concurrent retry finished publishing this batch.
        else:
            _score_path(target / _take_name(info, 1), INPUT_SCORE, info, content=content)
            pending.unlink(missing_ok=True)
    takes = [_checked(target / _take_name(info, i)) for i in range(1, info['count'] + 1)]
    for take in takes:
        if not take.is_file():
            raise FileNotFoundError(f'Missing saved take: {take}')
    return takes, f'{subfolder}/{target.name}'
