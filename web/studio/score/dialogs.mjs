import { setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { mountStaffTitleInput } from '../../score/renderer.mjs?v=20261211-studio';

export function mountScoreDialogs(shadow, node, {
    tr, message, tabs, transcripts, composeDialog, controls, queueInputs, targetNode,
    inputs, run, hummingEntries, runBusyReason, isScorePage, generatedScore,
    useGeneratedScore, startScoreInTab,
}) {
    const { tabName, tabAbc, currentEditor, selectTab } = tabs;
    const { transcriptFor, saveTranscript } = transcripts;
    const { composeWidget, scoreNameWidget } = queueInputs;
    const melodyLibrary = shadow.querySelector('.score-library');
    const emptyActions = shadow.querySelector('[data-empty-score-actions]');
    const compositionResult = shadow.querySelector('[data-score-result]');
    const composeScore = shadow.querySelector('[data-action="open-compose-score"]');
    const scoreActionLabel = composeScore.querySelector('[data-score-action-label]');
    const nameDialog = shadow.querySelector('.score-name-dialog');
    const melodySelect = composeDialog.querySelector('[data-compose-melody]');
    const composeFields = composeDialog.querySelectorAll('[data-bind]');

    const promptScoreDialog = shadow.querySelector('.prompt-score-dialog');
    const promptScoreForm = promptScoreDialog.querySelector('form');
    const scoreNameField = promptScoreForm.elements.scoreName;
    promptScoreDialog.querySelector('[data-cancel-prompt-score]').onclick = () => promptScoreDialog.close();
    scoreNameField.oninput = () => scoreNameField.setCustomValidity('');
    promptScoreForm.onsubmit = event => {
        event.preventDefault();
        const name = scoreNameField.value.trim().replace(/\.abc$/i, '').trim();
        if (!name || /^\.|[<>:"/\\|?*\x00-\x1f]|[. ]$/u.test(name) ||
            /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(name)) {
            scoreNameField.setCustomValidity(tr('파일 이름으로 사용할 수 있는 이름을 입력하세요.', 'Enter a valid filename.'));
            scoreNameField.reportValidity();
            return;
        }
        promptScoreDialog.close();
        void run('text-score', undefined, { scoreName: name });
    };

    function openPromptScore() {
        if (runBusyReason()) return;
        if (!scoreNameWidget) {
            message(tr('악보 파일 이름을 지정하려면 ComfyUI 서버를 재시작하세요.', 'Restart ComfyUI to enable named score files.'), true);
            return;
        }
        scoreNameField.value = (node.properties.humcomposer_song_title || tr('제목 없는 악보', 'Untitled score')).slice(0, scoreNameField.maxLength);
        scoreNameField.setCustomValidity('');
        promptScoreDialog.showModal();
        scoreNameField.select();
    }

    function updateComposeHint() {
        composeDialog.querySelector('#compose-source-hint').textContent = melodySelect.value
            ? tr('프롬프트, 가사, 선택한 멜로디로 작곡합니다.', 'Compose from prompt, lyrics and the selected melody.')
            : tr('프롬프트와 가사로 작곡합니다.', 'Compose from prompt and lyrics.');
    }
    melodySelect.addEventListener('change', updateComposeHint);

    const composeLabel = extending => extending ? tr('악보 이어 쓰기','Extend score') : tr('악보 생성','Generate score');

    function validScoreName(field) {
        const name = field.value.trim();
        if ((!name && field.required) || /[%\x00-\x1f\x7f-\x9f\u2028\u2029]/u.test(name)) {
            field.setCustomValidity(tr('줄바꿈과 %가 없는 악보 이름을 입력하세요.', 'Enter a score name without line breaks or %.'));
            field.reportValidity();
            return false;
        }
        return true;
    }

    function openNewScoreDialog() {
        if (runBusyReason() || nameDialog.open) return;
        const key = tabs.activeKey;
        const form = nameDialog.querySelector('form');
        const field = form.elements.namedItem('title');
        field.value = tr('제목 없는 악보','Untitled score');
        field.setCustomValidity('');
        field.oninput = () => field.setCustomValidity('');
        form.onsubmit = async event => {
            event.preventDefault();
            const name = field.value.trim();
            if (!validScoreName(field)) return;
            const view = currentEditor();
            await view?.whenEditsSettled();
            if (!nameDialog.open || key !== tabs.activeKey || !isScorePage() || runBusyReason()) return;
            nameDialog.close();
            if (tabAbc(key).trim()) return;
            const abc = 'X:1\nT:' + name + '\nM:4/4\nL:1/4\nQ:1/4=120\nK:C\nV:Vocal\nz4|\nV:Ins\nz4|\n';
            startScoreInTab(key, name, abc);
        };
        nameDialog.showModal();
        field.select();
    }
    nameDialog.querySelector('[data-name-cancel]').onclick = () => nameDialog.close();

    function editScoreName(target) {
        const staff = target.hasAttribute('data-score-title');
        const key = staff ? tabs.activeKey : target.dataset.scoreTab;
        const view = currentEditor();
        if (!view || key !== tabs.activeKey || !tabAbc(key).trim() || runBusyReason() || target.hidden) return;
        if (staff && !view.isEditing()) return;
        const field = document.createElement('input');
        field.type = 'text';
        field.required = true;
        field.maxLength = 100;
        field.dir = 'auto';
        field.setAttribute('aria-label', tr('악보 이름','Score name'));
        field.value = staff ? target.textContent : tabName(key);
        field.oninput = () => field.setCustomValidity('');
        function finish() {
            field.onblur = null;
            field.remove();
            if (!staff) target.hidden = false;
        }
        field.onblur = finish;
        field.onkeydown = async event => {
            if (event.isComposing || event.keyCode === 229 || !['Enter', 'Escape'].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === 'Escape') {
                finish();
                if (!staff) target.focus();
                return;
            }
            if (!validScoreName(field)) return;
            const name = field.value.trim();
            await view.whenEditsSettled();
            if (!field.isConnected || currentEditor() !== view || tabs.activeKey !== key || !isScorePage() || runBusyReason()) return;
            finish();
            const record = node.properties.humcomposer_open_scores?.[key];
            if (key === 'final') {
                delete node.properties.humcomposer_final_filename;
                node.properties.humcomposer_final_edited = true;
            } else if (record) {
                record.useScoreTitle = true;
                record.edited = true;
            } else {
                const transcript = transcripts.get(key);
                saveTranscript(key, { ...transcript, abc: tabAbc(key), useScoreTitle: true });
            }
            view.rename(name);
            selectTab(key);
            node.graph?.change();
            inputs();
            if (!staff) tabs.focusSelected();
        };
        if (staff) mountStaffTitleInput(target, field);
        else {
            field.className = 'score-tab-name';
            field.style.width = target.getBoundingClientRect().width + 'px';
            target.before(field);
            target.hidden = true;
        }
        field.focus();
        field.select();
    }

    function refreshCompositionResult() {
        compositionResult.hidden = !generatedScore()?.trim();
        setDisabled(compositionResult, runBusyReason() || (!emptyActions.hidden && 'openScore') ||
            (compositionResult.hidden && 'noGeneratedScore') || (!targetNode('editor') && 'noEditor'));
    }
    function refreshScoreAction() {
        if (!isScorePage()) return;
        const editor = currentEditor();
        const documentState = editor?.documentState() ?? (tabAbc(tabs.activeKey).trim() ? 'opening' : 'empty');
        const opening = documentState === 'opening';
        const ready = documentState === 'open';
        emptyActions.hidden = ready;
        emptyActions.querySelector('[data-score-start-hint]').hidden = opening;
        emptyActions.querySelector('[data-score-opening]').hidden = !opening;
        for (const button of emptyActions.querySelectorAll('button')) setDisabled(button, runBusyReason() || (opening && 'loadingScore'));
        const host = tabs.activeHost;
        if (host) host.inert = !ready;
        melodyLibrary.inert = opening;
        const reason = ready ? editor?.continuationReason() ?? 'noEditor' : opening ? 'loadingScore' : 'openScore';
        const composeFromScratch = reason === 'draftNotes';
        scoreActionLabel.textContent = composeLabel(ready && !composeFromScratch);
        setDisabled(composeScore, runBusyReason() || ((!composeWidget || !targetNode('base-abc')) && 'composeNode') ||
            (!composeFromScratch && reason));
        refreshCompositionResult();
    }

    function openComposeScore(sourceTab = '') {
        if (runBusyReason()) return;
        if (!composeWidget || !targetNode('base-abc')) {
            message(tr('악보 생성 노드를 불러오려면 ComfyUI를 재시작하고 Studio 워크플로를 여세요.',
                'Restart ComfyUI and open the Studio workflow to load the score generator.'), true);
            return;
        }
        const label = composeLabel(Boolean(sourceTab));
        const titleField = composeDialog.querySelector('[name="scoreTitle"]');
        titleField.value = '';
        setDisabled(titleField, sourceTab && 'continuationName');
        titleField.closest('label').hidden = Boolean(sourceTab);
        titleField.setCustomValidity('');
        titleField.oninput = () => titleField.setCustomValidity('');
        composeDialog.querySelector('#compose-score-title').textContent = label;
        composeDialog.querySelector('[data-compose-label]').textContent = label;
        composeDialog.querySelector('label[for="compose-source"]').textContent = sourceTab
            ? tr('사용할 악보','Source score') : tr('소스 멜로디','Source melody');
        setDisabled(melodySelect, sourceTab && 'continueScore');
        melodySelect.replaceChildren(sourceTab ? new Option(tabName(sourceTab), sourceTab) : new Option(tr('없음','None'), ''));
        for (const entry of sourceTab ? [] : hummingEntries()) {
            const transcript = transcriptFor(entry);
            if (!transcript?.abc?.trim()) continue;
            const bars = transcript.bars;
            const length = bars ? ' · ' + tr(`${bars}마디`, `${bars} ${bars === 1 ? 'bar' : 'bars'}`) : '';
            melodySelect.add(new Option(entry.label + length, entry.id));
        }
        if (sourceTab) composeDialog.querySelector('#compose-source-hint').textContent =
            tr('현재 편집한 악보 뒤에 이어 쓰고 결과를 새 탭에 엽니다.', 'Continue from the latest edits and open the result in a new tab.');
        else updateComposeHint();
        for (const field of composeFields) {
            controls.syncBoundControl(field);
            field.required = true;
        }
        composeDialog.querySelector('.compose-advanced').open = false;
        composeDialog.showModal();
        (sourceTab ? composeDialog.querySelector('input[name="planningMode"]:checked') : melodySelect).focus();
    }
    for (const button of composeDialog.querySelectorAll('[data-compose-cancel]')) {
        button.addEventListener('click', () => composeDialog.close());
    }
    composeDialog.querySelector('form').addEventListener('submit', event => {
        event.preventDefault();
        const sourceTab = melodySelect.disabled ? melodySelect.value : '';
        const entry = sourceTab ? undefined : hummingEntries().find(item => item.id === melodySelect.value);
        const prefix = entry && transcriptFor(entry)?.abc;
        const titleField = event.currentTarget.elements.scoreTitle;
        if (!sourceTab && !validScoreName(titleField)) return;
        composeDialog.close();
        if (!sourceTab && melodySelect.value && !prefix?.trim()) {
            message(tr('선택한 멜로디를 다시 채보하세요.', 'Transcribe the selected melody again.'), true);
            return;
        }
        controls.applyComposition(composeFields);
        const mode = event.currentTarget.elements.planningMode.value;
        if (sourceTab) void run('continue-score', undefined, { sourceTab, mode });
        else void run('compose-score', undefined, { prefix: prefix || '', mode, scoreName: titleField.value.trim() });
    });
    compositionResult.onclick = useGeneratedScore;
    composeScore.onclick = () => {
        if (!composeScore.disabled) openComposeScore(currentEditor()?.continuationReason() === 'draftNotes' ? '' : tabs.activeKey);
    };

    function close() {
        if (nameDialog.open) nameDialog.close();
        if (composeDialog.open) composeDialog.close();
        if (promptScoreDialog.open) promptScoreDialog.close();
    }

    return { refreshScoreAction, refreshCompositionResult, editScoreName, openPromptScore, openNewScoreDialog, close };
}
