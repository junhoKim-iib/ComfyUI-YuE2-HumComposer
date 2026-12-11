"""HTTP handlers for saved Studio songs and their scores."""
import asyncio

from aiohttp import web

from ..humcomposer.wave_cover import embedded_picture, tagged_header
from ..humcomposer.studio_storage.songs import composition_file, download_cover_chunk, list_songs, song_file, transcription_file


def register_song_routes(routes):
    @routes.get('/humcomposer/songs')
    async def songs_request(request):
        return web.json_response(await asyncio.to_thread(list_songs), headers={'Cache-Control': 'no-store'})

    @routes.get('/humcomposer/song-cover')
    async def song_cover_request(request):
        try:
            picture = await asyncio.to_thread(embedded_picture, song_file(request.query.get('id')))
        except (ValueError, OSError):
            raise web.HTTPNotFound()
        return web.Response(body=picture, content_type='image/png')

    @routes.post('/humcomposer/song-download')
    async def song_download_request(request):
        # Older releases kept artwork outside the WAV. Tag only the download.
        if request.content_length is not None and request.content_length > 2_100_000:
            return web.Response(status=413)
        try:
            data = await request.json()
            if not isinstance(data, dict):
                raise ValueError('Expected song information')
            audio = song_file(data.get('id'))
            chunk = await asyncio.to_thread(download_cover_chunk, audio, data.get('cover'))
            if not chunk:
                return web.FileResponse(audio)
        except (ValueError, OSError) as error:
            return web.json_response({'error': str(error)}, status=400)
        with audio.open('rb') as stream:
            try:
                header = tagged_header(stream, chunk)
            except ValueError as error:
                return web.json_response({'error': str(error)}, status=400)
            response = web.StreamResponse(headers={'Content-Type': 'audio/wav',
                'Content-Length': str(stream.tell() + len(chunk))})
            await response.prepare(request)
            await response.write(header)
            stream.seek(len(header))
            while block := await asyncio.to_thread(stream.read, 1024 * 1024):
                await response.write(block)
            await response.write(chunk)
            await response.write_eof()
            return response

    async def read_song_score(request, resolve_score):
        try:
            score = resolve_score(song_file(request.query.get('id')))
            abc = await asyncio.to_thread(score.read_text, encoding='utf-8')
        except (FileNotFoundError, ValueError):
            raise web.HTTPNotFound()
        return web.Response(text=abc, content_type='text/plain', headers={'Cache-Control': 'no-store'})

    @routes.get('/humcomposer/song-score')
    async def song_score_request(request):
        return await read_song_score(request, composition_file)

    @routes.get('/humcomposer/song-transcription')
    async def song_transcription_request(request):
        return await read_song_score(request, transcription_file)
