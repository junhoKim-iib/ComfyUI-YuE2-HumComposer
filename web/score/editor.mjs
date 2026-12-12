import { getLocale, t, msg, setDisabled, setDisabledHint, setContent, setTranslatedAttribute, translateTree, onLocaleChange } from '../i18n.mjs?v=20261211-studio';
import { bindInstrumentMenu } from './instruments.mjs?v=20261211-studio';
import { createScorePopup, createScoreView, drawRest, melodyDragType } from './renderer.mjs?v=20261211-studio';
import { applyScoreStyles } from './styles.mjs?v=20261211-studio';
import { createScorePlayback, scoreEnd as playbackEnd } from './playback.mjs?v=20261211-studio';
export { playbackClock, playbackTimeline } from './playback.mjs?v=20261211-studio';

const NS = 'http://www.w3.org/2000/svg';
const titleField = /^(\uFEFF?[ \t]*T:[ \t]*)([^%\r\n]*)/m;
export function isEmptyArrangement(abc) {
    return abc.trimEnd().endsWith('\n% Empty section arrangement') &&
        abc.split(/\r?\n/).every(line => /^(?:\s*$|\s*[A-Za-z]:|\s*%)/.test(line));
}

export function scoreTitle(abc) {
    return abc?.match(titleField)?.[2].trim() || '';
}

export function withScoreTitle(abc, name) {
    if (titleField.test(abc)) return abc.replace(titleField, (_, prefix, old) =>
        prefix + name + (old.match(/[ \t]+$/)?.[0] || ''));
    const newline = abc.includes('\r\n') ? '\r\n' : '\n';
    const index = abc.match(/^\uFEFF?[ \t]*X:[^\r\n]*(?:\r?\n|$)/m);
    const at = index ? index.index + index[0].length : Number(abc.startsWith('\uFEFF'));
    const separator = index && !index[0].endsWith('\n') ? newline : '';
    return abc.slice(0, at) + separator + 'T:' + name + newline + abc.slice(at);
}
const value = (n) => n[0] / n[1];
const gcd = (a, b) => b ? gcd(b, a % b) : Math.abs(a);
const ratio = (n, d = 1) => { const g = gcd(n, d); return [n / g, d / g]; };
const add = (a, b) => ratio(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const pitchName = (midi) => names[midi % 12] + (Math.floor(midi / 12) - 1);
const whiteKeyLetters = 'asdfghjkl';
// Q sits to the left of A, W between A and S, and so on.
const blackKeyLetters = 'qwertyuiop';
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
    applyScoreStyles(shadow, ['./score.css?v=bpm-key-style', './editor.css?v=score-start']);
    const root = html('div', shadow, undefined, 'editor');
    root.dataset.playbackState = 'stopped';
    root.tabIndex = 0;
    setTranslatedAttribute(root, 'aria-label', msg('editor.label'));
    const header = html('div', root, undefined, 'editor-header');
    const tabs = html('div', header, undefined, 'tabs');
    const sectionTab = html('button', tabs, msg('editor.sectionView'));
    sectionTab.hidden = true;
    const staffTab = html('button', tabs, msg('viewer.staff'));
    const rollTab = html('button', tabs, msg('editor.roll'));
    const abcTab = html('button', tabs, 'ABC');
    const viewTabs = [[sectionTab, 'sections'], [staffTab, 'staff'], [rollTab, 'roll'], [abcTab, 'abc']];
    function modeSelector(parent, name, label, choices) {
        const group = html('fieldset', parent, undefined, 'mode-segments');
        setTranslatedAttribute(group, 'aria-label', msg(label));
        for (const [value, caption] of choices) {
            const segment = html('label', group);
            const input = html('input', segment);
            Object.assign(input, { type: 'radio', name, value });
            input.checked = group.childElementCount === 1;
            html('span', segment, msg(caption));
        }
        return group;
    }
    const scoreMode = modeSelector(header, 'score-mode', 'editor.scoreMode',
        [['view', 'editor.view'], ['edit', 'editor.edit']]);
    scoreMode.hidden = true;
    for (const radio of scoreMode.querySelectorAll('input')) {
        radio.setAttribute('aria-controls', 'note-edit-actions score-keyboard-tools score-keyboard');
    }
    const actions = html('div', header, undefined, 'transport');
    const voiceFilter = html('select', actions);
    setTranslatedAttribute(voiceFilter, 'aria-label', msg('viewer.voice'));
    const instrument = html('select', actions);
    const unbindInstrument = bindInstrumentMenu(instrument);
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
    undo.setAttribute('data-history-control', '');
    redo.setAttribute('data-history-control', '');
    const play = transportButton('editor.play', '▶');
    const stop = transportButton('editor.stop', '■');
    const maximize = transportButton('editor.maximize', '⛶');
    maximize.classList.add('graph-control');
    const controls = html('div', root, undefined, 'toolbar edit-tools');
    const keyButton = html('button', controls, msg('editor.keyLabel', { key: '—' }), 'key-button');
    keyButton.type = 'button';
    keyButton.hidden = true;
    const bpmLabel = html('label', controls, 'BPM: ', 'bpm-label');
    const bpmInput = html('input', bpmLabel);
    Object.assign(bpmInput, { type: 'number', step: 'any', placeholder: '—' });
    bpmInput.setAttribute('aria-label', 'BPM');
    const bpmBeat = html('span', bpmLabel);
    html('span', controls, msg('editor.measure'));
    const measure = html('input', controls); measure.type = 'number'; measure.min = '1'; measure.value = '1';
    setTranslatedAttribute(measure, 'aria-label', msg('editor.editMeasure'));
    const editActions = html('div', controls, undefined, 'note-edit-actions');
    editActions.id = 'note-edit-actions';
    function toolButton(parent, key, icon) {
        const button = html('button', parent, icon, 'tool-icon');
        button.type = 'button';
        setTranslatedAttribute(button, 'aria-label', msg(key));
        setTranslatedAttribute(button, 'title', msg(key));
        return button;
    }
    const append = toolButton(editActions, 'editor.append', '▏+');
    const grid = html('select', editActions);
    setTranslatedAttribute(grid, 'aria-label', msg('editor.grid'));
    setTranslatedAttribute(grid, 'title', msg('editor.grid'));
    for (const den of [4, 8, 16, 32]) html('option', grid, '1/' + den).value = den;
    grid.value = '16';
    const entryTools = html('div', editActions, undefined, 'entry-tools');
    const inputMode = modeSelector(entryTools, 'entry-mode', 'editor.inputMode',
        [['note', 'editor.noteLabel'], ['rest', 'editor.restLabel']]);
    const restMode = () => inputMode.querySelector('[value=rest]').checked;
    const noteLength = html('div', entryTools, undefined, 'note-length');
    noteLength.setAttribute('role', 'group');
    setTranslatedAttribute(noteLength, 'aria-label', msg('editor.duration'));
    const lengthButtons = new Map();
    for (const [den, label] of [[1,'whole'],[2,'half'],[4,'quarter'],[8,'eighth'],[16,'sixteenth'],[32,'thirtySecond']]) {
        const button = toolButton(noteLength, 'duration.' + label);
        button.dataset.durationName = label;
        const svg = makeSvg(button, 'svg', { class: 'note-glyph', viewBox: '0 0 24 24', width: 21, height: 21, 'aria-hidden': 'true' });
        makeSvg(svg, 'ellipse', { cx: den === 1 ? 12 : 9, cy: den === 1 ? 12 : 18, rx: den === 1 ? 5 : 4,
            ry: 2.6, transform: den === 1 ? undefined : 'rotate(-18 9 18)', fill: den < 4 ? 'none' : 'currentColor', stroke: 'currentColor', 'stroke-width': 1.5 });
        if (den > 1) makeSvg(svg,'path',{ d:'M12.6 17V3', stroke:'currentColor','stroke-width':1.7 });
        for (let flag = 8, y = 3; flag <= den; flag *= 2, y += 3.6) {
            makeSvg(svg, 'path', { d: 'M13 ' + y + 'q6 3 4 7', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8 });
        }
        const restGlyph = makeSvg(button, 'svg', { class: 'rest-glyph', viewBox: den <= 2 ? '-12 4 24 24' : '-18 2 36 42',
            width: 21, height: 21, 'aria-hidden': 'true' });
        if (den <= 2) {
            // Whole rests hang from a line; half rests sit on it.
            const y = den === 1 ? 10 : 20;
            makeSvg(restGlyph, 'line', { x1: -9, x2: 9, y1: y, y2: y, stroke: 'currentColor' });
        }
        drawRest(restGlyph, 0, 0, { denominator: den }, 'currentColor');
        lengthButtons.set(den, button);
        button.onclick = () => changeDuration(den, dotted.getAttribute('aria-pressed') === 'true');
    }
    const dotted = toolButton(noteLength, 'editor.dotted', '•');
    const noteDown = toolButton(editActions, 'editor.noteDown', '↓½');
    const noteUp = toolButton(editActions, 'editor.noteUp', '↑½');
    const erase = toolButton(editActions, 'editor.deleteNote');
    const bin = makeSvg(erase, 'svg', {viewBox:'0 0 24 24', width:17, height:17, 'aria-hidden':'true'});
    makeSvg(bin, 'path', {d:'M4 6h16M9 6V3h6v3M7 6l1 15h8l1-15M10 9v8m4-8v8', fill:'none', stroke:'currentColor', 'stroke-width':1.7});
    let inputDuration = '1/8', activeDuration = inputDuration;
    dotted.onclick = () => {
        const den = [...lengthButtons].find(([,button]) => button.getAttribute('aria-pressed') === 'true')?.[0];
        if (den) changeDuration(den, dotted.getAttribute('aria-pressed') !== 'true');
    };
    const partOptions = html('details', editActions, undefined, 'part-options');
    html('summary', partOptions, msg('editor.addVoice'));
    const partFields = html('div', partOptions, undefined, 'part-fields');
    const partName = html('input', partFields); setTranslatedAttribute(partName, 'placeholder', msg('editor.partName')); partName.maxLength = 64;
    setTranslatedAttribute(partName, 'aria-label', msg('editor.partName'));
    const partClef = html('select', partFields); setTranslatedAttribute(partClef, 'aria-label', msg('editor.partClef'));
    html('option', partClef, msg('clef.treble')).value = 'treble';
    html('option', partClef, msg('clef.bass')).value = 'bass';
    const addPart = html('button', partFields, msg('editor.addVoice'));
    const keyPanel = html('form', root, undefined, 'key-popover');
    keyPanel.setAttribute('popover', 'auto');
    keyPanel.setAttribute('role', 'dialog');
    setTranslatedAttribute(keyPanel, 'aria-label', msg('editor.keyTitle'));
    keyButton.popoverTargetElement = keyPanel;
    html('strong', keyPanel, msg('editor.keyTitle'));
    const currentKeyText = html('span', keyPanel, undefined, 'key-current');
    function keyField(key, tag = 'select') {
        const label = html('label', keyPanel);
        html('span', label, msg('editor.' + key));
        return html(tag, label);
    }
    const targetKey = keyField('targetKey');
    const pitchClass = name => ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 })[name[0]]
        + (name.includes('#') ? 1 : name.includes('b') ? -1 : 0);
    for (const [group, names] of [
        ['majorKeys', 'C Db D Eb E F F# Gb G Ab A Bb B Cb C#'],
        ['minorKeys', 'Am Bbm Bm Cm C#m Dm D#m Ebm Em Fm F#m Gm G#m Abm A#m'],
    ]) {
        const optgroup = html('optgroup', targetKey);
        setTranslatedAttribute(optgroup, 'label', msg('editor.' + group));
        for (const name of names.split(' ')) html('option', optgroup, name).value = name;
    }
    const keyMode = keyField('operation');
    for (const [id, key] of [['transpose','transposeNotes'],['signature','signatureOnly'],['shift_pitch','pitchOnly']]) {
        html('option', keyMode, msg('editor.' + key)).value = id;
    }
    const shift = keyField('semitones', 'input');
    Object.assign(shift, { type: 'number', min: '-24', max: '24', step: '1', value: '1' });
    const keyScope = keyField('applyTo');
    for (const [id, key] of [['score','entireScore'],['section','sectionRange'],['remaining','fromBar']]) {
        html('option', keyScope, msg('editor.' + key)).value = id;
    }
    const keyApply = html('button', keyPanel, msg('editor.applyShift'));
    keyApply.type = 'submit';
    function updateKeyPanel(reset = false) {
        const bar = currentBar();
        const bars = currentVoice()?.measures;
        const start = keyScope.value === 'score' ? bars?.[0] : keyScope.value === 'section' ? bars?.find(b => b.section === bar?.section) : bar;
        const key = start?.key || '';
        if (reset) targetKey.value = key;
        const pitchOnly = keyMode.value === 'shift_pitch';
        targetKey.parentElement.hidden = pitchOnly;
        keyScope.parentElement.hidden = pitchOnly;
        shift.parentElement.hidden = !pitchOnly;
        const delta = keyMode.value === 'signature' ? 0 : (pitchClass(targetKey.value) - pitchClass(key) + 18) % 12 - 6;
        const interval = !pitchOnly && key && targetKey.value ? ' · ' + t('editor.semitones') + ' ' + (delta > 0 ? '+' : '') + delta : '';
        currentKeyText.textContent = t('editor.currentKey') + ' · ' + (key || '—') + interval;
        const changeReason = pitchOnly ? !shift.valueAsNumber && 'shift' : targetKey.value === key && 'differentKey';
        setDisabled(keyApply, scoreReason() || changeReason);
    }
    keyButton.addEventListener('click', () => updateKeyPanel(true));
    keyMode.onchange = () => updateKeyPanel();
    keyScope.onchange = () => updateKeyPanel(true);
    targetKey.onchange = shift.oninput = () => updateKeyPanel();
    keyPanel.addEventListener('keydown', event => {
        event.stopPropagation();
        if (event.key === 'Escape') { event.preventDefault(); keyPanel.hidePopover(); keyButton.focus(); }
    });
    keyPanel.addEventListener('submit', event => {
        event.preventDefault();
        if (!editing || keyApply.disabled) return;
        const action = keyMode.value === 'shift_pitch' ? { action: 'shift_pitch', semitones: shift.valueAsNumber }
            : { action: 'change_key', targetKey: targetKey.value, operation: keyMode.value,
                scope: keyScope.value, measure: Number(measure.value) - 1 };
        enqueue(() => action, () => { keyPanel.hidePopover(); keyButton.focus(); });
    });
    const sectionPane = html('div', root, undefined, 'section-pane');
    html('slot', sectionPane).name = 'score-sections';
    const notation = html('div', root, undefined, 'notation');
    const roll = html('div', root, undefined, 'roll'); roll.hidden = true;
    const pianoDivider = html('div', root, undefined, 'piano-divider');
    const pianoToggle = html('button', pianoDivider, undefined, 'piano-toggle');
    pianoToggle.type = 'button';
    pianoToggle.setAttribute('aria-controls', 'score-keyboard-tools score-keyboard');
    const chevron = makeSvg(pianoToggle, 'svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' });
    makeSvg(chevron, 'path', { d: 'm5 8 5 5 5-5', fill: 'none', stroke: 'currentColor',
        'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    let pianoCollapsed = false;
    const keyboardBar = html('div', root, undefined, 'toolbar keyboard-tools');
    const keyboardMode = modeSelector(keyboardBar, 'keyboard-mode', 'editor.keyboardMode',
        [['play', 'editor.keyboardPlay'], ['write', 'editor.keyboardWrite']]);
    const writeMode = keyboardMode.querySelector('[value=write]');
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
    keyboardBar.id = 'score-keyboard-tools';
    keyboard.id = 'score-keyboard';
    let editing = true;
    const abcPanel = html('div', root, undefined, 'abc-panel');
    const inputTools = html('div', abcPanel, undefined, 'toolbar graph-control input-tools');
    inputTools.hidden = true;
    const mode = html('span', inputTools, undefined, 'mode');
    const load = html('button', inputTools, msg('editor.load'));
    const source = html('textarea', abcPanel); source.spellcheck = false;
    setTranslatedAttribute(source, 'aria-label', msg('editor.abc'));
    const status = html('div', root, undefined, 'status'); status.setAttribute('role', 'status');
    const operationMessage = html('div', status, msg('editor.loading'));
    operationMessage.toggleAttribute('data-routine-message', true);
    const validationReport = html('div', status, msg('validation.checking'), 'validation-report');
    let validationState = 'validating';
    let draft = initialAbc;
    let documentState = draft?.trim() ? 'opening' : 'empty';
    source.value = draft;
    let payload;
    function scoreReason() {
        if (!payload) {
            if (!draft?.trim() || isEmptyArrangement(draft)) return 'emptyScore';
            return validationState === 'error' ? 'previewFailed' : 'loadingScore';
        }
        return payload.messages.some(message => message.startsWith('ERROR')) && 'scoreErrors';
    }
    function continuationReason() {
        if (!payload) return scoreReason();
        if (payload.source !== draft) return 'loadingScore';
        const hasNotes = payload.voices.some(voice => voice.measures.some(bar => bar.tones.some(tone => tone.midi != null)));
        return !hasNotes && (scoreReason() || 'draftNotes');
    }
    const canEdit = () => !scoreReason();
    const needsAbcRepair = () => payload?.messages.some(message =>
        /\[(polyphonic_melody|unsupported_voice|chord_voice|unsupported_chord)\]/.test(message));
    let inputSource = '';
    let editedVoice = '';
    let selected;
    let cursor = [0, 1];
    let firstComputerWhite;
    const computerPitches = new Map();
    let keyboardPitches = [];
    let keyboardLayout = '';
    let epoch = 0;
    let revision = 0;
    let previewTimer;
    let controller;
    let chain = Promise.resolve();
    let destroyed = false;
    const past = [];
    const future = [];
    const scorePlayback = createScorePlayback();
    let playbackActive = false;
    let sectionPosition = null;
    let playhead = 0;
    let melodyLibrary, libraryHome;
    const librarySlot = document.createElement('slot');
    librarySlot.name = 'melody-library';
    const popup = createScorePopup(root, (expanded, dialog) => {
        // Project the existing Studio sidebar into the modal so its form and drag handlers stay live.
        if (expanded && melodyLibrary) {
            libraryHome = melodyLibrary.parentElement;
            melodyLibrary.slot = librarySlot.name;
            element.append(melodyLibrary);
            dialog.append(librarySlot);
        } else if (libraryHome) {
            libraryHome.append(melodyLibrary);
            melodyLibrary.removeAttribute('slot');
            librarySlot.remove();
            libraryHome = undefined;
        }
        updateExpandButton(expanded);
        maximize.classList.toggle('graph-control', !expanded);
        view.setExpanded(expanded);
    }, () => {
        if (scoreView === 'staff') return view.preserveBarPosition();
        if (scoreView !== 'roll' || !rollLayout || !roll.clientWidth) return;
        const left = roll.scrollLeft, top = roll.scrollTop;
        const cursorX = playhead * rollLayout.scale;
        const width = roll.clientWidth - rollGutter;
        const fraction = width > 0 ? (cursorX - left) / width : -1;
        return () => {
            roll.scrollLeft = fraction >= 0 && fraction <= 1 ? cursorX - fraction * (roll.clientWidth - rollGutter) : left;
            roll.scrollTop = top;
            drawRoll();
        };
    });
    const pressedKeys = new Map();
    const pianoKeys = new Map();

    function updateExpandButton(expanded) {
        const label = msg(expanded ? 'editor.close' : 'editor.maximize');
        setTranslatedAttribute(maximize, 'aria-label', label);
        setTranslatedAttribute(maximize, 'title', label);
        maximize.firstElementChild.textContent = expanded ? '×' : '⛶';
    }
    maximize.addEventListener('click', () => popup.toggle(maximize, 'editor.dialog'));

    function currentVoice() { return payload?.voices.find((v) => v.id === editedVoice); }
    function currentBar() { return currentVoice()?.measures[Number(measure.value) - 1]; }
    function updateBarInfo() {
        setContent(keyButton, msg('editor.keyLabel', { key: currentBar()?.key || '—' }));
        updateBpm();
    }
    function tempoAtCursor() {
        const bars = currentVoice()?.measures;
        const current = Number(measure.value) - 1;
        for (let i = current; bars && i >= 0; i--) {
            const change = bars[i]?.events.findLast(event => event.kind === 'tempo' &&
                (i < current || value(event.offset) <= value(cursor)));
            if (change) return change.text;
        }
        return payload?.tempo;
    }
    function updateBpm() {
        const [beat, rate] = (tempoAtCursor() || '').split(' = ');
        const [n, d = 1] = (rate || '').split('/').map(Number);
        const bpm = rate ? String(n / d) : '';
        bpmBeat.textContent = beat && beat !== '1/4' ? ` (${beat})` : '';
        if (!bpmTarget) bpmInput.value = bpm;
    }
    let bpmTarget;
    bpmInput.onfocus = () => {
        bpmTarget = { measure: Number(measure.value) - 1, offset: cursor, initial: bpmInput.value };
    };
    bpmInput.onkeydown = event => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') bpmTarget = undefined;
        bpmInput.blur();
    };
    bpmInput.onblur = () => {
        const target = bpmTarget, bpm = bpmInput.value;
        bpmTarget = undefined;
        const invalid = bpmInput.validity.badInput || bpm !== target?.initial &&
            (!/^\d+(?:\.\d+)?$/.test(bpm) || !(bpmInput.valueAsNumber > 0));
        updateBpm();
        if (!target || !canEdit()) return;
        if (invalid) { message(msg('editor.invalidBpm'), true); return; }
        if (bpm !== target.initial) enqueue(() => ({ action: 'change_bpm', bpm, measure: target.measure, offset: target.offset }), undefined, { requiresEditMode: false });
    };
    function durationRatio() { return activeDuration.split('/').map(Number); }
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
    function updateSectionPosition(bar) {
        if (!bar && !sectionPosition) return;
        if (bar && sectionPosition && sectionPosition.id === bar.section &&
            sectionPosition.index === bar.index && sectionPosition.playing === playbackActive) return;
        sectionPosition = bar ? { id: bar.section, index: bar.index, playing: playbackActive } : null;
        element.dispatchEvent(new CustomEvent('sectionpositionchange', { bubbles: true, detail: sectionPosition }));
    }
    function displayPlayhead(follow = false, force = false) {
        if (!payload || destroyed) return;
        playhead = Math.max(0, Math.min(scoreEnd(), playhead));
        const bar = barAt(currentVoice(), playhead);
        updateSectionPosition(bar);
        if (!bar) return;
        if (follow && Number(measure.value) !== bar.index + 1) {
            measure.value = bar.index + 1; cursor = [0, 1]; selected = undefined;
            updateBarInfo();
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
    function message(text, error = false, routine = false) {
        setContent(operationMessage, text);
        operationMessage.classList.toggle('error', error);
        operationMessage.toggleAttribute('data-routine-message', routine);
    }
    function showValidation(state, detail) {
        validationState = state;
        setContent(validationReport, detail);
        view.setValidation(element.hasAttribute('data-studio-host') ? state : null);
    }
    function updateMode() {
        inputTools.hidden = !inputSource;
        setContent(mode, followInput() && inputSource ? msg('editor.followInput') : msg('editor.draftOutput'));
        setDisabled(undo, !past.length && 'noUndo');
        setDisabled(redo, !future.length && 'noRedo');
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
        element.dispatchEvent(new Event('scoredraftchange', { bubbles: true }));
    }
    function focusSelection(next, reveal = true) {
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
        if (element.hasAttribute('data-studio-host')) {
            element.dispatchEvent(new CustomEvent('placementvoice', { bubbles: true, detail: editedVoice }));
        }
        updateBarInfo();
        syncDuration();
        view.focus(next ?? (payload && { voice: editedVoice, measure: Number(measure.value) - 1, offset: cursor }), reveal); drawRoll();
    }
    const view = createScoreView({
        editorTools: controls,
        onOpen: () => element.dispatchEvent(new Event('openscorefile', { bubbles: true })),
        wheelTarget: root,
        onExpand: button => popup.toggle(button),
        canDropMelody: () => editing && canEdit() && element.hasAttribute('data-studio-host'),
        onMelodyDrop(id, voice, measure) {
            if (editing && element.hasAttribute('data-studio-host')) {
                element.dispatchEvent(new CustomEvent('melodydrop', { bubbles: true, detail: { id, voice, measure } }));
            }
        },
        seekGrid: () => Number(grid.value),
        onSelect: (next) => {
            const playing = playbackActive;
            if (editing && restMode() && !playing && canEdit()) {
                enterRest(next.offset, next);
                return;
            }
            focusSelection(next); seekFromCursor();
            if (canEdit() && !playing && next.midi !== null) sound(next.midi);
        },
        onSeek: (next) => {
            const at = ratio(Math.round(next.offset * Number(grid.value)), Number(grid.value));
            if (editing && restMode() && !playbackActive && canEdit()) {
                enterRest(at, next);
                return;
            }
            editedVoice = next.voice; measure.value = next.measure + 1; cursor = at;
            selected = undefined; focusSelection(undefined); seekFromCursor();
        },
        onChord: ({ measure, offset, chord }) => {
            enqueue(() => ({ action: 'chord', measure, offset, chord }));
        },
    });
    notation.append(view.element);

    function updateEditControls() {
        const reason = scoreReason();
        for (const control of [play, stop, voiceFilter, instrument, append, measure, bpmInput, ...pianoKeys.values()]) setDisabled(control, reason);
        if (keyPanel.matches(':popover-open')) updateKeyPanel();
        partOptions.hidden = Boolean(reason) || payload.voices.length > 1;
        setDisabled(keyButton, reason || (!editing && 'editMode'));
        updateNoteButtons();
        element.dispatchEvent(new Event('scoreavailabilitychange', { bubbles: true }));
    }

    function updateNoteButtons() {
        const reason = scoreReason();
        const noteReason = reason || (selected?.midi == null && 'selectNote');
        setDisabled(noteDown, noteReason || (selected.midi === 0 && 'lowestPitch'));
        setDisabled(noteUp, noteReason || (selected.midi === 127 && 'highestPitch'));
        setDisabled(erase, noteReason);
        setDisabled(inputMode, reason);
    }

    function syncDuration() {
        activeDuration = (!restMode() && selected?.duration?.join('/')) || inputDuration;
        const [n, d] = durationRatio();
        let matched = false;
        for (const [den, button] of lengthButtons) {
            const active = n / d === 1 / den || n / d === 1.5 / den;
            button.setAttribute('aria-pressed', String(active));
            matched ||= active;
        }
        setDisabled(dotted, !matched && 'noteLength');
        dotted.setAttribute('aria-pressed', String(matched && n === 3));
        updateNoteButtons();
    }

    function updateVoiceFilter() {
        const previous = voiceFilter.value;
        voiceFilter.replaceChildren();
        html('option', voiceFilter, msg('viewer.allVoices')).value = 'all';
        for (const voice of payload?.voices ?? []) html('option', voiceFilter, voice.name).value = voice.id;
        if (payload?.voices.some(voice => voice.id === previous)) voiceFilter.value = previous;
    }

    function accept(next, keepPage = false) {
        documentState = 'open';
        if (next.emptyArrangement) {
            payload = undefined; selected = undefined; view.update([]); drawRoll();
            updateSectionPosition(null);
            showValidation(null, ''); updateEditControls(); updateMode(); message('');
            element.dispatchEvent(new CustomEvent('scorepreview', { bubbles: true, detail: next }));
            return;
        }
        payload = next;
        if (!keepPage) rollLayout = undefined;
        if (!next.voices.some(voice => voice.id === editedVoice)) editedVoice = next.voices[0].id;
        measure.max = currentVoice().measures.length;
        measure.value = Math.max(1, Math.min(Number(measure.value) || 1, Number(measure.max)));
        const bar = currentBar();
        if (value(cursor) > value(bar.duration)) cursor = bar.duration;
        updateVoiceFilter();
        view.update([next], { voiceFilter: voiceFilter.value, keepPage });
        if (selected && selected.voice === editedVoice && selected.measure === Number(measure.value) - 1) {
            const tone = bar.tones.find((e) => e.midi === selected.midi && value(e.offset) === value(selected.offset));
            selected = tone ? { ...selected, ...tone } : undefined;
        } else selected = undefined;
        focusSelection(selected, !keepPage);
        displayPlayhead();
        const errors = next.messages.filter((m) => m.startsWith('ERROR'));
        updateEditControls();
        if (needsAbcRepair()) showScoreView('abc');
        const validation = next.validation;
        if (validation) showValidation(validation.state, validation.details.join('\n') || msg('validation.passed'));
        else showValidation('error', msg('validation.unavailable'));
        message(errors.length ? errors.join(' · ') : msg('editor.studioApplied'), Boolean(errors.length), true);
        updateMode();
        element.dispatchEvent(new CustomEvent('scorepreview', { bubbles: true, detail: next }));
    }

    async function refresh(keepPage = true) {
        const ticket = ++revision;
        payload = undefined; selected = undefined;
        updateSectionPosition(null);
        bpmTarget = undefined;
        updateBpm();
        controller?.abort();
        if (!draft?.trim()) {
            if (documentState === 'opening') documentState = 'empty';
            updateEditControls();
            view.update([]);
            showValidation(null, '');
            drawRoll();
            message('');
            return;
        }
        controller = new AbortController();
        showValidation('validating', msg('validation.checking'));
        updateEditControls();
        message(msg('editor.refreshing'), false, true);
        try {
            const next = await request({ action: 'preview', abc: draft }, controller.signal);
            if (!destroyed && ticket === revision) accept(next, keepPage);
        } catch (error) {
            if (error.name === 'AbortError' || ticket !== revision || destroyed) return;
            documentState = 'open';
            payload = undefined; selected = undefined; view.update([{ error: error.message, source: draft }]);
            showValidation('error', error.message);
            updateEditControls();
            drawRoll(); message(error.message, true, true);
        }
    }
    function cancelPending() {
        stopAudio();
        epoch++; revision++; clearTimeout(previewTimer); controller?.abort();
        releaseKeyboard();
    }
    function enqueue(operation, after, { requiresEditMode = true, allowUnavailableScore = false } = {}) {
        const currentEpoch = epoch;
        const operationResult = chain.then(async () => {
            if (destroyed || currentEpoch !== epoch || (requiresEditMode && !editing) || (!allowUnavailableScore && !canEdit())) return;
            const action = operation();
            if (!action) return;
            // A delayed ABC preview would abort this edit or replace its result.
            clearTimeout(previewTimer);
            const ticket = ++revision;
            controller?.abort(); controller = new AbortController();
            showValidation('validating', msg('validation.checking'));
            message(msg('editor.applying'), false, true);
            try {
                const next = await request({ ...action, abc: draft }, controller.signal);
                if (destroyed || (requiresEditMode && !editing) || currentEpoch !== epoch || ticket !== revision) return;
                setFollowInput(false);
                commit(next.source); accept(next, true); after?.(next);
                return true;
            } catch (error) {
                if (error.name !== 'AbortError' && ticket === revision && !destroyed) throw error;
            } finally {
                if (!destroyed && ticket === revision && validationState === 'validating' && payload?.validation) {
                    showValidation(payload.validation.state, payload.validation.details.join('\n') || msg('validation.passed'));
                }
            }
        });
        chain = operationResult.catch(error => { if (!destroyed) message(error.message, true); });
        return operationResult;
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
    function enterRest(at, target) {
        const length = durationRatio();
        let action;
        enqueue(() => { action = paintAction(null, at, length, target); return action; }, () => advanceCursor(action));
    }
    function enterPitch(midi) {
        if (!canEdit()) return;
        if (editing && writeMode.checked && restMode()) {
            enterRest();
            return;
        }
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
        }, () => focusSelection(action, false));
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
        const firstKey = keyboardPitches[0] ?? 48, lastKey = keyboardPitches.at(-1) ?? 72;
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
            const sameRange = rollLayout?.part.id === part.id && rollLayout.firstKey === firstKey && rollLayout.lastKey === lastKey;
            const previousTop = sameRange ? roll.scrollTop + (lastMidi - rollLayout.lastMidi) * rollRowHeight : undefined;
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
            if (sameRange) {
                roll.scrollTop = previousTop;
            } else {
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
    function rollDropBar(event) {
        if (!editing || !canEdit() || !rollLayout || !element.hasAttribute('data-studio-host') ||
            !event.dataTransfer.types.includes(melodyDragType)) return;
        const pos = rollPosition(event);
        if (pos.x >= rollGutter && pos.x < rollGutter + rollLayout.end * rollLayout.scale) return pos.bar;
    }
    rollTrack.addEventListener('dragover', event => {
        if (!rollDropBar(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
    });
    rollTrack.addEventListener('drop', event => {
        const bar = rollDropBar(event);
        if (!bar) return;
        event.preventDefault();
        element.dispatchEvent(new CustomEvent('melodydrop', { bubbles: true, detail: {
            id: event.dataTransfer.getData(melodyDragType), voice: editedVoice, measure: bar.index,
        } }));
    });

    rollTrack.addEventListener('contextmenu', event => event.preventDefault());
    rollTrack.addEventListener('pointerdown', event => {
        if (!canEdit() || !rollLayout || (event.button !== 0 && event.button !== 2)) return;
        const note = event.target.closest('[data-roll-note]');
        const pos = rollPosition(event);
        if (!editing || playbackActive || pos.ruler) {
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
        if (restMode() && !drag.erase) {
            if (!moved && pos.x >= rollGutter && pos.x < rollGutter + rollLayout.end * rollLayout.scale) {
                enterRest(pos.offset, { voice: editedVoice, measure: pos.bar.index });
            }
            return;
        }
        if (!sel) {
            seekRollPosition(pos);
            if (drag.erase) {
                const target = { voice: editedVoice, measure: pos.bar.index };
                enqueue(() => paintAction(null, pos.offset, durationRatio(), target));
            } else {
                sound(pos.midi);
                const action = paintAction(pos.midi, pos.offset, durationRatio(), { voice: editedVoice, measure: pos.bar.index });
                if (action) enqueue(() => action, () => { focusSelection(action); seekFromCursor(); });
            }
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
        const centerInset = Math.round((whiteCount - 1) / 2 - (whiteKeyLetters.indexOf('f') + .5));
        firstComputerWhite ??= Math.min(whiteNotes.indexOf(48), lastStart) + centerInset;
        const first = Math.max(0, Math.min(firstComputerWhite - centerInset, lastStart));
        const firstMidi = whiteNotes[first];
        const lastMidi = whiteNotes[first + whiteCount - 1];
        const lastComputerWhite = firstComputerWhite + whiteKeyLetters.length - 1;
        keyboardRange.max = whiteNotes.length - whiteKeyLetters.length;
        keyboardRange.value = firstComputerWhite;
        keyboardRange.setAttribute('aria-valuetext', `${pitchName(whiteNotes[firstComputerWhite])} – ${pitchName(whiteNotes[lastComputerWhite])}`);
        keyboardOverview.style.setProperty('--keyboard-window-left', `${100 * firstComputerWhite / whiteNotes.length}%`);
        keyboardOverview.style.setProperty('--keyboard-window-width', `${100 * whiteKeyLetters.length / whiteNotes.length}%`);
        const layout = `${firstMidi}:${lastMidi}:${firstComputerWhite}`;
        if (layout === keyboardLayout) return false;
        keyboardLayout = layout;
        keyboardPitches = Array.from({ length: lastMidi - firstMidi + 1 }, (_, index) => firstMidi + index);
        keyboard.replaceChildren();
        pianoKeys.clear();
        computerPitches.clear();
        const keys = html('div', keyboard, undefined, 'keys');
        keys.style.setProperty('--white-keys', whiteCount);
        let whites = 0;
        for (const midi of keyboardPitches) {
            const black = isBlack(midi);
            const key = html('button', keys, undefined, black ? 'black-key' : 'white-key');
            pianoKeys.set(midi, key);
            key.style.left = `${100 * (black ? whites - .31 : whites) / whiteCount}%`;
            setTranslatedAttribute(key, 'aria-label', msg('editor.pianoKey', { pitch: pitchName(midi) }));
            const letterIndex = first + whites - firstComputerWhite;
            const computerKey = (black ? blackKeyLetters : whiteKeyLetters)[letterIndex];
            if (computerKey) computerPitches.set(computerKey, midi);
            if (computerKey) html('span', key, computerKey.toUpperCase(), 'computer-key');
            if (!black) html('span', key, pitchName(midi), midi % 12 === 0 ? 'key-pitch octave-pitch' : 'key-pitch');
            key.toggleAttribute('data-first-key', computerKey === 'a');
            if (computerKey) setTranslatedAttribute(key, 'title', msg('editor.computerKey', { pitch: pitchName(midi), key: computerKey.toUpperCase() }));
            else key.title = pitchName(midi);
            setDisabled(key, scoreReason());
            key.addEventListener('click', () => enterPitch(midi));
            if (!black) whites++;
        }
        showPressedKeys();
        return true;
    }
    function showKeyboardRange(first) {
        firstComputerWhite = Math.max(0, Math.min(Number(keyboardRange.max), Math.round(first)));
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
        const label = msg(active ? 'editor.pause' : 'editor.play');
        setTranslatedAttribute(play, 'aria-label', label);
        setTranslatedAttribute(play, 'title', label);
        play.firstElementChild.textContent = active ? '⏸︎' : '▶';
        element.dispatchEvent(new CustomEvent('playbackchange', { detail: active }));
    }
    function stopAudio(rememberPosition = true) {
        if (rememberPosition && playbackActive) playhead = playingPosition();
        scorePlayback.stop();
        setPlaybackActive(false);
        for (const control of [play, stop]) setDisabled(control, scoreReason());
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
        displayPlayhead(true, true);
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
        showValidation('validating', msg('validation.checking'));
        previewTimer = setTimeout(refresh, 180);
    });
    load.addEventListener('click', () => {
        if (!inputSource) return;
        cancelPending(); playhead = 0; selected = undefined; cursor = [0, 1]; measure.value = 1; commit(inputSource); setFollowInput(true); updateMode(); refresh(false);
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
        voiceFilter.value = 'all';
        view.setVoiceFilter('all');
        partOptions.open = false;
        editedVoice = next.addedVoice; measure.value = 1; changeBar();
    }));
    append.addEventListener('click', () => enqueue(() => ({ action: 'append' }), () => { measure.value = Number(measure.max); changeBar(); }));
    noteDown.addEventListener('click', () => changePitch(-1)); noteUp.addEventListener('click', () => changePitch(1));
    function changeDuration(den, dot) {
        const length = ratio(dot ? 3 : 1, dot ? den * 2 : den);
        if (!selected || restMode()) { inputDuration = length.join('/'); syncDuration(); return; }
        const target = { ...selected };
        let action;
        enqueue(() => {
            const painted = paintAction(target.midi, target.offset, length, target);
            action = painted && { ...painted, action: 'move',
                oldOffset: target.offset, oldDuration: target.duration, erasePitch: target.midi };
            return action;
        }, () => focusSelection(action, false));
    }
    function setRestMode(enabled) {
        inputMode.querySelector(enabled ? '[value=rest]' : '[value=note]').checked = true;
        noteLength.toggleAttribute('data-rest-mode', enabled);
        setTranslatedAttribute(noteLength, 'aria-label', msg(enabled ? 'editor.restDuration' : 'editor.duration'));
        for (const button of lengthButtons.values()) {
            const label = msg((enabled ? 'restDuration.' : 'duration.') + button.dataset.durationName);
            setTranslatedAttribute(button, 'aria-label', label);
            setTranslatedAttribute(button, 'title', label);
        }
        const dotLabel = msg(enabled ? 'editor.dottedRest' : 'editor.dotted');
        setTranslatedAttribute(dotted, 'aria-label', dotLabel);
        setTranslatedAttribute(dotted, 'title', dotLabel);
    }
    inputMode.addEventListener('change', event => {
        const enabled = event.target.value === 'rest';
        if (enabled) inputDuration = activeDuration;
        setRestMode(enabled);
        focusSelection(undefined);
    });
    erase.addEventListener('click', () => {
        const target = selected ? { ...selected } : { voice: editedVoice, measure: Number(measure.value) - 1, offset: cursor, duration: durationRatio() };
        enqueue(() => ({ ...paintAction(null, target.offset, target.duration, target), action: 'erase', erasePitch: target.midi }));
    });
    let scoreView = 'staff';
    let studioView;
    function showScoreView(selectedView) {
        scoreView = selectedView;
        if (element.hasAttribute('data-studio-host')) studioView = selectedView;
        root.dataset.scoreView = scoreView;
        sectionPane.hidden = scoreView !== 'sections';
        notation.hidden = scoreView !== 'staff';
        roll.hidden = scoreView !== 'roll';
        abcPanel.hidden = scoreView !== 'abc';
        if (scoreView === 'abc' || scoreView === 'sections') releaseKeyboard();
        for (const [tab, mode] of viewTabs) {
            tab.setAttribute('aria-pressed', String(scoreView === mode));
        }
        if (!roll.hidden) drawRoll();
        displayPlayhead(true, true);
        if (element.hasAttribute('data-studio-host')) element.dispatchEvent(new Event('scoreviewchange', { bubbles: true }));
    }
    function setStudioHost(active, library) {
        popup.close();
        melodyLibrary = active ? library : undefined;
        element.toggleAttribute('data-studio-host', active);
        view.setValidation(active ? validationState : null);
        sectionTab.hidden = !active;
        if (active) showScoreView(studioView ?? (draft.trim() ? 'sections' : 'staff'));
        else if (scoreView === 'sections') showScoreView('staff');
        scoreMode.hidden = !active;
        setEditing(!active);
    }
    function updatePianoVisibility() {
        const inStudio = element.hasAttribute('data-studio-host');
        pianoDivider.hidden = !inStudio || !editing;
        const expanded = !inStudio || !pianoCollapsed;
        keyboardBar.hidden = keyboard.hidden = !editing || !expanded;
        pianoToggle.setAttribute('aria-expanded', String(expanded));
        const label = msg(expanded ? 'editor.collapsePiano' : 'editor.expandPiano');
        setTranslatedAttribute(pianoToggle, 'aria-label', label);
        setTranslatedAttribute(pianoToggle, 'title', label);
    }
    pianoToggle.addEventListener('click', () => {
        pianoCollapsed = !pianoCollapsed;
        updatePianoVisibility();
    });
    updatePianoVisibility();
    function setEditing(enabled) {
        editing = enabled;
        setRestMode(false);
        scoreMode.querySelector(enabled ? '[value=edit]' : '[value=view]').checked = true;
        keyButton.hidden = !element.hasAttribute('data-studio-host');
        keyPanel.hidePopover();
        updateEditControls();
        element.dispatchEvent(new Event('editmodechange', { bubbles: true }));
        updatePianoVisibility();
        for (const section of [editActions, undo, redo]) section.hidden = !enabled;
        source.readOnly = !enabled;
        setDisabledHint(source, !enabled && 'editMode');
        rollDrag = undefined;
        releaseKeyboard();
        view.element.toggleAttribute('data-edit-score-title', enabled && element.hasAttribute('data-studio-host'));
        view.setChordEditing(enabled);
    }
    scoreMode.addEventListener('change', event => setEditing(event.target.value === 'edit'));
    for (const [tab, mode] of viewTabs) {
        tab.dataset.scoreMode = mode;
        tab.addEventListener('click', () => showScoreView(mode));
    }
    showScoreView(scoreView);
    play.addEventListener('click', () => {
        if (playbackActive) {
            stopAudio();
            message(msg('editor.paused'));
        } else playFromPlayhead();
    });
    stop.addEventListener('click', () => {
        playhead = 0;
        stopAudio(false);
        displayPlayhead(true, true);
        message(msg('editor.stopped'));
    });
    root.addEventListener('keydown', (event) => {
        if (!editing) return;
        const code = event.code?.startsWith('Key') ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
        if (event.target === keyboardRange) {
            if (!computerPitches.has(code)) return;
        } else if (['TEXTAREA', 'INPUT', 'SELECT'].includes(event.target.tagName)) return;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); (event.shiftKey ? redo : undo).click(); return; }
        if (scoreView === 'abc' || scoreView === 'sections') return;
        if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); erase.click(); return; }
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); changePitch(event.key === 'ArrowUp' ? 1 : -1); return; }
        const midi = computerPitches.get(code);
        if (midi !== undefined && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            if (pressedKeys.has(code)) return;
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
    });
    return {
        element,
        attach(parent) { if (element.parentNode !== parent) parent.append(element); popup.restore(); },
        getDraft() { return draft; },
        rename(name) {
            const abc = withScoreTitle(draft, name);
            if (abc === draft) return;
            cancelPending(); setFollowInput(false); commit(abc); void refresh();
        },
        sectionPosition() { return sectionPosition; },
        inSectionView() { return scoreView === 'sections'; },
        sectionPreview() { return payload?.source === draft ? payload : undefined; },
        sectionError() { return validationState === 'error' ? validationReport.textContent : ''; },
        documentState() { return documentState; },
        sectionHistory() { return { undo: past.length > 0, redo: future.length > 0 }; },
        restoreSection(direction) { (direction === 'undo' ? undo : redo).click(); },
        editSection(action, expected) {
            return enqueue(() => {
                if (draft !== expected) throw Error(t('editor.sectionChanged'));
                return { ...action, action: 'section_edit' };
            }, undefined, { requiresEditMode: false, allowUnavailableScore: true });
        },
        seekToBar(index) {
            if (!currentVoice()?.measures[index]) return;
            measure.value = index + 1;
            changeBar();
        },
        openSectionPart(id, index) {
            if (!payload?.voices.some(v => v.id === id)) return;
            setEditing(true); editedVoice = id;
            voiceFilter.value = id; view.setVoiceFilter(id);
            measure.value = index + 1; changeBar(); showScoreView('staff');
        },
        placementReason() { return !editing ? 'editMode' : scoreReason(); },
        continuationReason,
        hasDraftNotes() { return !continuationReason(); },
        closeOverview() { popup.close(); },
        whenEditsSettled() { return chain; },
        rebind(callbacks) {
            onChange = callbacks.onChange;
            followInput = callbacks.followInput;
            setFollowInput = callbacks.setFollowInput;
            updateMode();
        },
        loadDraft(text, { opening = false } = {}) {
            cancelPending(); playhead = 0; selected = undefined; cursor = [0, 1]; measure.value = 1;
            documentState = text.trim() ? 'opening' : 'empty';
            commit(text, false); past.length = future.length = 0; updateMode(); refresh(false);
            if (opening) {
                studioView = text.trim() ? 'sections' : 'staff';
                if (element.hasAttribute('data-studio-host')) showScoreView(studioView);
            }
        },
        resume() { updateMode(); if (!payload || payload.source !== draft || validationState === 'validating') void refresh(); },
        togglePlayback() { play.click(); },
        onPlaybackChange(callback) {
            const listener = event => callback(event.detail);
            element.addEventListener('playbackchange', listener);
            callback(playbackActive);
            return () => element.removeEventListener('playbackchange', listener);
        },
        setStudioHost,
        setEditing,
        placementVoices() { return { voices: payload?.voices ?? [], selected: editedVoice }; },
        selectPlacementVoice(id) {
            if (!payload?.voices.some(voice => voice.id === id)) return;
            editedVoice = id;
            if (voiceFilter.value !== 'all' && voiceFilter.value !== id) {
                voiceFilter.value = 'all';
                view.setVoiceFilter('all');
            }
            changeVoice();
        },
        isEditing() { return editing && element.hasAttribute('data-studio-host'); },
        insertMelody(melody, sourceVoice, barIndex, targetVoice = editedVoice) {
            if (!editing || !element.hasAttribute('data-studio-host')) throw Error(t('editor.enableEdit'));
            if (!canEdit()) throw Error(status.textContent);
            return enqueue(() => ({ action: 'insert_melody', melody, sourceVoice, voice: targetVoice, measure: barIndex }),
                () => { editedVoice = targetVoice; measure.value = barIndex + 1; changeBar(); });
        },
        suspend() { keyPanel.hidePopover(); popup.close(); cancelPending(); },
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
        destroy() { unbindInstrument(); unsubscribeLocale(); destroyed = true; keyboardResize.disconnect(); cancelAnimationFrame(rollScrollFrame);
            popup.close(); cancelPending(); window.removeEventListener('blur', releaseKeyboard);
            scorePlayback.destroy(); view.destroy(); element.remove(); },
    };
}
