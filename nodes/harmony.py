import json

from ..humcomposer.i18n import report_inputs, report_locale
from ..humcomposer.theory.harmony import build_progressions, harmony_report
from ..humcomposer.theory.key_detection import rank_keys
from ..humcomposer.theory.pitch import SCALES
from .analyze import CATEGORY


class ChordProgressionRecommend:
    CATEGORY = CATEGORY
    FUNCTION = 'recommend'
    RETURN_TYPES = ('YUE2_CHORD_RECOMMENDATIONS','STRING')
    RETURN_NAMES = ('recommendations','report')

    @classmethod
    def INPUT_TYPES(cls) -> dict:
        return report_inputs({'required': {
            'analysis': ('YUE2_HUM_ANALYSIS',),
            'selected_key': ('STRING',{'default':'auto'}),
            'selected_mode': (['auto',*SCALES],),
            'bars': ('INT',{'default':4,'min':1,'max':256}),
            'complexity': (['triads','sevenths'],),
            'candidate_count': ('INT',{'default':3,'min':1,'max':20}),
            'candidate_index': ('INT',{'default':1,'min':1,'max':84}),
        },'hidden': {'studio_choices': ('BOOLEAN',)}, 'optional': {'candidates': ('YUE2_KEY_CANDIDATES',),
                        'preferred_progression': ('STRING', {'default': ''})}})

    def recommend(self, analysis, selected_key: str = 'auto', selected_mode: str = 'auto',
                  bars: int = 4, complexity: str = 'triads', candidate_count: int = 3,
                  candidate_index: int = 1, candidates=None, extra_pnginfo=None, unique_id=None, report_language=None,
                  preferred_progression: str = '', studio_choices: bool = False) -> tuple:
        locale = report_locale(extra_pnginfo, unique_id, report_language)
        if analysis is None:
            return (),''
        if selected_key.strip()=='auto' or selected_mode=='auto':
            choices = candidates if candidates is not None else rank_keys(analysis,True,84)
            if not 1<=candidate_index<=len(choices):
                raise ValueError('candidate_index is outside the available key candidates')
            choice = choices[candidate_index-1]
            if selected_key.strip()=='auto':
                selected_key = choice.tonic
            if selected_mode=='auto':
                selected_mode = choice.mode
        results = build_progressions(analysis,selected_key,selected_mode,bars,complexity,candidate_count,locale)
        if studio_choices:
            choices = candidates if candidates is not None else rank_keys(analysis)
            return results, json.dumps({
                'keys': [{'tonic': key.tonic, 'mode': key.mode} for key in choices],
                'chords': list(dict.fromkeys(' - '.join(c.name for c in item.chords) for item in results)),
                'tonic': selected_key, 'mode': selected_mode,
            })
        if preferred_progression == 'first':
            results = results[:1]
        elif preferred_progression:
            results = tuple(p for p in results if ' - '.join(c.name for c in p.chords) == preferred_progression)[:1]
            if not results:
                raise ValueError('The selected progression is no longer available. Analyze the main theme again.')
        return results,f'{selected_key} {selected_mode}\n'+harmony_report(results,locale)
