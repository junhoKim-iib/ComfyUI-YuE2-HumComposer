"""Pair the local desktop recorder with a single-use Chrome capture page."""
import asyncio
from ipaddress import ip_address
from pathlib import Path
import secrets
from urllib.parse import urlencode, urlsplit

from aiohttp import WSMsgType, web

from ..humcomposer.desktop.launchers import launch_chrome


def register_capture_routes(routes):
    assets = Path(__file__).resolve().parents[1] / 'web'
    capture_files = {
        'studio.css': assets / 'studio' / 'studio.css',
        **{name: assets / 'audio' / name for name in (
            'tab_capture.html', 'tab_capture.mjs', 'capture_pcm.mjs', 'humming_capture_worklet.mjs',
        )},
    }
    sessions = {}

    def require_local(request):
        try:
            host = urlsplit('//' + request.host).hostname
            local = ip_address(request.remote).is_loopback and (host == 'localhost' or ip_address(host).is_loopback)
        except (ValueError, TypeError):
            local = False
        if not local or request.headers.get('Origin') != f'{request.scheme}://{request.host}':
            raise web.HTTPForbidden()

    @routes.get('/humcomposer/tab-capture/assets/{name}')
    async def asset(request):
        name = request.match_info['name']
        if name not in capture_files:
            raise web.HTTPNotFound()
        return web.FileResponse(capture_files[name], headers={'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'})

    @routes.get('/humcomposer/tab-capture/studio')
    async def studio(request):
        require_local(request)
        ws = web.WebSocketResponse(max_msg_size=128, heartbeat=30)
        await ws.prepare(request)
        token = secrets.token_urlsafe(32)
        session = {'studio': ws, 'chrome': None}
        try:
            if await ws.receive_str(timeout=10) != 'open':
                return ws
            sessions[token] = session
            theme = urlencode({key: request.query[key][:7] for key in ('accent', 'ink', 'lang') if key in request.query})
            url = f'{request.scheme}://{request.host}/humcomposer/tab-capture/assets/tab_capture.html?{theme}#{token}'
            try:
                launch_chrome(url)
            except OSError:
                await ws.send_str('chromeMissing')
                return ws
            async for msg in ws:
                if msg.type == WSMsgType.TEXT and msg.data in ('start', 'stop', 'takeReceived') and session['chrome']:
                    await session['chrome'].send_str(msg.data)
        finally:
            sessions.pop(token, None)
            if session['chrome'] is not None:
                await session['chrome'].close()
            await ws.close()
        return ws

    @routes.get('/humcomposer/tab-capture/chrome')
    async def chrome(request):
        require_local(request)
        ws = web.WebSocketResponse(max_msg_size=16384, heartbeat=30)
        await ws.prepare(request)
        session = None
        try:
            token = await ws.receive_str(timeout=10)
            session = sessions.pop(token, None)
            if session is None:
                return ws
            session['chrome'] = ws
            desktop = session['studio']
            await ws.send_str('connected')
            async for msg in ws:
                if msg.type == WSMsgType.BINARY:
                    await desktop.send_bytes(msg.data)
                elif msg.type == WSMsgType.TEXT:
                    await desktop.send_str(msg.data)
        finally:
            if session is not None and not session['studio'].closed:
                await session['studio'].close()
            await ws.close()
        return ws
