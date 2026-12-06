import { getLocale, msg, setContent, setTranslatedAttribute, translateTree, onLocaleChange } from './i18n.mjs?v=20261119-i18n2';
import { createScoreView } from './score_renderer.mjs?v=20261119-i18n2';
import { createScorePlayback, scoreEnd as playbackEnd } from './score_playback.mjs?v=20261119-i18n2';
export { playbackClock, playbackTimeline } from './score_playback.mjs?v=20261119-i18n2';

const NS = 'http://www.w3.org/2000/svg';
const value = (n) => n[0] / n[1];
const gcd = (a, b) => b ? gcd(b, a % b) : Math.abs(a);
const ratio = (n, d = 1) => { const g = gcd(n, d); return [n / g, d / g]; };
const add = (a, b) => ratio(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const pitchName = (midi) => names[midi % 12] + (Math.floor(midi / 12) - 1);
const computerKeys = 'awsedftgyhujk';
const computerKeyCenter = (computerKeys.indexOf('f') + computerKeys.indexOf('g')) / 2;
const isBlack = midi => [1, 3, 6, 8, 10].includes(midi % 12);
const whiteNotes = Array.from({ length: 128 }, (_, midi) => midi).filter(midi => !isBlack(midi));
const rollGutter = 64;
const rollRulerHeight = 24;
const rollRowHeight = 14;

export function createScoreEditor({ initialAbc, request, onChange, followInput, setFollowInput }) {
    const element = document.createElement('div');
    element.style.cssText = 'width:100%;height:100%;min-height:660px';
    element.lang = getLocale();
    const shadow = element.attachShadow({ mode: 'open' });
    function html(tag, parent, content, cls) {
        const el = document.createElement(tag);
        if (content !== undefined) setContent(el, content);
        if (cls) el.className = cls;
        parent.append(el);
        return el;
    }
    for (const filename of ['score.css', 'score_editor.css']) {
        const link = html('link', shadow);
        link.rel = 'stylesheet'; link.href = new URL(`${filename}?v=20261206-shared-editor`, import.meta.url).href;
    }
    const root = html('div', shadow, undefined, 'editor');
    root.dataset.playbackState = 'stopped';
    root.tabIndex = 0;
    setTranslatedAttribute(root, 'aria-label', msg('editor.label'));
    const header = html('div', root, undefined, 'editor-header');
    const tabs = html('div', header, undefined, 'tabs');
    const staffTab = html('button', tabs, msg('viewer.staff'));
    const rollTab = html('button', tabs, msg('editor.roll'));
    const abcTab = html('button', tabs, 'ABC');
    const actions = html('div', header, undefined, 'transport');
    const voiceFilter = html('select', actions);
    setTranslatedAttribute(voiceFilter, 'aria-label', msg('viewer.voice'));
    const transportText = html('output', actions, '1 : 1.00', 'transport-position hint');
    setTranslatedAttribute(transportText, 'aria-label', msg('editor.playbackPosition'));
    transportText.setAttribute('aria-live', 'off');
    function transportButton(key, icon) {
        const button = html('button', actions);
        const label = msg(key);
        setTranslatedAttribute(button, 'aria-label', label);
        setTranslatedAttribute(button, 'title', label);
        html('span', button, icon).setAttribute('aria-hidden', 'true');
        return button;
    }
    const undo = transportButton('editor.undo', '↶');
    const redo = transportButton('editor.redo', '↷');
    const play = transportButton('editor.play', '▶');
    const stop = transportButton('editor.stop', '■');
    const maximize = transportButton('editor.maximize', '⛶');
    maximize.classList.add('graph-control');
    const controls = html('div', root, undefined, 'toolbar edit-tools');
    html('span', controls, msg('editor.measure'));
    const measure = html('input', controls); measure.type = 'number'; measure.min = '1'; measure.value = '1';
    setTranslatedAttribute(measure, 'aria-label', msg('editor.editMeasure'));
    const append = html('button', controls, msg('editor.append'));
    const grid = html('select', controls); setTranslatedAttribute(grid, 'aria-label', msg('editor.grid'));
    for (const denominator of [4, 8, 16, 32]) html('option', grid, msg('editor.gridSize', { denominator })).value = denominator;
    grid.value = '16';
    const noteLength = html('label', controls, undefined, 'note-length');
    html('span', noteLength, msg('editor.noteLength'));
    const duration = html('select', noteLength); setTranslatedAttribute(duration, 'aria-label', msg('editor.duration'));
    for (const [r, label] of [['1/1', msg('duration.whole')], ['1/2', msg('duration.half')], ['3/8', msg('duration.dottedQuarter')], ['1/4', msg('duration.quarter')],
        ['3/16', msg('duration.dottedEighth')], ['1/8', msg('duration.eighth')], ['1/16', msg('duration.sixteenth')], ['1/32', msg('duration.thirtySecond')]]) html('option', duration, label).value = r;
    duration.value = '1/8';
    let inputDuration = duration.value;
    const noteDown = html('button', controls, msg('editor.noteDown'));
    const noteUp = html('button', controls, msg('editor.noteUp'));
    const erase = html('button', controls, msg('editor.erase'));
    const partOptions = html('details', controls, undefined, 'part-options');
    html('summary', partOptions, msg('editor.addVoice'));
    const partFields = html('div', partOptions, undefined, 'part-fields');
    const partName = html('input', partFields); setTranslatedAttribute(partName, 'placeholder', msg('editor.partName')); partName.maxLength = 64;
    setTranslatedAttribute(partName, 'aria-label', msg('editor.partName'));
    const partClef = html('select', partFields); setTranslatedAttribute(partClef, 'aria-label', msg('editor.partClef'));
    html('option', partClef, msg('clef.treble')).value = 'treble';
    html('option', partClef, msg('clef.bass')).value = 'bass';
    const addPart = html('button', partFields, msg('editor.addVoice'));
    const notation = html('div', root, undefined, 'notation');
    const roll = html('div', root, undefined, 'roll'); roll.hidden = true;
    const keyboardBar = html('div', root, undefined, 'toolbar keyboard-tools');
    const writeLabel = html('label', keyboardBar, undefined, 'check');
    const writeMode = html('input', writeLabel); writeMode.type = 'checkbox';
    html('span', writeLabel, msg('editor.writeMode'));
    const keyboardOverview = html('div', keyboardBar, undefined, 'keyboard-overview');
    const miniKeys = makeSvg(keyboardOverview, 'svg', {
        viewBox: `0 0 ${whiteNotes.length} 12`, preserveAspectRatio: 'none', 'aria-hidden': 'true',
    });
    whiteNotes.forEach((midi, index) => {
        makeSvg(miniKeys, 'rect', { x: index, width: 1, height: 12, class: 'mini-white' });
    });
    whiteNotes.forEach((midi, index) => {
        if (midi < 127 && isBlack(midi + 1)) {
            makeSvg(miniKeys, 'rect', { x: index + .7, width: .6, height: 7, class: 'mini-black' });
        }
    });
    const keyboardRange = html('input', keyboardOverview);
    keyboardRange.className = 'keyboard-range';
    keyboardRange.type = 'range'; keyboardRange.min = '0'; keyboardRange.max = '0';
    setTranslatedAttribute(keyboardRange, 'aria-label', msg('editor.keyboardRange'));
    const keyboard = html('div', root, undefined, 'keyboard');
    const abcPanel = html('div', root, undefined, 'abc-panel');
    const inputTools = html('div', abcPanel, undefined, 'toolbar graph-control input-tools');
    inputTools.hidden = true;
    const mode = html('span', inputTools, undefined, 'mode');
    const load = html('button', inputTools, msg('editor.load'));
    const source = html('textarea', abcPanel); source.spellcheck = false;
    setTranslatedAttribute(source, 'aria-label', msg('editor.abc'));
    const status = html('div', root, msg('editor.loading'), 'status'); status.setAttribute('role', 'status');
    let draft = initialAbc;
    source.value = draft;
    let payload;
    const canEdit = () => Boolean(payload && !payload.messages.some(message => message.startsWith('ERROR')));
    const needsAbcRepair = () => payload?.messages.some(message =>
        /\[(polyphonic_melody|unsupported_voice|chord_voice|unsupported_chord)\]/.test(message));
    let inputSource = '';
    let editedVoice = '';
    let selected;
    let cursor = [0, 1];
    let keyboardStart = whiteNotes.indexOf(48);
    let computerStart = 60;
    let keyboardPitches = [];
    let keyboardLayout = '';
    let epoch = 0;
    let revision = 0;
    let timer;
    let controller;
    let chain = Promise.resolve();
    let destroyed = false;
    const past = [];
    const future = [];
    const scorePlayback = createScorePlayback();
    let playbackActive = false;
    let playhead = 0;
    let dialog;
    let placeholder;
    const pressedKeys = new Map();
    const pianoKeys = new Map();

    function updateExpandButton(expanded) {
        const label = msg(expanded ? 'editor.close' : 'editor.maximize');
        setTranslatedAttribute(maximize, 'aria-label', label);
        setTranslatedAttribute(maximize, 'title', label);
        maximize.firstElementChild.textContent = expanded ? '×' : '⛶';
    }
    function closeDialog() {
        if (!dialog) return;
        placeholder.replaceWith(element);
        dialog.close(); dialog.remove(); dialog = undefined; placeholder = undefined;
        element.style.minHeight = '660px'; updateExpandButton(false);
    }
    maximize.addEventListener('click', () => {
        if (dialog) { closeDialog(); return; }
        placeholder = document.createComment('score-editor'); element.before(placeholder);
        dialog = document.createElement('dialog');
        setTranslatedAttribute(dialog, 'aria-label', msg('editor.dialog'));
        dialog.style.cssText = 'width:94vw;height:92vh;max-width:1400px;max-height:none;padding:0;border:1px solid #3b3b40;border-radius:9px;overflow:hidden;background:#161617';
        document.body.append(dialog); dialog.append(element); element.style.minHeight = '0';
        updateExpandButton(true); dialog.showModal();
        dialog.addEventListener('cancel', (event) => { event.preventDefault(); closeDialog(); });
    });

    function currentVoice() { return payload?.voices.find((v) => v.id === editedVoice); }
    function currentBar() { return currentVoice()?.measures[Number(measure.value) - 1]; }
    function durationRatio() { return duration.value.split('/').map(Number); }
    function playbackVoice() {
        return voiceFilter.value === 'all' ? undefined : currentVoice()?.id;
    }
    const scoreEnd = (parts = payload?.voices ?? []) => playbackEnd(parts);
    function barAt(part, at) {
        const bars = part?.measures;
        if (!bars?.length) return;
        let start = 0, end = bars.length - 1;
        while (start < end) {
            const middle = Math.floor((start + end) / 2), bar = bars[middle];
            if (at < value(bar.onset) + value(bar.duration) - 1e-8) end = middle;
            else start = middle + 1;
        }
        return bars[start];
    }
    const playingPosition = () => scorePlayback.position() ?? playhead;
    function drawRollPlayhead() {
        if (!rollLayout) return;
        const { end, scale } = rollLayout;
        rollPlayhead.style.display = playhead > end + 1e-8 ? 'none' : '';
        const x = rollGutter + playhead * scale;
        rollPlayhead.setAttribute('x1', x); rollPlayhead.setAttribute('x2', x);
        rollPlayhead.setAttribute('data-position', playhead);
        return x;
    }
    function displayPlayhead(follow = false, force = false) {
        if (!payload || destroyed) return;
        playhead = Math.max(0, Math.min(scoreEnd(), playhead));
        const bar = barAt(currentVoice(), playhead);
        if (!bar) return;
        if (follow && Number(measure.value) !== bar.index + 1) {
            measure.value = bar.index + 1; cursor = [0, 1]; selected = undefined;
            view.focus(undefined); syncDuration(); drawRoll();
        }
        const offset = Math.max(0, Math.min(value(bar.duration), playhead - value(bar.onset)));
        const beat = offset * bar.meter[1] + 1;
        setContent(transportText, `${bar.index + 1} : ${beat.toFixed(2)}`);
        view.setPlayhead(playhead, { voice: editedVoice, follow: follow && !notation.hidden, force });
        const x = drawRollPlayhead();
        if (follow && !roll.hidden && x !== undefined &&
            (x < roll.scrollLeft + rollGutter || x > roll.scrollLeft + roll.clientWidth - 20)) {
            roll.scrollLeft = Math.max(0, x - rollGutter - 24);
        }
    }
    function seekTo(at) {
        const resume = playbackActive;
        if (resume) stopAudio(false);
        playhead = Math.max(0, Math.min(scoreEnd(), at));
        displayPlayhead(true, true);
        const end = scoreEnd(playbackVoice() ? [currentVoice()] : payload.voices);
        if (resume && playhead < end - 1e-8) void playFromPlayhead();
        else if (resume) message(msg('editor.seekEnd'));
    }
    function seekFromCursor() {
        const bar = currentBar();
        if (bar) seekTo(value(bar.onset) + value(cursor));
    }
    function message(text, error = false) {
        setContent(status, text); status.classList.toggle('error', error);
    }
    function updateMode() {
        inputTools.hidden = !inputSource;
        setContent(mode, followInput() && inputSource ? msg('editor.followInput') : msg('editor.draftOutput'));
        undo.disabled = !past.length; redo.disabled = !future.length;
    }
    function remember() {
        if (past.at(-1) !== draft) past.push(draft);
        while (past.length > 50 || past.reduce((sum, text) => sum + text.length, 0) > 8_000_000) past.shift();
        future.length = 0;
    }
    function commit(text, history = true) {
        if (text !== draft && playbackActive) stopAudio();
        if (text !== draft && history) remember();
        draft = text; source.value = text; onChange(text); updateMode();
    }
    function focusSelection(next) {
        if (next && payload) {
            const bar = payload.voices.find((v) => v.id === next.voice)?.measures[next.measure];
            const tone = bar?.tones.find((t) => t.midi === next.midi && value(t.offset) <= value(next.offset) &&
                value(next.offset) < value(add(t.offset, t.duration)));
            if (tone) next = { ...next, ...tone };
        }
        selected = next;
        if (next) {
            editedVoice = next.voice; measure.value = next.measure + 1; cursor = next.offset;
        }
        syncDuration();
        view.focus(next ?? (payload && { voice: editedVoice, measure: Number(measure.value) - 1, offset: cursor })); drawRoll();
    }
    const view = createScoreView({
        editorTools: controls,
        seekGrid: () => Number(grid.value),
        onSelect: (next) => {
            const playing = playbackActive;
            focusSelection(next); seekFromCursor();
            if (canEdit() && !playing && next.midi !== null) sound(next.midi);
        },
        onSeek: (next) => {
            editedVoice = next.voice; measure.value = next.measure + 1; cursor = ratio(Math.round(next.offset * Number(grid.value)), Number(grid.value));
            selected = undefined; focusSelection(undefined); seekFromCursor();
        },
        onChord: ({ measure, offset, chord }) => {
            enqueue(() => ({ action: 'chord', measure, offset, chord }));
        },
    });
    notation.append(view.element);

    function updateEditControls() {
        const enabled = canEdit();
        play.disabled = !enabled;
        voiceFilter.disabled = !enabled;
        append.disabled = !enabled;
        partOptions.hidden = !enabled || payload.voices.length > 1;
        updateNoteButtons();
    }

    function updateNoteButtons() {
        noteDown.disabled = noteUp.disabled = !canEdit() || selected?.midi == null;
        erase.disabled = !canEdit() || !selected;
    }

    function syncDuration() {
        duration.querySelector('[data-selected-duration]')?.remove();
        const length = selected?.duration?.join('/');
        if (length && !Array.from(duration.options).some(option => option.value === length)) {
            const option = html('option', duration, length);
            option.value = length;
            option.dataset.selectedDuration = '';
        }
        duration.value = length || inputDuration;
        updateNoteButtons();
    }

    function updateVoiceFilter() {
        const previous = voiceFilter.value;
        voiceFilter.replaceChildren();
        html('option', voiceFilter, msg('viewer.allVoices')).value = 'all';
        for (const voice of payload?.voices ?? []) html('option', voiceFilter, voice.name).value = voice.id;
        if (payload?.voices.some(voice => voice.id === previous)) voiceFilter.value = previous;
    }

    function accept(next) {
        payload = next;
        if (!next.voices.some(voice => voice.id === editedVoice)) editedVoice = next.voices[0].id;
        measure.max = currentVoice().measures.length;
        measure.value = Math.max(1, Math.min(Number(measure.value) || 1, Number(measure.max)));
        const bar = currentBar();
        if (value(cursor) > value(bar.duration)) cursor = bar.duration;
        updateVoiceFilter();
        view.update([next], { voiceFilter: voiceFilter.value });
        if (selected && selected.voice === editedVoice && selected.measure === Number(measure.value) - 1) {
            const tone = bar.tones.find((e) => e.midi === selected.midi && value(e.offset) === value(selected.offset));
            selected = tone ? { ...selected, ...tone } : undefined;
        } else selected = undefined;
        focusSelection(selected);
        displayPlayhead();
        const errors = next.messages.filter((m) => m.startsWith('ERROR'));
        updateEditControls();
        if (needsAbcRepair()) showScoreView('abc');
        message(errors.length ? errors.join(' · ') : msg('editor.studioApplied'), Boolean(errors.length));
        updateMode();
    }

    async function refresh() {
        const ticket = ++revision;
        payload = undefined; selected = undefined;
        updateEditControls();
        controller?.abort(); controller = new AbortController();
        message(msg('editor.refreshing'));
        try {
            const next = await request({ action: 'preview', abc: draft }, controller.signal);
            if (!destroyed && ticket === revision) accept(next);
        } catch (error) {
            if (error.name === 'AbortError' || ticket !== revision || destroyed) return;
            payload = undefined; selected = undefined; view.update([{ error: error.message, source: draft }]);
            drawRoll(); message(error.message, true);
        }
    }
    function cancelPending() {
        stopAudio();
        epoch++; revision++; clearTimeout(timer); controller?.abort();
        releaseKeyboard();
    }
    function enqueue(operation, after) {
        const currentEpoch = epoch;
        chain = chain.then(async () => {
            if (destroyed || currentEpoch !== epoch || !canEdit()) return;
            const action = operation();
            if (!action) return;
            const ticket = ++revision;
            controller?.abort(); controller = new AbortController();
            message(msg('editor.applying'));
            try {
                const next = await request({ ...action, abc: draft }, controller.signal);
                if (destroyed || currentEpoch !== epoch || ticket !== revision) return;
                setFollowInput(false);
                commit(next.source); accept(next); after?.(next);
            } catch (error) {
                if (error.name !== 'AbortError' && ticket === revision && !destroyed) message(error.message, true);
            }
        }).catch((error) => { if (!destroyed) message(msg('editor.error', { error: error.message }), true); });
    }
    function paintAction(midi, at = cursor, length = durationRatio(), target = { voice: editedVoice, measure: Number(measure.value) - 1 }) {
        const bar = payload?.voices.find((v) => v.id === target.voice)?.measures[target.measure];
        if (!bar || value(at) >= value(bar.duration)) { message(msg('editor.barEndHint')); return null; }
        const remaining = add(bar.duration, [-at[0], at[1]]);
        return { action: 'paint', voice: target.voice, measure: target.measure,
            offset: at, duration: value(length) <= value(remaining) ? length : remaining, midi };
    }
    function advanceCursor(action) {
        selected = undefined;
        editedVoice = action.voice; measure.value = action.measure + 1;
        measure.max = currentVoice().measures.length;
        cursor = add(action.offset, action.duration);
        if (value(cursor) >= value(currentBar().duration) && Number(measure.value) < Number(measure.max)) {
            measure.value = Number(measure.value) + 1; cursor = [0, 1];
        }
        focusSelection(undefined);
        seekFromCursor();
    }
    function enterPitch(midi) {
        if (!canEdit()) return;
        sound(midi);
        if (!writeMode.checked) return;
        let action;
        enqueue(() => { action = paintAction(midi); return action; }, () => {
            advanceCursor(action);
        });
    }
    function changePitch(delta) {
        if (!canEdit() || selected?.midi === null || !selected) return;
        const target = { ...selected };
        sound(Math.max(0, Math.min(127, target.midi + delta)));
        let action;
        enqueue(() => {
            const tone = payload?.voices.find((v) => v.id === target.voice)?.measures[target.measure].tones
                .find((t) => value(t.offset) === value(target.offset));
            const midi = (tone?.midi ?? target.midi) + delta;
            const painted = midi >= 0 && midi <= 127 ? paintAction(midi, target.offset, target.duration, target) : null;
            action = painted && { ...painted, action: 'move',
                oldOffset: target.offset, oldDuration: target.duration, erasePitch: tone?.midi ?? target.midi };
            return action;
        }, () => focusSelection(action));
    }

    function makeSvg(parent, tag, attrs, content) {
        const el = document.createElementNS(NS, tag);
        for (const [key, val] of Object.entries(attrs)) {
            if (val === undefined) continue;
            if (val && typeof val === 'object' && val.key) setTranslatedAttribute(el, key, val);
            else el.setAttribute(key, val);
        }
        if (content !== undefined) setContent(el, content);
        parent.append(el); return el;
    }
    const rollTrack = html('div', roll, undefined, 'roll-track');
    const rollRuler = html('div', rollTrack, undefined, 'roll-ruler');
    const rollNumbers = makeSvg(rollRuler, 'svg', { 'aria-hidden': 'true' });
    const rollKeys = makeSvg(rollTrack, 'svg', { class: 'roll-pitches', width: rollGutter, 'aria-hidden': 'true' });
    const rollSvg = makeSvg(rollTrack, 'svg', { class: 'roll-notes', role: 'group', 'aria-label': msg('editor.rollGrid') });
    const rollPlayhead = makeSvg(rollSvg, 'line', { y1: 0, stroke: '#e06e25', 'stroke-width': 1.5,
        'pointer-events': 'none', 'data-roll-playhead': '' });
    let rollLayout;
    let renderedLeft;
    let renderedRight;
    let rollScrollFrame = 0;
    let rollDrag;

    function updateRollSelection() {
        for (const note of rollSvg.querySelectorAll('[data-roll-note]')) {
            note.toggleAttribute('data-selected', Boolean(selected && selected.voice === editedVoice &&
                selected.measure === Number(note.dataset.measure) && selected.midi === Number(note.dataset.midi) &&
                selected.offset.join('/') === note.dataset.offset));
        }
    }

    function drawRoll() {
        if (roll.hidden || !roll.clientWidth) return;
        const part = currentVoice();
        const bar = currentBar();
        const unit = Number(grid.value);
        const firstKey = keyboardPitches[0], lastKey = keyboardPitches.at(-1);
        rollTrack.hidden = !bar || firstKey === undefined;
        if (rollTrack.hidden) { rollLayout = undefined; return; }

        if (rollLayout?.part !== part || rollLayout.unit !== unit ||
            rollLayout.firstKey !== firstKey || rollLayout.lastKey !== lastKey) {
            let firstMidi = firstKey, lastMidi = lastKey;
            for (const measure of part.measures) for (const tone of measure.tones) {
                if (tone.midi === null) continue;
                firstMidi = Math.min(firstMidi, tone.midi);
                lastMidi = Math.max(lastMidi, tone.midi);
            }
            const end = scoreEnd([part]);
            const scale = Math.min(unit * 32, 8_000_000 / end);
            const height = rollRulerHeight + (lastMidi - firstMidi + 1) * rollRowHeight;
            const recenter = rollLayout?.part.id !== part.id || rollLayout.firstMidi !== firstMidi || rollLayout.lastMidi !== lastMidi;
            rollLayout = { part, unit, firstKey, lastKey, firstMidi, lastMidi, end, scale, height };
            rollTrack.style.width = `${rollGutter + Math.ceil(end * scale)}px`;
            rollTrack.style.height = `${height}px`;
            rollKeys.setAttribute('height', height - rollRulerHeight);
            rollKeys.replaceChildren();
            for (let midi = lastMidi; midi >= firstMidi; midi--) {
                const y = (lastMidi - midi) * rollRowHeight;
                makeSvg(rollKeys, 'rect', { x: 0, y, width: rollGutter, height: rollRowHeight,
                    fill: isBlack(midi) ? '#e7edf4' : '#fff', stroke: '#dce4ee', 'stroke-width': .5 });
                makeSvg(rollKeys, 'text', { x: 5, y: y + 11, fill: '#41556c', 'font-size': 9 }, pitchName(midi));
            }
            if (recenter) {
                const pitches = bar.tones.filter(tone => tone.midi !== null).map(tone => tone.midi);
                const center = pitches.length ? (Math.min(...pitches) + Math.max(...pitches)) / 2 : (firstKey + lastKey) / 2;
                roll.scrollTop = rollRulerHeight + (lastMidi - center) * rollRowHeight - roll.clientHeight / 2;
            }
            renderedLeft = renderedRight = undefined;
        }

        const { firstMidi, lastMidi, end, scale, height } = rollLayout;
        const viewportWidth = roll.clientWidth;
        // Render the viewport and a buffer while the track holds the full score width.
        const left = Math.max(0, (Math.floor(roll.scrollLeft / viewportWidth) - 1) * viewportWidth);
        const right = Math.min(rollTrack.offsetWidth, left + 4 * viewportWidth);
        if (left !== renderedLeft || right !== renderedRight) {
            renderedLeft = left; renderedRight = right;
            const width = right - left;
            for (const [svg, svgHeight] of [[rollSvg, height], [rollNumbers, rollRulerHeight]]) {
                svg.replaceChildren();
                svg.style.left = `${left}px`;
                svg.setAttribute('width', width); svg.setAttribute('height', svgHeight);
                svg.setAttribute('viewBox', `${left} 0 ${width} ${svgHeight}`);
            }
            for (let midi = lastMidi; midi >= firstMidi; midi--) {
                const y = rollRulerHeight + (lastMidi - midi) * rollRowHeight;
                makeSvg(rollSvg, 'rect', { x: left, y, width, height: rollRowHeight,
                    fill: isBlack(midi) ? '#e7edf4' : '#fff', stroke: '#dce4ee', 'stroke-width': .5 });
            }
            const firstBar = barAt(part, Math.max(0, left - rollGutter) / scale);
            const lastBar = barAt(part, Math.max(0, right - rollGutter) / scale);
            const step = scale / unit;
            for (let index = firstBar.index; index <= lastBar.index; index++) {
                const measure = part.measures[index];
                const x = rollGutter + value(measure.onset) * scale;
                const columns = Math.ceil(value(measure.duration) * unit);
                const firstCol = Math.max(0, Math.ceil((left - x) / step));
                const lastCol = Math.min(columns - 1, Math.floor((right - x) / step));
                const columnStep = Math.max(1, Math.ceil(4 / step));
                for (let col = Math.ceil(firstCol / columnStep) * columnStep; col <= lastCol; col += columnStep) {
                    const tick = x + col * step;
                    const beat = (col * measure.meter[1]) % unit === 0;
                    makeSvg(rollSvg, 'line', { x1: tick, x2: tick, y1: rollRulerHeight, y2: height,
                        stroke: beat ? '#a6b6c9' : '#d7e0eb', 'data-roll-barline': col === 0 ? '' : undefined });
                    if (beat && col > 0 && scale >= 72) {
                        makeSvg(rollNumbers, 'text', { x: tick + 3, y: 16, fill: '#536a83', 'font-size': 10 },
                            String(col * measure.meter[1] / unit + 1));
                    }
                }
                makeSvg(rollNumbers, 'text', { x: x + 4, y: 16, 'data-roll-bar': index, 'font-size': 11 }, String(index + 1));
                for (const tone of measure.tones) {
                    if (tone.midi === null || tone.midi < firstMidi || tone.midi > lastMidi) continue;
                    const noteX = x + value(tone.offset) * scale;
                    const noteWidth = Math.max(3, value(tone.duration) * scale - 2);
                    if (noteX + noteWidth < left || noteX > right) continue;
                    const rect = makeSvg(rollSvg, 'rect', { x: noteX,
                        y: rollRulerHeight + 1 + (lastMidi - tone.midi) * rollRowHeight,
                        width: noteWidth, height: 12, rx: 2, fill: '#3b82c4', 'data-roll-note': '',
                        'data-measure': index, 'data-offset': tone.offset.join('/'),
                        'data-duration': tone.duration.join('/'), 'data-midi': tone.midi, role: 'button', tabindex: 0,
                        'aria-label': `${pitchName(tone.midi)} · ${tone.offset.join('/')} · ${tone.duration.join('/')}` });
                    makeSvg(rect, 'title', {}, msg('editor.dragHint', { pitch: pitchName(tone.midi) }));
                }
            }
            const endX = rollGutter + end * scale;
            makeSvg(rollSvg, 'line', { x1: endX, x2: endX, y1: rollRulerHeight, y2: height,
                stroke: '#a6b6c9', 'data-roll-barline': '' });
            rollPlayhead.setAttribute('y2', height);
            rollSvg.append(rollPlayhead);
        }
        updateRollSelection();
        drawRollPlayhead();
    }

    function rollPosition(event) {
        const svg = event.target.closest('.roll-ruler') ? rollNumbers : rollSvg;
        const point = svg.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
        const { x, y } = point.matrixTransform(svg.getScreenCTM().inverse());
        const { scale, firstMidi, lastMidi, unit } = rollLayout;
        const at = Math.max(0, x - rollGutter) / scale;
        const bar = barAt(currentVoice(), at);
        const col = Math.max(0, Math.min(Math.ceil(value(bar.duration) * unit) - 1,
            Math.floor((at - value(bar.onset)) * unit + 1e-8)));
        const midi = Math.max(firstMidi, Math.min(lastMidi, lastMidi - Math.floor((y - rollRulerHeight) / rollRowHeight)));
        return { bar, offset: ratio(col, unit), midi, x, ruler: svg === rollNumbers };
    }

    function seekRollPosition(pos) {
        measure.value = pos.bar.index + 1; cursor = pos.offset;
        focusSelection(undefined); seekFromCursor();
    }

    rollTrack.addEventListener('contextmenu', event => event.preventDefault());
    rollTrack.addEventListener('pointerdown', event => {
        if (!canEdit() || !rollLayout || (event.button !== 0 && event.button !== 2)) return;
        const note = event.target.closest('[data-roll-note]');
        const pos = rollPosition(event);
        if (playbackActive || pos.ruler) {
            seekRollPosition(pos);
            event.preventDefault(); return;
        }
        const original = note ? { voice: editedVoice, measure: Number(note.dataset.measure),
            offset: note.dataset.offset.split('/').map(Number), duration: note.dataset.duration.split('/').map(Number),
            midi: Number(note.dataset.midi) } : null;
        rollDrag = { original, x: event.clientX, y: event.clientY, erase: event.button === 2 || event.shiftKey,
            resize: note && pos.x > Number(note.getAttribute('x')) + Number(note.getAttribute('width')) - 7 };
        rollTrack.setPointerCapture(event.pointerId);
        event.preventDefault();
    });
    rollTrack.addEventListener('pointerup', event => {
        if (!rollDrag || !rollLayout) return;
        const drag = rollDrag; rollDrag = undefined;
        const pos = rollPosition(event);
        const moved = Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) > 4;
        const sel = drag.original;
        if (!sel) {
            seekRollPosition(pos);
            if (drag.erase) {
                const target = { voice: editedVoice, measure: pos.bar.index };
                enqueue(() => paintAction(null, pos.offset, durationRatio(), target));
            } else enterPitch(pos.midi);
            return;
        }
        focusSelection(sel); seekFromCursor(); sound(sel.midi);
        if (drag.erase) {
            enqueue(() => ({ ...paintAction(null, sel.offset, sel.duration, sel), action: 'erase', erasePitch: sel.midi }));
        } else if (moved) {
            const unit = rollLayout.unit;
            const target = drag.resize ? sel : { voice: sel.voice, measure: pos.bar.index };
            const offset = drag.resize ? sel.offset : pos.offset;
            const end = add(add(pos.bar.onset, pos.offset), [1, unit]);
            const start = add(currentVoice().measures[sel.measure].onset, sel.offset);
            const span = add(end, [-start[0], start[1]]);
            const length = drag.resize ? (value(span) > 0 ? span : [1, unit]) : sel.duration;
            const action = paintAction(drag.resize ? sel.midi : pos.midi, offset, length, target);
            if (action) enqueue(() => ({ ...action,
                action: action.measure === sel.measure ? 'move' : 'move_between_measures', erasePitch: sel.midi,
                oldMeasure: sel.measure, oldOffset: sel.offset, oldDuration: sel.duration }), () => {
                focusSelection(action); seekFromCursor();
            });
        }
    });
    rollTrack.addEventListener('pointercancel', () => { rollDrag = undefined; });
    roll.addEventListener('scroll', () => {
        if (rollScrollFrame) return;
        rollScrollFrame = requestAnimationFrame(() => { rollScrollFrame = 0; drawRoll(); });
    }, { passive: true });

    function drawKeyboard() {
        const width = keyboard.clientWidth;
        if (!width) return false;
        const whiteCount = Math.min(whiteNotes.length, Math.max(15, Math.ceil(width / 36)));
        const lastStart = whiteNotes.length - whiteCount;
        const first = Math.min(keyboardStart, lastStart);
        const firstMidi = whiteNotes[first];
        const lastMidi = whiteNotes[first + whiteCount - 1];
        keyboardRange.max = lastStart;
        keyboardRange.value = first;
        keyboardRange.setAttribute('aria-valuetext', `${pitchName(firstMidi)} – ${pitchName(lastMidi)}`);
        keyboardOverview.style.setProperty('--keyboard-window-left', `${100 * first / whiteNotes.length}%`);
        keyboardOverview.style.setProperty('--keyboard-window-width', `${100 * whiteCount / whiteNotes.length}%`);
        const middle = first + (whiteCount - 1) / 2;
        const middlePitch = (whiteNotes[Math.floor(middle)] + whiteNotes[Math.ceil(middle)]) / 2;
        computerStart = Math.round(middlePitch - computerKeyCenter);
        const layout = `${firstMidi}:${lastMidi}:${computerStart}`;
        if (layout === keyboardLayout) return false;
        keyboardLayout = layout;
        keyboardPitches = Array.from({ length: lastMidi - firstMidi + 1 }, (_, index) => firstMidi + index);
        keyboard.replaceChildren();
        pianoKeys.clear();
        const keys = html('div', keyboard, undefined, 'keys');
        keys.style.setProperty('--white-keys', whiteCount);
        let whites = 0;
        for (const midi of keyboardPitches) {
            const black = isBlack(midi);
            const key = html('button', keys, undefined, black ? 'black-key' : 'white-key');
            pianoKeys.set(midi, key);
            key.style.left = `${100 * (black ? whites - .31 : whites) / whiteCount}%`;
            setTranslatedAttribute(key, 'aria-label', msg('editor.pianoKey', { pitch: pitchName(midi) }));
            const computerKey = computerKeys[midi - computerStart];
            if (computerKey) html('span', key, computerKey.toUpperCase(), 'computer-key');
            if (!black) html('span', key, pitchName(midi), midi % 12 === 0 ? 'key-pitch octave-pitch' : 'key-pitch');
            key.toggleAttribute('data-first-key', midi === computerStart);
            if (computerKey) setTranslatedAttribute(key, 'title', msg('editor.computerKey', { pitch: pitchName(midi), key: computerKey.toUpperCase() }));
            else key.title = pitchName(midi);
            key.addEventListener('click', () => enterPitch(midi));
            if (!black) whites++;
        }
        showPressedKeys();
        return true;
    }
    function showKeyboardRange(first) {
        keyboardStart = Math.max(0, Math.min(Number(keyboardRange.max), Math.round(first)));
        drawKeyboard(); drawRoll();
    }
    const overviewPosition = event => {
        const rect = keyboardOverview.getBoundingClientRect();
        return (event.clientX - rect.left) * whiteNotes.length / rect.width;
    };
    let overviewGrip;
    keyboardRange.addEventListener('input', () => showKeyboardRange(keyboardRange.valueAsNumber));
    keyboardRange.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        event.preventDefault();
        keyboardRange.focus({ preventScroll: true });
        keyboardRange.setPointerCapture(event.pointerId);
        const at = overviewPosition(event);
        const current = keyboardRange.valueAsNumber;
        const windowWidth = whiteNotes.length - Number(keyboardRange.max);
        overviewGrip = at >= current && at <= current + windowWidth ? at - current : windowWidth / 2;
        showKeyboardRange(at - overviewGrip);
    });
    keyboardRange.addEventListener('pointermove', event => {
        if (overviewGrip !== undefined) showKeyboardRange(overviewPosition(event) - overviewGrip);
    });
    keyboardRange.addEventListener('lostpointercapture', () => { overviewGrip = undefined; });
    function setPlaybackActive(active) {
        if (active === playbackActive) return;
        playbackActive = active;
        root.dataset.playbackState = active ? 'playing' : 'stopped';
        element.dispatchEvent(new CustomEvent('playbackchange', { detail: active }));
    }
    function stopAudio(rememberPosition = true) {
        if (rememberPosition && playbackActive) playhead = playingPosition();
        scorePlayback.stop();
        setPlaybackActive(false);
        play.disabled = !canEdit();
        displayPlayhead();
    }
    function sound(midi) {
        void scorePlayback.sound(midi, error => message(msg('editor.previewError', { error: error.message }), true));
    }
    function playFromPlayhead() {
        if (!canEdit() || playbackActive) return;
        const voiceId = playbackVoice();
        const allVoices = !voiceId;
        const parts = allVoices ? payload.voices : [currentVoice()];
        const end = scoreEnd(parts);
        if (playhead >= end - 1e-8) playhead = 0;
        setPlaybackActive(true);
        play.disabled = true; displayPlayhead(true, true);
        message(msg(allVoices ? 'editor.playingAll' : 'editor.playingSelected'));
        void scorePlayback.play({
            score: payload, from: playhead, voiceId, referencePart: currentVoice(),
            onPosition(at) { playhead = at; displayPlayhead(true); },
            onEnd(at) {
                playhead = at; stopAudio(false); displayPlayhead(true, true);
                message(msg('editor.playEnd'));
            },
            onError(error) { stopAudio(); message(msg('editor.playbackError', { error: error.message }), true); },
        });
    }

    source.addEventListener('input', () => {
        cancelPending(); setFollowInput(false); commit(source.value);
        timer = setTimeout(refresh, 180);
    });
    load.addEventListener('click', () => {
        if (!inputSource) return;
        cancelPending(); playhead = 0; selected = undefined; cursor = [0, 1]; measure.value = 1; commit(inputSource); setFollowInput(true); updateMode(); refresh();
    });
    undo.addEventListener('click', () => {
        if (!past.length) return;
        cancelPending(); future.push(draft); commit(past.pop(), false); setFollowInput(false); refresh();
    });
    redo.addEventListener('click', () => {
        if (!future.length) return;
        cancelPending(); past.push(draft); commit(future.pop(), false); setFollowInput(false); refresh();
    });
    const changeBar = () => { selected = undefined; cursor = [0, 1]; measure.max = currentVoice()?.measures.length ?? 1;
        measure.value = Math.max(1, Math.min(Number(measure.value) || 1, Number(measure.max))); focusSelection(undefined); seekFromCursor(); };
    function changeVoice() {
        if (playbackActive) playhead = playingPosition();
        const bar = barAt(currentVoice(), playhead); if (!bar) return;
        measure.max = currentVoice().measures.length; measure.value = bar.index + 1;
        cursor = ratio(Math.round(Math.max(0, Math.min(value(bar.duration), playhead - value(bar.onset))) * Number(grid.value)), Number(grid.value));
        focusSelection(undefined); seekTo(playhead);
    }
    voiceFilter.addEventListener('change', () => {
        view.setVoiceFilter(voiceFilter.value);
        if (voiceFilter.value !== 'all') editedVoice = voiceFilter.value;
        changeVoice();
    });
    measure.addEventListener('change', changeBar);
    grid.addEventListener('change', drawRoll);
    addPart.addEventListener('click', () => enqueue(() => ({ action: 'add_voice', voice: editedVoice,
        name: partName.value.trim(), clef: partClef.value }), (next) => {
        voiceFilter.value = next.addedVoice;
        view.setVoiceFilter(next.addedVoice);
        partOptions.open = false;
        editedVoice = next.addedVoice; measure.value = 1; changeBar();
    }));
    append.addEventListener('click', () => enqueue(() => ({ action: 'append' }), () => { measure.value = Number(measure.max); changeBar(); }));
    noteDown.addEventListener('click', () => changePitch(-1)); noteUp.addEventListener('click', () => changePitch(1));
    duration.addEventListener('change', () => {
        if (!selected) { inputDuration = duration.value; return; }
        const target = { ...selected }; const length = durationRatio();
        let action;
        enqueue(() => {
            const painted = paintAction(target.midi, target.offset, length, target);
            action = painted && { ...painted, action: 'move',
                oldOffset: target.offset, oldDuration: target.duration, erasePitch: target.midi };
            return action;
        }, () => focusSelection(action));
    });
    erase.addEventListener('click', () => {
        const target = selected ? { ...selected } : { voice: editedVoice, measure: Number(measure.value) - 1, offset: cursor, duration: durationRatio() };
        enqueue(() => ({ ...paintAction(null, target.offset, target.duration, target), action: 'erase', erasePitch: target.midi }));
    });
    let scoreView = 'staff';
    function showScoreView(selectedView) {
        scoreView = selectedView;
        root.dataset.scoreView = scoreView;
        notation.hidden = scoreView !== 'staff';
        roll.hidden = scoreView !== 'roll';
        abcPanel.hidden = scoreView !== 'abc';
        if (scoreView === 'abc') releaseKeyboard();
        for (const [tab, mode] of [[staffTab, 'staff'], [rollTab, 'roll'], [abcTab, 'abc']]) {
            tab.setAttribute('aria-pressed', String(scoreView === mode));
        }
        if (!roll.hidden) drawRoll();
        displayPlayhead(true, true);
    }
    function setStudioHost(active) {
        if (active) closeDialog();
        element.toggleAttribute('data-studio-host', active);
    }
    staffTab.addEventListener('click', () => showScoreView('staff'));
    rollTab.addEventListener('click', () => showScoreView('roll'));
    abcTab.addEventListener('click', () => showScoreView('abc'));
    showScoreView(scoreView);
    play.addEventListener('click', playFromPlayhead); stop.addEventListener('click', () => {
        stopAudio(); displayPlayhead(true, true); message(msg('editor.stopped'));
    });
    root.addEventListener('keydown', (event) => {
        if (['TEXTAREA', 'INPUT', 'SELECT'].includes(event.target.tagName)) return;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); (event.shiftKey ? redo : undo).click(); return; }
        if (scoreView === 'abc') return;
        if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); erase.click(); return; }
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); changePitch(event.key === 'ArrowUp' ? 1 : -1); return; }
        const code = event.code?.startsWith('Key') ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
        const key = computerKeys.indexOf(code);
        if (key >= 0 && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            if (pressedKeys.has(code)) return;
            const midi = computerStart + key;
            pressedKeys.set(code, midi);
            showPressedKeys();
            enterPitch(midi);
        }
    });
    function showPressedKeys() {
        const pitches = new Set(pressedKeys.values());
        for (const [midi, key] of pianoKeys) key.toggleAttribute('data-key-held', pitches.has(midi));
    }
    function releaseKeyboard() {
        if (!pressedKeys.size) return;
        pressedKeys.clear();
        showPressedKeys();
    }
    root.addEventListener('keyup', (event) => {
        const code = event.code?.startsWith('Key') ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
        if (pressedKeys.delete(code)) showPressedKeys();
    });
    root.addEventListener('focusout', (event) => { if (!root.contains(event.relatedTarget)) releaseKeyboard(); });
    window.addEventListener('blur', releaseKeyboard);
    for (const type of ['pointerdown', 'keydown', 'wheel']) element.addEventListener(type, (event) => event.stopPropagation());
    const keyboardResize = new ResizeObserver(() => {
        if (destroyed) return;
        drawKeyboard(); drawRoll();
    });
    keyboardResize.observe(keyboard);
    updateVoiceFilter(); drawKeyboard(); updateEditControls(); updateMode();
    const unsubscribeLocale = onLocaleChange(() => {
        element.lang = getLocale();
        translateTree(shadow);
        if (dialog) translateTree(dialog);
    });
    return {
        element,
        attach(parent) { parent.append(dialog ? placeholder : element); },
        getDraft() { return draft; },
        rebind(callbacks) {
            onChange = callbacks.onChange;
            followInput = callbacks.followInput;
            setFollowInput = callbacks.setFollowInput;
            updateMode();
        },
        loadDraft(text) { cancelPending(); playhead = 0; selected = undefined; cursor = [0, 1]; measure.value = 1;
            commit(text, false); past.length = future.length = 0; updateMode(); refresh(); },
        resume() { updateMode(); if (!payload) void refresh(); },
        togglePlayback() { (playbackActive ? stop : play).click(); },
        onPlaybackChange(callback) {
            const listener = event => callback(event.detail);
            element.addEventListener('playbackchange', listener);
            callback(playbackActive);
            return () => element.removeEventListener('playbackchange', listener);
        },
        setStudioHost,
        suspend() { closeDialog(); cancelPending(); },
        update(results) {
            const result = results[0]; if (!result) return;
            const changedInput = inputSource && result.inputSource && inputSource !== result.inputSource;
            inputSource = result.inputSource ?? '';
            if (followInput() && result.followInput && inputSource && draft !== inputSource) {
                cancelPending(); playhead = 0; selected = undefined; cursor = [0, 1]; measure.value = 1; commit(inputSource); accept(result);
            }
            if (changedInput && !followInput() && !element.hasAttribute('data-studio-host')) message(msg('editor.newInput'));
            updateMode();
        },
        destroy() { unsubscribeLocale(); destroyed = true; keyboardResize.disconnect(); cancelAnimationFrame(rollScrollFrame);
            closeDialog(); cancelPending(); window.removeEventListener('blur', releaseKeyboard);
            scorePlayback.destroy(); view.destroy(); element.remove(); },
    };
}
