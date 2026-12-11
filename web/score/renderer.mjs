import { msg, t, setDisabled, setContent, setTranslatedAttribute, translateTree, onLocaleChange, scoreMessages } from '../i18n.mjs?v=20261211-studio';
import { bindInstrumentMenu } from './instruments.mjs?v=20261211-studio';
import { createScorePlayback, scoreEnd } from './playback.mjs?v=20261211-studio';
import { applyScoreStyles } from './styles.mjs?v=20261211-studio';
// Hand-drawn SVG notation for the existing HumComposer parser's dialect.
const NS = "http://www.w3.org/2000/svg";
const LEFT = 112;
const PAGE_BARS = 16;
const value = (ratio) => ratio[0] / ratio[1];
const equal = (a, b) => a[0] === b[0] && a[1] === b[1];

export function sectionLabel(id) {
    const name = id.replace(/#\d+$/, '');
    return name === 'unsectioned' ? t('viewer.unassigned') : name.charAt(0).toUpperCase() + name.slice(1);
}

function svg(parent, tag, attrs = {}, text) {
    const element = document.createElementNS(NS, tag);
    for (const [key, val] of Object.entries(attrs)) {
        if (val && typeof val === 'object' && val.key) setTranslatedAttribute(element, key, val);
        else element.setAttribute(key, val);
    }
    if (text !== undefined) setContent(element, text);
    parent?.append(element);
    return element;
}

function line(parent, x1, y1, x2, y2, width = 1, ink = "#18212b") {
    return svg(parent, "line", { x1, y1, x2, y2, stroke: ink, "stroke-width": width });
}

function text(parent, x, y, content, size = 13, attrs = {}) {
    return svg(parent, "text", { x, y, "font-size": size, fill: "#18212b",
        "font-family": "Segoe UI, Arial, sans-serif", ...attrs }, content);
}

function accidental(parent, x, y, amount) {
    const group = svg(parent, "g", { transform: `translate(${x},${y})`, "data-accidental": amount });
    if (amount === 0) {
        line(group, -3, -9, -3, 5, 1.5);
        line(group, 3, -5, 3, 9, 1.5);
        line(group, -3, -3, 3, -5, 2.4);
        line(group, -3, 5, 3, 3, 2.4);
    } else {
        for (let index = 0; index < Math.abs(amount); index++) {
            const symbol = svg(group, "g", { transform: `translate(${-index * 8},0)` });
            if (amount > 0) {
                line(symbol, -2, -9, -2, 9, 1.3);
                line(symbol, 3, -10, 3, 8, 1.3);
                line(symbol, -5, -2, 6, -4, 2.4);
                line(symbol, -5, 4, 6, 2, 2.4);
            } else {
                svg(symbol, "path", { d: "M-2 -13 V7 C10 1 7 -7 -2 0", fill: "none",
                    stroke: "#18212b", "stroke-width": 1.7 });
            }
        }
    }
}

export function noteY(step, clef, top = 0) {
    return top + 40 - (step - (clef === "bass" ? -10 : 2)) * 5;
}

function clef(parent, x, top, kind) {
    const group = svg(parent, "g", { transform: `translate(${x},${top})`, "data-clef": kind });
    if (kind === "bass") {
        svg(group, "path", { d: "M5 17 C0 12 4 5 11 6 C26 6 26 23 13 34 L1 41 C12 32 23 16 15 11 C9 7 6 12 8 15 Z", fill: "#18212b" });
        svg(group, "circle", { cx: 29, cy: 5, r: 2.2, fill: "#18212b" });
        svg(group, "circle", { cx: 29, cy: 15, r: 2.2, fill: "#18212b" });
    } else {
        svg(group, "path", { d: "M17 53 C5 53 8 43 15 45 C24 46 24 57 17 59 C10 61 10 55 12 46 L22 -9 C25 -22 14 -17 15 -7 C16 4 28 9 25 23 C22 36 5 37 3 25 C1 15 16 8 23 15 C31 24 18 36 12 26 C9 19 16 16 20 20", fill: "none", stroke: "#18212b", "stroke-width": 2.7,
            "stroke-linecap": "round", "stroke-linejoin": "round" });
    }
}

function keyWidth(current, previous = 0) {
    return (Math.abs(current) + (current !== previous ? Math.abs(previous) : 0)) * 10;
}

function keySignature(parent, x, top, current, previous, kind) {
    const sharp = [10, 7, 11, 8, 5, 9, 6];
    const flat = [6, 9, 5, 8, 4, 7, 3];
    const shift = kind === "bass" ? -14 : 0;
    if (previous && previous !== current) {
        for (const step of (previous > 0 ? sharp : flat).slice(0, Math.abs(previous))) {
            accidental(parent, x, noteY(step + shift, kind, top), 0);
            x += 10;
        }
    }
    for (const step of (current >= 0 ? sharp : flat).slice(0, Math.abs(current))) {
        accidental(parent, x, noteY(step + shift, kind, top), Math.sign(current));
        x += 10;
    }
    return x;
}

function meter(parent, x, top, signature) {
    text(parent, x, top + 18, signature[0], 20, { "text-anchor": "middle", "font-weight": 600 });
    text(parent, x, top + 37, signature[1], 20, { "text-anchor": "middle", "font-weight": 600 });
}

function flags(denominator) {
    return denominator >= 8 ? Math.log2(denominator) - 2 : 0;
}

export function drawRest(parent, x, top, event, ink = "#18212b") {
    const y = top + 20;
    if (!event.denominator) {
        svg(parent, "rect", { x: x - 5, y: y - 5, width: 10, height: 10, fill: "none", stroke: ink });
    } else if (event.fullRest || event.denominator <= 2) {
        svg(parent, "rect", { x: x - 6, y: top + (event.fullRest || event.denominator === 1 ? 10 : 15),
            width: 12, height: 5, fill: ink });
    } else if (event.denominator === 4) {
        svg(parent, "path", { d: `M${x - 3} ${y - 14} l7 10 -7 7 5 7 q-9 -4 -4 5 q-11 -6 -2 -12 l-5 -6 7 -6 Z`, fill: ink });
    } else {
        const count = flags(event.denominator);
        line(parent, x + 5, y - 10, x - 1, y + 12 + (count - 1) * 5, 1.8, ink);
        for (let i = 0; i < count; i++) {
            svg(parent, "circle", { cx: x - 3, cy: y - 9 + i * 5, r: 3, fill: ink });
            svg(parent, "path", { d: `M${x - 3} ${y - 7 + i * 5} Q${x + 2} ${y - 4 + i * 5} ${x + 5 - i} ${y - 10 + i * 5}`,
                fill: "none", stroke: ink, "stroke-width": 1.5 });
        }
    }
}

function head(parent, x, y, event, top, measure) {
    const group = svg(parent, "g", { "data-kind": "note", "data-midi": event.midi,
        "data-step": event.step, "data-duration": (event.sourceDuration ?? event.duration).join("/"), "data-onset-x": x,
        "data-measure": measure, "data-offset": (event.sourceOffset ?? event.offset).join("/"),
        "data-playback-offset": event.offset.join("/") });
    svg(group, "title", {}, `MIDI ${event.midi} · ${event.duration.join("/")}`);
    for (let ledger = top - 10; ledger >= y - 1; ledger -= 10) line(group, x - 10, ledger, x + 10, ledger);
    for (let ledger = top + 50; ledger <= y + 1; ledger += 10) line(group, x - 10, ledger, x + 10, ledger);
    if (!event.denominator) {
        svg(group, "path", { d: `M${x - 6} ${y} l6 -5 6 5 -6 5 Z`, fill: "white", stroke: "#18212b", "stroke-width": 1.5 });
    } else {
        svg(group, "ellipse", { cx: x, cy: y, rx: event.denominator === 1 ? 7 : 6, ry: 4,
            transform: `rotate(-20 ${x} ${y})`, fill: event.denominator <= 2 ? "white" : "#18212b",
            stroke: "#18212b", "stroke-width": 1.5 });
    }
    if (event.accidental !== null) accidental(group, x - 16, y, event.accidental);
}

function dots(parent, x, y, event, top) {
    const dotY = Math.abs((y - top) % 10) < 1 ? y - 5 : y;
    for (let index = 0; index < event.dots; index++) {
        svg(parent, "circle", { cx: x + 12 + index * 5, cy: dotY, r: 1.8, fill: "#18212b" });
    }
    if (!event.denominator) text(parent, x, top + 60, event.duration.join("/"), 10, { "text-anchor": "middle" });
}

function stems(parent, notes, top) {
    if (!notes.length) return;
    const up = notes.reduce((sum, note) => sum + note.y, 0) / notes.length >= top + 20;
    const direction = up ? 1 : -1;
    const end = up ? Math.min(...notes.map((n) => n.y)) - 31 : Math.max(...notes.map((n) => n.y)) + 31;
    const columns = new Map();
    for (const note of notes) {
        note.stemUp = up;
        note.stemX = note.x + direction * 5;
        const previous = columns.get(note.x);
        if (!previous || (up ? note.y > previous.y : note.y < previous.y)) columns.set(note.x, note);
    }
    notes = [...columns.values()];
    for (const note of notes) line(parent, note.stemX, note.y, note.stemX, end, 1.5);
    const maxFlags = Math.max(...notes.map((n) => flags(n.event.denominator)));
    if (notes.length === 1) {
        for (let level = 0; level < maxFlags; level++) {
            const start = end + direction * level * 6;
            svg(parent, "path", { d: `M${notes[0].stemX} ${start} q${direction * 14} ${direction * 6} ${direction * 6} ${direction * 18} q${direction * 2} ${-direction * 10} ${-direction * 6} ${-direction * 12}`,
                fill: "#18212b" });
        }
        return;
    }
    for (let level = 1; level <= maxFlags; level++) {
        let start = 0;
        while (start < notes.length) {
            if (flags(notes[start].event.denominator) < level) { start++; continue; }
            let last = start;
            while (last + 1 < notes.length && flags(notes[last + 1].event.denominator) >= level) last++;
            const x1 = notes[start].stemX;
            const x2 = last > start ? notes[last].stemX : x1 + (start === notes.length - 1 ? -10 : 10);
            const beamY = end + direction * (level - 1) * 6;
            svg(parent, "path", { d: `M${x1} ${beamY} H${x2} v${direction * 4} H${x1} Z`, fill: "#18212b", "data-kind": "beam" });
            start = last + 1;
        }
    }
}

function tie(parent, x1, y1, x2, y2, below) {
    const shift = below ? 9 : -9;
    const bend = below ? 14 : -14;
    svg(parent, "path", { d: `M${x1} ${y1 + shift} Q${(x1 + x2) / 2} ${(below ? Math.max(y1, y2) : Math.min(y1, y2)) + shift + bend} ${x2} ${y2 + shift}`,
        fill: "none", stroke: "#18212b", "stroke-width": 1.5, "data-kind": "tie" });
}

export function layoutMeasure(voices, index, first, extraChords = []) {
    let prefix = first ? 75 : 8;
    const slots = new Map();
    for (const voice of voices) {
        const bar = voice.measures[index];
        const previous = voice.measures[index - 1];
        if (first) prefix = Math.max(prefix, 78 + keyWidth(bar.fifths,
            previous && previous.fifths !== bar.fifths ? previous.fifths : 0));
        else {
            const key = previous.fifths !== bar.fifths ? keyWidth(bar.fifths, previous.fifths) + 12 : 0;
            prefix = Math.max(prefix, 10 + key + (!equal(previous.meter, bar.meter) ? 34 : 0));
        }
        for (const event of bar.events) {
            const time = value(event.offset);
            const slot = slots.get(time) ?? { time, before: 12, after: 26, context: 0 };
            if (event.kind === "note" && event.accidental !== null) slot.before = Math.max(slot.before, 25 + Math.abs(event.accidental) * 6);
            if (event.kind === "key") slot.context = Math.max(slot.context, keyWidth(event.fifths, event.previousFifths) + 12);
            if (event.kind === "chord") slot.after = Math.max(slot.after, event.text.length * 7 + 8);
            if (event.dots) slot.after = Math.max(slot.after, 26 + event.dots * 5);
            slots.set(time, slot);
        }
    }
    for (const chord of extraChords) {
        const time = value(chord.offset);
        const slot = slots.get(time) ?? { time, before: 12, after: 26, context: 0 };
        slot.after = Math.max(slot.after, chord.text.length * 7 + 8);
        slots.set(time, slot);
    }
    let width = prefix;
    const ticks = [...slots.values()].sort((a, b) => a.time - b.time);
    for (const slot of ticks) {
        slot.x = width + slot.before + slot.context;
        width = slot.x + slot.after;
    }
    return { prefix, ticks, width: Math.max(180, width + 16) };
}

export function renderScore(payload, { voiceId = "all", page = 0, lineWidth = 960, editChords = false } = {}) {
    const voices = payload.voices.filter((v) => voiceId === "all" || v.id === voiceId);
    const harmony = editChords && payload.voices.find(voice => voice.id === 'Vocal' || voice.id === '1');
    const total = Math.max(...voices.map((v) => v.measures.length), 0);
    const start = page * PAGE_BARS;
    const end = Math.min(total, start + PAGE_BARS);
    const rows = [];
    for (let index = start; index < end;) {
        const bars = [];
        let width = LEFT + 30;
        while (index < end) {
            const extraChords = harmony && !voices.includes(harmony) ?
                harmony.measures[index]?.events.filter(event => event.kind === 'chord') : undefined;
            const layout = layoutMeasure(voices, index, !bars.length, extraChords);
            if (bars.length && width + layout.width > lineWidth) break;
            bars.push({ index, ...layout });
            width += layout.width;
            index++;
        }
        rows.push({ bars, width });
    }
    const width = Math.max(lineWidth, ...rows.map((row) => row.width));
    const root = svg(null, "svg", { xmlns: NS, role: editChords ? "group" : "img", "aria-label": payload.title });
    root.scoreLayout = [];
    svg(root, "title", {}, payload.title);
    const background = svg(root, "rect", { width: "100%", height: "100%", fill: "white" });
    text(root, 24, 34, payload.title, 21, { "font-weight": 600, "data-score-title": "" });
    text(root, 24, 56, msg('viewer.range', { start: start + 1, end, total }), 12, { fill: "#546579" });
    if (payload.tempo) text(root, width - 24, 56, payload.tempo, 12, { "text-anchor": "end" });
    let rowY = 80;
    for (const row of rows) {
        const extra = (width - row.width) / row.bars.length;
        let left = LEFT;
        for (const bar of row.bars) {
            bar.left = left;
            bar.scale = (bar.width - bar.prefix + extra) / (bar.width - bar.prefix);
            bar.right = left + bar.width + extra;
            const ticks = new Map(bar.ticks.map((slot) => [slot.time, slot]));
            bar.xAt = (offset) => bar.left + bar.prefix + (ticks.get(value(offset)).x - bar.prefix) * bar.scale;
            left = bar.right;
        }
        let voiceY = rowY;
        const tops = [];
        for (const voice of voices) {
            const group = svg(root, "g", { "data-voice": voice.id });
            const notes = row.bars.flatMap((bar) => voice.measures[bar.index].events.filter((e) => e.kind === "note"));
            const minY = notes.reduce((y, e) => Math.min(y, noteY(e.step, voice.clef)), 0);
            const maxY = notes.reduce((y, e) => Math.max(y, noteY(e.step, voice.clef)), 40);
            const top = voiceY + Math.max(84, 77 - minY);
            const chordY = top + Math.min(-24, minY - 43);
            tops.push(top);
            for (let staff = 0; staff < 5; staff++) line(group, LEFT, top + staff * 10, width - 30, top + staff * 10, .8);
            const label = text(group, 14, top + 23, voice.name.length > 14 ? voice.name.slice(0, 13) + "…" : voice.name, 11);
            svg(label, "title", {}, voice.name);
            const positions = [];
            for (let barIndex = 0; barIndex < row.bars.length; barIndex++) {
                const layout = row.bars[barIndex];
                const bar = voice.measures[layout.index];
                root.scoreLayout.push({ voice: voice.id, measure: layout.index, left: layout.left, right: layout.right,
                    onset: value(bar.onset), duration: value(bar.duration), top: top - 12, bottom: top + maxY + 14,
                    points: [...layout.ticks.map(slot => ({ at: slot.time, x: layout.xAt([slot.time, 1]) })),
                        { at: value(bar.duration), x: layout.right - 4 }] });
                const previous = voice.measures[layout.index - 1];
                if (voice === voices[0]) {
                    text(group, layout.left + 2, chordY - 22, bar.index + 1, 10, { fill: "#6a7889" });
                    if (bar.section && bar.section !== previous?.section) text(group, layout.left + 28, chordY - 22, sectionLabel(bar.section), 11, { fill: "#405f86" });
                    if (editChords) {
                        const chords = harmony?.measures[layout.index]?.events.filter(event => event.kind === 'chord') ?? [];
                        const x = layout.xAt([layout.ticks[0].time, 1]) - 6;
                        const area = svg(group, 'g', { 'data-chord-area': layout.index, role: 'button', tabindex: 0,
                            'aria-label': msg('editor.addChordInBar', { measure: bar.index + 1 }) });
                        svg(area, 'rect', { x, y: chordY - 17, width: layout.right - x - 1, height: 24, rx: 4, fill: 'transparent' });
                        if (!chords.length) text(area, x + 2, chordY, '+', 13, { fill: '#546579' });
                        for (const chord of chords) {
                            text(group, layout.xAt(chord.offset) - 5, chordY, chord.text, 13, {
                                'font-weight': 600, 'data-chord': layout.index, 'data-offset': chord.offset.join('/'),
                                role: 'button', tabindex: 0, 'aria-label': msg('editor.editChordSymbol', { chord: chord.text }),
                            });
                        }
                    }
                }
                let contextX = layout.left + 9;
                if (!barIndex) {
                    clef(group, contextX, top, voice.clef);
                    contextX += 38;
                    contextX = keySignature(group, contextX, top, bar.fifths,
                        previous && previous.fifths !== bar.fifths ? previous.fifths : 0, voice.clef) + 12;
                    meter(group, contextX, top, bar.meter);
                } else {
                    if (previous.fifths !== bar.fifths) contextX = keySignature(group, contextX, top, bar.fifths, previous.fifths, voice.clef) + 12;
                    if (!equal(previous.meter, bar.meter)) meter(group, contextX + 10, top, bar.meter);
                }
                let beam = [];
                let beat = -1;
                const flush = () => { stems(group, beam, top); beam = []; };
                const beatLength = (bar.meter[0] > 3 && bar.meter[0] % 3 === 0 ? 3 : 1) / bar.meter[1];
                for (const event of bar.events) {
                    const x = layout.xAt(event.offset);
                    if (event.kind === "chord") {
                        if (!editChords) text(group, x - 5, chordY, event.text, 13, { "font-weight": 600 });
                        continue;
                    }
                    if (event.kind === "tempo") { text(group, x, top + maxY + 35, event.text, 10); continue; }
                    if (event.kind === "key") {
                        flush();
                        keySignature(group, x - (keyWidth(event.fifths, event.previousFifths) + 12) * layout.scale, top, event.fifths, event.previousFifths, voice.clef);
                        continue;
                    }
                    const nextBeat = Math.floor((value(event.offset) + 1e-9) / beatLength);
                    const sameTime = beam.length && beam.at(-1).x === x;
                    if (!sameTime && (nextBeat !== beat || event.kind !== "note" || !flags(event.denominator) ||
                        (beam.length && !flags(beam.at(-1).event.denominator)))) flush();
                    beat = nextBeat;
                    if (event.kind === "rest") {
                        const restGroup = svg(group, "g", { "data-kind": "rest", "data-measure": layout.index,
                            "data-offset": (event.sourceOffset ?? event.offset).join("/"),
                            "data-playback-offset": event.offset.join("/"),
                            "data-duration": (event.sourceDuration ?? event.duration).join("/") });
                        drawRest(restGroup, event.fullRest ? (layout.left + layout.prefix + layout.right) / 2 : x, top, event);
                    }
                    else {
                        const y = noteY(event.step, voice.clef, top);
                        const neighbor = positions.findLast((position) => position.x === x && Math.abs(position.y - y) <= 5);
                        const headX = neighbor?.headX === x ? x + 11 : x;
                        head(group, headX, y, event, top, layout.index);
                        const position = { x, y, event, headX };
                        positions.push(position);
                        if (event.denominator > 1) {
                            beam.push(position);
                        }
                    }
                    dots(group, x, event.kind === "note" ? noteY(event.step, voice.clef, top) : top + 20, event, top);
                }
                flush();
                line(group, layout.right, top, layout.right, top + 40);
                if (layout.index === total - 1) line(group, layout.right - 5, top, layout.right - 5, top + 40, 2.5);
            }
            const lastByPitch = new Map();
            for (const current of positions) {
                const previous = lastByPitch.get(current.event.midi);
                if (current.event.tieIn) {
                    if (previous?.event.tieOut) tie(group, previous.x + 6, previous.y, current.x - 6, current.y, previous.stemUp !== false);
                    else tie(group, current.x - 28, current.y, current.x - 6, current.y, current.stemUp !== false);
                }
                lastByPitch.set(current.event.midi, current);
            }
            for (const current of lastByPitch.values()) if (current.event.tieOut) {
                tie(group, current.x + 6, current.y, width - 32, current.y, current.stemUp !== false);
            }
            voiceY = top + maxY + 45;
        }
        line(root, LEFT, tops[0], LEFT, tops.at(-1) + 40, 1.4);
        if (tops.length > 1) {
            line(root, LEFT - 7, tops[0], LEFT - 7, tops.at(-1) + 40, 2);
            line(root, LEFT - 7, tops[0], LEFT - 2, tops[0], 2);
            line(root, LEFT - 7, tops.at(-1) + 40, LEFT - 2, tops.at(-1) + 40, 2);
        }
        rowY = voiceY + 12;
    }
    root.setAttribute("viewBox", `0 0 ${width} ${rowY + 16}`);
    root.setAttribute("width", width);
    root.setAttribute("height", rowY + 16);
    background.setAttribute("height", rowY + 16);
    return root;
}

// Move the live workspace into the top layer, keeping its shadow-root styles and editor state.
export function createScorePopup(content, onToggle, preservePosition) {
    const dialog = document.createElement('dialog');
    dialog.className = 'score-overview';
    content.after(dialog);
    let opener;
    function focusTrigger(trigger) {
        trigger.focus({ preventScroll: true });
        if (trigger.matches(':focus') && !trigger.hasAttribute('data-popup-focus')) {
            trigger.setAttribute('data-popup-focus', '');
            trigger.addEventListener('blur', () => trigger.removeAttribute('data-popup-focus'), { once: true });
        }
    }
    function close() {
        if (!opener) return;
        const restorePosition = preservePosition?.();
        document.removeEventListener('keydown', onKey, true);
        if (dialog.open) dialog.close();
        dialog.before(content);
        onToggle(false, dialog);
        focusTrigger(opener);
        opener = undefined;
        restorePosition?.();
    }
    function onKey(event) {
        if (event.key !== 'Escape' || event.isComposing) return;
        if (event.composedPath()[0]?.matches?.('.staff-title-input, .bpm-label input')) return;
        event.preventDefault();
        event.stopPropagation();
        // Dismiss an open key or chord menu before closing its editor.
        for (const node of event.composedPath()) {
            const popover = node.shadowRoot?.querySelector(':popover-open');
            if (popover) { popover.hidePopover(); return; }
        }
        close();
    }
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) close();
    });
    return {
        toggle(trigger, label = 'viewer.overview') {
            if (dialog.open) { close(); return; }
            opener = trigger;
            setTranslatedAttribute(dialog, 'aria-label', msg(label));
            dialog.toggleAttribute('data-wide', label === 'editor.dialog');
            dialog.append(content);
            dialog.showModal();
            onToggle(true, dialog);
            focusTrigger(trigger);
            document.addEventListener('keydown', onKey, true);
        },
        restore() {
            // ComfyUI can detach and reattach the same editor when rebuilding a localized graph.
            if (opener && dialog.isConnected && !dialog.matches(':modal')) {
                dialog.removeAttribute('open');
                dialog.showModal();
            }
        },
        close,
    };
}

export const melodyDragType = 'application/x-humcomposer-library-melody';

export function mountStaffTitleInput(title, field) {
    const paper = title.closest('.paper');
    const sheet = paper.getBoundingClientRect();
    const bounds = title.getBoundingClientRect();
    const scale = title.getScreenCTM().a;
    field.classList.add('staff-title-input');
    field.style.left = (bounds.left - sheet.left) + 'px';
    field.style.top = (bounds.top - sheet.top) + 'px';
    field.style.width = Math.min(sheet.right - bounds.left, Math.max(200 * scale, bounds.width + 16)) + 'px';
    field.style.fontSize = (Number(title.getAttribute('font-size')) * scale) + 'px';
    paper.append(field);
}

export function createScoreView({ editorTools, wheelTarget, onSelect, onSeek, onChord, onMelodyDrop, canDropMelody, onExpand, onOpen, seekGrid = () => 16, initialZoom = 1, playable = false, onPlaybackChange } = {}) {
    const element = document.createElement("div");
    element.style.cssText = "width:100%;height:100%;min-height:320px";
    const shadow = element.attachShadow({ mode: "open" });
    applyScoreStyles(shadow, ['./score.css?v=score-save-position']);
    function html(tag, parent, content, className) {
        const item = document.createElement(tag);
        if (content !== undefined) setContent(item, content);
        if (className) item.className = className;
        parent.append(item);
        return item;
    }
    const viewer = html("div", shadow, undefined, "viewer");
    viewer.toggleAttribute('data-editor-view', Boolean(editorTools));
    const toolbar = html("div", viewer, undefined, "toolbar");
    html("strong", toolbar, msg('viewer.staff'));
    const transport = playable ? createScorePlayback() : undefined;
    const batches = html("select", toolbar);
    setTranslatedAttribute(batches, "aria-label", msg('viewer.results'));
    batches.hidden = true;
    const voices = html("select", toolbar);
    setTranslatedAttribute(voices, "aria-label", msg('viewer.voice'));
    const unbindInstrument = playable ? bindInstrumentMenu(html('select', toolbar)) : undefined;
    const saveTools = html('div', editorTools ?? toolbar, undefined, 'save-tools');
    if (onOpen) {
        const open = html('button', saveTools, msg('viewer.open'), 'open-score');
        open.type = 'button';
        open.onclick = onOpen;
    }
    const save = html('button', saveTools, msg('viewer.save'), 'save-trigger');
    save.type = 'button';
    const saveOptions = html('div', saveTools, undefined, 'save-options');
    saveOptions.setAttribute('popover', 'auto');
    saveOptions.setAttribute('role', 'group');
    setTranslatedAttribute(saveOptions, 'aria-label', msg('viewer.save'));
    save.popoverTargetElement = saveOptions;
    // A top-layer popover uses viewport coordinates, including inside the Studio dialog.
    let savePositionFrame;
    function positionSaveOptions() {
        const button = save.getBoundingClientRect();
        const viewportWidth = document.documentElement.clientWidth;
        const right = Math.round(Math.max(4, Math.min(viewportWidth - button.right, viewportWidth - saveOptions.offsetWidth - 4)));
        const top = Math.round(button.bottom + 4);
        if (saveOptions.style.right !== right + 'px') saveOptions.style.right = right + 'px';
        if (saveOptions.style.top !== top + 'px') saveOptions.style.top = top + 'px';
    }
    function trackSaveButton() {
        if (!saveOptions.matches(':popover-open')) return;
        positionSaveOptions();
        savePositionFrame = requestAnimationFrame(trackSaveButton);
    }
    saveOptions.addEventListener('beforetoggle', event => {
        cancelAnimationFrame(savePositionFrame);
        if (event.newState === 'open') {
            positionSaveOptions();
            savePositionFrame = requestAnimationFrame(trackSaveButton);
        }
    });
    const saveSvg = html("button", saveOptions, msg('viewer.saveSvg'));
    setTranslatedAttribute(saveSvg, 'title', msg('viewer.saveSvgHint'));
    const saveAbc = html("button", saveOptions, msg('viewer.saveAbc'));
    saveOptions.addEventListener('click', event => {
        if (event.target.closest('button')) {
            saveOptions.hidePopover();
            save.focus({ preventScroll: true });
        }
    });
    const transportButtons = transport ? html('div', toolbar, undefined, 'viewer-transport') : undefined;
    const playButton = transportButtons ? html('button', transportButtons) : undefined;
    const playIcon = playButton ? html('span', playButton) : undefined;
    const stopButton = transportButtons ? html('button', transportButtons) : undefined;
    if (playIcon) {
        playIcon.setAttribute('aria-hidden', 'true');
        updatePlayButton(false);
        const stopLabel = msg('editor.stop');
        setTranslatedAttribute(stopButton, 'aria-label', stopLabel);
        setTranslatedAttribute(stopButton, 'title', stopLabel);
        html('span', stopButton, '■').setAttribute('aria-hidden', 'true');
    }
    function updatePlayButton(playing) {
        const label = msg(playing ? 'editor.pause' : 'editor.play');
        setTranslatedAttribute(playButton, 'aria-label', label);
        setTranslatedAttribute(playButton, 'title', label);
        playIcon.textContent = playing ? '⏸︎' : '▶';
    }
    const status = html("div", viewer, msg('viewer.empty'), "status");
    status.setAttribute("role", "status");
    const details = html("details", viewer);
    html("summary", details, msg('viewer.messages'));
    const messages = html("pre", details);
    details.hidden = true;
    const viewport = html("div", viewer, undefined, "viewport");
    const paper = html("div", viewport, undefined, "paper");
    const pager = html("div", viewer, undefined, "pager");
    const validation = html('span', pager, undefined, 'score-validation');
    validation.hidden = true;
    validation.setAttribute('role', 'status');
    const validationIcon = svg(validation, 'svg', { viewBox: '0 0 24 24', width: 16, height: 16,
        fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round',
        'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    const symbol = svg(validationIcon, 'path', {});
    const validationText = html('span', validation);
    const validationPaths = {
        valid: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM7.5 12l3 3 6-6',
        warning: 'M12 3 22 20H2L12 3ZM12 9v5m0 3h.01',
        error: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9l6 6m0-6-6 6',
        validating: 'M12 3a9 9 0 1 1-9 9',
    };
    const navigation = html("div", pager, undefined, "pager-navigation");
    const previous = html("button", navigation, msg('common.previous'));
    const pageText = html("span", navigation, "0 / 0");
    const next = html("button", navigation, msg('common.next'));
    const pagerActions = html('div', pager, undefined, 'pager-actions');
    const notationTools = html('div', pagerActions, undefined, 'notation-tools');
    const minus = html("button", notationTools, "−");
    setTranslatedAttribute(minus, "aria-label", msg('viewer.zoomOut'));
    const zoomText = html("span", notationTools, "100%");
    const plus = html("button", notationTools, "+");
    setTranslatedAttribute(plus, "aria-label", msg('viewer.zoomIn'));
    const expand = html('button', pagerActions, undefined, 'overview-trigger');
    expand.type = 'button';
    expand.setAttribute('aria-haspopup', 'dialog');
    const expandIcon = svg(expand, 'svg', { viewBox: '0 0 24 24', width: 19, height: 19, 'aria-hidden': 'true' });
    const expandPath = svg(expandIcon, 'path', { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6,
        'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
    function setExpanded(open) {
        expand.setAttribute('aria-expanded', String(open));
        setTranslatedAttribute(expand, 'aria-label', msg(open ? 'viewer.closeOverview' : 'viewer.overview'));
        expandPath.setAttribute('d', open ? 'M6 6l12 12 M18 6L6 18' :
            'M4 9V4h5 M4 4l6 6 M15 4h5v5 M20 4l-6 6 M20 15v5h-5 M20 20l-6-6 M9 20H4v-5 M4 20l6-6');
    }
    setExpanded(false);
    const popup = onExpand ? undefined : createScorePopup(viewer, setExpanded, preserveBarPosition);
    expand.addEventListener('click', () => onExpand ? onExpand(expand) : popup.toggle(expand));
    const chordForm = onChord ? html('form', viewer, undefined, 'chord-editor') : undefined;
    let chordEditing = Boolean(onChord);
    let closeChord = () => {};
    let openChord;
    if (chordForm) {
        chordForm.setAttribute('popover', 'auto');
        const label = html('label', chordForm);
        html('span', label, msg('editor.chord'));
        const input = html('input', label);
        input.maxLength = 128;
        input.placeholder = 'C, Am7…';
        html('button', chordForm, msg('editor.saveChord'));
        const remove = html('button', chordForm, msg('editor.removeChord'));
        remove.type = 'button';
        let target;
        closeChord = () => {
            if (chordForm.matches(':popover-open')) chordForm.hidePopover();
        };
        openChord = ({ measure, offset, chord, x, y }) => {
            target = { measure, offset };
            input.value = chord;
            remove.hidden = !chord;
            chordForm.showPopover();
            chordForm.style.left = `${Math.max(8, Math.min(x, innerWidth - chordForm.offsetWidth - 8))}px`;
            chordForm.style.top = `${Math.max(8, y + chordForm.offsetHeight + 8 < innerHeight ? y : y - chordForm.offsetHeight - 18)}px`;
            input.focus({ preventScroll: true });
            input.select();
        };
        const submitChord = chord => { closeChord(); onChord({ ...target, chord }); };
        chordForm.addEventListener('submit', event => { event.preventDefault(); submitChord(input.value.trim()); });
        remove.addEventListener('click', () => submitChord(''));
    }
    let payloads = [];
    let payload;
    let page = 0;
    const minZoom = .5, maxZoom = 3;
    let zoom = initialZoom;
    let currentSvg;
    let viewportWidth = 0;
    let selection;
    let playhead;
    let playing = false;
    let followSuspendedUntil = 0;
    let wheelScrollSuspendedUntil = 0;
    const urls = new Set();

    function resumeFollowing() {
        followSuspendedUntil = 0;
        wheelScrollSuspendedUntil = 0;
    }

    function highlight() {
        for (const note of paper.querySelectorAll('[data-kind="note"],[data-kind="rest"]')) {
            const active = selection && note.closest('[data-voice]').getAttribute('data-voice') === selection.voice &&
                Number(note.getAttribute('data-measure')) === selection.measure &&
                (selection.midi === undefined || (note.hasAttribute('data-midi') ? Number(note.getAttribute('data-midi')) : null) === selection.midi) &&
                note.getAttribute('data-offset') === selection.offset.join('/');
            note.toggleAttribute('data-selected', Boolean(active));
        }
    }
    const seek = onSeek ?? (playable ? seekPlayback : undefined);
    function positionAt(region, x) {
        const points = region.points;
        const right = points.findIndex(point => point.x >= x);
        if (right === -1) return region.duration;
        if (right === 0) return points[0].at;
        const left = points[right - 1], next = points[right];
        return left.at + (next.at - left.at) * (x - left.x) / (next.x - left.x);
    }
    function svgPosition(event) {
        const point = currentSvg.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
        return point.matrixTransform(currentSvg.getScreenCTM().inverse());
    }
    // A different viewport width can move a measure to a different staff system.
    function preserveBarPosition() {
        if (!currentSvg || !viewport.clientHeight || !viewport.clientWidth) return;
        const bounds = viewport.getBoundingClientRect();
        const first = svgPosition({ clientX: bounds.left, clientY: bounds.top });
        const last = svgPosition({ clientX: bounds.right, clientY: bounds.bottom });
        const visible = currentSvg.scoreLayout.filter(bar => bar.right > first.x && bar.left < last.x &&
            bar.bottom > first.y && bar.top < last.y);
        const bar = visible.find(b => b.voice === (voices.value === 'all' ? playhead?.voice : voices.value) &&
                playhead && playhead.at >= b.onset && playhead.at < b.onset + b.duration) ??
            visible.find(b => b.voice === selection?.voice && b.measure === selection.measure) ??
            visible.find(b => b.top >= first.y) ?? visible[0];
        if (!bar) return;
        const x = ((bar.left + bar.right) / 2 - first.x) / (last.x - first.x);
        const y = ((bar.top + bar.bottom) / 2 - first.y) / (last.y - first.y);
        return () => {
            if (!viewport.clientWidth || !viewport.clientHeight) return;
            if (availableWidth() !== viewportWidth) draw();
            const target = currentSvg?.scoreLayout.find(b => b.measure === bar.measure && b.voice === bar.voice);
            if (!target) return;
            const center = new DOMPoint((target.left + target.right) / 2, (target.top + target.bottom) / 2)
                .matrixTransform(currentSvg.getScreenCTM());
            const dock = viewport.getBoundingClientRect();
            viewport.scrollLeft += ((center.x - dock.left) / dock.width - Math.max(0.05, Math.min(0.95, x))) * viewport.offsetWidth;
            viewport.scrollTop += ((center.y - dock.top) / dock.height - Math.max(0.05, Math.min(0.95, y))) * viewport.offsetHeight;
        };
    }
    if (onMelodyDrop) {
        let marker;
        const clear = () => { marker?.remove(); marker = undefined; };
        const targetBar = event => {
            if (!currentSvg || !canDropMelody?.() || !event.dataTransfer.types.includes(melodyDragType)) return;
            const { x, y } = svgPosition(event);
            return currentSvg.scoreLayout.find(bar => x >= bar.left && x < bar.right && y >= bar.top - 35 && y <= bar.bottom + 16);
        };
        paper.addEventListener('dragover', event => {
            const bar = targetBar(event);
            clear();
            if (!bar) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            marker = svg(currentSvg, 'rect', { x: bar.left, y: bar.top, width: bar.right - bar.left,
                height: bar.bottom - bar.top, fill: 'var(--score-accent, #E32658)', opacity: .24, 'pointer-events': 'none' });
        });
        paper.addEventListener('dragleave', event => { if (!paper.contains(event.relatedTarget)) clear(); });
        paper.addEventListener('drop', event => {
            const bar = targetBar(event);
            clear();
            if (!bar) return;
            event.preventDefault();
            onMelodyDrop(event.dataTransfer.getData(melodyDragType), bar.voice, bar.measure);
        });
    }
    function editChordAt(target, pointer) {
        const symbol = target.hasAttribute('data-chord');
        const measure = Number(symbol ? target.dataset.chord : target.dataset.chordArea);
        const voice = target.closest('[data-voice]').dataset.voice;
        const region = currentSvg.scoreLayout.find(area => area.voice === voice && area.measure === measure);
        const unit = seekGrid();
        const tick = pointer ? Math.round(positionAt(region, svgPosition(pointer).x) * unit) : 0;
        const offset = symbol ? target.dataset.offset.split('/').map(Number) :
            [Math.max(0, Math.min(Math.ceil(region.duration * unit) - 1, tick)), unit];
        const rect = target.getBoundingClientRect();
        openChord({ measure, offset, chord: symbol ? target.textContent : '', x: pointer?.clientX ?? rect.left, y: rect.bottom + 4 });
    }
    if (onSelect || seek) {
        paper.classList.add('editable');
        paper.addEventListener('click', (event) => {
            const chord = event.target.closest('[data-chord],[data-chord-area]');
            if (chord) { editChordAt(chord, event); return; }
            const target = event.target.closest('[data-kind="note"],[data-kind="rest"]');
            if (!target) {
                if (!seek || !currentSvg) return;
                const local = svgPosition(event);
                const region = currentSvg.scoreLayout.find(area => local.y >= area.top - 30 && local.y <= area.bottom + 20 &&
                    local.x >= area.points[0].x - 35 && local.x <= area.points.at(-1).x + 4);
                if (!region) return;
                const at = positionAt(region, local.x);
                const unit = seekGrid();
                seek({ voice: region.voice, measure: region.measure,
                    offset: Math.max(0, Math.min(region.duration, Math.round(at * unit) / unit)) });
                return;
            }
            const voice = target.closest('[data-voice]').getAttribute('data-voice');
            const measure = Number(target.getAttribute('data-measure'));
            if (playable && !onSelect) {
                seek({ voice, measure, offset: value(target.getAttribute('data-playback-offset').split('/').map(Number)) });
                return;
            }
            selection = { voice, measure,
                offset: target.getAttribute('data-offset').split('/').map(Number),
                duration: target.getAttribute('data-duration').split('/').map(Number),
                midi: target.hasAttribute('data-midi') ? Number(target.getAttribute('data-midi')) : null };
            highlight();
            onSelect?.(selection);
        });
    }
    if (onChord) paper.addEventListener('keydown', event => {
        const target = event.target.closest('[data-chord],[data-chord-area]');
        if (!target || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        editChordAt(target);
    });

    function showPlayhead(follow = false) {
        follow &&= performance.now() >= followSuspendedUntil;
        if (!currentSvg) return;
        currentSvg.querySelector('[data-playhead]')?.remove();
        if (!playhead) return;
        const part = payload.voices.find(v => v.id === (voices.value === 'all' ? playhead.voice : voices.value)) ?? payload.voices[0];
        const bar = part.measures.find(b => playhead.at < value(b.onset) + value(b.duration) - 1e-8) ?? part.measures.at(-1);
        const targetPage = Math.floor(bar.index / PAGE_BARS);
        if (follow && page !== targetPage) { page = targetPage; viewport.scrollTop = 0; draw(); return; }
        const area = currentSvg.scoreLayout.find(a => a.voice === part.id && a.measure === bar.index);
        if (!area) return;
        const at = Math.max(0, Math.min(area.duration, playhead.at - area.onset));
        const points = area.points;
        const nextIndex = points.findIndex(point => point.at >= at);
        let x = nextIndex === -1 ? points.at(-1).x : points[0].x;
        if (nextIndex > 0) {
            const left = points[nextIndex - 1], right = points[nextIndex];
            x = left.x + (right.x - left.x) * (at - left.at) / (right.at - left.at);
        }
        const row = currentSvg.scoreLayout.filter(a => a.measure === bar.index);
        const cursor = svg(currentSvg, 'line', { x1: x, x2: x,
            y1: Math.min(...row.map(a => a.top)), y2: Math.max(...row.map(a => a.bottom)),
            stroke: '#dc6328', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke',
            'pointer-events': 'none', 'data-playhead': '', 'data-position': playhead.at, 'aria-hidden': 'true' });
        if (follow && performance.now() >= wheelScrollSuspendedUntil && viewport.clientHeight) {
            const rect = cursor.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
            if (rect.top < bounds.top + 10 || rect.bottom > bounds.bottom - 10) viewport.scrollTop += rect.top - bounds.top - 20;
            if (rect.left < bounds.left + 10 || rect.right > bounds.right - 10) viewport.scrollLeft += rect.left - bounds.left - 40;
        }
    }

    function draw() {
        closeChord();
        const valid = payload && !payload.error;
        const reason = !valid && (payload?.error ? 'previewFailed' : 'noScore');
        setDisabled(voices, reason);
        setDisabled(minus, reason || (zoom <= minZoom && 'minZoom'));
        setDisabled(plus, reason || (zoom >= maxZoom && 'maxZoom'));
        setDisabled(saveAbc, !payload?.source && 'noAbc');
        for (const control of [previous, next, saveSvg, expand]) setDisabled(control, reason || 'noPage');
        if (playButton) {
            for (const control of [playButton, stopButton]) setDisabled(control, reason || 'noPage');
        }
        setContent(pageText, "0 / 0");
        messages.textContent = scoreMessages(payload).join('\n');
        details.hidden = !messages.textContent;
        status.classList.toggle("error", Boolean(payload?.error));
        setContent(status, payload?.error ? msg('viewer.unavailable', { error: payload.error }) :
            valid ? msg('viewer.ready') : msg('viewer.empty'));
        if (!valid) {
            currentSvg = null;
            paper.replaceChildren();
            return;
        }
        const selected = payload.voices.filter((v) => voices.value === "all" || v.id === voices.value);
        const total = Math.max(0, ...selected.map((v) => v.measures.length));
        const pages = Math.ceil(total / PAGE_BARS);
        page = Math.max(0, Math.min(page, pages - 1));
        try {
            viewportWidth = availableWidth() || viewportWidth;
            // Fit measures in notation units, then scale those units to the chosen zoom.
            const lineWidth = viewportWidth ? Math.floor(viewportWidth / zoom) : 960;
            const editChords = chordEditing && !payload.messages?.some(message => message.startsWith('ERROR'));
            currentSvg = renderScore(payload, { voiceId: voices.value, page, lineWidth, editChords });
            // Measure with the old page still mounted so layout cannot clamp the scroll offset to zero.
            paper.replaceChildren(currentSvg);
            paper.style.width = `${Number(currentSvg.getAttribute('width')) * zoom}px`;
            highlight();
            showPlayhead();
            zoomText.textContent = `${Math.round(zoom * 100)}%`;
            setContent(pageText, msg('viewer.page', { page: page + 1, pages, start: page * PAGE_BARS + 1, end: Math.min(total, (page + 1) * PAGE_BARS), total }));
            setDisabled(previous, !pages ? 'noPage' : page === 0 && 'firstPage');
            setDisabled(next, !pages ? 'noPage' : page + 1 >= pages && 'lastPage');
            setDisabled(saveSvg, null);
            setDisabled(expand, !pages && 'noPage');
            if (playButton) {
                const playbackReason = !pages ? 'noPage' : payload.messages?.some(message => message.startsWith('ERROR')) && 'scoreErrors';
                for (const control of [playButton, stopButton]) setDisabled(control, playbackReason);
            }
        } catch (error) {
            currentSvg = null;
            paper.replaceChildren();
            status.classList.add("error");
            for (const control of [previous, next, saveSvg, expand, minus, plus, playButton, stopButton]) {
                if (control) setDisabled(control, 'previewFailed');
            }
            setContent(status, msg('viewer.error', { error: error.message }));
        }
    }

    function selectResult(voiceFilter, keepPage = false) {
        stopPlayback();
        playhead = undefined;
        payload = payloads[Number(batches.value) || 0];
        if (!keepPage) {
            page = 0;
            viewport.scrollTo(0, 0);
        }
        voices.replaceChildren();
        if (payload?.voices) {
            if (payload.aligned) html("option", voices, msg('viewer.allVoices')).value = "all";
            for (const voice of payload.voices) html("option", voices, voice.name).value = voice.id;
        }
        if (Array.from(voices.options).some(option => option.value === voiceFilter)) voices.value = voiceFilter;
        draw();
    }

    function stopPlayback() {
        if (!playing) return;
        const at = transport.position();
        if (at !== undefined) playhead.at = at;
        transport.stop();
        playing = false;
        updatePlayButton(false);
        setContent(status, msg('viewer.ready'));
        showPlayhead();
        onPlaybackChange?.(false);
    }

    function startPlayback() {
        const voiceId = voices.value === 'all' ? undefined : voices.value;
        const part = payload.voices.find(voice => voice.id === voiceId) ?? payload.voices[0];
        const end = scoreEnd(voiceId ? [part] : payload.voices);
        const from = playhead && playhead.at < end - 1e-8 ? playhead.at : 0;
        const voice = voiceId ?? playhead?.voice ?? part.id;
        const wasPlaying = playing;
        playhead = { at: from, voice };
        playing = true;
        resumeFollowing();
        updatePlayButton(true);
        status.classList.remove('error');
        setContent(status, msg(voiceId ? 'editor.playingSelected' : 'editor.playingAll'));
        if (!wasPlaying) onPlaybackChange?.(true);
        void transport.play({
            score: payload, from, voiceId, referencePart: part,
            onPosition(at) { playhead = { at, voice }; showPlayhead(true); },
            onEnd(at) { playhead = { at, voice }; stopPlayback(); },
            onError(error) {
                stopPlayback();
                status.classList.add('error');
                setContent(status, msg('editor.playbackError', { error: error.message }));
            },
        });
    }

    function seekPlayback({ voice, measure, offset }) {
        if (playButton.disabled) return;
        const part = payload.voices.find(item => item.id === voice);
        const at = value(part.measures[measure].onset) + offset;
        if (playing && at >= scoreEnd(voices.value === 'all' ? payload.voices : [part]) - 1e-8) stopPlayback();
        playhead = { at, voice };
        resumeFollowing();
        showPlayhead(true);
        if (playing) startPlayback();
    }

    playButton?.addEventListener('click', () => {
        if (playing) stopPlayback();
        else if (!playButton.disabled) startPlayback();
    });
    stopButton?.addEventListener('click', () => {
        stopPlayback();
        playhead = { at: 0, voice: playhead?.voice ?? payload.voices[0].id };
        resumeFollowing();
        showPlayhead(true);
        setContent(status, msg('editor.stopped'));
    });

    function download(content, type, filename) {
        const url = URL.createObjectURL(new Blob([content], { type }));
        urls.add(url);
        const anchor = html("a", shadow);
        anchor.href = url;
        anchor.download = filename;
        anchor.click();
        anchor.remove();
        setTimeout(() => { URL.revokeObjectURL(url); urls.delete(url); }, 1000);
    }
    batches.addEventListener("change", () => selectResult());
    voices.addEventListener("change", () => { stopPlayback(); draw(); });
    previous.addEventListener("click", () => { followSuspendedUntil = performance.now() + 2000; page--; viewport.scrollTop = 0; draw(); });
    next.addEventListener("click", () => { followSuspendedUntil = performance.now() + 2000; page++; viewport.scrollTop = 0; draw(); });
    viewport.addEventListener('pointerdown', () => { followSuspendedUntil = performance.now() + 2000; }, { passive: true });
    function setZoom(level, pointer) {
        const nextZoom = Math.min(maxZoom, Math.max(minZoom, Math.round(level * 100) / 100));
        if (!currentSvg || nextZoom === zoom) return;
        const point = pointer && svgPosition(pointer);
        const region = point && currentSvg.scoreLayout.find(bar => point.x >= bar.left && point.x < bar.right &&
            point.y >= bar.top - 36 && point.y <= bar.bottom + 16);
        const oldBox = currentSvg.viewBox.baseVal;
        const relativeX = point && point.x / oldBox.width, relativeY = point && point.y / oldBox.height;
        const restorePosition = point ? undefined : preserveBarPosition();
        zoom = nextZoom;
        draw();
        restorePosition?.();
        if (!point || !currentSvg) return;
        // The staff can wrap differently after zoom. Anchor to the same bar and voice.
        const bar = region && currentSvg.scoreLayout.find(item => item.voice === region.voice && item.measure === region.measure);
        const anchor = currentSvg.createSVGPoint();
        anchor.x = bar ? bar.left + (point.x - region.left) / (region.right - region.left) * (bar.right - bar.left)
            : relativeX * currentSvg.viewBox.baseVal.width;
        anchor.y = bar ? bar.top + point.y - region.top : relativeY * currentSvg.viewBox.baseVal.height;
        const screen = anchor.matrixTransform(currentSvg.getScreenCTM());
        viewport.scrollBy(screen.x - pointer.clientX, screen.y - pointer.clientY);
    }
    minus.addEventListener('click', () => setZoom(zoom - .25));
    plus.addEventListener('click', () => setZoom(zoom + .25));
    let wheelFrame = 0, wheelDelta = 0, wheelPointer;
    viewport.addEventListener('wheel', () => { wheelScrollSuspendedUntil = performance.now() + 2000; }, { passive: true });
    function onZoomWheel(event) {
        if (!event.ctrlKey || !event.deltaY || !currentSvg) return;
        const path = event.composedPath();
        if (!path.includes(wheelTarget ?? viewer) || !viewport.clientHeight) return;
        event.preventDefault();
        event.stopPropagation();
        wheelScrollSuspendedUntil = performance.now() + 2000;
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
        wheelDelta += event.deltaY * unit;
        wheelPointer = path.includes(viewport) ? { clientX: event.clientX, clientY: event.clientY } : undefined;
        if (!wheelFrame) wheelFrame = requestAnimationFrame(() => {
            wheelFrame = 0;
            // Fine wheel deltas must survive the one-percent zoom quantization.
            const step = Math.min(.25, Math.max(.01, Math.abs(wheelDelta) / 400));
            setZoom(zoom - Math.sign(wheelDelta) * step, wheelPointer);
            wheelDelta = 0;
        });
    }
    // ComfyUI captures Ctrl+wheel on body before it reaches the score's shadow tree.
    document.addEventListener('wheel', onZoomWheel, { capture: true, passive: false });
    saveSvg.addEventListener("click", () => {
        const copy = currentSvg.cloneNode(true); copy.querySelector('[data-playhead]')?.remove();
        for (const area of copy.querySelectorAll('[data-chord-area]')) area.remove();
        for (const symbol of copy.querySelectorAll('[data-chord]')) {
            for (const name of ['data-chord', 'data-offset', 'role', 'tabindex', 'aria-label']) symbol.removeAttribute(name);
        }
        copy.setAttribute('role', 'img');
        download(new XMLSerializer().serializeToString(copy), "image/svg+xml;charset=utf-8", `yue2-score-page-${page + 1}.svg`);
    });
    saveAbc.addEventListener("click", () => download(payload.source, "text/plain;charset=utf-8", "yue2-score.abc"));
    // Consume score interactions so canvas dragging/shortcuts do not steal them.
    for (const type of ["pointerdown", "keydown", "wheel"]) element.addEventListener(type, (event) => event.stopPropagation());
    function availableWidth() {
        const styles = getComputedStyle(viewport);
        const padding = parseFloat(styles.paddingInlineStart) + parseFloat(styles.paddingInlineEnd);
        return Math.max(0, Math.floor(viewport.clientWidth - padding));
    }
    const viewportResize = new ResizeObserver(() => {
        const width = availableWidth();
        if (width && width !== viewportWidth) {
            viewportWidth = width;
            if (payload) draw();
        }
    });
    viewportResize.observe(viewport);
    draw();
    const unsubscribeLocale = onLocaleChange(() => { translateTree(shadow); draw(); });
    return {
        element,
        setExpanded,
        preserveBarPosition,
        stopPlayback,
        setChordEditing(enabled) {
            if (!onChord || chordEditing === enabled) return;
            chordEditing = enabled;
            draw();
        },
        setValidation(state) {
            validation.hidden = !state;
            if (!state || validation.dataset.state === state) return;
            validation.dataset.state = state;
            symbol.setAttribute('d', validationPaths[state]);
            setContent(validationText, msg('validation.' + state));
        },
        update(results, { preserveState = false, voiceFilter, keepPage = false } = {}) {
            if (preserveState && payloads.length === results.length && payloads.every((item, index) =>
                item?.source === results[index]?.source && item?.error === results[index]?.error)) return;
            payloads = results;
            batches.replaceChildren();
            results.forEach((result, index) => { html("option", batches, msg('viewer.result', { index: index + 1 })).value = index; });
            batches.hidden = results.length < 2;
            selectResult(voiceFilter, keepPage);
        },
        setVoiceFilter(voice) {
            if (!Array.from(voices.options).some(option => option.value === voice)) return;
            voices.value = voice;
            draw();
        },
        focus(nextSelection, reveal = true) {
            selection = nextSelection;
            if (reveal && payload?.voices && selection) {
                const targetPage = Math.floor(selection.measure / PAGE_BARS);
                const targetVoice = editorTools || voices.value === 'all' ? voices.value : selection.voice;
                if (page !== targetPage || voices.value !== targetVoice) {
                    page = targetPage; voices.value = targetVoice; draw();
                } else highlight();
            } else highlight();
        },
        setPlayhead(at, { voice, follow = false, force = false } = {}) {
            if (force) resumeFollowing();
            playhead = at === null ? undefined : { at, voice };
            showPlayhead(follow);
        },
        destroy() {
            document.removeEventListener('wheel', onZoomWheel, true);
            cancelAnimationFrame(wheelFrame);
            popup?.close();
            stopPlayback();
            unbindInstrument?.();
            transport?.destroy();
            viewportResize.disconnect();
            unsubscribeLocale();
            for (const url of urls) URL.revokeObjectURL(url);
            urls.clear();
            element.remove();
        },
    };
}
