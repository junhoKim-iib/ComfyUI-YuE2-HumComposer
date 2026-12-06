"""Local score endpoints and cache policy for this extension's static modules."""
import asyncio
from fractions import Fraction
from pathlib import Path
import sys

from .humcomposer.abc.editing import paint_interval, edit_chord, append_measure, add_voice, name_implicit_vocal
from .humcomposer.abc.parser import parse_abc
from .humcomposer.abc.validation import YUE2_VOICES, require_valid
from .nodes.score import _preview
from .nodes.optional_audio import prepare_optional_audio
from .humcomposer.i18n import normalize_locale, prepare_report_language, translate


def _time(data, key):
    value = data.get(key)
    if (not isinstance(value, list) or len(value) != 2 or
            any(isinstance(n, bool) or not isinstance(n, int) or abs(n) > 2 ** 31 for n in value) or value[1] <= 0):
        raise ValueError(f'{key} must be a [numerator, positive denominator] pair')
    return Fraction(*value)


def handle_score_request(data: dict) -> dict:
    if not isinstance(data, dict) or not isinstance(data.get('abc'), str):
        raise ValueError('Expected an ABC string')
    abc = data['abc']
    action = data.get('action', 'preview')
    locale = normalize_locale(data.get('locale'))
    score = parse_abc(abc, polyphonic=True)
    if action == 'preview':
        return _preview(abc, locale, score=score, monophonic=True)
    require_valid(score, monophonic=True, locale=locale)
    added_voice = None
    if action in ('paint', 'add', 'move', 'move_between_measures', 'erase'):
        origin = (_time(data, 'oldOffset'), _time(data, 'oldDuration')) if action in ('move', 'move_between_measures') else None
        voice = data.get('voice')
        measure = data.get('measure')
        erase_pitch = data.get('erasePitch')
        additive = data.get('additive', False)
        if not isinstance(additive, bool):
            raise ValueError('additive must be a boolean')
        if action == 'add' or additive:
            raise ValueError(translate('score.noLayeredNotes', locale))
        if action == 'move_between_measures':
            old_measure = data.get('oldMeasure')
            if type(old_measure) is not int:
                raise ValueError('Unknown source measure')
            if old_measure != measure:
                erased = paint_interval(abc, voice, old_measure, *origin, None, erase_pitch=erase_pitch)
                if erased == abc and erase_pitch is not None:
                    raise ValueError('The source note no longer exists')
                abc = erased
                origin = erase_pitch = None
        abc = paint_interval(abc, voice, measure, _time(data, 'offset'),
                             _time(data, 'duration'), None if action == 'erase' else data.get('midi'), origin,
                             erase_pitch=erase_pitch)
    elif action == 'chord':
        voices = {voice.id for voice in score.voices}
        chord = data.get('chord')
        if not isinstance(chord, str):
            raise ValueError('Expected a chord symbol')
        if voices == {'Ins'} and chord:
            abc, _ = add_voice(abc, 'Ins')
        if voices != {'Ins'} or chord:
            voice = '1' if voices == {'1'} else 'Vocal'
            abc = edit_chord(abc, voice, data.get('measure'), _time(data, 'offset'), chord)
    elif action == 'append':
        abc = append_measure(abc)
    elif action == 'add_voice':
        if len(score.voices) >= len(YUE2_VOICES):
            raise ValueError(translate('score.noAdditionalPart', locale))
        voice = data.get('voice')
        if voice == '1' and score.voices[0].id == '1':
            abc, voice = name_implicit_vocal(score), 'Vocal'
        abc, added_voice = add_voice(abc, voice, data.get('name', ''), data.get('clef', 'treble'))
    else:
        raise ValueError('Unknown score action')
    result = parse_abc(abc, polyphonic=True)
    require_valid(result, monophonic=True, locale=locale)
    payload = _preview(abc, locale, score=result)
    if added_voice:
        payload['addedVoice'] = added_voice
    return payload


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
    register_module_cache(server.PromptServer.instance.app, Path(__file__).parent / 'web')
    server.PromptServer.instance.add_on_prompt_handler(prepare_optional_audio)
    from .nodes.generate import prepare_required_generation
    server.PromptServer.instance.add_on_prompt_handler(prepare_required_generation)
    server.PromptServer.instance.add_on_prompt_handler(prepare_report_language)
    from aiohttp import web

    @server.PromptServer.instance.routes.post('/humcomposer/score')
    async def score_request(request):
        if request.content_length is not None and request.content_length > 12_000_000:
            return web.json_response({'error': 'Score request is too large'}, status=413)
        try:
            data = await request.json()
            payload = await asyncio.to_thread(handle_score_request, data)
        except (ValueError, TypeError, KeyError, StopIteration) as error:
            return web.json_response({'error': str(error)}, status=400)
        return web.json_response(payload)
