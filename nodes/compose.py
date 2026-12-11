from ..humcomposer.score_archive import archive_score_location
from ..humcomposer.abc.serializer import with_song_title
from ..humcomposer.abc.editing import name_implicit_vocal
from ..humcomposer.abc.parser import parse_abc
from ..humcomposer.abc.validation import require_cot_score, require_valid
from ..humcomposer.composition.anchors import MelodyAnchor
from ..humcomposer.i18n import report_inputs, report_locale, translate
from ..humcomposer.composition.merge import FitMismatchError, compose_song
from ..humcomposer.composition.motif import matches_motif_window, measure_grid, melody_tones, meter_summary
from ..humcomposer.composition.theme import plan_main_theme
from ..humcomposer.theory.key_detection import MelodyAnalysis
from .analyze import CATEGORY


def _overlay_range(base, voice, melody, source_voice, locale):
    source = parse_abc(melody, polyphonic=True)
    require_valid(source, monophonic=True, locale=locale)
    _, motif = melody_tones(source, source_voice)
    grid = measure_grid(motif)
    first_occupied = None
    for section in base.sections:
        for span in section.voice_ranges:
            if span.voice_id != voice.id:
                continue
            for start in range(span.start_measure, span.end_measure - len(grid) + 1):
                end = start + len(grid)
                bars = voice.measures[start:end]
                if not matches_motif_window(base, voice.id, bars, grid):
                    continue
                if not any(bar.notes for bar in bars):
                    return start, end, False
                if first_occupied is None:
                    first_occupied = (start, end, True)
    if first_occupied is not None:
        return first_occupied
    meters = meter_summary(motif)
    raise ValueError(translate('compose.overlayNoMatch', locale, voice=voice.id, bars=len(grid), meters=meters))


class HumSongComposer:
    CATEGORY = CATEGORY
    FUNCTION = 'compose'
    RETURN_TYPES = ('STRING','STRING','STRING')
    RETURN_NAMES = ('final_abc','composition_report','validation_report')

    @classmethod
    def INPUT_TYPES(cls) -> dict:
        return report_inputs({'required': {
            'base_abc': ('STRING',{'multiline':True}),
            'global_key': ('STRING',{'default':'','tooltip':'Empty uses each target local key; e.g. C or A minor. Does not rewrite base key.'}),
            'transpose_policy': (['suggest','none','automatic_nearest'],),
            'strictness': (['strict','warnings_as_errors'],),
        },'hidden': {'archive_run': ('STRING',), 'song_title': ('STRING',), 'score_filename': ('STRING',)}, 'optional': {'anchors': ('YUE2_ANCHORS',),
                      'main_theme': ('YUE2_HUM_ANALYSIS', {'tooltip': 'Main melody of the song; does not require a chorus or any particular section name.'}),
                      'manual_melody': ('STRING', {'forceInput': True}),
                      'manual_voice': (['Vocal', 'Ins'], {'default': 'Vocal'}),
                      'manual_start': ('INT', {'default': 1, 'min': 1, 'max': 10000}),
                      'manual_end': ('INT', {'default': 1, 'min': 1, 'max': 10000}),
                      'manual_cot': (['full', 'melody'], {'default': 'full'}),
                      'automatic_overlay': ('BOOLEAN', {'default': False}),
                      'manual_source_voice': ('STRING', {'forceInput': True}),
                      'existing_score_cot': ('STRING', {'forceInput': True})}})

    def compose(self, base_abc: str, anchors: tuple = (), global_key: str = '',
                transpose_policy: str = 'suggest', strictness: str = 'strict', main_theme=None, extra_pnginfo=None,
                unique_id=None, report_language=None, manual_melody=None, manual_voice='Vocal',
                manual_start=1, manual_end=1, manual_cot='full', automatic_overlay=False,
                existing_score_cot=None, manual_source_voice='auto', archive_run='', song_title='', score_filename=''):
        locale = report_locale(extra_pnginfo, unique_id, report_language)
        if manual_melody is not None:
            if not manual_melody.strip():
                raise ValueError(translate('compose.manualNoMelody', locale))
            base = parse_abc(base_abc, polyphonic=True)
            require_valid(base, monophonic=True, locale=locale)
            if manual_voice == 'Vocal' and {voice.id for voice in base.voices} == {'1'}:
                base_abc = name_implicit_vocal(base)
                base = parse_abc(base_abc)
            start = manual_start - 1
            end = manual_end
            voice = next((voice for voice in base.voices if voice.id == manual_voice), None)
            placement = ''
            if automatic_overlay:
                if voice is None:
                    raise ValueError(translate('compose.overlayMissingVoice', locale, voice=manual_voice))
                require_cot_score(base, manual_cot)
                start, end, replaces = _overlay_range(base, voice, manual_melody, manual_source_voice, locale)
                key = 'compose.overlayReplace' if replaces else 'compose.overlayFill'
                placement = translate(key, locale, voice=manual_voice, start=start+1, end=end) + '\n\n'
            if voice is None or not 0 <= start < end <= len(voice.measures):
                raise ValueError(translate('compose.manualRange', locale, voice=manual_voice, start=manual_start, end=manual_end))
            for section in base.sections:
                if any(span.voice_id == manual_voice and span.start_measure <= start < end <= span.end_measure
                       for span in section.voice_ranges):
                    anchor = MelodyAnchor(
                        section.name, str(section.occurrence), manual_melody, target_voice=manual_voice,
                        fit_policy='strict', transpose_policy='none', harmony_policy='keep_base',
                        start_measure=start, end_measure=end, source_voice=manual_source_voice,
                    )
                    try:
                        result = compose_song(base_abc, (anchor,), locale=locale, native=False)
                    except FitMismatchError as error:
                        _, sung = melody_tones(parse_abc(manual_melody), manual_source_voice)
                        meters = meter_summary(sung)
                        raise ValueError(translate('compose.manualFit', locale, start=start+1, end=end,
                                                   bars=len(sung), meters=meters)) from error
                    final = parse_abc(result.abc, polyphonic=True)
                    require_valid(final, monophonic=True, locale=locale)
                    require_cot_score(final, manual_cot)
                    return with_song_title(result.abc, song_title), placement + result.composition_report, result.validation_report
            raise ValueError(translate('compose.manualSection', locale, start=manual_start, end=manual_end))

        if existing_score_cot is not None:
            base = parse_abc(base_abc, polyphonic=True)
            require_valid(base, monophonic=True, locale=locale)
            if {voice.id for voice in base.voices} == {'1'}:
                base_abc = name_implicit_vocal(base)
        theme_report = ''
        if main_theme is not None:
            if not isinstance(main_theme, MelodyAnalysis):
                raise TypeError('main_theme must be a melody analysis from Hum Melody Analyze')
            plan = plan_main_theme(base_abc,main_theme.score.source,main_theme.voice_id,reserved=anchors,locale=locale)
            anchors = anchors + plan.anchors
            theme_report = plan.report + '\n\n'
        result = compose_song(base_abc,anchors,global_key,transpose_policy,strictness,locale,
                              native=existing_score_cot is None)
        if existing_score_cot is not None:
            output = parse_abc(result.abc, polyphonic=True)
            require_valid(output, monophonic=True, locale=locale)
            require_cot_score(output, existing_score_cot)
        abc = with_song_title(result.abc, song_title)
        outputs = (abc, theme_report + result.composition_report, result.validation_report)
        if archive_run:
            location = archive_score_location(abc, 'scores', archive_run, filename=score_filename)
            if score_filename:
                return {'ui': {'saved_score_path': [location['path']],
                               'saved_file_paths': [location['absolute_path']]}, 'result': outputs}
        return outputs
