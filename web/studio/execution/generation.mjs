import { setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { isEmptyArrangement } from '../../score/editor.mjs?v=20261211-studio';
import { nextTabIndex, showTabPanel } from '../tab_navigation.mjs';
import { syncOptions } from '../controls.mjs';
import { scoreReports, diagnostics } from './inputs.mjs';

export function mountGeneration(shadow, node, {
    tabs, tr, composeDialog, queueInputs, graph, runBusyReason,
}) {
    const { inputValue, targetNode, widget } = graph;
    const { openTabKeys, tabName, tabAbc } = tabs;
    const { sourceWidget, sourceAbcWidget, cotWidget, request, composeWidget, scoreNameWidget } = queueInputs;
    const cotControl = shadow.querySelector('#studio-cot');
    const cotUnavailable = shadow.querySelector('#cot-unavailable');
    const scoreSource = shadow.querySelector('[data-score-source]');
    const sourceHint = shadow.querySelector('[data-source-hint]');
    const generate = shadow.querySelector('[data-action="generate-audio"]');
    const generationFields = shadow.querySelectorAll('#generate .generation-fields [data-bind]');
    const textScoreButtons = shadow.querySelectorAll('[data-action="text-score"], .prompt-score-dialog [type="submit"]');
    const generationSummary = shadow.querySelector('[data-generation-summary]');
    let selectedScoreTab = '';

    function restore() {
        const savedTab = node.properties.humcomposer_generate_tab;
        selectedScoreTab = savedTab === undefined && ['abc', 'draft'].includes(sourceWidget?.value) ? 'final' : savedTab ?? '';
        if (!tabAbc(selectedScoreTab).trim()) selectedScoreTab = '';
    }

    function removeTab(key) {
        if (selectedScoreTab !== key) return;
        chooseScoreTab('');
    }

    function chooseScoreTab(key) {
        selectedScoreTab = key;
        node.properties.humcomposer_generate_tab = key;
        node.graph?.change();
    }

    function refreshGenerate() {
        const reason = runBusyReason();
        const busy = reason === 'job';
        const options = [{ name: tr('없음 · 프롬프트만', 'None · Prompt only'), id: '' }];
        for (const key of openTabKeys()) {
            const abc = tabAbc(key);
            if (abc.trim() && !isEmptyArrangement(abc)) options.push({ name: tabName(key), id: key });
        }
        syncOptions(scoreSource, options);
        const usingScore = selectedScoreTab && options.some(option => option.id === selectedScoreTab);
        scoreSource.value = usingScore ? selectedScoreTab : '';
        setDisabled(scoreSource, busy ? 'job' : !sourceWidget && 'scoreSource');
        sourceHint.textContent = usingScore
            ? tr('선택한 악보에 프롬프트의 곡 스타일과 가사를 적용합니다.', 'Use the selected score with the style and lyrics from Prompt.')
            : tr('프롬프트에서 바로 오디오를 생성합니다.', 'Generate audio directly from Prompt.');
        cotControl.closest('.field').hidden = !usingScore;
        cotControl.value = cotWidget?.value === 'melody' ? 'melody' : 'full';
        setDisabled(cotControl, busy ? 'job' : !cotWidget ? 'workflowInput' : !usingScore && 'selectScore');
        cotUnavailable.hidden = Boolean(cotWidget);
        if (!cotWidget) cotControl.setAttribute('aria-describedby', cotUnavailable.id);
        else cotControl.removeAttribute('aria-describedby');
        const workflowReason = !sourceWidget ? 'scoreSource' : !request && 'requestInput';
        for (const button of textScoreButtons) {
            setDisabled(button, reason || workflowReason || (!scoreNameWidget && 'scoreNameInput') ||
                (!scoreReports.some(role => targetNode(role)) && 'reportNode'));
        }
        setDisabled(composeDialog.querySelector('[type="submit"]'), reason || workflowReason ||
            ((!composeWidget || !targetNode('base-abc')) && 'composeNode'));
        setDisabled(generate, reason || workflowReason || (!targetNode('audio') && 'audioNode') ||
            (usingScore && !sourceAbcWidget && 'scoreAbc'));
        setDisabled(shadow.querySelector('[data-action="diagnostics"]'), reason || (!usingScore && 'selectScore') ||
            workflowReason || (!sourceAbcWidget && 'scoreAbc') || (!diagnostics.some(role => targetNode(role)) && 'reportNode'));
        for (const field of generationFields) {
            const [role, name] = field.dataset.bind.split(':');
            setDisabled(field, busy ? 'job' : !widget(targetNode(role), name) && 'workflowInput');
        }
        updateSummary();
    }

    function updateSummary() {
        const variations = inputValue('audio-latent', 'batch_size');
        const duration = inputValue('music-generation', 'max_duration');
        generationSummary.textContent = variations != null && duration != null
            ? tr(`변형 ${variations}개 · 최대 ${duration}초`, `${variations} variation${variations === 1 ? '' : 's'} · Max ${duration} s`) : '';
    }

    const generationTabs = [...shadow.querySelectorAll('[data-generation-tab]')];
    for (const tab of generationTabs) {
        tab.addEventListener('click', () => showTabPanel(generationTabs, tab));
        tab.addEventListener('keydown', event => {
            const index = generationTabs.indexOf(tab);
            const next = nextTabIndex(event.key, index, generationTabs.length);
            if (next === undefined) return;
            event.preventDefault();
            event.stopPropagation();
            generationTabs[next].focus();
            generationTabs[next].click();
        });
    }

    scoreSource.addEventListener('change', () => {
        chooseScoreTab(scoreSource.value);
        refreshGenerate();
    });

    return { restore, removeTab, refresh: refreshGenerate, updateSummary, get source() { return scoreSource.value; } };
}
