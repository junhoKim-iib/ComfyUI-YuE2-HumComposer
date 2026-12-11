"""Prepare editable ABC for the paired Vocal/Ins phrases used by YuE2."""
import re
from collections import defaultdict
from fractions import Fraction

from .editing import add_voice, name_implicit_vocal
from .model import ChordSymbol, Note
from .parser import parse_abc, section_comment
from .validation import YUE2_VOICES, require_valid


def _phrase(bars):
    # A whole silent phrase is one multi-measure rest in native YuE2 scores.
    if all(bar == 'Z|' for bar in bars):
        return 'Z' + (str(len(bars)) if len(bars) > 1 else '') + '|'
    return ''.join(bars)


def continuation_opening(abc, mode, locale, *, bar_limit=None, voices=YUE2_VOICES):
    score = parse_abc(abc)
    require_valid(score, monophonic=True, locale=locale)
    declarations = {}
    for header in score.headers:
        if header.field == 'V':
            parts = header.value.split(maxsplit=1)
            if len(parts) == 2 and parts[1] != 'clef=treble':
                declarations.setdefault('Vocal' if parts[0] == '1' else parts[0], parts[1])
    if len(score.voices) == 1:
        voice = score.voices[0].id
        if voice == '1':
            abc = name_implicit_vocal(score)
            voice = 'Vocal'
        abc, _ = add_voice(abc, voice)
        score = parse_abc(abc)

    # The model emits durations in sixteenths. Re-encode sounding durations
    # exactly, including fractional lengths, instead of changing just L:.
    header_end = next(c.span.end for c in score.changes if c.kind == 'K')
    headers = {h.field: h.value for h in score.headers if h.span.start < header_end}
    lines = ['X:' + headers.get('X', '1'), 'T:' + headers.get('T', ''),
             'M:' + headers['M'], 'L:1/16', 'Q:' + headers.get('Q', '1/4=120')]
    lines.extend(h.span.text(abc) for h in score.headers if h.field not in ('X', 'T', 'M', 'L', 'Q', 'V', 'K'))
    for voice, short_name in zip(YUE2_VOICES, ('Vocal', 'Inst.')):
        if voice not in voices:
            continue
        attributes = declarations.get(voice, f'clef=treble name="{voice} Melody" snm="{short_name}"')
        lines.append(f'V: {voice} {attributes}')
    lines.append('K:' + headers['K'])

    changes = defaultdict(list)
    for change in score.changes:
        if change.voice_id and change.kind != 'L':
            field = change.span.text(abc).strip('[]').split('%', 1)[0].strip()
            changes[change.voice_id, change.onset].append('[' + field + ']')

    def bar_text(voice, bar):
        tokens = []
        for event in bar.events:
            tokens.extend(changes.pop((voice, event.onset), ()))
            if isinstance(event, ChordSymbol):
                if mode == 'full':
                    tokens.append(event.span.text(abc))
                continue
            if len(bar.events) == 1 and not isinstance(event, Note) and not tokens:
                tokens.append('Z')
                continue
            name = re.match(r"[=_^]*[a-gA-G][,']*", event.span.text(abc))[0] if isinstance(event, Note) else 'z'
            length = event.duration * 16
            tokens.append(name + (str(length) if length != 1 else '') +
                          ('-' if isinstance(event, Note) and event.tie_to_next else ''))
        return ''.join(tokens) + '|'

    for section in score.sections:
        end = section.end_measure if bar_limit is None else min(section.end_measure, bar_limit)
        if section.start_measure >= end:
            break
        if section.name != 'unsectioned':
            lines.append(section_comment(section.name))
        for start in range(section.start_measure, end, 4):
            stop = min(start + 4, end)
            for voice in voices:
                bars = score.voice(voice).measures[start:stop]
                lines.extend(['V: ' + voice, _phrase([bar_text(voice, bar) for bar in bars])])
    for voice in voices:
        trailing = changes.pop((voice, score.voice(voice).duration), ())
        if trailing and bar_limit is None:
            lines.extend(['V: ' + voice, *(field[1:-1] for field in trailing)])
    return '\n'.join(lines) + '\n'


def score_duration(score):
    voice = score.voices[0]
    seconds = Fraction()
    start = Fraction()
    beat_seconds = Fraction(2)  # Whole-note seconds at the default quarter = 120.
    for change in score.changes:
        if change.kind == 'Q' and change.voice_id in (None, voice.id):
            seconds += (change.onset - start) * beat_seconds
            beat_seconds = 60 / (change.value.bpm * change.value.beat)
            start = change.onset
    return seconds + (voice.duration - start) * beat_seconds


def score_seconds(score):
    return float(score_duration(score))
