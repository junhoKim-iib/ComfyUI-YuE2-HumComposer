"""Arrange whole sections and copy monophonic parts on exact whole-note timelines."""
from bisect import bisect_right
from copy import deepcopy
from dataclasses import dataclass, field
from decimal import Decimal, localcontext
from fractions import Fraction

from .editing import _token
from .model import Tempo
from .parser import MAX_MEASURES, normalize_section_name, parse_abc, section_comment
from .validation import YUE2_VOICES, require_valid


EMPTY_MARKER = '% Empty section arrangement'


@dataclass(frozen=True)
class Fragment:
    start: Fraction
    end: Fraction
    midi: int
    # Fragments of a sustained note share identity. Only surviving neighbors tie.
    note: object
    source_start: Fraction


@dataclass
class Bar:
    duration: Fraction
    context: dict
    changes: list
    chords: list
    parts: dict = field(default_factory=dict)
    comments: list = field(default_factory=list)


@dataclass
class Block:
    name: str
    bars: list


def _comments(score):
    """Keep author annotations with their section when rewriting the bar grid."""
    starts = [s.span.start for s in score.sections]
    markers = set(starts)
    comments = {}
    offset = 0
    for line in score.source.splitlines(keepends=True):
        pos = line.find('%')
        if pos >= 0 and offset + pos not in markers and line.strip() != EMPTY_MARKER:
            section = bisect_right(starts, offset + pos) - 1
            # An inline "% verse" was never a section marker. Keep it a comment.
            comment = line[pos:].rstrip() if not line[:pos].strip() else '% Note: ' + line[pos + 1:].strip()
            comments.setdefault(section, []).append(comment)
        offset += len(line)
    return comments


def _blocks(score):
    require_valid(score, monophonic=True)
    first = score.voices[0]
    context = {'Q': Tempo(Fraction(1, 4), Fraction(120))}
    changes = {}
    for c in score.changes:
        if c.kind == 'L':
            continue
        if c.voice_id is None:
            context[c.kind] = c.value
        elif c.voice_id == first.id:
            changes.setdefault(c.onset, {})[c.kind] = c.value
    times = sorted(changes)
    bars = []
    previous = {}
    for idx, measure in enumerate(first.measures):
        start = measure.onset
        context.update(changes.get(start, {}))
        inner = []
        for time in times[bisect_right(times, start):bisect_right(times, start + measure.duration)]:
            if time < start + measure.duration:
                inner.append((time - start, changes[time]))
        bar = Bar(measure.duration, dict(context), inner, [])
        for _, values in inner:
            context.update(values)
        for voice in score.voices:
            part = 'Vocal' if voice.id == '1' else voice.id
            original = voice.measures[idx]
            fragments = []
            for note in original.notes:
                identity = previous[part] if note.tie_from_previous else object()
                fragments.append(Fragment(note.onset - start, note.onset - start + note.duration, note.midi, identity, note.onset))
                previous[part] = identity
            bar.parts[part] = fragments
            bar.chords.extend((chord.onset - start, chord.text) for chord in original.chords)
        bars.append(bar)
    comments = _comments(score)
    for index, section in enumerate(score.sections):
        bars[section.start_measure].comments.extend(comments.get(index, ()))
    return [Block(s.name, bars[s.start_measure:s.end_measure]) for s in score.sections]


def _context_text(kind, value):
    if kind == 'M':
        return f'{value.numerator}/{value.denominator}'
    if kind == 'K':
        return value.text
    # ABC accepts decimal tempo. Retain the input precision through a move.
    with localcontext() as decimal:
        decimal.prec = len(str(value.bpm.numerator)) + value.bpm.denominator.bit_length()
        bpm = format(Decimal(value.bpm.numerator) / value.bpm.denominator, 'f')
    return f'{value.beat.numerator}/{value.beat.denominator}={bpm}'


def _header(score, parts):
    # Keep the destination's title, unit and metadata, also when deleting its last bar.
    key = next(c for c in score.changes if c.kind == 'K' and c.voice_id is None)
    context = {c.kind: c.value for c in score.changes if c.voice_id is None}
    context.setdefault('Q', Tempo(Fraction(1, 4), Fraction(120)))
    lines = [h.span.text(score.source).split('%', 1)[0].rstrip() for h in score.headers if h.field != 'V'
             and (h.span.start < key.span.start or h.field not in ('K', 'M', 'L', 'Q'))]
    lines[0:0] = _comments(score).get(-1, ())
    for part in parts:
        declaration = next((h.value.split(maxsplit=1)[1] for h in score.headers
                            if h.field == 'V' and len(h.value.split(maxsplit=1)) == 2
                            and h.value.split()[0] == part), None)
        lines.append('V: ' + part + (' ' + declaration if declaration else ''))
    lines.append('K:' + key.value.text)
    return lines, context


def _render_bar(bar, part, next_bar, ctx, unit):
    points = {0: [], bar.duration: []}
    def add(time, token):
        points.setdefault(time, []).append(token)
    for at, fields in [(0, bar.context), *bar.changes]:
        for kind, value in fields.items():
            if ctx.get(kind) != value:
                add(at, f'[{kind}:{_context_text(kind, value)}]')
                ctx[kind] = value
    if part == 'Vocal':
        for at, name in bar.chords:
            add(at, '"' + name + '"')
    notes = iter(bar.parts.get(part, ()))
    note = next(notes, None)
    for fragment in bar.parts.get(part, ()):
        points.setdefault(fragment.start, [])
        points.setdefault(fragment.end, [])
    tied_starts = {n.start: n for n in bar.parts.get(part, ())}
    following = next_bar.parts.get(part, ()) if next_bar else ()
    positions = sorted(points)
    tokens = []
    for start, end in zip(positions, positions[1:]):
        while note and note.end <= start:
            note = next(notes, None)
        tokens.extend(points[start])
        sounding = note if note and note.start <= start else None
        neighbor = following[0] if end == bar.duration and following and following[0].start == 0 else tied_starts.get(end)
        tie = sounding and (sounding.end > end or
              (neighbor and neighbor.note is sounding.note and
               sounding.source_start + sounding.end - sounding.start == neighbor.source_start))
        tokens.append(_token(sounding.midi if sounding else None, end - start, unit, tie))
    tokens.extend(points[bar.duration])
    return ''.join(tokens) + '|'


def _render(score, blocks):
    bars = [bar for block in blocks for bar in block.bars]
    parts = [part for part in YUE2_VOICES if any(part in bar.parts for bar in bars)
             or any(v.id == part or (v.id == '1' and part == 'Vocal') for v in score.voices)]
    lines, context = _header(score, parts)
    if not bars:
        lines.append(EMPTY_MARKER)
    contexts = {part: dict(context) for part in parts}
    index = 0
    for block in blocks:
        lines.append(section_comment(block.name))
        lines.extend(comment for bar in block.bars for comment in bar.comments)
        for part in parts:
            lines.append('V: ' + part)
            for i, bar in enumerate(block.bars, index):
                following = bars[i + 1] if i + 1 < len(bars) else None
                lines.append(_render_bar(bar, part, following, contexts[part], context['L']))
        index += len(block.bars)
    return '\n'.join(lines) + '\n'


def _copy_part(source, part, target, dest, *, copy_chords=False):
    # Flatten the source using absolute durations, including any leading/trailing silence.
    offset = 0
    notes = []
    chords = []
    ids = {}
    for bar in source:
        if copy_chords:
            chords.extend((offset + at, symbol) for at, symbol in bar.chords)
        for n in bar.parts.get(part, ()):
            notes.append(Fragment(offset + n.start, offset + n.end, n.midi, ids.setdefault(n.note, object()), offset + n.start))
        offset += bar.duration
    last = target[-1]
    context = dict(last.context)
    for _, changes in last.changes:
        context.update(changes)
    duration = sum(b.duration for b in target)
    while duration < offset:
        if len(target) >= MAX_MEASURES:
            raise ValueError('The copied melody exceeds the score bar limit.')
        bar = Bar(context['M'].duration, context, [], [])
        target.append(bar)
        duration += bar.duration
    start = index = chord_index = 0
    for bar in target:
        end = start + bar.duration
        if chords:
            bar.chords = []
            while chord_index < len(chords) and chords[chord_index][0] < end:
                at, symbol = chords[chord_index]
                bar.chords.append((at - start, symbol))
                chord_index += 1
            if bar.chords:
                bar.parts.setdefault('Vocal', [])
        fragments = []
        while index < len(notes) and notes[index].start < end:
            n = notes[index]
            fragments.append(Fragment(max(start, n.start) - start, min(end, n.end) - start, n.midi, n.note, max(start, n.start)))
            if n.end > end:
                break
            index += 1
        bar.parts[dest] = fragments
        start = end


def edit_sections(abc, data):
    op = data.get('operation')
    score = parse_abc(abc, polyphonic=True) if abc.strip() else None
    empty = (score is None or (abc.rstrip().endswith(EMPTY_MARKER)
             and not any(v.measures for v in score.voices)))
    blocks = [] if empty else _blocks(score)
    if empty and score and not {'M','L','K'}.issubset(c.kind for c in score.changes if c.voice_id is None):
        raise ValueError('The empty score needs meter, unit and key headers.')

    def index(key, count):
        value = data.get(key)
        if type(value) is not int or not 0 <= value < count:
            raise ValueError('Unknown section position.')
        return value
    def name():
        value = data.get('name')
        if not isinstance(value, str) or len(value) > 80 or len(value.splitlines()) != 1 or not value.strip() or not value.isprintable():
            raise ValueError('Enter a section name of 1 to 80 characters on one line.')
        return normalize_section_name(value)
    def part(key):
        value = data.get(key)
        if value not in YUE2_VOICES:
            raise ValueError('Select Vocal or Ins.')
        return value
    pos = index('index', len(blocks) + (op in ('move', 'insert', 'insert_blank')))
    if op == 'move':
        old = index('from', len(blocks))
        if pos in (old, old + 1):
            return abc
        block = blocks.pop(old)
        blocks.insert(pos - (old < pos), block)
    elif op == 'insert_blank':
        count = data.get('bars')
        if type(count) is not int or not 1 <= count <= MAX_MEASURES - sum(len(b.bars) for b in blocks):
            raise ValueError('Enter a positive whole number of bars within the score bar limit.')
        label = name()
        if pos:
            last = blocks[pos - 1].bars[-1]
            context = dict(last.context)
            for _, changes in last.changes:
                context.update(changes)
        elif blocks:
            context = blocks[0].bars[0].context
        elif score:
            _, context = _header(score, [])
        else:
            raise ValueError('Open a score before inserting a blank section.')
        bars = [Bar(context['M'].duration, context, [], [], {p: [] for p in YUE2_VOICES}) for _ in range(count)]
        blocks.insert(pos, Block(label, bars))
    elif op == 'duplicate':
        block = blocks[pos]
        if sum(len(b.bars) for b in blocks) + len(block.bars) > MAX_MEASURES:
            raise ValueError('Duplicating the section would exceed the score bar limit.')
        # Give the copy its own note identities, retaining ties within the copy.
        blocks.insert(pos + 1, deepcopy(block))
    elif op == 'delete':
        blocks.pop(pos)
    elif op == 'rename':
        label = name()
        if blocks[pos].name == label:
            return abc
        blocks[pos].name = label
    elif op == 'clear':
        dest = part('voice')
        for bar in blocks[pos].bars:
            if dest in bar.parts:
                bar.parts[dest] = []
    elif op in ('insert', 'replace', 'copy'):
        if 'melody' in data:
            if not isinstance(data['melody'], str):
                raise ValueError('Select a library melody.')
            melody = parse_abc(data['melody'], polyphonic=True)
            source = [b for block in _blocks(melody) for b in block.bars]
            score = score or melody
        elif op == 'copy':
            source = blocks[index('from', len(blocks))].bars
        else:
            raise ValueError('Select a library melody.')
        if op == 'copy':
            source_voice, dest = part('sourceVoice'), part('voice')
            if not any(source_voice in b.parts for b in source):
                raise ValueError('The source melody has no such part.')
            if source is blocks[pos].bars and source_voice == dest:
                return abc
            target = blocks[pos].bars
            mode = data.get('chordMode', 'keep' if any(b.chords for b in target) else 'melody')
            if mode not in ('keep', 'melody'):
                raise ValueError('Unknown chord progression choice.')
            _copy_part(source, source_voice, target, dest, copy_chords='melody' in data and mode == 'melody')
        elif op == 'replace':
            blocks[pos].bars = source
        else:
            blocks.insert(pos, Block(name(), source))
    else:
        raise ValueError('Unknown section operation.')
    return _render(score, blocks)
