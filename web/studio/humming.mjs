import { downloadBlob } from './file_actions.mjs';
import { setDisabled, t } from '../i18n.mjs?v=20261211-studio';
import { savePreferences } from './preferences.mjs?v=20261211-studio';
import { editChannels, encodeWav } from '../audio/humming_dsp.mjs?v=score-notes';

const sectionLabels = {
    intro: ['인트로', 'Intro'], verse: ['벌스', 'Verse'], 'pre-chorus': ['프리코러스', 'Pre-Chorus'],
    chorus: ['코러스', 'Chorus'], bridge: ['브리지', 'Bridge'], outro: ['아웃트로', 'Outro'],
};
export const hummingSectionName = (section, tr) => Object.hasOwn(sectionLabels, section) ? tr(...sectionLabels[section]) : section;
const pitchNames = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const pitchInset = { left: 36, right: 18, top: 10, bottom: 20 };
const blackKeys = new Set([1, 3, 6, 8, 10]);

function pitchName(midi) {
    const note = Math.round(midi);
    return pitchNames[(note % 12 + 12) % 12] + (Math.floor(note / 12) - 1);
}


export function hummingWorkspace(tr, icon) {
    const button = (action, label, hidden = false) => `<button type="button" class="${['record', 'begin', 'stop', 'save'].includes(action) ? 'primary' : 'secondary'}" data-hum-action="${action}"${hidden ? ' hidden' : ''}>${label}</button>`;
    const settingsPopover = (kind, label, fields) => `
        <button type="button" class="humming-settings-button" popovertarget="humming-${kind}-settings"
            aria-haspopup="dialog" aria-label="${label}" title="${label}">${icon('tools')}</button>
        <div id="humming-${kind}-settings" class="humming-settings-popover" popover
            role="dialog" aria-labelledby="humming-${kind}-settings-title">
            <h3 id="humming-${kind}-settings-title">${label}</h3>
            <div class="settings-fields">${fields}</div>
        </div>`;
    const editButton = (action, label, symbol = action, title = label) => `<button type="button" class="humming-edit-button"
        data-hum-action="${action}" ${title === label ? '' : `title="${title}"`}>${icon(symbol)}<span>${label}</span></button>`;
    const number = (field, label) => `<label class="field"><span>${label}</span>
        <input data-hum-field="${field}" type="number" min="0" step="0.01" value="0"></label>`;
    return `<div class="humming-workspace">
        <section class="panel humming-editor">
            <div class="humming-recording-header">
                <div class="humming-name-row">
                    <h2 data-hum-title tabindex="-1"></h2>
                    <span data-hum-format></span>
                </div>
                <div class="actions humming-controls">
                    <div class="humming-control-slot">
                        ${button('record', tr('녹음', 'Record'))}${button('begin', tr('녹음 시작', 'Start recording'), true)}${button('stop', tr('녹음 정지', 'Stop recording'), true)}
                    </div>
                    ${button('import', tr('오디오 가져오기', 'Import audio'))}
                    <div class="humming-control-slot">
                        ${button('capture', tr('오디오 캡처', 'Capture audio'))}${button('cancel', tr('녹음 취소', 'Cancel recording'), true)}
                    </div>
                    ${button('save', tr('저장', 'Save'))}${button('discard', tr('버리기', 'Discard'))}
                </div>
                ${settingsPopover('recording', tr('녹음 설정', 'Recording settings'), `
                    <label class="field">${tr('마이크', 'Microphone')}<select data-hum-device><option value="">${tr('시스템 기본값', 'System default')}</option></select></label>
                    <label class="field">${tr('메트로놈 BPM', 'Metronome BPM')}<input type="number" min="40" max="240" value="100" data-hum-bpm></label>
                    <label class="check-field"><input type="checkbox" data-hum-click>${tr('메트로놈', 'Metronome')}</label>
                    <label class="check-field"><input type="checkbox" data-hum-count>${tr('4박 예비 카운트', 'Four-beat count-in')}</label>
                `)}
            </div>
            <p class="field-hint humming-status" data-hum-status role="status"></p>
            <div data-hum-audio>
                <div class="humming-wave-surface">
                    <p class="humming-wave humming-plot-message" data-hum-wave-message></p>
                    <canvas class="humming-wave" width="820" height="110" data-hum-wave role="img" hidden
                        aria-label="${tr('오디오 파형과 자르기 범위', 'Audio waveform and trim selection')}"></canvas>
                    <canvas class="humming-wave" width="820" height="110" data-hum-live-wave role="img" hidden
                        aria-label="${tr('실시간 녹음 파형', 'Live recording waveform')}"></canvas>
                    <p class="humming-capture-status" data-hum-capture-status role="status"></p>
                </div>
                <audio data-hum-player preload="metadata" hidden></audio>
                <div class="actions humming-transport">${button('play', tr('재생', 'Play'))}
                    <input type="range" min="0" max="1" step=".01" value="0" data-hum-seek aria-label="${tr('재생 위치', 'Playback position')}">
                    <output data-hum-time></output>
                    <label class="check-field"><input type="checkbox" data-hum-loop>${tr('구간 반복', 'Loop selection')}</label>
                </div>
                <div class="humming-edit-actions">
                    <div class="humming-edit-range">
                        ${number('start', tr('시작 (초)', 'Start (s)'))}
                        ${number('end', tr('끝 (초)', 'End (s)'))}
                    </div>
                    <div class="humming-edit-tools">
                        ${editButton('trim', tr('구간 자르기', 'Trim'), 'trim', tr('선택 구간 자르기', 'Trim to selection'))}
                        ${editButton('silence', tr('앞뒤 무음 제거', 'Trim silence'), 'trimSilence')}
                        ${editButton('normalize', tr('음량 정규화', 'Normalize'))}
                        ${editButton('noise', tr('잡음 줄이기', 'Reduce noise'), 'reduceNoise', tr('저레벨 잡음 줄이기', 'Reduce quiet noise'))}
                        ${editButton('undo', tr('실행 취소', 'Undo'))}
                        ${editButton('redo', tr('다시 실행', 'Redo'))}
                    </div>
                </div>
            </div>
            <section class="humming-analysis">
                <div class="humming-heading"><h2>${tr('멜로디 분석', 'Melody analysis')}</h2><span data-hum-estimate></span></div>
                <div class="humming-pitch-graph" data-hum-pitch-graph>
                    <div class="humming-pitch-legend">
                        <span class="humming-pitch-block" data-hum-score-legend hidden>${tr('채보 악보 음표', 'Transcribed score notes')}</span>
                        <div class="humming-pitch-tools">
                            <div class="humming-pitch-navigation" role="group"
                                aria-label="${tr('피아노롤 화면 조작', 'Piano roll view controls')}">
                                <button type="button" aria-pressed="true" data-hum-pitch-tool="zoom"
                                    title="${tr('오른쪽으로 드래그해 시간 구간 확대, 왼쪽으로 드래그해 축소. 음높이는 보이는 구간에 맞춤', 'Drag right to enlarge a time range or left to zoom out. Pitch fits the visible range.')}">${tr('확대·축소', 'Zoom')}</button>
                                <button type="button" aria-pressed="false" data-hum-pitch-tool="pan"
                                    title="${tr('드래그해 화면 이동. 우클릭 드래그로도 이동 가능', 'Drag to pan. Right-button drag also pans.')}">${tr('이동', 'Pan')}</button>
                                <button type="button" data-hum-pitch-reset disabled>${tr('전체 보기', 'Fit all')}</button>
                            </div>
                            ${settingsPopover('transcription', tr('채보 설정', 'Transcription settings'), `
                                <label class="field">${tr('범위', 'Scope')}<select data-hum-setting="mode"><option value="melody">${tr('멜로디만', 'Melody only')}</option><option value="full">${tr('성부와 코드까지', 'Voices and chords')}</option></select></label>
                                <label class="field">${tr('분석할 성부', 'Voice to analyze')}<select data-hum-setting="voice"><option value="auto">${tr('자동', 'Auto')}</option><option>Vocal</option><option>Ins</option></select></label>
                                <label class="check-field"><input type="checkbox" data-hum-setting="retry">${tr('박자 오류 시 재시도', 'Retry beat-grid errors')}</label>
                            `)}
                        </div>
                    </div>
                    <div class="humming-pitch-surface">
                        <p class="humming-pitch humming-plot-message" data-hum-pitch-message role="status"></p>
                        <canvas class="humming-pitch" data-hum-pitch tabindex="0" hidden
                            aria-label="${tr('멜로디 피아노롤. 좌우 화살표로 음표 이동', 'Melody piano roll. Use left and right arrows to move between notes.')}"></canvas>
                        <output class="humming-pitch-note" data-hum-pitch-note hidden></output>
                    </div>
                </div>
                <div class="actions">
                    ${button('transcribe', tr('멜로디 채보', 'Transcribe melody'))}
                    ${button('edit-score', tr('악보에서 열기', 'Open in Score'))}
                </div>
            </section>
        </section>
        <aside class="panel humming-library">
            <h2>${tr('멜로디', 'Melodies')}</h2>
            <p class="field-hint" data-hum-empty>${tr('저장된 멜로디가 없습니다.', 'No saved melodies.')}</p>
            <div data-hum-library></div>
            <template data-hum-row>
                <div class="humming-name-row">
                    <button type="button" data-hum-select></button>
                </div>
            </template>
        </aside>
        <dialog class="compose-score-dialog humming-save-dialog" aria-labelledby="humming-save-heading">
            <form>
                <h2 id="humming-save-heading">${tr('녹음 저장', 'Save recording')}</h2>
                <label class="field">${tr('멜로디 이름', 'Melody name')}
                    <input type="text" name="melodyName" required maxlength="70" autocomplete="off" dir="auto">
                </label>
                <div class="actions">
                    <button type="button" class="secondary" data-cancel-save>${tr('취소', 'Cancel')}</button>
                    <button type="submit" class="primary">${tr('저장', 'Save')}</button>
                </div>
            </form>
        </dialog>
    </div>`;
}

const formatTime = time => {
    const centiseconds = Number.isFinite(time) ? Math.max(0, Math.round(time * 100)) : 0;
    return `${String(Math.floor(centiseconds / 6000)).padStart(2, '0')}:${((centiseconds % 6000) / 100).toFixed(2).padStart(5, '0')}`;
};

export function mountHummingWorkspace(root, tr, ops) {
    const find = selector => root.querySelector(selector);
    const library = find('[data-hum-library]');
    const player = find('[data-hum-player]'), wave = find('[data-hum-wave]'), pitch = find('[data-hum-pitch]');
    const liveWave = find('[data-hum-live-wave]'), livePeaks = [];
    const pitchGraph = find('[data-hum-pitch-graph]'), pitchReadout = find('[data-hum-pitch-note]');
    const pitchMessage = find('[data-hum-pitch-message]'), waveMessage = find('[data-hum-wave-message]');
    const pitchScoreLegend = find('[data-hum-score-legend]');
    const estimate = find('[data-hum-estimate]');
    const pitchTools = [...pitchGraph.querySelectorAll('[data-hum-pitch-tool]')];
    const pitchReset = pitchGraph.querySelector('[data-hum-pitch-reset]');
    setDisabled(pitchReset, 'noMelody');
    const status = find('[data-hum-status]');
    const captureStatus = find('[data-hum-capture-status]');
    const seek = find('[data-hum-seek]'), loop = find('[data-hum-loop]');
    const start = find('[data-hum-field="start"]'), end = find('[data-hum-field="end"]');
    const device = find('[data-hum-device]');
    const title = find('[data-hum-title]');
    const rowMenus = new WeakMap();
    const rowTemplate = find('[data-hum-row]');
    const saveDialog = find('.humming-save-dialog');
    const nameInput = saveDialog.querySelector('[name="melodyName"]');
    const actions = Object.fromEntries([...root.querySelectorAll('[data-hum-action]')].map(button => [button.dataset.humAction, button]));
    let life, load, current, audio, peaks, dragStart, selected, recording, phase, editing = false, playFrame;
    let loadFailure;
    let pitchTranscript, pitchNote, loadingAudio = false;
    let pitchLimits, pitchView, pitchDrag, pitchTool = 'zoom';
    let draft, previewUrl, cancelNameEdit;
    let currentDigest, loadedFile;
    const editHistory = new Map();

    const entries = () => ops.list();
    const get = () => entries().find(clip => clip.id === selected);
    function lockReason() {
        if (!life) return 'noMelody';
        if (editing) return 'editingAudio';
        if (phase === 'finishing') return 'finishingTake';
        if (phase === 'counting') return 'countIn';
        if (phase === 'startingTab') return 'startingTab';
        if (phase === 'armed') return 'armedTab';
        if (phase === 'openingChrome' || (phase === 'starting' && recording === 'capture')) return 'choosingTab';
        if (phase === 'starting') return 'startingMic';
        if (phase || recording) return 'recording';
        return ops.busyReason();
    }
    const locked = () => Boolean(lockReason());
    function activeTask() {
        if (recording || phase) return tr('녹음', 'Recording');
        if (editing) return tr('오디오 저장', 'Saving audio');
        return loadingAudio ? tr('오디오 불러오기', 'Loading audio') : '';
    }
    async function allowMelodyChange(action) {
        const session = life;
        if (loadingAudio && !await ops.confirmInterruption(tr('오디오 불러오기', 'Loading audio'), action)) return false;
        return session === life && !locked();
    }
    const say = message => { status.textContent = message; };
    const clamp = (value, max) => Math.max(0, Math.min(max, value));

    function editName(display, button, target, save) {
        if (locked()) return;
        cancelNameEdit?.();
        const input = document.createElement('input');
        input.type = 'text';
        input.dataset.melodyNameInput = '';
        input.maxLength = 70;
        input.value = target.label;
        input.setAttribute('aria-label', tr('이름 변경', 'Rename') + ' · ' + target.label);
        const finish = (commit, focus = false) => {
            if (!input.isConnected) return;
            const label = input.value.trim();
            input.onblur = null;
            input.remove();
            display.hidden = false;
            cancelNameEdit = undefined;
            if (commit && label && label !== target.label && !locked()) save(label);
            if (focus) button.focus();
        };
        cancelNameEdit = () => finish(false);
        display.before(input);
        display.hidden = true;
        input.onblur = () => finish(true);
        input.onkeydown = event => {
            if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            finish(event.key === 'Enter', true);
        };
        input.focus();
        input.select();
    }

    function renderList(clips, busyReason) {
        const rows = new Map([...library.children].map(row => [row.querySelector('[data-hum-select]').dataset.humSelect, row]));
        for (const [index, clip] of clips.entries()) {
            let row = rows.get(clip.id);
            if (!row) {
                row = rowTemplate.content.firstElementChild.cloneNode(true);
                row.querySelector('[data-hum-select]').dataset.humSelect = clip.id;
                rowMenus.set(row, ops.mountMelodyMenu(row, { humming: true }));
            }
            if (library.children[index] !== row) library.insertBefore(row, library.children[index] ?? null);
            const item = row.querySelector('[data-hum-select]');
            setDisabled(item, busyReason || (draft && 'pendingTake'));
            item.setAttribute('aria-pressed', String(draft ? clip === draft : clip.id === selected));
            item.textContent = clip.label;
            rowMenus.get(row)(clip, busyReason || (draft && draft !== clip && 'pendingTake'), clip === draft);
            rows.delete(clip.id);
        }
        for (const row of rows.values()) row.remove();
    }

    function refresh() {
        if (!life) return;
        const clips = entries();
        if (!clips.some(clip => clip.id === selected)) selected = clips[0]?.id;
        const entry = get();
        const busyReason = lockReason();
        const pending = Boolean(draft);
        const libraryReason = busyReason || (pending && 'pendingTake');
        const entryReason = libraryReason || (!entry && 'noMelody');
        const storageReason = ops.storageReason();
        find('[data-hum-empty]').hidden = clips.length > 0 || pending;
        renderList(draft ? [draft, ...clips] : clips, busyReason);
        const showLiveWave = phase === 'recording' || phase === 'finishing';
        title.textContent = showLiveWave || pending
            ? tr('새 녹음', 'New recording')
            : entry?.label ?? tr('선택된 멜로디 없음', 'No melody selected');
        for (const input of root.querySelectorAll('[data-hum-setting]')) {
            const value = entry?.[input.dataset.humSetting];
            if (input.type === 'checkbox') input.checked = value !== false;
            else input.value = value ?? (input.dataset.humSetting === 'mode' ? 'melody' : 'auto');
            setDisabled(input, entryReason);
        }
        const recordReason = libraryReason || storageReason || ops.recordingReason();
        setDisabled(actions.capture, recordReason);
        setDisabled(actions.record, recordReason);
        actions.begin.hidden = phase !== 'armed' && phase !== 'startingTab';
        setDisabled(actions.begin, phase === 'startingTab' && 'startingTab');
        actions.stop.hidden = !showLiveWave;
        setDisabled(actions.stop, phase === 'finishing' ? 'finishingTake' : phase !== 'recording' && 'notRecording');
        actions.cancel.hidden = !recording || phase === 'finishing';
        actions.capture.hidden = Boolean(recording) || pending;
        actions.record.hidden = pending || recording === 'capture' || showLiveWave;
        actions.save.hidden = actions.discard.hidden = !pending;
        setDisabled(actions.save, busyReason || (!pending && 'noTake') || storageReason);
        setDisabled(actions.discard, busyReason);
        actions.import.hidden = pending;
        setDisabled(actions.import, libraryReason || storageReason);
        setDisabled(actions.transcribe, entryReason || (!entry?.file && 'melodyFile') || ops.transcriptionReason());
        const key = draft?.file ?? entry?.file ?? '';
        const audioReady = Boolean(key && audio && current === key);
        const loaded = audioReady && !pending;
        const transcript = loaded ? ops.transcript(entry) : undefined;
        const audioReason = !key ? (entry ? 'melodyFile' : 'noMelody') : !audioReady && (current === key && loadFailure === 'audioError' ? 'audioError' : 'loadingAudio');
        setDisabled(actions['edit-score'], entryReason || audioReason || (!transcript?.abc?.trim() && 'transcribeFirst'));
        setDisabled(find('[popovertarget="humming-transcription-settings"]'), entryReason);
        setDisabled(actions.play, busyReason || audioReason);
        for (const control of [seek, loop, start, end]) setDisabled(control, showLiveWave ? (phase === 'finishing' ? 'finishingTake' : 'recording') : audioReason);
        liveWave.hidden = !showLiveWave;
        wave.hidden = !audioReady || showLiveWave;
        waveMessage.hidden = audioReady || showLiveWave;
        for (const name of ['trim', 'silence', 'normalize', 'noise']) setDisabled(actions[name], libraryReason || audioReason);
        const edits = editHistory.get(entry?.id);
        setDisabled(actions.undo, entryReason || (!(edits ? edits.index > 0 : entry.version > 0) && 'noUndo'));
        setDisabled(actions.redo, entryReason || (!(edits ? edits.index + 1 < edits.files.length : entry.version + 1 < entry.history?.length) && 'noRedo'));
        if (key !== current || currentDigest !== entry?.digest) {
            current = key;
            currentDigest = entry?.digest;
            void loadAudio(entry, draft?.file);
        } else if (audio) {
            if (pitchTranscript?.abc !== transcript?.abc ||
                (transcript?.timeline && pitchTranscript?.timeline !== transcript.timeline)) {
                pitchTranscript = transcript && { ...transcript };
                highlightPitch();
                if (pitchTranscript?.abc && !pitchTranscript.timeline) {
                    void restorePitchNotes(pitchTranscript, load.signal);
                }
                refreshPitchLayers();
            }
        }
    }

    async function restorePitchNotes(view, signal) {
        try {
            const { timeline } = await ops.previewTranscript(view.abc, signal);
            if (signal.aborted || pitchTranscript !== view) return;
            view.timeline = timeline;
        } catch (error) {
            if (signal.aborted || pitchTranscript !== view) return;
            view.previewError = error.message;
        }
        refreshPitchLayers();
    }

    function drawWave() {
        if (!audio || !peaks) return;
        const ctx = wave.getContext('2d'), width = wave.width, height = wave.height;
        ctx.clearRect(0, 0, width, height);
        const scale = width / audio.duration;
        const accent = getComputedStyle(wave).getPropertyValue('--studio-accent').trim();
        if (start.valueAsNumber > 0 || end.valueAsNumber < audio.duration) {
            ctx.fillStyle = accent;
            ctx.globalAlpha = .22;
            ctx.fillRect(start.valueAsNumber * scale, 0, Math.max(0, end.valueAsNumber - start.valueAsNumber) * scale, height);
            ctx.globalAlpha = 1;
        }
        drawPeaks(ctx, peaks, 0);
        ctx.fillStyle = accent;
        ctx.fillRect(player.currentTime * scale, 0, 2, height);
    }

    function drawPeaks(ctx, bars, offset) {
        const height = ctx.canvas.height;
        ctx.fillStyle = getComputedStyle(ctx.canvas).color;
        for (const [index, [low, high]] of bars.entries()) {
            ctx.fillRect(offset + index * 4 + 1, (1 - high) * height / 2, 2, Math.max(1, (high - low) * height / 2));
        }
    }

    function captureSamples(block, sampleRate, channelCount, floatPCM) {
        if (!life || liveWave.hidden) return;
        const samples = floatPCM ? new Float32Array(block) : new Int16Array(block);
        const frames = samples.length / channelCount;
        const scale = floatPCM ? 1 : 32768;
        const columns = Math.max(1, Math.round(frames / (sampleRate * .02)));
        for (let column = 0; column < columns; column++) {
            const start = Math.floor(column * frames / columns) * channelCount;
            const end = Math.floor((column + 1) * frames / columns) * channelCount;
            let low = 0, high = 0;
            for (let i = start; i < end; i++) {
                low = Math.min(low, samples[i]);
                high = Math.max(high, samples[i]);
            }
            livePeaks.push([low / scale, high / scale]);
        }
        const capacity = Math.floor(liveWave.width / 4);
        if (livePeaks.length > capacity) livePeaks.splice(0, livePeaks.length - capacity);
        const ctx = liveWave.getContext('2d');
        ctx.clearRect(0, 0, liveWave.width, liveWave.height);
        drawPeaks(ctx, livePeaks, liveWave.width - livePeaks.length * 4);
    }

    function refreshPitchLayers() {
        const timeline = pitchTranscript?.timeline;
        const scoreNotes = timeline?.notes ?? [];
        const visible = Boolean(audio && scoreNotes.length);
        const abc = pitchTranscript?.abc ?? '';
        const key = /^K:\s*([^%\r\n]+)/m.exec(abc)?.[1]?.trim();
        const tempo = /^Q:\s*([^%\r\n]+)/m.exec(abc)?.[1]?.trim();
        estimate.textContent = [key && 'K: ' + key, tempo && 'Q: ' + tempo].filter(Boolean).join(' · ');
        estimate.toggleAttribute('data-ready', Boolean(estimate.textContent));
        pitch.hidden = !visible;
        pitchMessage.hidden = visible;
        let pitchReason;
        if (!visible) {
            if (!current) pitchReason = get() ? 'melodyFile' : 'noMelody';
            else pitchReason = audio ? 'transcribeFirst' : loadFailure || 'loadingAudio';
        }
        const loading = !visible && (loadingAudio || Boolean(pitchTranscript && !timeline && !pitchTranscript.previewError));
        pitchMessage.toggleAttribute('data-loading', loading);
        pitch.setAttribute('aria-busy', String(loading));
        for (const tool of pitchTools) setDisabled(tool, pitchReason);
        pitchScoreLegend.hidden = !scoreNotes.length;
        if (!visible) {
            pitchLimits = pitchView = undefined;
            setDisabled(pitchReset, pitchReason);
            pitchMessage.textContent = !audio || !pitchTranscript ? t('disabled.' + pitchReason) :
                pitchTranscript?.previewError ?
                tr('저장된 채보를 표시할 수 없습니다. ', 'Could not display the saved transcription. ') + pitchTranscript.previewError :
                !timeline ? tr('저장된 채보를 불러오는 중입니다.', 'Loading saved transcription…') :
                tr('피아노롤에 표시할 채보 음표가 없습니다.', 'No transcribed notes are available for the piano roll.');
            return;
        }
        const end = Math.max(audio.duration, timeline?.duration ?? 0);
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

    function resetPlayer() {
        player.pause();
        player.removeAttribute('src');
        player.load();
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = undefined;
    }

    async function decodeMelody(file, signal) {
        const media = typeof file === 'string' ? await ops.fetch(ops.url(file), {signal, cache:'no-store'}) : file;
        if (typeof file === 'string' && !media.ok) throw Error(`HTTP ${media.status}`);
        const data = await media.arrayBuffer();
        signal.throwIfAborted();
        // Match the source sample rate when the media decoder provides a PCM WAV header.
        const header = new DataView(data);
        const wavRate = header.byteLength >= 44 && header.getUint32(0) === 0x52494646 &&
            header.getUint32(12) === 0x666d7420 ? header.getUint32(24, true) : 0;
        const context = new AudioContext(wavRate >= 8000 && wavRate <= 96000 ? { sampleRate: wavRate } : {});
        try { return await context.decodeAudioData(data); }
        finally { await context.close(); }
    }

    async function loadAudio(entry, localFile) {
        load?.abort();
        loadedFile = undefined;
        loadFailure = undefined;
        loadingAudio = Boolean(localFile || entry?.file);
        audio = peaks = undefined;
        pitchTranscript = pitchNote = undefined;
        pitchLimits = pitchView = pitchDrag = undefined;
        pitch.removeAttribute('data-dragging');
        setPitchTool('zoom');
        pitchReadout.hidden = true;
        dragStart = undefined;
        resetPlayer();
        refreshPitchLayers();
        waveMessage.textContent = loadingAudio
            ? tr('오디오를 불러오는 중입니다.', 'Loading audio…')
            : tr('녹음하거나 오디오를 가져오면 파형이 표시됩니다.', 'Record or import audio to see its waveform.');
        seek.value = start.value = end.value = 0;
        seek.style.setProperty('--played', '0%');
        find('[data-hum-time]').textContent = formatTime(0) + ' / ' + formatTime(0);
        actions.play.textContent = tr('재생', 'Play');
        estimate.removeAttribute('data-ready');
        estimate.textContent = '';
        find('[data-hum-format]').textContent = '';
        say('');
        if (!localFile && !entry?.file) return;
        load = new AbortController();
        const { signal } = load;
        const url = localFile ? undefined : ops.url(entry.file);
        try {
            let file = localFile;
            if (!file) {
                const response = await ops.fetch(url, {signal, cache:'no-store'});
                if (!response.ok) throw Error('HTTP ' + response.status);
                file = await response.blob();
            }
            const decoded = await decodeMelody(file, signal);
            if (signal.aborted) return;
            loadedFile = file;
            audio = decoded;
            loadingAudio = false;
            const samples = audio.getChannelData(0);
            peaks = Array.from({ length: Math.floor(wave.width / 4) }, (_, index) => {
                const count = Math.ceil(wave.width / 4);
                const first = Math.floor(index * samples.length / count), last = Math.floor((index + 1) * samples.length / count);
                let low = 0, high = 0;
                for (let sample = first; sample < last; sample += Math.max(1, Math.floor((last - first) / 150))) {
                    low = Math.min(low, samples[sample]); high = Math.max(high, samples[sample]);
                }
                return [low, high];
            });
            previewUrl = URL.createObjectURL(file);
            player.src = previewUrl;
            for (const input of [seek, start, end]) input.max = audio.duration;
            seek.value = start.value = 0;
            end.value = audio.duration;
            const channelLabel = audio.numberOfChannels === 2 ? tr('스테레오', 'Stereo') :
                audio.numberOfChannels === 1 ? tr('모노', 'Mono') : `${audio.numberOfChannels} ch`;
            find('[data-hum-format]').textContent = `${formatTime(audio.duration)} · ${(audio.sampleRate / 1000).toFixed(1)} kHz · ${channelLabel}`;
            say('');
            refresh();
            drawWave();
            refreshPitchLayers();
        } catch (error) {
            if (!signal.aborted) {
                loadingAudio = false;
                loadFailure = 'audioError';
                estimate.textContent = '';
                refresh();
                refreshPitchLayers();
                if (!audio) waveMessage.textContent = tr('파형을 불러올 수 없습니다.', 'Waveform unavailable.');
                say(error.message);
            }
        }
    }

    const channels = buffer => Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
    function timeChanged() {
        if (!audio) return;
        if (loop.checked && end.valueAsNumber > start.valueAsNumber && (player.ended || player.currentTime >= end.valueAsNumber)) {
            player.currentTime = start.valueAsNumber;
            if (player.ended) void player.play().catch(error => say(error.message));
        }
        seek.value = player.currentTime;
        seek.style.setProperty('--played', `${clamp(player.currentTime / audio.duration, 1) * 100}%`);
        find('[data-hum-time]').textContent = formatTime(player.currentTime) + ' / ' + formatTime(audio.duration);
        actions.play.textContent = player.paused ? tr('재생', 'Play') : tr('일시 정지', 'Pause');
        drawWave();
    }
    function followPlayback() {
        if (player.paused) return;
        timeChanged();
        playFrame = requestAnimationFrame(followPlayback);
    }
    player.addEventListener('play', followPlayback);
    player.addEventListener('pause', () => cancelAnimationFrame(playFrame));
    for (const event of ['pause', 'timeupdate', 'loadedmetadata', 'ended']) player.addEventListener(event, timeChanged);
    seek.addEventListener('input', () => { player.currentTime = seek.valueAsNumber; });
    for (const input of [start, end]) input.addEventListener('change', () => {
        if (!input.checkValidity() || !(end.valueAsNumber > start.valueAsNumber)) {
            say(tr('시작보다 뒤에 있는 종료 지점을 입력하세요.', 'Use an end point after the start.'));
            start.value = 0; end.value = audio.duration;
        }
        drawWave();
    });
    function waveTime(event) {
        const rect = wave.getBoundingClientRect();
        return clamp((event.clientX - rect.left) / rect.width, 1) * audio.duration;
    }
    wave.addEventListener('pointerdown', event => {
        if (!audio) return;
        dragStart = { time: waveTime(event), start: start.value, end: end.value };
        wave.setPointerCapture(event.pointerId);
    });
    wave.addEventListener('pointermove', event => {
        if (dragStart == null || !audio) return;
        const time = waveTime(event);
        start.value = Math.min(time, dragStart.time).toFixed(2);
        end.value = Math.min(audio.duration, Math.max(time, dragStart.time)).toFixed(2);
        drawWave();
    });
    wave.addEventListener('pointerup', event => {
        if (dragStart == null || !audio) return;
        if (Math.abs(waveTime(event) - dragStart.time) < .035) {
            player.currentTime = dragStart.time;
            start.value = dragStart.start;
            end.value = dragStart.end;
        }
        dragStart = undefined;
        drawWave();
    });
    wave.addEventListener('pointercancel', () => { dragStart = undefined; });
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

    nameInput.oninput = () => nameInput.setCustomValidity('');
    saveDialog.querySelector('[data-cancel-save]').onclick = () => saveDialog.close();
    saveDialog.querySelector('form').onsubmit = event => {
        event.preventDefault();
        if (!nameInput.value.trim()) {
            nameInput.setCustomValidity(tr('멜로디 이름을 입력하세요.', 'Enter a melody name.'));
            nameInput.reportValidity();
            return;
        }
        saveDialog.close('save');
    };

    async function action(name) {
        if (name === 'begin') { ops.beginCapture(); return; }
        if (name === 'stop' || name === 'cancel') { ops.stopRecording(name === 'cancel'); return; }
        if (locked()) return;
        if (name === 'save' && draft && !ops.storageReason()) {
            if (saveDialog.open) return;
            const take = draft;
            nameInput.value = take.label;
            nameInput.setCustomValidity('');
            saveDialog.returnValue = '';
            saveDialog.showModal();
            nameInput.select();
            await new Promise(resolve => saveDialog.addEventListener('close', resolve, { once: true }));
            if (saveDialog.returnValue !== 'save' || locked() || draft !== take) return;
            const label = nameInput.value.trim();
            if (!await allowMelodyChange(actions.save.textContent)) return;
            if (draft !== take || ops.storageReason()) return;
            take.label = label;
            await saveFile(take.file, label, undefined, 'take');
            return;
        }
        if (name === 'discard' && draft) {
            if (!await allowMelodyChange(actions.discard.textContent)) return;
            draft = undefined;
            refresh();
            return;
        }
        if (draft && name !== 'play') return;
        const entry = get();
        if (name === 'import') {
            if (ops.storageReason()) return;
            const { signal } = life;
            const item = await ops.pickAudio(signal);
            if (!item || signal.aborted || locked() || draft) return;
            if (!await allowMelodyChange(actions.import.textContent)) return;
            if (item.file) await saveFile(item.file, item.file.name.replace(/\.[^.]+$/, ''));
            else {
                selected = ops.add(item.subfolder + '/' + item.name, item.name);
                refresh();
            }
        } else if (name === 'record' || name === 'capture') {
            recording = name;
            player.pause();
            ops.pauseSong();
            try {
                await ops.record(name === 'capture' ? { source: 'tab' } : { device: device.value, bpm: find('[data-hum-bpm]').valueAsNumber,
                    click: find('[data-hum-click]').checked, count: find('[data-hum-count]').checked });
            } catch (error) {
                recording = phase = undefined;
                refresh();
                throw error;
            }
            void ops.refreshDevices();
        } else if (name === 'play') {
            if (!player.paused) player.pause();
            else {
                ops.pauseSong();
                if (loop.checked && (player.currentTime < start.valueAsNumber || player.currentTime >= end.valueAsNumber)) player.currentTime = start.valueAsNumber;
                await player.play();
            }
        } else if (name === 'transcribe') await ops.transcribe(entry);
        else if (name === 'edit-score') ops.editScore(entry);
        else if (name === 'undo' || name === 'redo') {
            if (!entry || !await allowMelodyChange(actions[name].textContent)) return;
            const direction = name === 'undo' ? -1 : 1;
            const edits = editHistory.get(entry.id);
            if (!edits) ops.revision(entry, direction);
            else if (edits.files[edits.index + direction]) {
                await saveFile(edits.files[edits.index + direction], entry.label, entry, entry.kind, direction);
            }
        } else if (audio && ['trim', 'silence', 'normalize', 'noise'].includes(name)) {
            if (!await allowMelodyChange(actions[name].textContent)) return;
            const edited = editChannels(channels(audio), audio.sampleRate, name, start.valueAsNumber, end.valueAsNumber);
            if (!edited) throw Error(tr('편집할 오디오 구간이 없습니다.', 'There is no audio in that range.'));
            const file = encodeWav(edited, audio.sampleRate);
            await saveFile(file, entry.label, entry, entry.kind);
        }
    }

    async function asWav(file, signal) {
        if (file instanceof Blob) {
            const header = await file.slice(0, 12).text();
            if (header.startsWith('RIFF') && header.endsWith('WAVE')) return file;
        }
        const buffer = await decodeMelody(file, signal);
        return encodeWav(channels(buffer), buffer.sampleRate);
    }

    function setSaving(value) {
        editing = value;
        ops.onSavingChange?.();
        refresh();
    }

    async function saveFile(file, label, entry, kind, direction = 0) {
        if (!life) return;
        const { signal } = life;
        setSaving(true);
        say(tr('프로젝트 오디오를 저장하는 중…', 'Saving project audio…'));
        try {
            file = await asWav(file, signal);
            let edits = editHistory.get(entry?.id);
            if (entry && !edits) {
                edits = {files:[await asWav(loadedFile ?? entry.file, signal)], index:0};
            }
            if (entry && !entry.digest && entry.kind !== 'take') label = label.replace(/\.(wav|mp3|flac|ogg|oga|opus|m4a|aac|aiff?|webm|weba)$/i, '');
            const saved = await ops.upload(file, label, entry, signal, false, loadedFile);
            if (signal.aborted) return;
            selected = entry ? ops.edit(entry, saved) : ops.add(saved.file, saved.label, kind, saved.digest);
            if (edits) {
                if (direction) edits.index += direction;
                else {
                    edits.files.splice(edits.index + 1, Infinity, file);
                    edits.index++;
                }
                editHistory.set(selected, edits);
            }
            if (!entry && kind === 'take') draft = undefined;
            say('');
        } catch (error) {
            if (!signal.aborted) say(error.message);
        } finally {
            if (!signal.aborted) setSaving(false);
        }
    }

    async function renameFile(entry, label) {
        const {signal} = life;
        setSaving(true);
        try {
            const saved = await ops.upload(() => asWav(entry.file, signal), label, entry, signal, true,
                entry.file === current ? loadedFile : undefined);
            if (!signal.aborted) {
                const id = ops.edit(entry, saved);
                if (selected === entry.id) selected = id;
            }
        } catch (error) {
            if (!signal.aborted) say(error.message);
        } finally {
            if (!signal.aborted) setSaving(false);
        }
    }

    root.addEventListener('click', async event => {
        const button = event.target.closest('button');
        if (button?.dataset.humAction) void action(button.dataset.humAction).catch(error => say(error.message));
        if (!button || locked() || draft) return;
        if (button.dataset.humSelect && selected !== button.dataset.humSelect) {
            if (!await allowMelodyChange(tr('다른 멜로디 선택', 'Select another melody')) || draft) return;
            selected = button.dataset.humSelect;
            refresh();
        }
    });
    async function melodyAction(name, entry, sessionSignal) {
        if (life && (locked() || (draft && draft !== entry))) return;
        const id = entry.id;
        const signal = life?.signal ?? sessionSignal;
        try {
            if (name === 'rename') {
                const row = [...library.children].find(row => row.querySelector('[data-hum-select]').dataset.humSelect === id);
                if (!row || !life) return;
                editName(row.querySelector('[data-hum-select]'), row.querySelector('[data-hum-more]'), entry, label => {
                    if (entry === draft) { draft.label = label; refresh(); }
                    else void renameFile(entry, label);
                });
            } else if (name === 'export') {
                let wav;
                if (entry.kind === 'take') {
                    if (entry.file instanceof Blob) wav = entry.file;
                    else {
                        const response = await ops.fetch(ops.url(entry.file), { signal });
                        if (!response.ok) throw Error(`HTTP ${response.status}`);
                        wav = await response.blob();
                    }
                } else {
                    const buffer = current === entry.file && audio ? audio : await decodeMelody(entry.file, signal);
                    wav = encodeWav(channels(buffer), buffer.sampleRate);
                }
                if (signal.aborted) return;
                downloadBlob(wav, (entry.kind === 'take' ? entry.label : entry.label.replace(/\.[^.]+$/, '')) + '.wav', 1000);
            } else {
                const label = name === 'remove' ? tr('목록에서 빼기 (파일 유지)', 'Remove from list (keep file)') : tr('파일 삭제', 'Delete file');
                if (life && id === selected && !await allowMelodyChange(label)) return;
                if (name === 'remove') { ops.remove(entry); editHistory.delete(id); }
                else if (name === 'delete-file' && await ops.deleteFile(entry, entry.file === current ? loadedFile : undefined)) {
                    editHistory.delete(id);
                    refresh();
                }
            }
        } catch (error) { if (!signal.aborted) (life ? say : ops.error)(error.message); }
    }
    root.addEventListener('change', event => {
        const input = event.target;
        if (input === device) {
            try { savePreferences({ inputDevice: device.value }); } catch (error) { say(error.message); }
        }
        if (input.dataset.humSetting && !locked() && !draft) ops.settings(get(), input.dataset.humSetting,
            input.type === 'checkbox' ? input.checked : input.value);
    });
    root.addEventListener('keydown', event => {
        if (event.isComposing || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z' ||
            event.target.matches('input, textarea, select')) return;
        event.preventDefault();
        void action(event.shiftKey ? 'redo' : 'undo').catch(error => say(error.message));
    });
    return {
        melodyAction, refresh, activeTask, captureSamples, saving: () => editing, pause: () => player.pause(),
        mount() {
            life = new AbortController();
            const pitchResize = new ResizeObserver(drawPitch);
            pitchResize.observe(pitch);
            refresh();
            void ops.refreshDevices();
            return () => {
                if (saveDialog.open) saveDialog.close('cancel');
                library.querySelector(':popover-open')?.hidePopover();
                cancelNameEdit?.();
                life.abort();
                life = undefined;
                load?.abort();
                pitchResize.disconnect();
                loadingAudio = false;
                cancelAnimationFrame(playFrame);
                recording = phase = current = audio = loadedFile = undefined;
                captureStatus.textContent = '';
                resetPlayer();
                editing = false;
            };
        },
        captureState(next, error) {
            if (next === 'recording' && phase !== next) {
                livePeaks.length = 0;
                liveWave.getContext('2d').clearRect(0, 0, liveWave.width, liveWave.height);
            }
            phase = next;
            if (!phase) recording = undefined;
            let message = '';
            if (error) say(error);
            else if (phase === 'armed') message = tr('탭이 연결되었습니다. 녹음 시작을 누르세요.', 'Tab connected. Choose Start recording.');
            else if (phase === 'startingTab') message = tr('탭 녹음을 시작하는 중…', 'Starting tab recording…');
            else if (phase === 'openingChrome') message = tr('Chrome에서 녹음할 탭을 선택하세요.', 'Select the tab to capture in Chrome.');
            else if (phase === 'starting' && recording === 'capture') {
                message = tr('공유 창에서 브라우저 탭을 선택하고 ‘탭 오디오 공유’를 켠 뒤 ‘공유’를 누르세요.',
                    'In the sharing dialog, select a browser tab, enable “Share tab audio”, then choose “Share”.');
            }
            else if (phase === 'counting') message = tr('4박 예비 카운트…', 'Four-beat count-in…');
            else if (phase === 'recording') message = tr('녹음 중…', 'Recording…');
            else if (phase === 'starting') message = tr('마이크 준비 중…', 'Preparing microphone…');
            else if (phase === 'finishing') message = tr('녹음 마무리 중…', 'Finishing recording…');
            captureStatus.textContent = message;
            if (!error && (phase || (!editing && !draft))) say('');
            refresh();
        },
        captureTake(file) {
            const taken = new Set(entries().filter(entry => entry.kind === 'take').map(entry => entry.label));
            const prefix = tr('테이크 ', 'Take ');
            let number = taken.size + 1;
            while (taken.has(prefix + number)) number++;
            draft = { id: 'draft', kind: 'take', file, label: prefix + number };
            refresh();
        },
    };
}
