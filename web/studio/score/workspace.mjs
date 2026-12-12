import { createScoreDocuments } from './documents.mjs';
import { mountScoreTabs } from './tabs.mjs';
import { mountScoreLibrary } from './library.mjs';
import { mountScoreDialogs } from './dialogs.mjs';
import { pickStudioFile } from '../files/picker.mjs?v=shared-menus';
import { preferences } from '../preferences.mjs?v=20261211-studio';
import { lyricSectionNames } from '../prompt/panel.mjs?v=section-name-tags';
import { transcriptKey, legacyTranscriptKey } from '../workflow/content.mjs';
import { requestScore, useStudioDraft } from '../../score_viewer.js';

export function mountScoreWorkspace(node, {
    api, host, session, graph, studioFiles, queueInputs, melodies, transcripts, outputUrl,
    inputs, showPage, jobActive, runBusyReason, run, missingSavePath, composeDialog, controls,
    mountMelodyMenu, onScoreChange, onTabRemoved, onTabsRestored, onInsertionChange,
}) {
    const { shadow, dialog, tr, message, resultOptions } = host;
    const { getSignal, isScorePage } = session;
    const { targetNode, inputValue, result, widget, setValue } = graph;
    const generatedScore = () => result('generated-score')?.text?.[0];
    const isInserting = () => scoreLibrary.inserting;
    const hummingEntries = melodies.entries;
    const tabs = mountScoreTabs(shadow, node, {
        tr, finalScore: {
            node: () => targetNode('editor'), value: name => inputValue('editor', name),
            source: () => widget(node, 'source_abc')?.value ?? '',
            setSource: abc => setValue(node, widget(node, 'source_abc'), abc),
        },
        sessionSignal: getSignal, isScorePage,
        isInserting, pauseSong: host.pauseSong,
        onEditorSelected(editor) {
            scoreLibrary.attach(editor?.element);
            refreshScoreAction();
        },
        onSelectionChange: () => scoreLibrary.refresh(), onTabsChanged: onScoreChange, onRemove: onTabRemoved,
        editScoreName: target => scoreDialogs.editScoreName(target),
        addFileMenu: studioFiles.addScoreMenu,
        restoreMelody: transcripts.restoreTranscript, onError: error => message(error, true),
        onArchived(result) {
            if (!result.path || !result.absolute_path) throw missingSavePath();
            rememberScore(result.path);
            message(tr('악보를 저장했습니다.', 'Score saved.') + '\n' + result.absolute_path);
        },
    });
    const { pickerMenu } = studioFiles;
    const scores = createScoreDocuments(node, {
        api, tr, message, tabs, transcripts, requestScore, outputUrl, showPage, inputs,
        pickFile: (group, signal) => pickStudioFile(dialog, group, preferences.melodies, tr, signal, pickerMenu),
        getSignal, isBusy: jobActive,
        isInserting, isScorePage,
    });
    const { rememberScore, startScoreInTab } = scores;
    const scoreDialogs = mountScoreDialogs(shadow, node, {
        tr, message, tabs, transcripts, composeDialog, controls, queueInputs, targetNode,
        inputs, run, hummingEntries, runBusyReason, isScorePage,
        generatedScore, useGeneratedScore, startScoreInTab,
    });
    const { refreshScoreAction, editScoreName } = scoreDialogs;
    const scoreLibrary = mountScoreLibrary(shadow, {
        tabs, transcripts, tr, message, mountMelodyMenu, hummingEntries, runBusyReason,
        isScorePage, language: host.language,
        sectionNames: () => lyricSectionNames(inputValue('lyrics', 'value') ?? ''),
        onInsertionChange, refreshScoreAction, onScoreChange, editScoreName, startScoreInTab,
    });

    function useGeneratedScore() {
        resultOptions.open = false;
        const abc = generatedScore();
        if (!abc?.trim()) {
            message(tr('가져올 ABC 악보가 없습니다.','There is no ABC score to open.'), true);
            return;
        }
        const editor = targetNode('editor');
        if (editor) {
            delete node.properties.humcomposer_final_tab_closed;
            if (abc !== inputValue('editor', 'abc') || inputValue('editor', 'follow_input')) {
                useStudioDraft(editor, abc);
            }
            showPage('abc');
            tabs.selectTab('final');
        }
    }

    function enter() {
        const selected = tabs.selectTab(tabs.activeKey);
        tabs.getTab(tabs.activeKey)?.view?.resume();
        return selected;
    }

    function leave() {
        scoreLibrary.detach();
        tabs.suspend();
    }

    function dispose() {
        transcripts.clear();
        tabs.dispose();
        scoreLibrary.clear();
    }

    function restore(key) {
        tabs.restore(key);
        onTabsRestored();
        if (!key || key === 'final' || tabs.getTab(key)) return;
        const melody = hummingEntries().find(entry => transcriptKey(entry) === key || legacyTranscriptKey(entry) === key);
        if (melody) scores.openMelodyTab(melody);
    }

    function openSavedMelody(melody) {
        const entry = hummingEntries().find(item => item.id === melody.id && item.file === melody.file) || melody;
        if (transcripts.transcriptFor(entry)?.abc) scores.openMelodyTab(entry);
        else message(tr('이 멜로디의 채보 악보를 찾을 수 없습니다.','The melody transcription is unavailable.'), true);
    }

    function removeTranscript(key) {
        if (tabs.getTab(key)?.originalMelody) tabs.removeTab(key);
        transcripts.remove(key);
    }

    return {
        tabs, scores, scoreDialogs, scoreLibrary, generatedScore,
        enter, leave, dispose, restore, openSavedMelody, removeTranscript, destroy: scoreLibrary.destroy,
        get inserting() { return scoreLibrary.inserting; },
        closeDialogs: scoreDialogs.close, hasFinalScore: () => Boolean(tabs.tabAbc('final').trim()),
    };
}
