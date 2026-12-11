"""Register the extension's HTTP routes, prompt handlers and static cache policy."""
from pathlib import Path
import sys

from ..humcomposer.i18n import prepare_report_language
from ..nodes.optional_audio import prepare_optional_audio
from ..nodes.studio import prepare_studio_prompt
from .score import handle_score_request, register_score_routes


def register_module_cache(app, directory) -> None:
    directory = Path(directory).resolve()

    async def prepare_module(request, response):
        if not request.path.endswith('.mjs') or response.status not in (200, 206, 304):
            return
        resource = request.match_info.route.resource
        if resource is not None and resource.get_info().get('directory') == directory:
            # Keep ETag/Last-Modified validation and 304 responses; require a freshness check.
            response.headers['Cache-Control'] = 'no-cache'

    app.on_response_prepare.append(prepare_module)


def register_routes() -> None:
    # Headless loader tests can import the nodes without a running PromptServer.
    server = sys.modules.get('server')
    if server is None or not hasattr(server.PromptServer, 'instance'):
        return
    from .capture import register_capture_routes
    from ..nodes.generate import prepare_required_generation
    from .songs import register_song_routes
    from .storage import register_storage_routes

    instance = server.PromptServer.instance
    register_module_cache(instance.app, Path(__file__).resolve().parents[1] / 'web')
    instance.add_on_prompt_handler(prepare_studio_prompt)
    instance.add_on_prompt_handler(prepare_optional_audio)
    instance.add_on_prompt_handler(prepare_required_generation)
    instance.add_on_prompt_handler(prepare_report_language)

    register_capture_routes(instance.routes)
    register_storage_routes(instance)
    register_song_routes(instance.routes)
    register_score_routes(instance.routes)
