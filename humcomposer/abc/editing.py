"""Exact interval edits that preserve other source spans and contexts."""
from bisect import bisect_right
from dataclasses import dataclass
from fractions import Fraction
from math import ceil
import re

from ..theory.harmony import adapt_diatonic_chord
from ..theory.pitch import NAMES, NATURAL, pitch_class
from .model import Meter, Note, NoteStack, Rest, SourceSpan
from .parser import MAX_MEASURES, parse_abc, parse_key
from .serializer import TextEdit, serialize, rewrite_measures
from .validation import YUE2_VOICES, require_valid


@dataclass(frozen=True)
class Tone:
    start: Fraction
    end: Fraction
    midi: int | None


def _tones(voice) -> list[Tone]:
    tones = []
    active: dict[int, int] = {}
    for bar in voice.measures:
        for event in bar.events:
            if isinstance(event, Rest):
                tones.append(Tone(event.onset, event.onset + event.duration, None))
                active = {}
            elif isinstance(event, (Note, NoteStack)):
                pending = {}
                for note in event.notes if isinstance(event, NoteStack) else (event,):
                    if note.tie_from_previous:
                        index = active[note.midi]
                        tones[index] = Tone(tones[index].start, note.onset + note.duration, note.midi)
                    else:
                        index = len(tones)
                        tones.append(Tone(note.onset, note.onset + note.duration, note.midi))
                    if note.tie_to_next:
                        pending[note.midi] = index
                active = pending
    return sorted(tones, key=lambda tone: (tone.start, -1 if tone.midi is None else tone.midi))


def _cut(tones: list[Tone], start: Fraction, end: Fraction, only_pitch: int | None = None) -> list[Tone]:
    result = []
    for tone in tones:
        if tone.end <= start or tone.start >= end or (only_pitch is not None and tone.midi not in (None, only_pitch)):
            result.append(tone)
        else:
            if tone.start < start:
                result.append(Tone(tone.start, start, tone.midi))
            if tone.end > end:
                result.append(Tone(end, tone.end, tone.midi))
    return result


def _paint(tones: list[Tone], start: Fraction, end: Fraction, midi: int | None,
           additive: bool = False, erase_pitch: int | None = None) -> list[Tone]:
    result = _cut(tones, start, end, midi if additive and midi is not None else erase_pitch)
    if midi is not None:
        result.append(Tone(start, end, midi))
    return sorted(result, key=lambda tone: (tone.start, -1 if tone.midi is None else tone.midi))


def _parts(tones: list[Tone], start: Fraction, end: Fraction) -> list[tuple]:
    return [(max(start, t.start), min(end, t.end), t.midi,
             t.midi is not None and t.start < start, t.midi is not None and t.end > end)
            for t in tones if t.start < end and t.end > start]


def _unit_at(score, voice: str, onset: Fraction) -> Fraction:
    return next(c.value for c in reversed(score.changes)
                if c.kind == 'L' and c.voice_id in (None, voice) and c.onset <= onset)


def _pitch(midi: int | None, spelling: str | None = None) -> str:
    if midi is None:
        return 'z'
    name = spelling or NAMES[midi % 12]
    alteration = name.count('#') - name.count('b')
    octave = (midi - NATURAL[name[0]] - alteration) // 12 - 1
    prefix = '^' * alteration or '_' * -alteration or '='
    letter = name[0]
    return prefix + (letter.lower() + "'" * (octave - 5) if octave >= 5 else letter + ',' * (4 - octave))


def _token(midi: int | None, duration: Fraction, unit: Fraction, tie: bool) -> str:
    length = duration / unit
    suffix = '' if length == 1 else str(length)
    return _pitch(midi) + suffix + ('-' if midi is not None and tie else '')


def _render_interval(tones: list[Tone], start: Fraction, end: Fraction, score, voice: str) -> str:
    overlapping = [tone for tone in tones if tone.start < end and tone.end > start]
    boundaries = sorted({start, end} | {max(start, tone.start) for tone in overlapping} |
                        {min(end, tone.end) for tone in overlapping})
    tokens = []
    for left, right in zip(boundaries, boundaries[1:]):
        sounding = [tone for tone in overlapping if tone.midi is not None and tone.start <= left and tone.end >= right]
        sounding.sort(key=lambda tone: tone.midi or 0)
        unit = _unit_at(score, voice, left)
        if len(sounding) < 2:
            tone = sounding[0] if sounding else Tone(left, right, None)
            tokens.append(_token(tone.midi, right - left, unit, tone.end > right))
        else:
            length = (right - left) / unit
            pitches = ''.join(_pitch(tone.midi) + ('-' if tone.end > right else '') for tone in sounding)
            tokens.append('[' + pitches + ']' + ('' if length == 1 else str(length)))
    return ''.join(tokens)


def _target(score, voice_id: str, measure: int):
    voice = score.voice(voice_id)
    if isinstance(measure, bool) or not isinstance(measure, int) or not 0 <= measure < len(voice.measures):
        raise ValueError('Unknown measure')
    return voice, voice.measures[measure]


def paint_interval(abc: str, voice_id: str, measure: int, offset: Fraction,
                   duration: Fraction, midi: int | None, move_from: tuple | None = None,
                   *, additive: bool = False, erase_pitch: int | None = None) -> str:
    score = parse_abc(abc, polyphonic=True)
    require_valid(score)
    voice, bar = _target(score, voice_id, measure)
    if midi is not None and (isinstance(midi, bool) or not isinstance(midi, int) or not 0 <= midi <= 127):
        raise ValueError('Pitch must be MIDI 0..127 or null for a rest')
    if erase_pitch is not None and (isinstance(erase_pitch, bool) or not isinstance(erase_pitch, int) or not 0 <= erase_pitch <= 127):
        raise ValueError('Source pitch must be MIDI 0..127')
    if offset < 0 or duration <= 0 or offset + duration > bar.duration:
        raise ValueError('The note must fit inside the selected measure')
    if bar.rest_group_count > 1:
        expanded = rewrite_measures(score, {(voice_id, measure): 'Z|'})
        return paint_interval(expanded, voice_id, measure, offset, duration, midi, move_from,
                              additive=additive, erase_pitch=erase_pitch)
    before = _tones(voice)
    after = before
    if move_from is not None:
        old_offset, old_duration = move_from
        if old_offset < 0 or old_duration <= 0 or old_offset + old_duration > bar.duration:
            raise ValueError('Invalid source interval')
        after = _cut(after, bar.onset + old_offset, bar.onset + old_offset + old_duration, erase_pitch)
    after = _paint(after, bar.onset + offset, bar.onset + offset + duration, midi,
                   additive, erase_pitch if move_from is None else None)
    return _replace_voice_tones(score, voice_id, before, after, voice.measures[max(0, measure - 1):measure + 2])


def _tones_by_bar(tones, bars):
    pending = iter(sorted(tones, key=lambda tone: tone.start))
    following = next(pending, None)
    active = []
    for bar in bars:
        active = [tone for tone in active if tone.end > bar.onset]
        while following is not None and following.start < bar.onset + bar.duration:
            if following.end > bar.onset:
                active.append(following)
            following = next(pending, None)
        yield active


def _replace_voice_tones(score, voice_id, before, after, nearby):
    edits = []
    for current, original, replacement_tones in zip(nearby, _tones_by_bar(before, nearby), _tones_by_bar(after, nearby)):
        rhythmic = [e for e in current.events if isinstance(e, (Note, NoteStack, Rest))]
        if not any(_parts(original, e.onset, e.onset + e.duration) !=
                   _parts(replacement_tones, e.onset, e.onset + e.duration) for e in rhythmic):
            continue
        # Explicit pitches throughout the touched bar prevent accidental carry from
        # changing untouched notes. Contexts, chord symbols, comments and spacing stay.
        for event in rhythmic:
            replacement = _render_interval(replacement_tones, event.onset, event.onset + event.duration, score, voice_id)
            edits.append(TextEdit(event.span, replacement))
    result = serialize(score, edits)
    require_valid(parse_abc(result, polyphonic=True))
    return result


def edit_chord(abc: str, voice_id: str, measure: int, offset: Fraction, chord: str) -> str:
    if not isinstance(chord, str) or len(chord) > 128 or any(c in chord for c in '"\\\r\n'):
        raise ValueError('Chord text must be at most 128 characters without quotes, escapes or newlines')
    score = parse_abc(abc, polyphonic=True)
    require_valid(score)
    voice, bar = _target(score, voice_id, measure)
    if not 0 <= offset < bar.duration:
        raise ValueError('Chord position must be inside the measure')
    at = bar.onset + offset
    existing = next((c for c in bar.chords if c.onset == at), None)
    quoted = '"' + chord + '"' if chord else ''
    if existing:
        edits = [TextEdit(existing.span, quoted)]
    elif not chord:
        return abc
    elif bar.rest_group_count > 1:
        return edit_chord(rewrite_measures(score, {(voice_id, measure): 'Z|'}), voice_id, measure, offset, chord)
    else:
        event = next(e for e in bar.events if isinstance(e, (Note, NoteStack, Rest)) and e.onset <= at < e.onset + e.duration)
        if at == event.onset:
            if isinstance(event, Rest) and event.span.text(abc).startswith('Z'):
                rest = _token(None, event.duration, _unit_at(score, voice_id, at), False)
                edits = [TextEdit(event.span, quoted + rest)]
            else:
                edits = [TextEdit(type(event.span)(event.span.start, event.span.start), quoted)]
        else:
            edits = []
            tones = _tones(voice)
            body = (_render_interval(tones, event.onset, at, score, voice_id) + quoted +
                    _render_interval(tones, at, event.onset + event.duration, score, voice_id))
            for current in bar.events:
                if not isinstance(current, (Note, NoteStack, Rest)):
                    continue
                replacement = body if current is event else _render_interval(
                    tones, current.onset, current.onset + current.duration, score, voice_id)
                edits.append(TextEdit(current.span, replacement))
    result = serialize(score, edits)
    require_valid(parse_abc(result, polyphonic=True))
    return result


def insert_melody(score, voice_id, measure, melody, source_voice='auto'):
    """Place a melody in one voice without moving the other parts."""
    target = score.voice(voice_id)
    if type(measure) is not int or not 0 <= measure <= len(target.measures) or not target.measures:
        raise ValueError(f'Choose a bar from 1 to {len(target.measures) + 1}.')
    require_valid(melody, monophonic=True)
    sounding = [v for v in melody.voices if any(bar.notes for bar in v.measures)]
    if not sounding:
        raise ValueError('The selected melody has no notes.')
    if source_voice == 'auto':
        if len(sounding) != 1:
            raise ValueError('Choose a single melody voice when transcribing this recording.')
        part = sounding[0]
    else:
        part = melody.voice(source_voice)
        if part not in sounding:
            raise ValueError('The selected melody has no notes.')
    start = target.duration if measure == len(target.measures) else target.measures[measure].onset
    end = start + part.duration
    extra = max(0, ceil((end - target.duration) / target.measures[-1].meter.duration))
    if extra + max(len(v.measures) for v in score.voices) > MAX_MEASURES:
        raise ValueError('The melody exceeds the score bar limit.')
    edits = []
    if extra:
        for voice in score.voices:
            last = voice.measures[-1]
            prefix = '' if last.span.text(score.source).endswith(('|', ']')) else '|'
            edits.append(TextEdit(SourceSpan(last.span.end, last.span.end), prefix + 'Z|' * extra))
    for bar in target.measures:
        if bar.rest_group_count > 1 and not bar.rest_group_index:
            group_end = bar.onset + bar.duration * bar.rest_group_count
            if group_end > start and bar.onset < end:
                edits.append(TextEdit(bar.events[0].span, '|'.join(['Z'] * bar.rest_group_count)))
    if edits:
        score = parse_abc(serialize(score, edits), polyphonic=True)
        target = score.voice(voice_id)
    before = _tones(target)
    after = _cut(before, start, end)
    after.extend(Tone(start + t.start, start + t.end, t.midi) for t in _tones(part))
    # Include neighbours so ties crossing the overwritten interval can be cut.
    nearby = [bar for bar in target.measures if bar.onset <= end and bar.onset + bar.duration >= start]
    return _replace_voice_tones(score, voice_id, before, after, nearby)


def _transposed_spelling(letter, pitch, steps):
    letters = 'CDEFGAB'
    target = letters[(letters.index(letter) + steps) % 7]
    accidental = (pitch - NATURAL[target] + 6) % 12 - 6
    if abs(accidental) > 2:
        return NAMES[pitch % 12]
    return target + '#' * max(0, accidental) + 'b' * max(0, -accidental)


def _transpose_chord(symbol, semitones, steps):
    return re.sub(r'(^|/)([A-G][#b]{0,2})',
                  lambda m: m[1] + _transposed_spelling(m[2][0], pitch_class(m[2]) + semitones, steps), symbol)


def _shift_notes(score, bar, semitones, steps):
    edits = []
    for note in bar.notes:
        pitch = note.midi + semitones
        if not 0 <= pitch <= 127:
            raise ValueError('The requested pitch is outside MIDI 0-127.')
        name = _transposed_spelling(note.letter.upper(), pitch, steps)
        original = note.span.text(score.source)
        token = re.sub(r"^[=_^]*[A-Ga-g][,']*", lambda _: _pitch(pitch, name), original, count=1)
        edits.append(TextEdit(note.span, token))
    return edits


def _replace_key_field(score, change, new_key):
    field = re.sub(r'(K:\s*)[A-Ga-g][#b]?(?:[ \t]*(?:major|minor|maj|min|m))?',
                   lambda m: m[1] + new_key, change.span.text(score.source), count=1)
    return TextEdit(change.span, field)


def transpose_score(score, semitones, change_key):
    if type(semitones) is not int or not -24 <= semitones <= 24:
        raise ValueError('Choose a pitch shift between -24 and +24 semitones.')
    if not semitones:
        return score.source
    change_key = change_key and semitones % 12 != 0
    edits = []
    for voice in score.voices:
        for bar in voice.measures:
            tonic = bar.key.tonic
            target = NAMES[(bar.key.pitch_class + semitones) % 12] if semitones % 12 else tonic
            steps = 'CDEFGAB'.index(target[0]) - 'CDEFGAB'.index(tonic[0])
            edits.extend(_shift_notes(score, bar, semitones, steps))
            if change_key:
                for chord in bar.chords:
                    symbol = _transpose_chord(chord.text, semitones, steps)
                    edits.append(TextEdit(chord.span, '"' + symbol + '"'))
    if change_key:
        for change in score.changes:
            if change.kind == 'K':
                name = NAMES[(change.value.pitch_class + semitones) % 12]
                edits.append(_replace_key_field(score, change, name + ('m' if change.value.mode == 'minor' else '')))
    return serialize(score, edits)


def change_score_bpm(score, bpm, measure, offset):
    if not isinstance(bpm, str) or not re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', bpm) or Fraction(bpm) <= 0:
        raise ValueError('Enter a positive BPM.')
    bars = score.voices[0].measures
    if type(measure) is not int or not 0 <= measure < len(bars) or not 0 <= offset <= bars[measure].duration:
        raise ValueError('Choose a position in the score.')
    bar = bars[measure]
    position = bar.onset + offset
    changes = [c for c in score.changes if c.kind == 'Q']
    # Validated voices share an effective timeline, even when one repeats a marking.
    timeline = {c.onset: c.value for c in changes if c.voice_id in (None, score.voices[0].id)}
    start, stop, tempo = Fraction(), None, None
    for onset, marking in sorted(timeline.items()):
        if marking == tempo:
            continue
        if onset > position or onset == bar.onset + bar.duration:
            stop = onset
            break
        start, tempo = onset, marking
    if tempo is None:
        key = next(c for c in score.changes if c.kind == 'K' and c.voice_id is None)
        at = score.source.rfind('\n', 0, key.span.start) + 1
        newline = '\r\n' if '\r\n' in score.source else '\n'
        return serialize(score, [TextEdit(SourceSpan(at, at), f'Q:1/4={bpm}{newline}')])
    edits = []
    for change in changes:
        if change.value == tempo and start <= change.onset and (stop is None or change.onset < stop):
            field = re.sub(r'(Q:\s*(?:\d+/\d+\s*=\s*)?)\d+(?:\.\d+)?',
                           lambda m: m[1] + bpm, change.span.text(score.source), count=1)
            edits.append(TextEdit(change.span, field))
    return serialize(score, edits)


def change_score_key(score, target_key, operation, scope, measure):
    if operation not in ('transpose', 'signature') or scope not in ('score', 'section', 'remaining'):
        raise ValueError('Choose a key operation and range.')
    if not isinstance(target_key, str):
        raise ValueError('Choose a target key.')
    target = parse_key(target_key)
    bars = score.voices[0].measures
    if type(measure) is not int or not 0 <= measure < len(bars):
        raise ValueError('Choose a bar in the score.')
    first, stop = 0, len(bars)
    if scope == 'section':
        section = bars[measure].section_id
        indices = [bar.index for bar in bars if bar.section_id == section]
        first, stop = indices[0], indices[-1] + 1
    elif scope == 'remaining':
        first = measure
    source = bars[first].key
    if target == source:
        return score.source
    delta = (target.pitch_class - source.pitch_class + 6) % 12 - 6
    steps = 'CDEFGAB'.index(target.tonic[0]) - 'CDEFGAB'.index(source.tonic[0])
    shift = delta if operation == 'transpose' else 0
    # Separate grouped rest tokens at range boundaries before inserting inline K: fields.
    groups = {}
    for voice in score.voices:
        for index in (first, stop):
            if index < len(bars) and voice.measures[index].rest_group_index:
                bar = voice.measures[index]
                span = bar.events[0].span
                groups[span] = TextEdit(span, '|'.join(['Z'] * bar.rest_group_count))
    if groups:
        score = parse_abc(serialize(score, list(groups.values())), polyphonic=True)
    edits = []
    start = bars[first].onset
    end = bars[stop - 1].onset + bars[stop - 1].duration
    def mapped_key(key):
        if key == source:
            return target
        pitch = key.pitch_class + delta
        name = _transposed_spelling(key.tonic[0], pitch, steps)
        minor = (key.mode != source.mode) != (target.mode == 'minor')
        suffix = 'm' if minor else ''
        try:
            return parse_key(name + suffix)
        except ValueError:
            return parse_key(NAMES[pitch % 12] + suffix)

    for change in score.changes:
        if change.kind == 'K' and start <= change.onset < end:
            edits.append(_replace_key_field(score, change, mapped_key(change.value).text))
    change_mode = operation == 'transpose' and source.mode != target.mode
    for voice in score.voices:
        key_changes = [c for c in score.changes if c.kind == 'K' and c.voice_id in (None, voice.id)] if change_mode else []
        for index, key in ((first, target.text), (stop, bars[stop].key.text if stop < len(bars) else '')):
            if index >= len(bars):
                continue
            bar = voice.measures[index]
            if not any(c.kind == 'K' and c.voice_id in (None, voice.id) and c.onset == bar.onset for c in score.changes):
                at = bar.events[0].span.start
                edits.append(TextEdit(SourceSpan(at, at), '[K:' + key + ']'))
        for bar in voice.measures[first:stop]:
            edits.extend(_shift_notes(score, bar, shift, steps if operation == 'transpose' else 0))
            if operation != 'transpose':
                continue
            for chord in bar.chords:
                symbol = None
                if change_mode:
                    # An inline K: can change the harmony partway through the bar.
                    index = bisect_right(key_changes, chord.span.start, key=lambda c: c.span.start)
                    key = key_changes[index - 1].value if index else bar.key
                    symbol = adapt_diatonic_chord(chord.text, key, mapped_key(key))
                if symbol is None:
                    symbol = _transpose_chord(chord.text, delta, steps)
                edits.append(TextEdit(chord.span, '"' + symbol + '"'))
        # A tied note that changes pitch at a range boundary needs a new attack there.
        if shift:
            for index in (first, stop):
                if not 0 < index < len(bars):
                    continue
                prev = voice.measures[index - 1]
                if not prev.notes or not prev.notes[-1].tie_to_next:
                    continue
                note = prev.notes[-1]
                if index == first:
                    edits.append(TextEdit(note.span, note.span.text(score.source).removesuffix('-')))
                else:
                    edits = [TextEdit(e.span, e.replacement.removesuffix('-')) if e.span == note.span else e for e in edits]
                    # Spell all restored pitches explicitly to preserve accidental carry after the removed tie.
                    edits.extend(_shift_notes(score, voice.measures[index], 0, 0))
    return serialize(score, edits)


def append_measure(abc: str) -> str:
    score = parse_abc(abc, polyphonic=True)
    require_valid(score)
    edits = []
    for voice in score.voices:
        if not voice.measures:
            continue
        bar = voice.measures[-1]
        end = bar.span.end
        meter = next(c.value for c in reversed(score.changes)
                     if c.kind == 'M' and c.voice_id in (None, voice.id) and c.onset <= voice.duration)
        assert isinstance(meter, Meter)
        token = _token(None, meter.duration, _unit_at(score, voice.id, voice.duration), False) + '|'
        if not bar.span.text(abc).rstrip().endswith(('|', ']')):
            token = '|' + token
        edits.append(TextEdit(type(bar.span)(end, end), token))
    result = serialize(score, edits)
    require_valid(parse_abc(result, polyphonic=True))
    return result


def name_implicit_vocal(score) -> str:
    """Name a sole default ABC voice before adding the instrumental part."""
    key = next(header for header in score.headers if header.field == 'K')
    declarations = [header for header in score.headers if header.field == 'V' and header.value.split()[0] == '1']
    edits = [TextEdit(header.span, re.sub(r'(^\[?V:[ \t]*)1(?=[ \t\]%]|$)', r'\g<1>Vocal',
                                         header.span.text(score.source), count=1))
             for header in declarations]
    if not any(header.span.start < key.span.start for header in declarations):
        edits.append(TextEdit(SourceSpan(key.span.start, key.span.start), 'V:Vocal\n'))
    return serialize(score, edits)


def add_voice(abc: str, source_voice: str, name: str = '', clef: str = 'treble') -> tuple[str, str]:
    if not isinstance(name, str) or len(name) > 64 or any(char in name for char in '"\\%\r\n'):
        raise ValueError('Part name must be at most 64 characters without quotes, escapes, percent signs or newlines')
    if clef not in ('treble', 'bass'):
        raise ValueError('Choose treble or bass clef')
    score = parse_abc(abc, polyphonic=True)
    require_valid(score)
    reference = score.voice(source_voice)
    ids = {voice.id for voice in score.voices}
    if len(ids) >= 16:
        raise ValueError('At most 16 parts are supported')
    voice_id = next((candidate for candidate in YUE2_VOICES if candidate not in ids), None)
    if voice_id is None:
        number = 1
        while f'Part{number}' in ids:
            number += 1
        voice_id = f'Part{number}'
    label = name.strip() or voice_id
    changes = [change for change in score.changes if change.voice_id in (None, source_voice)]
    current_context = {change.kind: change.value for change in score.changes if change.voice_id is None}

    def context(kind, value):
        if kind == 'K':
            value = value.text
        elif kind == 'M':
            value = f'{value.numerator}/{value.denominator}'
        elif kind == 'Q':
            value = f'{value.beat}={value.bpm}'
        return f'[{kind}:{value}]'

    edits = []
    for section in score.sections:
        selected = section.range_for(source_voice)
        bars = []
        for bar in reference.measures[selected.start_measure:selected.end_measure]:
            body = []
            for kind in ('M', 'L', 'Q', 'K'):
                active = next((change for change in reversed(changes) if change.kind == kind and change.onset <= bar.onset), None)
                if active is not None and active.value != current_context.get(kind):
                    body.append(context(kind, active.value))
                    current_context[kind] = active.value
            inside = [change for change in changes if bar.onset < change.onset < bar.onset + bar.duration]
            boundaries = sorted({bar.onset, bar.onset + bar.duration} | {change.onset for change in inside})
            for left, right in zip(boundaries, boundaries[1:]):
                for change in inside:
                    if change.onset == left and change.value != current_context.get(change.kind):
                        body.append(context(change.kind, change.value))
                        current_context[change.kind] = change.value
                body.append(_token(None, right - left, _unit_at(score, source_voice, left), False))
            bars.append(''.join(body) + '|')
        preceding, previous_voice = max(((bar, voice.id) for voice in score.voices for bar in voice.measures
                                        if bar.span.end <= section.span.end), key=lambda item: item[0].span.end)
        ending = preceding.span.text(abc).rstrip()
        separator = '\n' if ending.endswith(('|', '|]')) else '|\n'
        text = separator + f'V:{voice_id} clef={clef} name="{label}"\n' + '\n'.join(bars) + '\n'
        if section.span.end < len(abc):
            text += f'V:{previous_voice}\n'
        edits.append(TextEdit(SourceSpan(section.span.end, section.span.end), text))
    result = serialize(score, edits)
    require_valid(parse_abc(result, polyphonic=True))
    return result, voice_id
