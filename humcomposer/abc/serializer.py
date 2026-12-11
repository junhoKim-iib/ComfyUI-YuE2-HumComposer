"""Source-preserving edits. Musical changes must use explicit, checked spans."""
import re
from dataclasses import dataclass
from collections.abc import Mapping, Sequence

from .model import Score, SourceSpan, score_fingerprint


def with_song_title(abc: str, title: str) -> str:
    """Set the primary tune title without reserializing the music."""
    if not title or not abc.strip():
        return abc
    key = re.search(r'^K:', abc, re.M)
    header = abc[:key.start()] if key else abc
    current = re.search(r'^T:[^\r\n]*', header, re.M)
    field = 'T:' + title
    if current:
        return abc[:current.start()] + field + abc[current.end():]
    newline = '\r\n' if '\r\n' in abc else '\n'
    index = re.search(r'^X:[^\r\n]*(?:\r?\n|$)', header, re.M)
    preamble = re.match(r'\A\ufeff?(?:(?:%[^\r\n]*|[ \t]*)\r?\n)*', abc)
    assert preamble is not None  # The optional preamble also matches an empty prefix.
    at = index.end() if index else preamble.end()
    separator = newline if index and not abc[:at].endswith('\n') else ''
    return abc[:at] + separator + field + newline + abc[at:]


@dataclass(frozen=True)
class TextEdit:
    span: SourceSpan
    replacement: str


def serialize(score: Score, edits: Sequence[TextEdit] = ()) -> str:
    if score.source_model_digest != score_fingerprint(score):
        raise ValueError("Source-backed model changed; use explicit text edits and reparse")
    ordered = sorted(edits, key=lambda edit: (edit.span.start, edit.span.end))
    previous_end = -1
    for edit in ordered:
        if not 0 <= edit.span.start <= edit.span.end <= len(score.source):
            raise ValueError("Edit span is outside source")
        if edit.span.start < previous_end:
            raise ValueError("Overlapping edits are not allowed")
        previous_end = edit.span.end
    pieces: list[str] = []
    cursor = 0
    for edit in ordered:
        pieces.extend((score.source[cursor:edit.span.start], edit.replacement))
        cursor = edit.span.end
    pieces.append(score.source[cursor:])
    return ''.join(pieces)


def rewrite_measures(score: Score, replacements: Mapping[tuple[str, int], str]) -> str:
    groups: dict[SourceSpan, list[tuple[str, int]]] = {}
    for voice_id, index in replacements:
        voice = score.voice(voice_id)
        if not 0 <= index < len(voice.measures):
            raise ValueError(f"Unknown measure {voice_id}:{index}")
        bar = voice.measures[index]
        groups.setdefault(bar.span, []).append((voice_id, index))
    edits = []
    for span, selected in groups.items():
        voice_id, index = selected[0]
        bar = score.voice(voice_id).measures[index]
        if bar.rest_group_count > 1:
            first = index - bar.rest_group_index
            body = "".join(replacements.get((voice_id, i), "Z|")
                           for i in range(first, first + bar.rest_group_count))
        else:
            body = replacements[(voice_id, index)]
        if not body.rstrip().endswith("|"):
            raise ValueError("Replacement measures must end in a bar line")
        edits.append(TextEdit(span, body))
    return serialize(score, edits)
