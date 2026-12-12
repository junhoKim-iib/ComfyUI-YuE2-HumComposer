import { createMelodyEditing } from './editing.mjs';
import { mountPitchGraph } from './pitch.mjs';
import { mountHummingPlayback } from './playback.mjs';
import { setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { savePreferences } from '../preferences.mjs?v=20261211-studio';

const sectionLabels = {
    intro: ['인트로', 'Intro'], verse: ['벌스', 'Verse'], 'pre-chorus': ['프리코러스', 'Pre-Chorus'],
    chorus: ['코러스', 'Chorus'], bridge: ['브리지', 'Bridge'], outro: ['아웃트로', 'Outro'],
};
export const hummingSectionName = (section, tr) => Object.hasOwn(sectionLabels, section) ? tr(...sectionLabels[section]) : section;
export function mountHummingWorkspace(root, tr, ops) {
    const find = selector => root.querySelector(selector);
    const library = find('[data-hum-library]');
    const status = find('[data-hum-status]');
    const captureStatus = find('[data-hum-capture-status]');
    const device = find('[data-hum-device]');
    const title = find('[data-hum-title]');
    const rowMenus = new WeakMap();
    const rowTemplate = find('[data-hum-row]');
    const saveDialog = find('.humming-save-dialog');
    const nameInput = saveDialog.querySelector('[name="melodyName"]');
    const actions = Object.fromEntries([...root.querySelectorAll('[data-hum-action]')].map(button => [button.dataset.humAction, button]));
    let life, selected, recording, phase, editing = false;
    const pitch = mountPitchGraph(root, tr, ops.previewTranscript);
    let draft, cancelNameEdit;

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
        return playback.loading ? tr('오디오 불러오기', 'Loading audio') : '';
    }
    async function allowMelodyChange(action) {
        const session = life;
        if (playback.loading && !await ops.confirmInterruption(tr('오디오 불러오기', 'Loading audio'), action)) return false;
        return session === life && !locked();
    }
    const say = message => { status.textContent = message; };

    const playback = mountHummingPlayback(root, tr, {
        fetchAudio: ops.fetch, melodyUrl: ops.url, pauseSong: ops.pauseSong, say, onChange: refresh,
    });

    const editor = createMelodyEditing(playback, ops);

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
        const audioReason = playback.sync(entry, draft?.file, phase);
        const transcript = playback.audio && !pending ? ops.transcript(entry) : undefined;
        setDisabled(actions['edit-score'], entryReason || audioReason || (!transcript?.abc?.trim() && 'transcribeFirst'));
        setDisabled(find('[popovertarget="humming-transcription-settings"]'), entryReason);
        setDisabled(actions.play, busyReason || audioReason);
        for (const name of ['trim', 'silence', 'normalize', 'noise']) setDisabled(actions[name], libraryReason || audioReason);
        const { undo, redo } = editor.availability(entry);
        setDisabled(actions.undo, entryReason || (!undo && 'noUndo'));
        setDisabled(actions.redo, entryReason || (!redo && 'noRedo'));
        if (audioReason) pitch.reset(audioReason);
        else pitch.update(playback.audio.duration, transcript, playback.signal);
    }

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
            playback.pause();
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
            await playback.toggle();
        } else if (name === 'transcribe') await ops.transcribe(entry);
        else if (name === 'edit-score') ops.editScore(entry);
        else if (name === 'undo' || name === 'redo') {
            if (!entry || !await allowMelodyChange(actions[name].textContent)) return;
            const direction = name === 'undo' ? -1 : 1;
            const file = editor.revision(entry, direction);
            if (file) await saveFile(file, entry.label, entry, entry.kind, direction);
            else if (entry.history) ops.revision(entry, direction);
        } else if (playback.audio && ['trim', 'silence', 'normalize', 'noise'].includes(name)) {
            if (!await allowMelodyChange(actions[name].textContent)) return;
            const file = editor.render(name);
            if (!file) throw Error(tr('편집할 오디오 구간이 없습니다.', 'There is no audio in that range.'));
            await saveFile(file, entry.label, entry, entry.kind);
        }
    }

    function setSaving(value) {
        editing = value;
        ops.onSavingChange?.();
        refresh();
    }

    async function whileSaving(apply) {
        if (!life) return;
        const { signal } = life;
        setSaving(true);
        try {
            await apply(signal);
        } catch (error) {
            if (!signal.aborted) say(error.message);
        } finally {
            if (!signal.aborted) setSaving(false);
        }
    }

    function saveFile(file, label, entry, kind, direction = 0) {
        return whileSaving(async signal => {
            say(tr('프로젝트 오디오를 저장하는 중…', 'Saving project audio…'));
            const id = await editor.save(file, label, entry, kind, signal, direction);
            if (signal.aborted) return;
            selected = id;
            if (!entry && kind === 'take') draft = undefined;
            say('');
        });
    }

    function renameFile(entry, label) {
        return whileSaving(async signal => {
            const id = await editor.rename(entry, label, signal);
            if (!signal.aborted && selected === entry.id) selected = id;
        });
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
                await editor.exportWav(entry, signal);
            } else {
                const label = name === 'remove' ? tr('목록에서 빼기 (파일 유지)', 'Remove from list (keep file)') : tr('파일 삭제', 'Delete file');
                if (life && id === selected && !await allowMelodyChange(label)) return;
                if (name === 'remove') { ops.remove(entry); editor.forget(id); }
                else if (name === 'delete-file' && await ops.deleteFile(entry, playback.fileFor(entry))) {
                    editor.forget(id);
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
        melodyAction, refresh, activeTask, saving: () => editing, pause: playback.pause,
        captureSamples(...args) { if (life) playback.captureSamples(...args); },
        mount() {
            life = new AbortController();
            const stopObservingPitch = pitch.observe();
            refresh();
            void ops.refreshDevices();
            return () => {
                if (saveDialog.open) saveDialog.close('cancel');
                library.querySelector(':popover-open')?.hidePopover();
                cancelNameEdit?.();
                life.abort();
                life = undefined;
                stopObservingPitch();
                playback.dispose();
                recording = phase = undefined;
                captureStatus.textContent = '';
                editing = false;
            };
        },
        captureState(next, error) {
            if (next === 'recording' && phase !== next) playback.resetCapture();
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
