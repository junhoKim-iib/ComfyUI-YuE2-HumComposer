import { setDisabled, setControlTitle } from '../../i18n.mjs?v=20261211-studio';
import { isEmptyArrangement, scoreTitle } from '../../score/editor.mjs?v=20261211-studio';
import { melodyDragType } from '../../score/renderer.mjs?v=20261211-studio';
import { requestScore } from '../../score_viewer.js';
import { createSectionView } from './sections.mjs?v=insert-blank-section';
import { transcriptKey } from '../workflow/content.mjs';
import { syncOptions } from '../controls.mjs';

export function mountScoreLibrary(shadow, {
    tabs, transcripts, tr, message, mountMelodyMenu, hummingEntries, runBusyReason,
    isScorePage, language, sectionNames, onInsertionChange, refreshScoreAction,
    onScoreChange, editScoreName, startScoreInTab,
}) {
    const { currentEditor, tabAbc } = tabs;
    const { transcriptFor, loadBarCount } = transcripts;
    const scoreDocuments = shadow.querySelector('.score-documents');
    const melodyLibrary = shadow.querySelector('.score-library');
    const libraryItems = shadow.querySelector('[data-library-items]');
    const libraryForm = shadow.querySelector('[data-library-form]');
    let librarySelection = '';
    let inserting = false;
    const emptyActions = shadow.querySelector('[data-empty-score-actions]');

    scoreDocuments.addEventListener('editmodechange', refresh);
    scoreDocuments.addEventListener('dblclick', event => {
        const title = event.composedPath()[0];
        if (event.target === currentEditor()?.element && title.hasAttribute?.('data-score-title')) editScoreName(title);
    });
    scoreDocuments.addEventListener('scoredraftchange', event => {
        if (event.target !== currentEditor()?.element) return;
        refreshScoreAction();
        refresh();
    });
    scoreDocuments.addEventListener('scoreavailabilitychange', () => {
        refreshScoreAction();
        refresh();
    });
    scoreDocuments.addEventListener('scorepreview', () => {
        refreshScoreAction();
        tabs.refreshLabels();
        refresh();
    });

    const sectionPanel = document.createElement('div');
    sectionPanel.dataset.sectionView = '';
    sectionPanel.slot = 'score-sections';
    sectionPanel.hidden = true;
    scoreDocuments.addEventListener('scoreviewchange', refresh);
    const sectionView = createSectionView({
        sectionNames,
        panel: sectionPanel, tr, libraryType: melodyDragType,
        libraryAbc(id) {
            const entry = hummingEntries().find(item => item.id === id);
            return entry && transcriptFor(entry)?.abc;
        },
        previewMelody: abc => requestScore({ action: 'preview', abc }),
        getState() {
            const editor = currentEditor();
            const abc = tabAbc(tabs.activeKey);
            return { tab: tabs.activeKey, abc, empty: !abc.trim() || isEmptyArrangement(abc), editor, preview: editor?.sectionPreview(),
                language: language(), busy: !!runBusyReason(), error: editor?.sectionError(), ...editor?.sectionHistory() };
        },
        openPart(id, index) { currentEditor()?.openSectionPart(id, index); },
        async apply(action, state) {
            if (!state.editor || !await state.editor.editSection(action, state.abc))
                throw Error(tr('악보가 바뀌었습니다. 다시 시도하세요.', 'The score changed. Try again.'));
            onScoreChange();
        },
    });

    scoreDocuments.addEventListener('sectionpositionchange', event => {
        if (event.target === currentEditor()?.element && !sectionPanel.hidden) sectionView.setPosition(event.detail);
    });

    const partSelect = libraryForm.elements.voice;
    partSelect.onchange = () => currentEditor()?.selectPlacementVoice(partSelect.value);
    scoreDocuments.addEventListener('placementvoice', event => {
        if (!event.target.closest('.score-wrap')?.hidden) partSelect.value = event.detail;
    });

    const libraryRows = new Map();

    function createLibraryRow(id) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.libraryId = id;
        const item = document.createElement('div');
        item.className = 'media-file-item';
        item.append(button);
        return { item, button, updateMenu: mountMelodyMenu(item) };
    }

    function updateLibraryLabel(row, entry, transcript) {
        const ready = Boolean(transcript?.abc);
        const count = transcript?.bars;
        const detail = !ready ? tr('채보 필요','Transcribe first') : count != null ?
            tr(`${count}마디`, `${count} ${count === 1 ? 'bar' : 'bars'}`) :
            transcript.countError ? tr('마디 확인 불가','Bar count unavailable') : tr('마디 계산 중','Counting bars…');
        const label = entry.label + ' · ' + detail;
        if (row.textContent !== label) row.textContent = label;
        setControlTitle(row, transcript?.countError ?? '');
    }

    function refreshCount(entry) {
        if (!isScorePage()) return;
        const row = libraryRows.get(entry.id);
        if (row && transcriptKey(row.entry) === transcriptKey(entry)) {
            updateLibraryLabel(row.button, row.entry, transcriptFor(row.entry));
        }
    }

    function refresh() {
        if (!isScorePage()) return;
        const unloaded = !emptyActions.hidden;
        const editor = currentEditor();
        const sections = !unloaded && !!editor?.inSectionView();
        sectionPanel.hidden = !sections;
        libraryForm.hidden = unloaded || sections;
        melodyLibrary.querySelector('.field-hint').hidden = unloaded || sections;
        sectionView.render();
        const entries = hummingEntries();
        if (!entries.some(entry => entry.id === librarySelection && transcriptFor(entry)?.abc)) {
            librarySelection = entries.find(entry => transcriptFor(entry)?.abc)?.id ?? '';
        }
        const placementReason = runBusyReason() || (unloaded ? 'openScore' : editor ? editor.placementReason() : 'noEditor');
        refreshRows(entries, unloaded || sections || !placementReason);
        const placement = editor?.placementVoices();
        syncOptions(partSelect, placement?.voices ?? []);
        partSelect.value = placement?.selected ?? '';
        setDisabled(partSelect, placementReason);
        setDisabled(libraryForm.elements.bar, placementReason);
        setDisabled(libraryForm.querySelector('button'), placementReason || (!librarySelection && 'selectTranscript'));
    }

    function refreshRows(entries, draggable) {
        const ids = new Set(entries.map(entry => entry.id));
        for (const [id, { item }] of libraryRows) {
            if (ids.has(id)) continue;
            item.remove();
            libraryRows.delete(id);
        }
        if (!libraryRows.size) libraryItems.textContent = '';
        for (const [index, entry] of entries.entries()) {
            if (!libraryRows.has(entry.id)) libraryRows.set(entry.id, createLibraryRow(entry.id));
            const record = libraryRows.get(entry.id);
            record.entry = entry;
            const { item, button: row, updateMenu } = record;
            const position = libraryItems.children[index];
            if (item !== position) libraryItems.insertBefore(item, position ?? null);
            const transcript = transcriptFor(entry);
            const ready = Boolean(transcript?.abc);
            if (ready && transcript.bars == null && !transcript.countError) void loadBarCount(entry, transcript, refreshCount);
            setDisabled(row, runBusyReason() || (melodyLibrary.inert && 'loadingScore') || (!ready && 'transcribeFirst'));
            row.draggable = !row.disabled && draggable;
            row.setAttribute('aria-pressed', String(entry.id === librarySelection));
            updateLibraryLabel(row, entry, transcript);
            updateMenu(entry);
        }
        if (!entries.length) libraryItems.textContent = tr('허밍에서 멜로디를 녹음하거나 가져오세요.', 'Record or import a melody in Humming.');
    }

    async function insertLibraryMelody(id, measure, voice) {
        const entry = hummingEntries().find(item => item.id === id);
        const abc = entry && transcriptFor(entry)?.abc;
        const editor = currentEditor();
        if (!abc || !editor?.isEditing() || runBusyReason() || !isScorePage()) return;
        inserting = true;
        librarySelection = id;
        onInsertionChange();
        try {
            const applied = await editor.insertMelody(abc, entry.voice ?? 'auto', measure, voice);
            if (applied) {
                message(tr(`${measure + 1}마디에 ${entry.label} 삽입됨`, `Inserted ${entry.label} at bar ${measure + 1}.`));
            } else if (isScorePage()) {
                message(tr('악보가 변경되어 삽입이 취소됐습니다.', 'Insertion cancelled because the score changed.'), true);
            }
        } catch (error) {
            message(error.message, true);
        } finally {
            inserting = false;
            onInsertionChange();
        }
    }
    libraryItems.addEventListener('click', event => {
        const row = event.target.closest('[data-library-id]');
        if (!row || row.disabled) return;
        librarySelection = row.dataset.libraryId;
        for (const { button } of libraryRows.values()) {
            button.setAttribute('aria-pressed', String(button === row));
        }
    });
    libraryItems.addEventListener('dragstart', event => {
        const row = event.target.closest('[data-library-id]');
        if (!row?.draggable) return;
        event.dataTransfer.setData(melodyDragType, row.dataset.libraryId);
        event.dataTransfer.effectAllowed = 'copy';
    });
    function canOpenLibraryDrop(event) {
        return isScorePage() && !emptyActions.hidden && !runBusyReason() && !tabAbc(tabs.activeKey).trim() &&
            event.dataTransfer.types.includes(melodyDragType);
    }
    emptyActions.addEventListener('dragover', event => {
        if (!canOpenLibraryDrop(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        emptyActions.dataset.hint = tr('멜로디를 악보로 열기', 'Open melody as a score');
        emptyActions.toggleAttribute('data-drop-active', true);
    });
    emptyActions.addEventListener('dragleave', event => {
        if (!emptyActions.contains(event.relatedTarget)) emptyActions.removeAttribute('data-drop-active');
    });
    libraryItems.addEventListener('dragend', () => emptyActions.removeAttribute('data-drop-active'));
    emptyActions.addEventListener('drop', event => {
        emptyActions.removeAttribute('data-drop-active');
        if (!canOpenLibraryDrop(event)) return;
        event.preventDefault();
        const id = event.dataTransfer.getData(melodyDragType);
        const entry = hummingEntries().find(item => item.id === id);
        const abc = entry && transcriptFor(entry)?.abc;
        if (!abc?.trim()) return message(tr('채보한 멜로디를 찾을 수 없습니다.', 'Transcribed melody unavailable.'), true);
        startScoreInTab(tabs.activeKey, scoreTitle(abc) || entry.label, abc);
    });
    scoreDocuments.addEventListener('melodydrop', ({ detail }) => {
        void insertLibraryMelody(detail.id, detail.measure, detail.voice);
    });
    libraryForm.addEventListener('submit', event => {
        event.preventDefault();
        void insertLibraryMelody(librarySelection, libraryForm.elements.bar.valueAsNumber - 1, partSelect.value);
    });

    return {
        refresh, get inserting() { return inserting; },
        attach(element) {
            if (element && sectionPanel.parentElement !== element) element.append(sectionPanel);
        },
        detach() {
            sectionPanel.hidden = true;
            sectionPanel.remove();
        },
        clear() {
            libraryRows.clear();
            libraryItems.replaceChildren();
        },
        destroy() { sectionView.destroy(); },
    };
}
