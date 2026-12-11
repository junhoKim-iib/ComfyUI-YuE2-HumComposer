"""HTTP handlers for Studio storage settings and files."""
import asyncio
import json
import sqlite3
from ipaddress import ip_address
from pathlib import Path
from urllib.parse import quote, urlsplit

from aiohttp import web

from ..humcomposer import studio_storage
from ..humcomposer.studio_storage.songs import composition_file, song_file, transcription_file


def register_storage_routes(server):
    def workflow_directory(request):
        return server.user_manager.get_request_user_filepath(request, 'workflows', create_dir=False)

    def checked_workflow_directory(request, data):
        root = workflow_directory(request)
        if not root or not isinstance(data, dict) or Path(root).resolve() != Path(root):
            raise ValueError('Invalid Studio workflow location')
        return Path(root)

    @server.routes.get('/humcomposer/storage')
    async def get_storage(request):
        state = await asyncio.to_thread(studio_storage.config)
        return web.json_response(state['folders'], headers={'Cache-Control': 'no-store'})

    def require_local_picker(request):
        # A desktop dialog must be initiated by the local Studio, never by a remote web page.
        try:
            local_client = ip_address(request.remote).is_loopback
            host = urlsplit('//' + request.host).hostname
            local_host = host == 'localhost' or ip_address(host).is_loopback
        except (ValueError, TypeError):
            local_client = local_host = False
        origin = request.headers.get('Origin')
        if (not local_client or not local_host or request.content_type != 'application/json'
                or (origin and urlsplit(origin).netloc != request.host) or request.headers.get('Sec-Fetch-Site') == 'cross-site'):
            raise web.HTTPForbidden(text='Open Studio on localhost to use the native folder chooser.')

    @server.routes.post('/humcomposer/storage/open-folder')
    async def open_storage_folder(request):
        require_local_picker(request)
        import folder_paths
        from subprocess import CalledProcessError
        try:
            data = await request.json()
            if not isinstance(data, dict):
                raise ValueError('Expected a saved Studio file')
            kind, filename = data.get('kind'), data.get('path')
            if kind == 'project':
                root = workflow_directory(request)
                if not root:
                    raise ValueError('No workflow directory')
                root, extensions = Path(root), {'.json'}
            elif kind == 'input':
                root, extensions = Path(folder_paths.get_input_directory()).resolve(), studio_storage.AUDIO_EXTENSIONS
            elif kind in ('output', 'composition', 'recording'):
                root, extensions = studio_storage.output_root(), studio_storage.SCORE_EXTENSIONS | {'.wav'}
                if kind != 'output':
                    resolve = composition_file if kind == 'composition' else transcription_file
                    path = await asyncio.to_thread(lambda: resolve(song_file(data.get('id'))))
                    filename = path.relative_to(root).as_posix()
            else:
                raise ValueError('Unknown Studio file type')
            await asyncio.to_thread(studio_storage.open_containing_folder, root, filename, extensions)
            return web.Response(status=204)
        except (ValueError, TypeError, OSError, CalledProcessError) as error:
            return web.json_response({'error': str(error)}, status=400)

    @server.routes.post('/humcomposer/storage/browse')
    async def browse_storage_file(request):
        require_local_picker(request)
        try:
            data = await request.json()
            path = await asyncio.to_thread(studio_storage.select_file, data['kind'], data.get('melodies'), data.get('locale'))
            if path is None:
                return web.Response(status=204)
            return web.FileResponse(path, headers={'X-Studio-Filename': quote(path.name, safe=''),
                                    'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment',
                                    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})
        except (ValueError, OSError, KeyError, TypeError) as error:
            return web.json_response({'error': str(error)}, status=400)

    @server.routes.post('/humcomposer/storage/select-directory')
    async def select_storage_directory(request):
        require_local_picker(request)
        try:
            data = await request.json()
            workflows = workflow_directory(request)
            if not isinstance(data, dict) or not workflows:
                raise ValueError('Invalid directory request')
            selected = await asyncio.to_thread(studio_storage.select_directory, data.get('kind'), data.get('current'),
                                               data.get('output'), Path(workflows).resolve(), data.get('locale'))
        except (ValueError, OSError) as error:
            return web.json_response({'error': str(error)}, status=400)
        return web.json_response({'directory': selected}, headers={'Cache-Control': 'no-store'})

    @server.routes.post('/humcomposer/storage/melody-directory')
    async def melody_directory(request):
        if request.content_type != 'application/json' or request.headers.get('X-HumComposer') != 'Studio' or request.headers.get('Sec-Fetch-Site') == 'cross-site':
            raise web.HTTPForbidden()
        try:
            data = await request.json()
            root, _, base, _ = studio_storage.file_location('melodies', data['base'])
            name = await asyncio.to_thread(studio_storage.project_folder, root, data['projectId'], data['title'])
            return web.json_response({'directory': base + '/' + name})
        except (KeyError, TypeError, ValueError, OSError, sqlite3.Error) as error:
            return web.json_response({'error': str(error)}, status=400)

    @server.routes.post('/humcomposer/storage/melody')
    async def save_studio_melody(request):
        from ..humcomposer.studio_storage.assets import save_melody
        origin = request.headers.get('Origin')
        if (request.content_type != 'multipart/form-data' or request.headers.get('Sec-Fetch-Site') == 'cross-site'
                or (origin and urlsplit(origin).netloc != request.host) or request.headers.get('X-HumComposer') != 'Studio'):
            raise web.HTTPForbidden()
        try:
            form = await request.post()
            data = json.loads(form['metadata'])
            root = checked_workflow_directory(request, data)
            audio = form['audio'].file if 'audio' in form else None
            result = await asyncio.to_thread(save_melody, root, data, audio)
            return web.json_response(result, headers={'Cache-Control': 'no-store'})
        except FileExistsError:
            return web.json_response({'error': 'nameConflict'}, status=409)
        except (ValueError, KeyError, TypeError, OSError, EOFError, AttributeError, sqlite3.Error) as error:
            return web.json_response({'error': str(error)}, status=400)

    @server.routes.post('/humcomposer/storage/delete-preview')
    @server.routes.post('/humcomposer/storage/delete')
    async def delete_studio_files(request):
        from ..humcomposer.studio_storage.assets import PreviewChanged, delete_assets, preview_deletion
        origin = request.headers.get('Origin')
        if (request.content_type != 'application/json' or request.headers.get('Sec-Fetch-Site') == 'cross-site'
                or (origin and urlsplit(origin).netloc != request.host)):
            raise web.HTTPForbidden()
        try:
            data = await request.json()
            root = checked_workflow_directory(request, data)
            handler = preview_deletion if request.path.endswith('/delete-preview') else delete_assets
            result = await asyncio.to_thread(handler, root, data)
            return web.json_response(result, headers={'Cache-Control': 'no-store'})
        except PreviewChanged as error:
            return web.json_response({'preview': error.preview}, status=409, headers={'Cache-Control': 'no-store'})
        except (ValueError, KeyError, TypeError, OSError, EOFError, AttributeError, sqlite3.Error) as error:
            return web.json_response({'error': str(error)}, status=400)

    @server.routes.get('/humcomposer/storage/files')
    async def list_storage_files(request):
        try:
            result = await asyncio.to_thread(studio_storage.saved_files, request.query.get('kind'), request.query.get('melodies'))
        except (ValueError, OSError) as error:
            return web.json_response({'error': str(error)}, status=400)
        return web.json_response(result, headers={'Cache-Control': 'no-store'})

    @server.routes.post('/humcomposer/storage')
    async def set_storage(request):
        if request.content_length and request.content_length > 8192:
            raise web.HTTPRequestEntityTooLarge(max_size=8192, actual_size=request.content_length)
        try:
            state = await asyncio.to_thread(studio_storage.configure, await request.json())
        except (ValueError, OSError) as error:
            return web.json_response({'error': str(error)}, status=400)
        return web.json_response(state['folders'])
