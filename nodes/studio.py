"""Route Studio actions through the existing ComfyUI prompt and cache."""
import json
import re
from pathlib import PurePosixPath

from ..humcomposer.abc.parser import parse_abc
from ..humcomposer.abc.serializer import with_song_title
from ..humcomposer.abc.validation import require_cot_score, require_valid
from ..humcomposer.workflow import walk_workflow
from .anchors import CreateMelodyAnchor
from .editor import EMPTY_SCORE

SCORE_HUMMING_SOURCES = ('abc_humming', 'draft_humming')
HUMMING_CLIPS = ('theme', 'intro', 'bridge')


class StudioControls:
    CATEGORY = 'audio/YuE2/Hum Composer'
    FUNCTION = 'settings'
    RETURN_TYPES = ()
    RETURN_NAMES = ()
    DESCRIPTION = 'Holds Studio input and the source used by the next run.'

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {
            'source': (['text', 'humming', 'abc', 'draft', 'prepared', *SCORE_HUMMING_SOURCES], {'default': 'text'}),
            'source_abc': ('STRING', {'default': '', 'multiline': True}),
            'studio_request_id': ('STRING', {'default': ''}),
        }, 'optional': {
            'cot': (['full', 'melody', 'off'], {'default': 'full'}),
            'use_prompt': ('BOOLEAN', {'default': True}),
            'merge_clip': ('STRING', {'default': 'theme'}),
            'merge_voice': (['Vocal', 'Ins'], {'default': 'Vocal'}),
            'merge_start': ('INT', {'default': 1, 'min': 1, 'max': 10000}),
            'merge_end': ('INT', {'default': 1, 'min': 1, 'max': 10000}),
            'prepare_base': (['abc', 'draft'], {'default': 'abc'}),
            'prepare_mode': (['keep', 'reference'], {'default': 'keep'}),
            'prepared_abc': ('STRING', {'default': '', 'multiline': True}),
            'prepared_cot': (['full', 'melody'], {'default': 'full'}),
            'prepared_report': ('STRING', {'default': '', 'multiline': True}),
            'section_mode': (['automatic', 'studio', 'graph'], {'default': 'automatic'}),
            'section_plan': ('STRING', {'default': ''}),
            'section_assets': ('STRING', {'default': ''}),
            'transcribe_clip': ('STRING', {'default': ''}),
            'compose_score': ('STRING', {'default': ''}),
            'prompt_score_name': ('STRING', {'default': ''}),
        }}

    def settings(self, source, source_abc, studio_request_id='', cot='full', use_prompt=True,
                 merge_clip='theme', merge_voice='Vocal', merge_start=1, merge_end=1,
                 prepare_base='abc', prepare_mode='keep', prepared_abc='', prepared_cot='full',
                 prepared_report='', section_mode='automatic', section_plan='', section_assets='', transcribe_clip='', compose_score='', prompt_score_name=''):
        return ()


def studio_roles(workflow):
    """Resolve authored roles to execution IDs in the submitted instance tree."""
    roles = {}
    ambiguous = set()

    for node_id, node in walk_workflow(workflow):
        properties = node.get('properties')
        role = properties.get('humcomposer_studio_role') if isinstance(properties, dict) else None
        if isinstance(role, str):
            if role in roles:
                ambiguous.add(role)
            roles[role] = node_id
    return {role: node_id for role, node_id in roles.items() if role not in ambiguous}


def _preview_source(prompt, roles, role, node_type):
    node = prompt.get(roles.get(role), {})
    link = node.get('inputs', {}).get('source')
    if (node.get('class_type') == 'PreviewAny' and isinstance(link, list) and len(link) == 2
            and isinstance(link[0], str)
            and prompt.get(link[0], {}).get('class_type') == node_type):
        return link[0]
    return None


def _reference_audio(prompt, roles, clip, assets):
    asset = next((asset for asset in assets if isinstance(asset, dict) and asset.get('id') == clip), {})
    path = asset.get('file')
    if (not isinstance(clip, str) or not re.fullmatch(r'file-[a-f0-9-]{36}', clip) or not isinstance(path, str)
            or not path or any(char in path for char in '\\:') or path.endswith(('[temp]', '[output]', '[input]'))
            or PurePosixPath(path).is_absolute()
            or '..' in PurePosixPath(path).parts):
        raise ValueError('Select a valid reference audio file')
    prefix = f'{roles["studio"]}:{clip}'
    audio, conversion, analysis = prefix + ':audio', prefix + ':transcribe', prefix + ':analysis'
    if analysis in prompt:
        return analysis
    if audio in prompt or conversion in prompt:
        raise ValueError('Reference audio conflicts with a graph node')
    template = _preview_source(prompt, roles, 'theme-report', 'YuE2HumMelodyAnalyze')
    source = prompt.get(template, {}).get('inputs', {}).get('abc')
    if not isinstance(source, list) or len(source) != 2:
        raise ValueError('Could not find the SheetSage2 encoder for the reference file')
    transcriber = prompt.get(source[0], {})
    encoder = transcriber.get('inputs', {}).get('audio_encoder')
    if transcriber.get('class_type') != 'YuE2HumTranscribe' or not isinstance(encoder, list):
        raise ValueError('Could not find the SheetSage2 encoder for the reference file')
    mode, voice, retry = asset.get('mode', 'melody'), asset.get('voice', 'auto'), asset.get('retry', True)
    if mode not in ('melody', 'full') or voice not in ('auto', 'Vocal', 'Ins') or not isinstance(retry, bool):
        raise ValueError('Invalid reference transcription settings')
    prompt[audio] = {'class_type': 'LoadAudio', 'inputs': {'audio': path}}
    prompt[conversion] = {'class_type': 'YuE2HumTranscribe', 'inputs': {
        'audio_encoder': encoder, 'audio': [audio, 0], 'mode': mode, 'retry_tail_padding': retry,
    }}
    prompt[analysis] = {'class_type': 'YuE2HumMelodyAnalyze', 'inputs': {
        'abc': [conversion, 0], 'voice': voice, 'source_report': [conversion, 1],
    }}
    return analysis


def _studio_section_plan(prompt, roles, raw, raw_assets=''):
    """Build the same anchors used by the graph, on the submitted prompt only."""
    rows = json.loads(raw)
    if isinstance(rows, list):
        # Older Studio versions added an empty LOCK assignment for each Add custom section click.
        rows = [row for row in rows if not (isinstance(row, dict) and row.get('section') == ''
                and row.get('clip') == '' and row.get('mode') == 'LOCK')]
    if not isinstance(rows, list) or not 1 <= len(rows) <= 64:
        raise ValueError('Specify between 1 and 64 section assignments')
    assets = json.loads(raw_assets or '[]')
    if not isinstance(assets, list):
        raise ValueError('Invalid reference audio list')
    schema = CreateMelodyAnchor.INPUT_TYPES()['required']
    previous = None
    used_clips = set()
    for index, row in enumerate(rows):
        if not isinstance(row, dict) or not isinstance(row.get('section'), str) or not row['section'].strip():
            raise ValueError('Each assignment needs a section name')
        clip = row.get('clip')
        settings = {}
        for name, spec in schema.items():
            if name in ('abc', 'source'):
                continue
            kind = spec[0]
            options = spec[1] if len(spec) > 1 else {}
            default = options.get('default', kind[0] if isinstance(kind, list) else '')
            settings[name] = row.get(name, default)
        occurrence = str(settings['occurrence'])
        if occurrence != 'all' and (not re.fullmatch(r'[1-9]\d?', occurrence) or int(occurrence) > 64):
            raise ValueError('Use a section occurrence from 1 to 64, or all')
        # Use a placeholder to validate the row before attaching its graph connection.
        CreateMelodyAnchor().create('melody', **settings)
        prefix = f'{roles["studio"]}:section:{index}'
        anchor, chain = prefix + ':anchor', prefix + ':chain'
        if anchor in prompt or chain in prompt:
            raise ValueError('Section assignment conflicts with a graph node')
        if settings.get('mode', 'LOCK') == 'AI':
            abc = ''
        elif clip in HUMMING_CLIPS:
            melody = _preview_source(prompt, roles, f'{clip}-report', 'YuE2HumMelodyAnalyze')
            enabled = prompt.get(roles.get(f'{clip}-enabled'), {}).get('inputs', {}).get('value')
            if melody is None or enabled is not True:
                raise ValueError('Enable the selected recording or audio file in Humming')
            abc = [melody, 2]
            used_clips.add(clip)
        else:
            abc = [_reference_audio(prompt, roles, clip, assets), 2]
        if abc and settings['source_voice'] == 'auto':
            settings['source_voice'] = prompt[abc[0]]['inputs'].get('voice', 'auto')
        prompt[anchor] = {'class_type': 'YuE2MelodyAnchor', 'inputs': {**settings, 'abc': abc, 'source': '',
                         'enabled': True}}
        inputs = {'anchor': [anchor, 0]}
        if previous:
            inputs['previous'] = previous
        prompt[chain] = {'class_type': 'YuE2AppendMelodyAnchor', 'inputs': inputs}
        previous = [chain, 0]
    return previous, used_clips


def _route_score_preparation(prompt, roles, settings, studio_anchors):

    clip = settings.get('merge_clip', 'theme')
    cot = settings.get('cot', 'full')
    section_mode = settings.get('section_mode', 'automatic')
    if cot not in ('full', 'melody'):
        return False
    composer_id = _preview_source(prompt, roles, 'generated-score', 'YuE2HumSongComposer')
    melody_id = _preview_source(prompt, roles, f'{clip}-report', 'YuE2HumMelodyAnalyze')
    music_id = roles.get('music-generation')
    music = prompt.get(music_id, {})
    if not composer_id or music.get('class_type') != 'YuE2GenerateMusic':
        return False
    if section_mode == 'automatic':
        if clip not in HUMMING_CLIPS:
            try:
                assets = json.loads(settings.get('section_assets') or '[]')
                melody_id = _reference_audio(prompt, roles, clip, assets)
            except (TypeError, ValueError):
                return False
        if not melody_id:
            return False
    editor = prompt.get(roles.get('editor'), {})
    base = settings.get('source_abc', '') if settings['source'] == 'abc_humming' else editor.get('inputs', {}).get('abc', '')
    if not isinstance(base, str) or not base.strip():
        return False
    composer = prompt[composer_id]
    inputs = {key: value for key, value in composer['inputs'].items()
              if key not in ('anchors', 'main_theme', 'automatic_overlay', 'existing_score_cot')
              and not key.startswith('manual_')}
    placement = {}
    if section_mode == 'studio':
        placement['anchors'] = studio_anchors
    elif section_mode == 'graph':
        placement = {key: composer['inputs'][key] for key in ('anchors', 'main_theme') if key in composer['inputs']}
    method = settings.get('prepare_mode')
    if method == 'reference':
        generator_id = roles.get('score-generation')
        generator = prompt.get(generator_id, {})
        if generator.get('class_type') != 'YuE2HumGenerateABC':
            return False
        generator_inputs = {key: value for key, value in generator['inputs'].items() if key not in ('anchors', 'main_theme')}
        if section_mode == 'automatic':
            placement['main_theme'] = [melody_id, 0]
        prompt[generator_id] = {**generator, 'inputs': {
            **generator_inputs, 'reference_abc': base, **placement,
        }}
        inputs.update(base_abc=[generator_id, 0], **placement)
    elif section_mode != 'automatic':
        placement.pop('main_theme', None)
        inputs.update(base_abc=base, existing_score_cot=cot, **placement)
    else:
        inputs.update(base_abc=base, manual_melody=[melody_id, 2],
                      manual_voice=settings.get('merge_voice', 'Vocal'), manual_cot=cot)
        source_voice = prompt[melody_id]['inputs'].get('voice', 'auto')
        if source_voice != 'auto':
            inputs['manual_source_voice'] = source_voice
        if method == 'keep':
            inputs['automatic_overlay'] = True
        else:
            inputs.update(manual_start=settings.get('merge_start', 1), manual_end=settings.get('merge_end', 1))
    prompt[composer_id] = {**composer, 'inputs': inputs}
    # The merge validates its result. Send it straight to synthesis so viewing it never replaces the draft.
    prompt[music_id] = {**music, 'inputs': {**music['inputs'], 'abc': [composer_id, 0]}}
    return True


def _isolated_output(data, prompt, target, request_id):
    isolated = {}
    pending = [target]
    while pending:
        current = pending.pop()
        if current in isolated or current not in prompt:
            continue
        isolated[current] = prompt[current]
        pending.extend(value[0] for value in prompt[current].get('inputs', {}).values()
                       if isinstance(value, list) and len(value) == 2 and isinstance(value[0], str))
    return {**data, 'prompt': isolated, 'prompt_id': data.get('prompt_id') or request_id}


def _prepare_composition(prompt, roles, target, raw, title):
    generator = roles.get('score-generation')
    if (prompt.get(target, {}).get('class_type') != 'PreviewAny'
            or prompt.get(generator, {}).get('class_type') not in ('YuE2HumGenerateABC', 'YuE2GenerateABC')
            or any(roles.get(role) not in prompt for role in ('style', 'lyrics'))):
        return False
    try:
        composition = json.loads(raw)
    except (TypeError, ValueError):
        return False
    # Earlier Studio clients sent only the ABC prefix and always used full planning.
    if isinstance(composition, str):
        composition = {'prefix': composition, 'mode': 'full'}
    if not isinstance(composition, dict):
        return False
    prefix, mode = composition.get('prefix'), composition.get('mode')
    if not isinstance(prefix, str) or mode not in ('full', 'melody'):
        return False
    item = prompt[generator]
    inputs = {key: value for key, value in item['inputs'].items()
              if key not in ('anchors', 'main_theme', 'reference_abc')}
    if title:
        inputs['song_title'] = title
    inputs.update(style=[roles['style'], 0], lyrics=[roles['lyrics'], 0],
                  continuation_abc=prefix, mode=mode)
    duration_limit = composition.get('durationLimit')
    inputs.pop('chorus_return', None)
    if prefix and duration_limit is not None:
        if type(duration_limit) not in (int, float) or not 0.04 <= duration_limit <= 900:
            return False
        inputs['song_duration_limit'] = duration_limit
    prompt[generator] = {**item, 'class_type': 'YuE2HumGenerateABC', 'inputs': inputs}
    prompt[target] = {**prompt[target], 'inputs': {'source': [generator, 0]}}
    return True


def _prepare_transcription(prompt, roles, target, settings, workflow, properties):
    request_id = settings.get('studio_request_id')
    transcribe = settings['transcribe_clip']
    if isinstance(transcribe, str) and transcribe.startswith('song:'):
        template = _preview_source(prompt, roles, 'theme-report', 'YuE2HumMelodyAnalyze')
        abc = prompt.get(template, {}).get('inputs', {}).get('abc')
        transcriber = prompt.get(abc[0], {}) if isinstance(abc, list) and len(abc) == 2 else {}
        encoder = transcriber.get('inputs', {}).get('audio_encoder')
        if not request_id or not isinstance(encoder, list) or not target:
            return False
        conversion = f'{target}:saved-song'
        prompt[conversion] = {'class_type': 'YuE2StudioTranscribeSong',
                               'inputs': {'song_id': transcribe[5:], 'audio_encoder': encoder}}
        prompt[target] = {**prompt[target], 'inputs': {'source': [conversion, 0]}}
        return True
    try:
        assets = json.loads(settings.get('section_assets') or '[]')
        if transcribe in HUMMING_CLIPS:
            analysis = _preview_source(prompt, roles, f'{transcribe}-report', 'YuE2HumMelodyAnalyze')
            if not analysis:
                raise ValueError('Select a melody with a SheetSage2 connection')
            audio_path = prompt.get(roles.get(transcribe), {}).get('inputs', {}).get('audio')
            label = PurePosixPath(audio_path).stem if isinstance(audio_path, str) else transcribe
            title = next((n.get('properties', {}).get('humcomposer_melody_title') for i, n in walk_workflow(workflow)
                          if i == roles.get(transcribe)), None)
            if isinstance(title, dict) and title.get('file') == audio_path and title.get('label'):
                label = title['label']
            melody_id = 'audio:' + (audio_path if isinstance(audio_path, str) else transcribe)
            enabled = roles.get(f'{transcribe}-enabled')
            if prompt.get(enabled, {}).get('class_type') == 'PrimitiveBoolean':
                prompt[enabled] = {**prompt[enabled], 'inputs': {**prompt[enabled]['inputs'], 'value': True}}
        else:
            analysis = _reference_audio(prompt, roles, transcribe, assets)
            melody_id = transcribe
            asset = next(asset for asset in assets if isinstance(asset, dict) and asset.get('id') == transcribe)
            audio_path = asset['file']
            label = asset.get('label') or PurePosixPath(audio_path).stem
        if prompt.get(target, {}).get('class_type') != 'PreviewAny':
            raise ValueError('The melody preview output is missing')
    except (ValueError, TypeError, AttributeError):
        return False
    prompt[target] = {**prompt[target], 'inputs': {**prompt[target]['inputs'], 'source': [analysis, 2]}}
    if request_id:
        source_node = prompt[analysis]
        file = PurePosixPath(audio_path) if isinstance(audio_path, str) else None
        score_name = (file.stem if file and file.parent.name.startswith('Project - ') else
                      re.sub(r'\.(wav|mp3|flac|ogg|oga|opus|m4a|aac|aiff?|web[ma])$', '', label, flags=re.I))
        prompt[analysis] = {**source_node, 'inputs': {**source_node['inputs'],
                             'archive_run': request_id, 'archive_label': score_name,
                             'archive_melody': melody_id, 'archive_project': properties.get('humcomposer_project_id') or workflow.get('id') or '',
                             'archive_project_name': properties.get('humcomposer_project_name') or 'Untitled'}}
    return True


def prepare_studio_prompt(data):
    """Change the queued dependencies without changing the saved graph."""
    prompt = data.get('prompt')
    extra = data.get('extra_data', {})
    extra_pnginfo = extra.get('extra_pnginfo', {}) if isinstance(extra, dict) else {}
    workflow = extra_pnginfo.get('workflow') if isinstance(extra_pnginfo, dict) else None
    if not isinstance(prompt, dict) or not isinstance(workflow, dict):
        return data
    if not any(isinstance(node, dict) and node.get('class_type') == 'YuE2StudioControls' for node in prompt.values()):
        return data

    roles = studio_roles(workflow)
    studio = prompt.get(roles.get('studio'), {})
    if studio.get('class_type') != 'YuE2StudioControls':
        return data
    settings = studio.get('inputs', {})
    source = settings.get('source')
    if source not in ('text', 'humming', 'abc', 'draft', 'prepared', *SCORE_HUMMING_SOURCES):
        return data
    combined = source in SCORE_HUMMING_SOURCES
    section_mode = settings.get('section_mode', 'automatic')

    updated = dict(prompt)
    request_id = settings.get('studio_request_id')
    properties = next((node['properties'] for node_id, node in walk_workflow(workflow)
                       if node_id == roles['studio']), {}) if request_id else {}
    project_id = properties.get('humcomposer_project_id')
    project_name = properties.get('humcomposer_project_name')
    title = properties.get('humcomposer_song_title')
    title = re.sub(r'[\x00-\x1f\x7f]', ' ', title).strip()[:200] if isinstance(title, str) else ''

    composition = settings.get('compose_score')
    if composition or settings.get('transcribe_clip'):
        target = roles.get('base-abc' if composition else 'theme-report')
        if data.get('partial_execution_targets') != [target]:
            return {**data, 'prompt': {}}
        if composition:
            ready = target and request_id and _prepare_composition(updated, roles, target, composition, title)
        else:
            ready = _prepare_transcription(updated, roles, target, settings, workflow, properties)
        if not ready:
            return {**data, 'prompt': {}}
        return _isolated_output(data, updated, target, request_id)

    def edit_inputs(role, node_type, changes, remove=()):
        node_id = roles.get(role)
        node = updated.get(node_id, {})
        if node.get('class_type') != node_type:
            return
        inputs = {key: value for key, value in node['inputs'].items() if key not in remove}
        updated[node_id] = {**node, 'inputs': {**inputs, **changes}}

    if source != 'humming' and not (combined and section_mode != 'automatic'):
        selected_clip = settings.get('merge_clip', 'theme') if combined else None
        for clip in HUMMING_CLIPS:
            if clip != selected_clip:
                edit_inputs(f'{clip}-enabled', 'PrimitiveBoolean', {'value': False})
    if not request_id and settings.get('use_prompt') is False:
        for role in ('style', 'lyrics'):
            edit_inputs(role, 'PrimitiveStringMultiline', {'value': ''})
    audio = roles.get('audio')
    targets = data.get('partial_execution_targets')
    cot = settings.get('cot')
    if request_id:
        if source == 'text' and audio and targets == [audio]:
            cot = 'off'
        elif cot == 'off':
            # Studio selects direct generation through Score = None.
            cot = 'full'
    studio_anchors = None
    harmony_targets = [roles.get('key-report'), roles.get('harmony-report')]
    harmony_only = (source == 'humming' and all(harmony_targets) and
                    targets in (harmony_targets, harmony_targets[::-1]))
    if source == 'humming' and request_id:
        harmony = updated.get(roles.get('harmony'), {}).get('inputs', {})
        preferred = '' if harmony_only else harmony.get('preferred_progression') or 'first'
        edit_inputs('harmony', 'YuE2ChordProgressionRecommend', {'preferred_progression': preferred, 'studio_choices': harmony_only})
    if section_mode == 'studio' and (combined or source == 'humming') and not harmony_only:
        try:
            studio_anchors, used_clips = _studio_section_plan(updated, roles, settings.get('section_plan', ''),
                                                             settings.get('section_assets', ''))
        except (ValueError, TypeError, AttributeError):
            return {**data, 'prompt': {}}
        for clip in HUMMING_CLIPS:
            if clip not in used_clips and not (source == 'humming' and clip == 'theme' and cot == 'full'):
                edit_inputs(f'{clip}-enabled', 'PrimitiveBoolean', {'value': False})
        if source == 'humming':
            composer_id = _preview_source(updated, roles, 'generated-score', 'YuE2HumSongComposer')
            if not composer_id:
                return {**data, 'prompt': {}}
            edit_inputs('score-generation', 'YuE2HumGenerateABC', {'anchors': studio_anchors}, remove=('main_theme',))
            composer = updated[composer_id]
            inputs = {key: value for key, value in composer['inputs'].items() if key != 'main_theme'}
            updated[composer_id] = {**composer, 'inputs': {**inputs, 'anchors': studio_anchors}}
    if combined:
        preparing = settings.get('prepare_mode') in ('keep', 'reference')
        if ((preparing and (not targets or audio in targets or roles.get('generated-score') not in targets))
                or not _route_score_preparation(updated, roles, settings, studio_anchors)):
            # An incomplete route must not fall through to ordinary score generation.
            return {**data, 'prompt': {}}
        edit_inputs('style-with-harmony', 'StringConcatenate', {'string_b': ''})
    elif source == 'prepared':
        abc = settings.get('prepared_abc', '')
        cot = settings.get('prepared_cot', 'full')
        if not isinstance(abc, str) or not abc.strip() or cot not in ('full', 'melody'):
            return {**data, 'prompt': {}}
        try:
            score = parse_abc(abc, polyphonic=True)
            require_valid(score, monophonic=True)
            require_cot_score(score, cot)
        except ValueError:
            return {**data, 'prompt': {}}
        # Pass the confirmed score independently of the editor, melody analyzers, and score generator.
        edit_inputs('music-generation', 'YuE2GenerateMusic', {'abc': with_song_title(abc, title), 'mode': cot})
        edit_inputs('style-with-harmony', 'StringConcatenate', {'string_b': ''})
    elif source in ('abc', 'draft'):
        score = {'follow_input': False}
        if source == 'abc':
            score['abc'] = with_song_title(settings.get('source_abc', ''), title)
        edit_inputs('editor', 'YuE2ABCScoreEditor', score, remove=('source_abc',))
        edit_inputs('style-with-harmony', 'StringConcatenate', {'string_b': ''})
    elif request_id and audio and targets == [audio]:
        # A text or humming render uses the generated score even with a draft open.
        edit_inputs('editor', 'YuE2ABCScoreEditor', {'abc': EMPTY_SCORE, 'follow_input': True})

    if cot == 'off' and source == 'text' and audio and targets in (None, [audio]):
        # The installed node derives cot="off" from an empty ABC input.
        edit_inputs('music-generation', 'YuE2GenerateMusic', {'abc': ''})
        edit_inputs('style-with-harmony', 'StringConcatenate', {'string_b': ''})
    elif source != 'prepared' and cot in ('full', 'melody', 'off') and targets != [roles.get('validate')]:
        for generator in ('YuE2GenerateABC', 'YuE2HumGenerateABC'):
            edit_inputs('score-generation', generator, {'mode': cot})
        edit_inputs('editor', 'YuE2ABCScoreEditor', {'cot': cot})
        if cot != 'off':
            edit_inputs('music-generation', 'YuE2GenerateMusic', {'mode': cot})
        if cot == 'melody':
            edit_inputs('style-with-harmony', 'StringConcatenate', {'string_b': ''})

    if request_id:
        if source in ('humming', 'text') and cot != 'off' and not harmony_only and (
                targets is None or audio in targets or roles.get('generated-score') in targets):
            composer = _preview_source(updated, roles, 'generated-score', 'YuE2HumSongComposer')
            if not composer:
                link = updated.get(roles.get('editor'), {}).get('inputs', {}).get('source_abc')
                if isinstance(link, list) and len(link) == 2 and updated.get(link[0], {}).get('class_type') == 'YuE2HumSongComposer':
                    composer = link[0]
            if composer:
                item = updated[composer]
                changes = {'archive_run': request_id}
                score_name = settings.get('prompt_score_name') if source == 'text' and targets and roles.get('generated-score') in targets else ''
                if score_name:
                    changes['score_filename'] = score_name
                if title or score_name:
                    changes['song_title'] = title or score_name
                updated[composer] = {**item, 'inputs': {**item['inputs'], **changes}}
        edit_inputs('studio', 'YuE2StudioControls', {}, remove=('studio_request_id',))
    if request_id and targets == [audio] and updated.get(audio, {}).get('class_type') == 'PreviewAudio':
        music = updated.get(roles.get('music-generation'), {})
        if music.get('class_type') == 'YuE2GenerateMusic':
            updated[audio] = {**updated[audio], 'class_type': 'YuE2StudioSaveSong',
                              'inputs': {**updated[audio]['inputs'],
                                         'abc': music['inputs'].get('abc', ''), 'run_id': request_id,
                                         **({'project_id': project_id,
                                             'project_name': project_name if isinstance(project_name, str) else ''}
                                            if isinstance(project_id, str) and project_id else {}),
                                         **({'song_title': title} if title else {}),
                                         **({'album_cover': properties['humcomposer_album_cover']}
                                            if properties.get('humcomposer_album_cover') else {})}}
    queued = {**data, 'prompt': updated}
    if request_id and not data.get('prompt_id'):
        queued['prompt_id'] = request_id
    if data.get('partial_execution_targets') is None and updated.get(audio, {}).get('class_type') == 'PreviewAudio':
        queued['partial_execution_targets'] = [audio]
    return queued
