"""Score preview, editing and archive requests."""
import asyncio
from fractions import Fraction

from ..humcomposer.abc.editing import paint_interval, edit_chord, append_measure, add_voice, name_implicit_vocal, insert_melody, transpose_score, change_score_key
from ..humcomposer.abc.editing import change_score_bpm
from ..humcomposer.abc.sections import EMPTY_MARKER, edit_sections
from ..humcomposer.abc.parser import parse_abc
from ..humcomposer.abc.validation import YUE2_VOICES, contains_chords, require_valid
from ..humcomposer.score_archive import archive_score_location
from ..humcomposer.abc.preview import preview_score
from ..humcomposer.i18n import normalize_locale, translate


def _time(data, key) -> Fraction:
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
    if action == 'archive_score_draft':
        # A draft can contain unfinished ABC. Save the exact editor text.
        label = data.get('label', '')
        if not isinstance(label, str):
            raise ValueError('Expected a score name')
        return archive_score_location(abc, 'scores', data.get('run_id'), label)
    if action == 'section_edit':
        abc = edit_sections(abc, data)
    score = parse_abc(abc, polyphonic=True)
    if action in ('section_edit', 'preview') and abc.rstrip().endswith(EMPTY_MARKER) and not any(v.measures for v in score.voices):
        return {'emptyArrangement': True, 'source': abc, 'voices': [], 'messages': []}
    if action == 'section_edit':
        require_valid(score, monophonic=True, locale=locale)
        return preview_score(abc, locale, score=score, monophonic=True)
    if action == 'measure_count':
        return {'bars': max((len(v.measures) for v in score.voices), default=0)}
    if action == 'preview':
        return preview_score(abc, locale, score=score, monophonic=True)
    require_valid(score, monophonic=True, locale=locale)
    if action == 'archive_confirmed_score':
        return archive_score_location(abc, 'scores', data.get('run_id'))
    if action in ('check_score', 'check_melody_mode'):
        return {'hasChords': contains_chords(score)}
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
        if not isinstance(voice, str):
            raise KeyError(f'Unknown voice {voice!r}')
        if type(measure) is not int:
            raise ValueError('Unknown measure')
        if action == 'move_between_measures':
            old_measure = data.get('oldMeasure')
            if type(old_measure) is not int:
                raise ValueError('Unknown source measure')
            if old_measure != measure:
                assert origin is not None
                old_offset, old_duration = origin
                erased = paint_interval(abc, voice, old_measure, old_offset, old_duration, None, erase_pitch=erase_pitch)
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
            measure = data.get('measure')
            if type(measure) is not int:
                raise ValueError('Unknown measure')
            abc = edit_chord(abc, voice, measure, _time(data, 'offset'), chord)
    elif action == 'insert_melody':
        if not isinstance(data.get('melody'), str):
            raise ValueError('Select a transcribed melody.')
        melody = parse_abc(data['melody'], polyphonic=True)
        abc = insert_melody(score, data.get('voice'), data.get('measure'), melody, data.get('sourceVoice', 'auto'))
    elif action == 'change_key':
        abc = change_score_key(score, data.get('targetKey'), data.get('operation'), data.get('scope'), data.get('measure'))
    elif action == 'change_bpm':
        abc = change_score_bpm(score, data.get('bpm'), data.get('measure'), _time(data, 'offset'))
    elif action in ('transpose', 'shift_pitch'):
        abc = transpose_score(score, data.get('semitones'), action == 'transpose')
    elif action == 'append':
        abc = append_measure(abc)
    elif action == 'add_voice':
        if len(score.voices) >= len(YUE2_VOICES):
            raise ValueError(translate('score.noAdditionalPart', locale))
        voice = data.get('voice')
        if voice == '1' and score.voices[0].id == '1':
            abc, voice = name_implicit_vocal(score), 'Vocal'
        if not isinstance(voice, str):
            raise KeyError(f'Unknown voice {voice!r}')
        abc, added_voice = add_voice(abc, voice, data.get('name', ''), data.get('clef', 'treble'))
    else:
        raise ValueError('Unknown score action')
    result = parse_abc(abc, polyphonic=True)
    require_valid(result, monophonic=True, locale=locale)
    payload = preview_score(abc, locale, score=result)
    if added_voice:
        payload['addedVoice'] = added_voice
    return payload


def register_score_routes(routes):
    from aiohttp import web

    @routes.post('/humcomposer/score')
    async def score_request(request):
        if request.content_length is not None and request.content_length > 12_000_000:
            return web.json_response({'error': 'Score request is too large'}, status=413)
        try:
            data = await request.json()
            payload = await asyncio.to_thread(handle_score_request, data)
        except (ValueError, TypeError, KeyError, StopIteration) as error:
            return web.json_response({'error': str(error)}, status=400)
        except OSError:
            return web.json_response({'error': 'Could not save the ABC file in the ComfyUI output directory'}, status=500)
        return web.json_response(payload)
