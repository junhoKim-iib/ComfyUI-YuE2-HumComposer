"""Read a melody from a source score and check where its measures fit."""
from dataclasses import replace
from fractions import Fraction

from ..abc.model import ChordSymbol, Measure, Meter, Note, Score
from .variation import Tone


def meter_summary(bars: tuple[Measure, ...]) -> str:
    return ', '.join(dict.fromkeys(f'{bar.meter.numerator}/{bar.meter.denominator}' for bar in bars))


def melody_tones(score: Score, source_voice: str) -> tuple[tuple[Tone, ...], tuple[Measure, ...]]:
    if source_voice == 'auto':
        sounding = [v for v in score.voices if any(b.notes for b in v.measures)]
        if len(sounding) != 1:
            raise ValueError('Select source_voice explicitly for ABC with multiple or no sounding voices')
        voice = sounding[0]
    else:
        voice = score.voice(source_voice)
    bars = voice.measures
    if not bars or not any(b.notes for b in bars):
        raise ValueError('Anchor source has no notes')
    tones: list[Tone] = []
    for bar in bars:
        for event in bar.events:
            if isinstance(event, ChordSymbol):
                continue
            if isinstance(event, Note) and event.tie_from_previous:
                previous = tones[-1]
                tones[-1] = replace(previous, duration=previous.duration + event.duration)
            else:
                tones.append(Tone(event.onset, event.duration, event.midi if isinstance(event, Note) else None))
    return tuple(tones), bars


def measure_grid(bars: tuple[Measure, ...]) -> tuple[tuple[Fraction, Meter], ...]:
    return tuple((bar.duration, bar.meter) for bar in bars)


def matches_motif_window(score: Score, voice_id: str, bars: tuple[Measure, ...],
                        grid: tuple[tuple[Fraction, Meter], ...]) -> bool:
    """A motif must fit the meter without cutting ties or overwriting local context."""
    if measure_grid(bars) != grid:
        return False
    if bars[0].notes and bars[0].notes[0].tie_from_previous:
        return False
    if bars[-1].notes and bars[-1].notes[-1].tie_to_next:
        return False
    return not any(change.voice_id == voice_id and change.kind not in ('K', 'M')
                   and any(bar.span.start <= change.span.start < bar.span.end for bar in bars)
                   for change in score.changes)
