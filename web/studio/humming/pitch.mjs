import { setDisabled, t } from '../../i18n.mjs?v=20261211-studio';
import { formatTime, clamp } from './playback.mjs';

const pitchNames = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const pitchInset = { left: 36, right: 18, top: 10, bottom: 20 };
const blackKeys = new Set([1, 3, 6, 8, 10]);

function pitchName(midi) {
    const note = Math.round(midi);
    return pitchNames[(note % 12 + 12) % 12] + (Math.floor(note / 12) - 1);
}

export function mountPitchGraph(root, tr, previewTranscript) {
    const find = selector => root.querySelector(selector);
    const pitch = find('[data-hum-pitch]');
    const pitchGraph = find('[data-hum-pitch-graph]'), pitchReadout = find('[data-hum-pitch-note]');
    const pitchMessage = find('[data-hum-pitch-message]');
    const pitchScoreLegend = find('[data-hum-score-legend]');
    const estimate = find('[data-hum-estimate]');
    const pitchTools = [...pitchGraph.querySelectorAll('[data-hum-pitch-tool]')];
    const pitchReset = pitchGraph.querySelector('[data-hum-pitch-reset]');
    setDisabled(pitchReset, 'noMelody');
    let pitchTranscript, pitchNote, duration;
    let pitchLimits, pitchView, pitchDrag, pitchTool = 'zoom';

    function reset(reason) {
        duration = undefined;
        pitchTranscript = pitchNote = undefined;
        pitchLimits = pitchView = pitchDrag = undefined;
        pitch.removeAttribute('data-dragging');
        setPitchTool('zoom');
        pitchReadout.hidden = true;
        refreshPitchLayers(reason);
    }

    function update(seconds, transcript, signal) {
        const unchanged = duration === seconds && pitchTranscript?.abc === transcript?.abc &&
            (!transcript?.timeline || pitchTranscript?.timeline === transcript.timeline);
        if (unchanged) return;
        duration = seconds;
        pitchTranscript = transcript && { ...transcript };
        highlightPitch();
        if (pitchTranscript?.abc && !pitchTranscript.timeline) {
            void restorePitchNotes(pitchTranscript, signal);
        }
        refreshPitchLayers();
    }

    async function restorePitchNotes(view, signal) {
        try {
            const { timeline } = await previewTranscript(view.abc, signal);
            if (signal.aborted || pitchTranscript !== view) return;
            view.timeline = timeline;
        } catch (error) {
            if (signal.aborted || pitchTranscript !== view) return;
            view.previewError = error.message;
        }
        refreshPitchLayers();
    }

    function refreshPitchLayers(reason = 'transcribeFirst') {
        const timeline = pitchTranscript?.timeline;
        const scoreNotes = timeline?.notes ?? [];
        const visible = Boolean(duration && scoreNotes.length);
        const abc = pitchTranscript?.abc ?? '';
        const key = /^K:\s*([^%\r\n]+)/m.exec(abc)?.[1]?.trim();
        const tempo = /^Q:\s*([^%\r\n]+)/m.exec(abc)?.[1]?.trim();
        estimate.textContent = [key && 'K: ' + key, tempo && 'Q: ' + tempo].filter(Boolean).join(' · ');
        estimate.toggleAttribute('data-ready', Boolean(estimate.textContent));
        pitch.hidden = !visible;
        pitchMessage.hidden = visible;
        const pitchReason = !visible && reason;
        const loading = !visible && (reason === 'loadingAudio' || Boolean(pitchTranscript && !timeline && !pitchTranscript.previewError));
        pitchMessage.toggleAttribute('data-loading', loading);
        pitch.setAttribute('aria-busy', String(loading));
        for (const tool of pitchTools) setDisabled(tool, pitchReason);
        pitchScoreLegend.hidden = !scoreNotes.length;
        if (!visible) {
            pitchLimits = pitchView = undefined;
            setDisabled(pitchReset, pitchReason);
            pitchMessage.textContent = !duration || !pitchTranscript ? t('disabled.' + pitchReason) :
                pitchTranscript?.previewError ?
                tr('저장된 채보를 표시할 수 없습니다. ', 'Could not display the saved transcription. ') + pitchTranscript.previewError :
                !timeline ? tr('저장된 채보를 불러오는 중입니다.', 'Loading saved transcription…') :
                tr('피아노롤에 표시할 채보 음표가 없습니다.', 'No transcribed notes are available for the piano roll.');
            return;
        }
        const end = Math.max(duration, timeline?.duration ?? 0);
        const { low, high } = pitchRangeForTime(0, end, 5) ?? { low: 59.5, high: 64.5 };
        pitchLimits = { start: 0, end, low, high };
        const zoomed = pitchView && !pitchReset.disabled && pitchView.end <= end && pitchView.low >= low && pitchView.high <= high;
        setPitchView(zoomed ? pitchView : pitchLimits);
    }

    function pitchRangeForTime(start, end, minimumLanes) {
        let lowest = Infinity, highest = -Infinity;
        for (const note of pitchTranscript?.timeline?.notes ?? []) {
            if (note.start >= end) break;
            if (note.start + note.duration <= start) continue;
            lowest = Math.min(lowest, note.midi);
            highest = Math.max(highest, note.midi);
        }
        if (lowest === Infinity) return;
        const middle = Math.round((lowest + highest) / 2);
        return {
            low: Math.min(Math.floor(lowest) - .5, middle - minimumLanes / 2),
            high: Math.max(Math.ceil(highest) + .5, middle + minimumLanes / 2),
        };
    }

    function pitchBounds() {
        const rect = pitch.getBoundingClientRect();
        return { rect, width: rect.width - pitchInset.left - pitchInset.right,
            height: rect.height - pitchInset.top - pitchInset.bottom };
    }

    function setPitchView(view) {
        pitchView = view;
        const fits = view.start === 0 && view.end === pitchLimits.end && view.low === pitchLimits.low && view.high === pitchLimits.high;
        setDisabled(pitchReset, fits && 'pitchFits');
        drawPitch();
    }

    function setPitchTool(tool) {
        pitchTool = tool;
        pitch.toggleAttribute('data-panning', tool === 'pan');
        for (const button of pitchTools) button.setAttribute('aria-pressed', String(button.dataset.humPitchTool === tool));
    }

    function drawPitch() {
        if (!pitchView) return;
        const { rect: { width, height }, width: plotWidth, height: plotHeight } = pitchBounds();
        const { left, right, top, bottom } = pitchInset;
        if (plotWidth <= 0 || plotHeight <= 0) return;
        const ratio = window.devicePixelRatio || 1;
        const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
        if (pitch.width !== pixelWidth || pitch.height !== pixelHeight) {
            pitch.width = pixelWidth;
            pitch.height = pixelHeight;
        }
        const ctx = pitch.getContext('2d');
        ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
        ctx.clearRect(0, 0, width, height);
        const notes = pitchTranscript?.timeline?.notes ?? [];
        const { start, end, low, high } = pitchView;
        const x = time => left + (time - start) / (end - start) * plotWidth;
        const y = midi => top + (high - midi) / (high - low) * plotHeight;
        const style = getComputedStyle(pitch);
        const color = token => style.getPropertyValue(token).trim();
        const laneHeight = plotHeight / (high - low);
        const pitchStep = Math.max(1, Math.ceil(12 / laneHeight));
        const timeDivisions = plotWidth >= 320 ? 4 : 2;
        ctx.strokeStyle = color('--studio-divider');
        ctx.lineWidth = 1;
        ctx.font = `11px ${style.fontFamily}`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'right';
        ctx.beginPath();
        ctx.moveTo(0, top);
        ctx.lineTo(width - right, top);
        for (let midi = Math.floor(low + .5); midi - .5 < high; midi++) {
            const row = y(midi);
            const rowTop = Math.max(top, row - laneHeight / 2);
            const rowEnd = Math.min(height - bottom, row + laneHeight / 2);
            const isBlack = blackKeys.has((midi % 12 + 12) % 12);
            if (isBlack) {
                ctx.fillStyle = color('--studio-surface');
                ctx.fillRect(left, rowTop, plotWidth, rowEnd - rowTop);
            }
            ctx.fillStyle = color(isBlack ? '--studio-well' : '--studio-active');
            ctx.fillRect(0, rowTop, left - (isBlack ? 7 : 1), rowEnd - rowTop);
            ctx.moveTo(0, rowEnd);
            ctx.lineTo(width - right, rowEnd);
            if (midi % pitchStep === 0 && row >= top && row <= height - bottom) {
                ctx.fillStyle = color('--studio-muted');
                ctx.fillText(pitchName(midi), left - 9, row);
            }
        }
        ctx.textAlign = 'center';
        ctx.fillStyle = color('--studio-muted');
        for (let tick = 0; tick <= timeDivisions; tick++) {
            const time = start + tick / timeDivisions * (end - start);
            const column = x(time);
            ctx.moveTo(column, top);
            ctx.lineTo(column, height - bottom);
            const fine = (end - start) / timeDivisions < 1;
            const label = time >= 60 ? formatTime(time).slice(0, fine ? 8 : 5) : Number(time.toFixed(fine ? 2 : 1)) + 's';
            ctx.fillText(label, Math.max(left, Math.min(width - right - 1, column)), height - 8);
        }
        ctx.stroke();

        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, plotWidth, plotHeight);
        ctx.clip();
        ctx.fillStyle = color('--studio-accent');
        ctx.globalAlpha = .72;
        const blockHeight = Math.max(1, laneHeight - 2);
        for (const note of notes) {
            if (note.start + note.duration < start || note.start > end || note.midi + .5 <= low || note.midi - .5 >= high) continue;
            ctx.fillRect(x(note.start), y(note.midi) - blockHeight / 2, note.duration * plotWidth / (end - start), blockHeight);
        }
        ctx.globalAlpha = 1;
        if (pitchNote) {
            ctx.strokeStyle = color('--studio-accent-hover');
            ctx.lineWidth = 1;
            ctx.strokeRect(x(pitchNote.start), y(pitchNote.midi) - blockHeight / 2,
                pitchNote.duration * plotWidth / (end - start), blockHeight);
        }
        if (pitchDrag?.mode === 'zoom' && pitchDrag.moved) {
            const from = pitchDrag.from.x;
            const to = clamp(pitchDrag.toX, plotWidth);
            ctx.fillStyle = color('--studio-accent');
            ctx.globalAlpha = .23;
            ctx.fillRect(left + Math.min(from, to), top, Math.abs(to - from), plotHeight);
            ctx.globalAlpha = 1;
        }
        ctx.restore();
    }

    function highlightPitch(note) {
        if (note === pitchNote) return;
        pitchNote = note;
        pitchReadout.hidden = !note;
        pitchReadout.value = note ? pitchName(note.midi) + ' · ' + formatTime(note.start) : '';
        drawPitch();
    }

    function pointAtPitch(event) {
        if (!pitchView) return;
        const bounds = pitchBounds();
        const { x, y } = pitchDragPoint(event, bounds);
        if (bounds.width <= 0 || x < 0 || x > bounds.width || y < 0 || y > bounds.height) { highlightPitch(); return; }
        const time = pitchView.start + x / bounds.width * (pitchView.end - pitchView.start);
        const row = Math.round(pitchView.high - y / bounds.height * (pitchView.high - pitchView.low));
        let scoreNote;
        for (const note of pitchTranscript?.timeline?.notes ?? []) {
            if (note.start > time) break;
            if (time >= note.start + note.duration) continue;
            if (!scoreNote || Math.abs(note.midi - row) < Math.abs(scoreNote.midi - row)) scoreNote = note;
        }
        highlightPitch(scoreNote);
    }

    function pitchDragPoint(event, bounds) {
        return {
            x: event.clientX - bounds.rect.left - pitchInset.left,
            y: event.clientY - bounds.rect.top - pitchInset.top,
        };
    }

    function zoomTimeAndNotesAt(view, timeAnchor, noteAnchor, factor) {
        const span = view.end - view.start;
        const size = fitTimeSpan(span * factor);
        const time = fitTimeWindow(view.start + (span - size) * timeAnchor, size);
        setPitchView({ ...time, ...fitNoteWindow(view, noteAnchor, factor) });
    }

    function fitTimeSpan(span) {
        const minimum = Math.min(pitchLimits.end, .08);
        return span >= pitchLimits.end - 1e-8 ? pitchLimits.end : Math.max(minimum, span);
    }

    function fitTimeWindow(origin, size) {
        const maximumStart = pitchLimits.end - size;
        const start = clamp(origin, maximumStart);
        return { start, end: start === maximumStart ? pitchLimits.end : start + size };
    }

    function applyTimeSelection(drag, width) {
        const from = drag.from.x / width, to = clamp(drag.toX, width) / width;
        const view = drag.view;
        const span = view.end - view.start;
        const factor = to > from ? to - from : 1 / (from - to);
        const size = fitTimeSpan(span * factor);
        const origin = to > from ? view.start + from * span : view.start - to * size;
        const time = fitTimeWindow(origin, size);
        const range = size === pitchLimits.end ? pitchLimits : pitchRangeForTime(time.start, time.end, 3);
        const low = range ? Math.max(pitchLimits.low, range.low) : view.low;
        const high = range ? Math.min(pitchLimits.high, range.high) : view.high;
        setPitchView({ ...time, low, high });
    }

    function fitNoteWindow(view, anchor, factor) {
        const lanes = view.high - view.low;
        if (lanes * factor >= pitchLimits.high - pitchLimits.low - 1e-8) {
            return { low: pitchLimits.low, high: pitchLimits.high };
        }
        const size = Math.max(3, lanes * factor);
        const maximumLow = pitchLimits.high - size;
        const low = Math.max(pitchLimits.low, Math.min(maximumLow, view.low + (lanes - size) * (1 - anchor)));
        return { low, high: low === maximumLow ? pitchLimits.high : low + size };
    }

    function dragPitch(event) {
        if (pitchDrag?.pointer !== event.pointerId) {
            if (!pitchDrag) pointAtPitch(event);
            return;
        }
        const bounds = pitchBounds();
        if (!pitchLimits || bounds.width <= 0 || bounds.height <= 0) return;
        const { x, y } = pitchDragPoint(event, bounds);
        const { view, from, mode } = pitchDrag;
        const dx = x - from.x, dy = y - from.y;
        if (!pitchDrag.moved && Math.abs(mode === 'pitch' ? dy : dx) < 4 && (mode !== 'pan' || Math.abs(dy) < 4)) return;
        pitchDrag.moved = true;
        if (mode === 'zoom') {
            pitchDrag.toX = x;
            drawPitch();
            return;
        }
        if (mode === 'pitch') {
            setPitchView({ ...view, ...fitNoteWindow(view, from.y / bounds.height, Math.exp(3 * dy / bounds.height)) });
            return;
        }
        const span = view.end - view.start, lanes = view.high - view.low;
        const maximumStart = Math.max(0, pitchLimits.end - span);
        const start = clamp(view.start - dx / bounds.width * span, maximumStart);
        const low = Math.min(pitchLimits.high - lanes,
            Math.max(pitchLimits.low, view.low + Math.round(dy / bounds.height * lanes)));
        setPitchView({ start, end: start === maximumStart ? pitchLimits.end : start + span, low, high: low + lanes });
    }

    function finishPitchDrag(event) {
        if (pitchDrag?.pointer !== event.pointerId) return;
        if (event.type === 'pointerup') dragPitch(event);
        const drag = pitchDrag;
        pitchDrag = undefined;
        pitch.removeAttribute('data-dragging');
        if (event.type === 'pointerup') {
            if (!drag.moved) pointAtPitch(event);
            else if (drag.mode === 'zoom') {
                const bounds = pitchBounds();
                if (bounds.width > 0 && bounds.height > 0 &&
                    Math.abs(clamp(drag.toX, bounds.width) - drag.from.x) >= 4) applyTimeSelection(drag, bounds.width);
            }
        }
        if (drag.mode === 'zoom') drawPitch();
    }

    function focusPitchNote(direction) {
        if (!pitchView) return;
        const { low, high, start, end } = pitchView;
        const visible = pitchTranscript?.timeline?.notes.filter(note =>
            note.midi > low && note.midi < high && note.start <= end && note.start + note.duration > start);
        if (visible?.length) {
            const selected = visible.indexOf(pitchNote);
            const note = visible[clamp(selected + direction, visible.length - 1)];
            highlightPitch(note);
            return;
        }

    }

    for (const button of pitchTools) {
        button.addEventListener('click', () => setPitchTool(button.dataset.humPitchTool));
    }
    pitchReset.addEventListener('click', () => {
        if (!pitchLimits) return;
        highlightPitch();
        setPitchView(pitchLimits);
    });
    pitch.addEventListener('pointerdown', event => {
        if (!pitchView || pitchDrag || ![0, 1, 2].includes(event.button)) return;
        const bounds = pitchBounds();
        const from = pitchDragPoint(event, bounds);
        if (from.x > bounds.width || from.y < 0 || from.y > bounds.height) return;
        const mode = event.shiftKey || event.button !== 0 || pitchTool === 'pan' ? 'pan' : from.x < 0 ? 'pitch' : 'zoom';
        pitchDrag = { pointer: event.pointerId, mode, view: pitchView, from };
        pitch.setPointerCapture(event.pointerId);
        pitch.toggleAttribute('data-dragging', mode === 'pan');
        highlightPitch();
        if (event.button !== 0) event.preventDefault();
    });
    pitch.addEventListener('contextmenu', event => { if (event.button === 2) event.preventDefault(); });
    pitch.addEventListener('pointermove', dragPitch);
    pitch.addEventListener('wheel', event => {
        if (!pitchView || pitchDrag || !event.deltaY) return;
        const bounds = pitchBounds();
        const { x, y } = pitchDragPoint(event, bounds);
        if (bounds.width <= 0 || bounds.height <= 0) return;
        event.preventDefault();
        const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.width : 1;
        const factor = Math.exp(event.deltaY * units / 300);
        highlightPitch();
        const noteAnchor = clamp(y / bounds.height, 1);
        if (x < 0) setPitchView({ ...pitchView, ...fitNoteWindow(pitchView, noteAnchor, factor) });
        else zoomTimeAndNotesAt(pitchView, clamp(x / bounds.width, 1), noteAnchor, factor);
    }, { passive: false });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) pitch.addEventListener(event, finishPitchDrag);
    pitch.addEventListener('pointerleave', event => { if (!pitchDrag && event.pointerType !== 'touch') highlightPitch(); });
    pitch.addEventListener('focus', () => { if (!pitchDrag && !pitchNote) focusPitchNote(1); });
    pitch.addEventListener('blur', () => highlightPitch());
    pitch.addEventListener('keydown', event => {
        if (!pitchView || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        focusPitchNote(event.key === 'ArrowLeft' ? -1 : 1);
    });

    function observe() {
        const resize = new ResizeObserver(drawPitch);
        resize.observe(pitch);
        return () => resize.disconnect();
    }

    return { reset, update, observe };
}
