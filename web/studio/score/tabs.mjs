import { followedScoreSource } from '../workflow/content.mjs';
import { nextTabIndex } from '../tab_navigation.mjs';
import { setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { createScoreEditor, scoreTitle } from '../../score/editor.mjs?v=20261211-studio';
import { studioScoreEditor, mountStudioEditor, requestScore, useStudioDraft } from '../../score_viewer.js';

export function mountScoreTabs(shadow, node, {
    tr, finalScore, sessionSignal, isScorePage, isInserting, pauseSong,
    onEditorSelected, onSelectionChange, onRemove, onTabsChanged, editScoreName, addFileMenu,
    restoreMelody, onArchived, onError,
}) {
    const finalHost = shadow.querySelector('[data-score-host]');
    const scoreTabs = shadow.querySelector('[data-score-tabs]');
    const closeScoreDialog = shadow.querySelector('.close-score-dialog');
    const melodyLibrary = shadow.querySelector('.score-library');
    const emptyActions = shadow.querySelector('[data-empty-score-actions]');
    const documentTabs = new Map();
    let activeTab = 'final';
    let auditionPlaying = false;
    let unmountFinal;
    let finalIdentity = {};

    function tabIdentity(key) {
        return key === 'final' ? finalIdentity : documentTabs.get(key);
    }

    function editorFor(key) {
        return key === 'final' ? studioScoreEditor(finalScore.node()) : documentTabs.get(key)?.view;
    }
    const currentEditor = () => editorFor(activeTab);

    function openTabKeys() {
        return node.properties.humcomposer_final_tab_closed ? [...documentTabs.keys()] : ['final', ...documentTabs.keys()];
    }
    const followedSource = () => followedScoreSource(finalScore.source(), finalScore.value('follow_input'));
    function tabAbc(key) {
        if (key === 'final') {
            if (node.properties.humcomposer_final_tab_closed) return '';
            return followedSource() || finalScore.value('abc') || '';
        }
        const tab = documentTabs.get(key);
        return tab ? tab.view?.getDraft() ?? node.properties.humcomposer_open_scores?.[key]?.abc ?? '' : '';
    }

    function tabName(key) {
        if (key !== 'final') {
            const tab = documentTabs.get(key);
            const record = node.properties.humcomposer_open_scores?.[key] ?? node.properties.humcomposer_transcripts?.[key];
            return (record?.useScoreTitle && scoreTitle(tabAbc(key))) || tab.label;
        }
        return node.properties.humcomposer_final_filename || scoreTitle(tabAbc(key)) ||
            tr('최종 악보', 'Final score');
    }

    function onDraftPlaybackChange(playing) {
        auditionPlaying = playing;
        if (playing) pauseSong();
    }

    function pauseAudition() {
        if (auditionPlaying) currentEditor()?.togglePlayback();
    }

    function selectTab(key, rebuildTabs = true) {
        if (isInserting() || (key === 'final' ? node.properties.humcomposer_final_tab_closed : !documentTabs.has(key))) return;
        if (key !== activeTab) pauseAudition();
        activeTab = key;
        const file = node.properties.humcomposer_open_scores?.[key];
        const tab = documentTabs.get(key);
        if (tab && !tab.view && isScorePage()) showFile(key, file ?? { name: tab.label, abc: '', group: 'scores' });
        if (isScorePage()) {
            if (key === 'final') {
                const editor = finalScore.node();
                if (editor && !unmountFinal) {
                    const source = followedSource();
                    if (source) useStudioDraft(editor, source);
                    unmountFinal = mountStudioEditor(editor, finalHost, playing => {
                        if (activeTab === 'final') onDraftPlaybackChange(playing);
                    }, melodyLibrary);
                }
            }
            onEditorSelected(currentEditor());
        }
        finalHost.hidden = key !== 'final';
        for (const [id, tab] of documentTabs) tab.host.hidden = id !== key;
        if (rebuildTabs) renderScoreTabs();
        for (const button of scoreTabs.querySelectorAll('[data-score-tab]')) {
            const selected = button.dataset.scoreTab === key;
            button.setAttribute('aria-selected', String(selected));
            button.tabIndex = selected ? 0 : -1;
        }
        onSelectionChange();
        return true;
    }

    function renderScoreTabs() {
        const tabButtons = [];
        for (const id of openTabKeys()) {
            const group = document.createElement('div');
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('role', 'tab');
            button.dataset.scoreTab = id;
            button.textContent = tabName(id);
            if (tabAbc(id).trim()) {
                button.title = tr('더블 클릭 또는 F2로 악보 이름 변경','Double-click or press F2 to rename');
                button.setAttribute('aria-keyshortcuts', 'F2');
            }
            const panel = id === 'final' ? finalHost : documentTabs.get(id).host;
            panel.id ||= 'score-panel-' + crypto.randomUUID();
            panel.setAttribute('role', 'tabpanel');
            button.id = panel.id + '-tab';
            panel.setAttribute('aria-labelledby', button.id);
            button.setAttribute('aria-controls', panel.id);
            button.onclick = () => {
                // Keep the clicked button mounted between the two clicks of a double-click.
                selectTab(id, false);
                focusSelected();
            };
            button.ondblclick = () => editScoreName(button);
            group.append(button);
            const close = document.createElement('button');
            close.type = 'button'; close.textContent = '×';
            close.setAttribute('aria-label', tr('탭 닫기','Close tab') + ' · ' + button.textContent);
            close.onclick = () => requestTabClose(id);
            group.append(close);
            if (tabAbc(id).trim()) addFileMenu(group, id, button.textContent);
            tabButtons.push(group);
        }
        const plus = document.createElement('button');
        plus.type = 'button';
        plus.className = 'new-score-tab';
        plus.textContent = '+';
        plus.title = tr('새 악보 탭', 'New score tab');
        plus.setAttribute('aria-label', plus.title);
        plus.onclick = () => { if (!isInserting()) openFileTab(); };
        scoreTabs.replaceChildren(...tabButtons, plus);
        refreshControls();
    }

    function focusSelected() {
        scoreTabs.querySelector('[aria-selected=true]')?.focus();
    }

    function refreshLabels() {
        for (const button of scoreTabs.querySelectorAll('[data-score-tab]')) {
            const name = tabName(button.dataset.scoreTab);
            if (button.textContent === name) continue;
            button.textContent = name;
            button.nextElementSibling.setAttribute('aria-label', tr('탭 닫기','Close tab') + ' · ' + name);
        }
    }

    function refreshControls() {
        for (const item of scoreTabs.querySelectorAll('button:not([popover] button)')) setDisabled(item, isInserting() && 'inserting');
    }

    scoreTabs.addEventListener('keydown', event => {
        if (event.target.getAttribute('role') !== 'tab') return;
        if (event.key === 'F2' && event.target.dataset.scoreTab === activeTab) {
            event.preventDefault();
            editScoreName(event.target);
            return;
        }
        const ids = openTabKeys();
        const index = ids.indexOf(activeTab);
        const next = nextTabIndex(event.key, index, ids.length);
        if (next === undefined) return;
        event.preventDefault();
        selectTab(ids[next], false);
        focusSelected();
    });

    function removeTab(key) {
        const tab = documentTabs.get(key);
        const keys = openTabKeys();
        const index = keys.indexOf(key);
        if (index < 0) return;
        if (activeTab === key) currentEditor()?.closeOverview();
        if (node.properties.humcomposer_open_scores?.[key]) {
            delete node.properties.humcomposer_open_scores[key];
            node.graph?.change();
        }
        if (key === 'final') {
            finalIdentity = {};
            unmountFinal?.(); unmountFinal = undefined;
            node.properties.humcomposer_final_tab_closed = true;
            delete node.properties.humcomposer_final_filename;
            delete node.properties.humcomposer_final_score_group;
            delete node.properties.humcomposer_final_score_path;
            delete node.properties.humcomposer_final_edited;
            finalScore.setSource('');
            const editor = finalScore.node();
            if (editor) useStudioDraft(editor, '');
            node.graph?.change();
        } else {
            tab.view?.destroy();
            tab.host.remove();
            documentTabs.delete(key);
        }
        onRemove(key);
        const remaining = openTabKeys();
        if (remaining.length) selectTab(activeTab === key ? remaining[Math.min(index, remaining.length - 1)] : activeTab);
        else openFileTab();
        onTabsChanged();
        focusSelected();
    }

    async function requestTabClose(key) {
        const tab = documentTabs.get(key);
        if (!openTabKeys().includes(key) || isInserting() || closeScoreDialog.open) return;
        const identity = tabIdentity(key);
        const view = editorFor(key);
        await view?.whenEditsSettled();
        if (!openTabKeys().includes(key) || tabIdentity(key) !== identity || !isScorePage() || isInserting() || closeScoreDialog.open) return;
        const file = node.properties.humcomposer_open_scores?.[key];
        const draft = () => tabAbc(key);
        const edited = key === 'final' ? node.properties.humcomposer_final_edited || draft() !== finalScore.source()
            : file?.edited || (tab.originalMelody && tab.originalMelody.abc !== draft());
        if (!edited) {
            removeTab(key);
            return;
        }
        const form = closeScoreDialog.querySelector('form');
        const errorText = form.querySelector('[role="alert"]');
        const buttons = [...form.querySelectorAll('button')];
        const signal = sessionSignal();
        const runId = crypto.randomUUID();
        closeScoreDialog.querySelector('[data-close-score-name]').textContent = tabName(key);
        errorText.hidden = true;
        buttons.forEach(button => setDisabled(button, null));
        form.onsubmit = async event => {
            const choice = event.submitter?.value;
            if (choice === 'cancel') return;
            event.preventDefault();
            if (choice === 'save') {
                const abc = draft();
                buttons.forEach(button => setDisabled(button, 'savingScore'));
                try {
                    const result = await requestScore({ action: 'archive_score_draft', abc, run_id: runId,
                        label: tabName(key).replace(/\.abc$/i, '') }, signal);
                    if (signal.aborted || tabIdentity(key) !== identity) return;
                    onArchived(result);
                    if (draft() !== abc) { closeScoreDialog.close(); return; }
                } catch (error) {
                    if (!signal.aborted) {
                        errorText.textContent = error.message;
                        errorText.hidden = false;
                        onError(error.message);
                        buttons.forEach(button => setDisabled(button, null));
                    }
                    return;
                }
            } else if (choice === 'discard') {
                if (tab?.originalMelody) restoreMelody(key, tab.originalMelody);
            } else return;
            closeScoreDialog.close();
            removeTab(key);
        };
        closeScoreDialog.oncancel = event => { if (buttons[0].disabled) event.preventDefault(); };
        closeScoreDialog.addEventListener('close', () => {
            form.onsubmit = null;
            closeScoreDialog.oncancel = null;
        }, { once: true });
        closeScoreDialog.showModal();
    }

    function makeTab(key, label) {
        const host = document.createElement('div');
        host.className = 'score-wrap';
        host.hidden = true;
        finalHost.after(host);
        const tab = { host, label };
        documentTabs.set(key, tab);
        return tab;
    }

    function attachTabEditor(key, abc, onChange) {
        const tab = documentTabs.get(key);
        const callbacks = { followInput: () => false, setFollowInput() {}, onChange };
        if (tab.view) {
            tab.view.rebind(callbacks);
            tab.view.loadDraft(abc, { opening: true });
            return;
        }
        const view = createScoreEditor({ initialAbc: abc, request: requestScore, ...callbacks });
        tab.view = view;
        tab.host.replaceChildren();
        view.attach(tab.host);
        view.setStudioHost(true, melodyLibrary);
        view.onPlaybackChange(playing => { if (activeTab === key) onDraftPlaybackChange(playing); });
        view.resume();
    }

    function showFile(key, file) {
        documentTabs.get(key).label = file.name;
        const original = file.edited ? undefined : file.abc;
        attachTabEditor(key, file.abc, abc => {
            if (file.abc === abc) return;
            file.abc = abc; file.edited = abc !== original;
            (node.properties.humcomposer_open_scores ??= {})[key] = file;
            node.graph?.change();
        });
    }

    function loadFileTab(key, file, abc) {
        const record = { ...file, abc };
        (node.properties.humcomposer_open_scores ??= {})[key] = record;
        node.graph?.change();
        showFile(key, record);
    }

    function openFileTab() {
        const key = crypto.randomUUID();
        makeTab(key, tr('새 탭', 'New tab'));
        selectTab(key);
        emptyActions.querySelector('button').focus();
    }

    function openSourceScore(abc, filename = '', group = 'scores', savedPath) {
        node.properties.humcomposer_final_score_path = savedPath;
        delete node.properties.humcomposer_final_tab_closed;
        delete node.properties.humcomposer_final_edited;
        node.properties.humcomposer_final_score_group = group;
        node.properties.humcomposer_final_filename = filename;
        finalScore.setSource(abc);
        const editor = finalScore.node();
        if (editor) useStudioDraft(editor, abc);
        selectTab('final');
    }

    function restore(restoredKey) {
        for (const [key, file] of Object.entries(node.properties.humcomposer_open_scores ?? {})) {
            if (typeof file?.abc !== 'string' || typeof file.name !== 'string') continue;
            makeTab(key, file.name);
        }
        if (node.properties.humcomposer_final_tab_closed) {
            if (!documentTabs.size) makeTab(crypto.randomUUID(), tr('새 탭','New tab'));
            activeTab = documentTabs.keys().next().value;
        }
        if (documentTabs.has(restoredKey)) activeTab = restoredKey;
    }

    function suspend() {
        documentTabs.get(activeTab)?.view?.suspend();
        unmountFinal?.();
        unmountFinal = undefined;
        auditionPlaying = false;
    }

    function dispose() {
        if (closeScoreDialog.open) closeScoreDialog.close();
        for (const tab of documentTabs.values()) {
            tab.view?.destroy();
            tab.host.remove();
        }
        documentTabs.clear();
        finalIdentity = {};
        activeTab = 'final';
    }

    // The active tab can change while a composition is being generated or archived.
    function captureDestination() {
        const key = activeTab;
        return { key, identity: tabIdentity(key), source: finalScore.source(), draft: finalScore.value('abc') };
    }

    function canFill(destination) {
        const { key, identity, source, draft } = destination;
        if (tabIdentity(key) !== identity) return false;
        if (key === 'final') return !node.properties.humcomposer_final_tab_closed &&
            finalScore.source() === source && finalScore.value('abc') === draft;
        return documentTabs.has(key) && !tabAbc(key).trim();
    }

    function applyComposition({ destination, continuing, sourceName, useScoreTitle, path, abc }) {
        const target = continuing ? crypto.randomUUID() : destination.key;
        if (!continuing && !canFill(destination)) return false;
        if (target === 'final') openSourceScore(abc, '', 'scores', path);
        else {
            const name = continuing ? sourceName + tr(' · 이어 쓴 악보', ' · Continued') :
                scoreTitle(abc) || tr('생성 악보', 'Generated score');
            if (continuing) {
                currentEditor()?.closeOverview();
                makeTab(target, name);
            }
            loadFileTab(target, { name, group: 'scores', useScoreTitle, savedPath: path }, abc);
            if (continuing || activeTab === target) selectTab(target);
        }
        return true;
    }

    return {
        get activeKey() { return activeTab; },
        get activeHost() { return activeTab === 'final' ? finalHost : documentTabs.get(activeTab)?.host; },
        getTab: key => documentTabs.get(key), editorFor, currentEditor, openTabKeys, tabName, tabAbc,
        makeTab, removeTab, selectTab, loadFileTab, attachTabEditor, openSourceScore,
        focusSelected, refreshLabels, refreshControls, restore, pauseAudition, suspend, dispose, captureDestination, applyComposition,
    };
}
