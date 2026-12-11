import { nextTabIndex, showTabPanel } from './studio/tab_navigation.mjs';
import { melodyRoles, melodyProcessors, workflowRows, melodyAssets, listMelodies, roleMelodyFile,
    transcriptKey, legacyTranscriptKey, storedTranscript } from './studio/workflow_content.mjs';
import { createMelodyMenu } from './studio/melody_menu.mjs';
import { downloadBlob, withProjectFileLock } from './studio/file_actions.mjs';
import { mountScoreTabs } from './studio/score_tabs.mjs';
import { createRecoverySave } from './studio/recovery_save.mjs';
import { createRunInputPreparer, planStudioRun, scoreReports, diagnostics } from './studio/run_inputs.mjs';
import { bindQueueInputs } from './studio/queue_inputs.mjs';
import { app } from '../../scripts/app.js';
import { api } from '../../scripts/api.js';
import { t, getLocale, setLocale, onLocaleChange, setDisabled, setControlTitle, translateTree } from './i18n.mjs?v=20261211-studio';
import { beginStudioCapture, connectStudioRecorder, startStudioRecording, stopStudioRecording } from './humming_audio.js';
import { clearScorePreviewCache, requestScore, useStudioDraft } from './score_viewer.js';
import { isEmptyArrangement, scoreTitle, withScoreTitle } from './score/editor.mjs?v=20261211-studio';
import { createSectionView } from './studio/sections.mjs?v=insert-blank-section';
import { melodyDragType, mountStaffTitleInput } from './score/renderer.mjs?v=20261211-studio';
import { playbackTimeline } from './score/playback.mjs?v=20261211-studio';
import { mountFolderSettings } from './studio/folders.mjs';
import { pickStudioFile } from './studio/file_picker.mjs?v=shared-menus';
import { mountProjectLibrary, detachHistory, projectStudio, projectKey, projectPathTitle, indexProjectSongs } from './studio/projects.mjs?v=shared-menus';
import { studioIcon, mountStudioLayout } from './studio/layout.mjs?v=shared-menus';
import { accentAppearance, bindAccentPicker, accents, preferences, savePreferences, generationDefaults, rememberedGeneration, validDirectory, routeAudio } from './studio/preferences.mjs?v=20261211-studio';
import { lyricSectionNames, mountPrompt } from './studio/prompt.mjs?v=section-name-tags';
import { mountExpandedEditor } from './studio/text_editor.mjs';
import { hummingSectionName, mountHummingWorkspace } from './studio/humming.mjs?v=shared-menus';

const studioRole = 'humcomposer_studio_role';
const promptStyleProperty = 'humcomposer_prompt_style';
const installations = new WeakMap();
const deletedAudioUrls = new Set();
const studioFontStylesheet = 'https://fonts.googleapis.com/css2?family=Geist:wght@100..900&family=Noto+Sans+KR:wght@100..900&display=swap';
let studioFontsRequested = false;
const projectsDirectory = () => 'workflows/' + preferences.projects;
function studioNodes(graph, result = new Map(), path = []) {
    for (const node of graph.nodes) {
        const segments = [...path, node.id];
        if (node.properties?.[studioRole]) {
            const role = node.properties[studioRole];
            result.set(role, {
                node, executionId: segments.join(':'), outputId: path.length ? `${graph.id}:${node.id}` : String(node.id),
            });
            if (melodyRoles.includes(role)) {
                for (const [suffix, processor] of melodyProcessors(graph.nodes)) {
                    result.set(role + '-' + suffix, { node: processor });
                }
            }
            if (role === 'sampler') {
                const latents = graph.nodes.filter(candidate => candidate.type === 'EmptyYuE2LatentAudio');
                if (latents.length === 1) result.set('audio-latent', { node: latents[0] });
            }
            if (role === 'generated-score') {
                const composers = graph.nodes.filter(candidate => candidate.type === 'YuE2HumSongComposer');
                if (composers.length === 1) result.set('arrangement-composer', { node: composers[0] });
            }
        }
        if (node.subgraph) studioNodes(node.subgraph, result, segments);
    }
    return result;
}

const widget = (node, name) => node.widgets?.find(item => item.name === name);

function setValue(node, item, value) {
    if (!item || Object.is(item.value, value)) return;
    const previous = item.value;
    item.value = value;
    item.callback?.(value, app.canvas, node);
    node.onWidgetChanged?.(item.name, value, previous, item);
    node.graph?.change();
    node.setDirtyCanvas(true, true);
}

function outputUrl(file) {
    const parameters = new URLSearchParams({ filename: file.filename, type: file.type ?? 'output', subfolder: file.subfolder ?? '' });
    return api.apiURL('/view?' + parameters);
}

function attachStudio(node) {
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    let english = getLocale() !== 'ko';
    host.lang = english ? 'en' : 'ko';
    const tr = (ko, en) => english ? en : ko;
    const updateLayoutLanguage = mountStudioLayout(shadow, english);
    const stylesheet = shadow.querySelector('link[rel="stylesheet"]');
    stylesheet.href = new URL('./studio/studio.css?v=shared-menus', import.meta.url).href;
    const dialog = shadow.querySelector('dialog');
    const expandedEditor = mountExpandedEditor(shadow);
    const player = shadow.querySelector('.result-player');
    const caption = shadow.querySelector('[data-result-caption]');
    const status = shadow.querySelector('.run-status [role="status"]');
    const cancel = shadow.querySelector('[data-action="cancel"]');
    const reports = shadow.querySelector('[data-reports]');
    const workspace = shadow.querySelector('.workspace');
    const melodyLibrary = shadow.querySelector('.score-library');
    const libraryItems = shadow.querySelector('[data-library-items]');
    const libraryForm = shadow.querySelector('[data-library-form]');
    let librarySelection = '';
    let inserting = false;
    const emptyActions = shadow.querySelector('[data-empty-score-actions]');
    const compositionResult = shadow.querySelector('[data-score-result]');
    const composeScore = shadow.querySelector('[data-action="open-compose-score"]');
    const scoreActionLabel = composeScore.querySelector('[data-score-action-label]');
    const deleteMelodyDialog = shadow.querySelector('.delete-melody-dialog');
    const nameDialog = shadow.querySelector('.score-name-dialog');
    const interruptDialog = shadow.querySelector('.interrupt-task-dialog');
    const barRequests = new Map();
    const pages = [...shadow.querySelectorAll('[data-page]')];
    const navigation = [...shadow.querySelectorAll('[data-nav]')];
    const resultOptions = shadow.querySelector('.result-options');
    const generatedScoreAction = resultOptions.querySelector('[data-action="use-generated"]');
    const reportDetails = resultOptions.querySelector('[data-diagnostics]');
    const seek = shadow.querySelector('[data-seek]');
    const time = shadow.querySelector('[data-time]');
    const play = shadow.querySelector('[data-action="play-audio"]');
    const mute = shadow.querySelector('[data-action="toggle-mute"]');
    const projectPicker = shadow.querySelector('.project-picker');
    const projectFile = shadow.querySelector('[data-project-file]');
    const cotControl = shadow.querySelector('#studio-cot');
    const cotUnavailable = shadow.querySelector('#cot-unavailable');
    const scoreSource = shadow.querySelector('[data-score-source]');
    const sourceHint = shadow.querySelector('[data-source-hint]');
    const generate = shadow.querySelector('[data-action="generate-audio"]');
    let mounts = [];
    let nodes = new Map();
    let job = null;
    const queueInputs = bindQueueInputs(node, () => job?.action === 'text-score' ? job.scoreName || '' : '');
    const { sourceWidget, sourceAbcWidget, cotWidget, request, transcribeWidget, composeWidget, scoreNameWidget } = queueInputs;
    let audioUrl = '', selectedSongUrl, lastOutputUrl = '';
    let selectedMelody = '', lastWorkPage = '', projectFiles = [];
    const melodyDurations = new Map();
    let savedSongs = [];
    let latestSongFiles = new Set();
    let mediaTab = 'songs', mediaScope = 'all';
    const mediaTabs = [...shadow.querySelectorAll('[data-media-tab]')];
    const scopeSelect = shadow.querySelector('[data-media-scope]');
    let songListVersion = 0, songsLoaded = false;
    let projectRecords = [], songIndex = indexProjectSongs([], []);
    let auditionPlaying = false;
    let lifecycle;
    let pageId;
    let projectBusy = false, retiredProject = false;
    let autosaveTimer;
    const recovery = createRecoverySave({
        directory: projectsDirectory,
        enabled: () => preferences.autosave,
        store: (path, snapshot, options) => api.storeUserData(path, snapshot, options),
        onBusyChange: refreshProjectControls,
        onSaved() {
            if (dialog.open && ['home','projects'].includes(pageId)) void refreshProjects();
        },
    });
    let namedBaseline, savePhase = '', headerTimer, readingBaseline;
    const topName = shadow.querySelector('[data-top-project]');
    const topStatus = shadow.querySelector('[data-project-status]');
    const switchMenu = shadow.getElementById('studio-project-switch');
    const saveMenu = shadow.getElementById('studio-save-menu');
    let initializedGeneration = false;
    const inputValue = (role, name) => widget(nodes.get(role)?.node ?? {}, name)?.value;
    const { refresh: refreshPrompt, destroy: destroyPrompt } = mountPrompt(shadow.querySelector('[data-prompt]'), tr, {
        read: role => role === 'title' ? node.properties.humcomposer_song_title : inputValue(role, 'value'),
        readStyle: () => nodes.get('style')?.node.properties?.[promptStyleProperty],
        write(role, value, style) {
            if (role === 'title') {
                if (value) node.properties.humcomposer_song_title = value;
                else delete node.properties.humcomposer_song_title;
                node.graph?.change();
                return;
            }
            const target = nodes.get(role)?.node;
            const item = widget(target ?? {}, 'value');
            if (!item) return;
            if (style) {
                target.properties[promptStyleProperty] = structuredClone(style);
                if (item.value === value) target.graph?.change();
            }
            setValue(target, item, value);
            for (const mirror of shadow.querySelectorAll(`[data-bind="${role}:value"]`)) mirror.value = value;
            refreshGenerate();
        },
    });
    let selectedScoreTab = '';
    const tabs = mountScoreTabs(shadow, node, {
        tr, finalScore: {
            node: () => nodes.get('editor')?.node, value: name => inputValue('editor', name),
            source: sourceABC, setSource: abc => setValue(node, widget(node, 'source_abc'), abc),
        },
        sessionSignal: () => lifecycle.signal, isScorePage: () => pageId === 'abc',
        isInserting: () => inserting, isPlaying: () => auditionPlaying, onDraftPlaybackChange,
        onEditorSelected(editor) {
            const element = editor?.element;
            if (element && sectionPanel.parentElement !== element) element.append(sectionPanel);
            refreshScoreAction();
        },
        onSelectionChange: refreshLibrary, onTabsChanged: refreshGenerate,
        onRemove(key) { if (selectedScoreTab === key) chooseScoreTab(''); },
        editScoreName, addFileMenu(row, id, name) {
            const location = scoreFile(id);
            const props = node.properties;
            const group = id === 'final' ? props.humcomposer_final_score_group :
                props.humcomposer_open_scores?.[id]?.group || (props.humcomposer_transcripts?.[id] && 'transcriptions');
            const target = location?.kind === 'output' && ['scores','transcriptions','inputScores','songTranscriptions'].includes(group) ? storedFile(group, location.path) : null;
            appendFileMenu(row, tr('악보 옵션','Score options') + ' · ' + name, location, target);
        },
        restoreMelody: saveTranscript, onError: error => message(error, true),
        onArchived(result) {
            if (!result.path || !result.absolute_path) throw missingSavePath();
            rememberFile('humcomposer_score_files', result.path);
            message(tr('악보를 저장했습니다.', 'Score saved.') + '\n' + result.absolute_path);
        },
    });
    const { currentEditor, openTabKeys, tabName, tabAbc, makeTab, removeTab, selectTab, loadFileTab,
        attachTabEditor, openSourceScore } = tabs;
    const sectionPlan = () => widget(node, 'section_plan')?.value ?? '';
    const assignments = () => workflowRows(sectionPlan()).filter(row =>
        !(row?.section === '' && row.clip === '' && row.mode === 'LOCK'));
    const assetWidget = widget(node, 'section_assets');
    const referenceAssets = () => melodyAssets(assetWidget?.value);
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
    const composeDialog = shadow.querySelector('[aria-labelledby="compose-score-title"]');
    const melodySelect = composeDialog.querySelector('[data-compose-melody]');
    const composeFields = composeDialog.querySelectorAll('[data-bind]');
    const transcripts = new Map();

    function syncDecimalStep(field, format) {
        if (!field.dataset.decimals || !Number.isFinite(field.valueAsNumber)) return;
        const [mantissa, exponent = '0'] = field.value.toLowerCase().split('e');
        const places = (mantissa.split('.')[1]?.length ?? 0) - Number(exponent);
        const decimals = Number(field.dataset.decimals);
        field.step = '1e-' + Math.max(decimals, places);
        if (format && places < decimals) field.value = field.valueAsNumber.toFixed(decimals);
    }
    for (const formRoot of [dialog, composeDialog]) {
        formRoot.addEventListener('input', event => syncDecimalStep(event.target, false));
        formRoot.addEventListener('change', event => syncDecimalStep(event.target, true));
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
        if (job || inserting || projectBusy || nameDialog.open) return;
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
            if (!nameDialog.open || key !== tabs.activeKey || pageId !== 'abc' || job || projectBusy) return;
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
        if (!view || key !== tabs.activeKey || !tabAbc(key).trim() || job || inserting || projectBusy || target.hidden) return;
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
            if (!field.isConnected || currentEditor() !== view || tabs.activeKey !== key || pageId !== 'abc' || job || inserting || projectBusy) return;
            finish();
            const record = node.properties.humcomposer_open_scores?.[key];
            if (key === 'final') {
                delete node.properties.humcomposer_final_filename;
                node.properties.humcomposer_final_edited = true;
            } else if (record) {
                record.useScoreTitle = true;
                record.edited = true;
            } else {
                const transcript = transcripts.get(key) ?? node.properties.humcomposer_transcripts?.[key];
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
        compositionResult.hidden = !result('generated-score')?.text?.[0]?.trim();
        setDisabled(compositionResult, runBusyReason() || (!emptyActions.hidden && 'openScore') ||
            (compositionResult.hidden && 'noGeneratedScore') || (!nodes.has('editor') && 'noEditor'));
    }
    function refreshScoreAction() {
        if (pageId !== 'abc') return;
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
        setDisabled(composeScore, runBusyReason() || ((!composeWidget || !nodes.has('base-abc')) && 'composeNode') ||
            (!composeFromScratch && reason));
        refreshCompositionResult();
    }

    function openComposeScore(sourceTab = '') {
        if (job || projectBusy) return;
        if (!composeWidget || !nodes.has('base-abc')) {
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
            syncBoundControl(field);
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
        const generator = nodes.get('score-generation')?.node;
        for (const field of composeFields) {
            if (field.disabled) continue;
            const [, name] = field.dataset.bind.split(':');
            setValue(generator, widget(generator, name), field.valueAsNumber);
        }
        const mode = event.currentTarget.elements.planningMode.value;
        if (sourceTab) void run('continue-score', undefined, { sourceTab, mode });
        else void run('compose-score', undefined, { prefix: prefix || '', mode, scoreName: titleField.value.trim() });
    });
    const clipNames = { theme: tr('메인 테마', 'Main theme'), intro: tr('인트로', 'Intro'), bridge: tr('브리지', 'Bridge') };

    const clipFile = role => roleMelodyFile(inputValue, role);

    let melodyFolderKey, melodyFolder;
    async function melodyDirectory() {
        const props = node.properties;
        if (!props.humcomposer_project_id) {
            const path = props.humcomposer_project_path;
            props.humcomposer_project_id = path ? JSON.stringify([app.rootGraph.id || '', path]) : crypto.randomUUID();
            node.graph?.change();
        }
        const key = JSON.stringify([preferences.melodies, props.humcomposer_project_id]);
        if (key === melodyFolderKey) return melodyFolder;
        const response = await api.fetchApi('/humcomposer/storage/melody-directory', {
            method:'POST', headers:{'Content-Type':'application/json', 'X-HumComposer':'Studio'},
            body:JSON.stringify({base:preferences.melodies, projectId:props.humcomposer_project_id, title:projectName()}),
        });
        if (!response.ok) throw Error(response.status === 404 ? tr('ComfyUI를 재시작하세요.', 'Restart ComfyUI.') : 'HTTP ' + response.status);
        melodyFolder = (await response.json()).directory;
        melodyFolderKey = key;
        return melodyFolder;
    }

    function hummingEntries() {
        return listMelodies(referenceAssets(), inputValue, role => nodes.get(role)?.node.properties?.humcomposer_melody_title, clipNames);
    }

    const linkedRoles = entry => melodyRoles.filter(role => clipFile(role) === entry.file);

    function hummingRoles() {
        const clips = hummingEntries();
        return melodyRoles.map(id => {
            const graphInput = inputValue(id, 'source') === 'microphone';
            const clip = clips.find(item => item.file === clipFile(id));
            const selected = inputValue(id + '-enabled', 'value') ? (clip?.id ?? (graphInput ? 'graph' : '')) : '';
            return { id, graphInput, selected, available: nodes.has(id) && nodes.has(id + '-enabled') };
        });
    }

    function saveReferenceAssets(assets) {
        setValue(node, assetWidget, JSON.stringify(assets));
        inputs();
    }

    function setSlotAudio(role, asset) {
        const target = nodes.get(role)?.node;
        if (!target) return;
        const audio = widget(target, 'audio');
        if (Array.isArray(audio?.options?.values) && !audio.options.values.includes(asset.file)) audio.options.values.push(asset.file);
        setValue(target, audio, asset.file);
        setValue(target, widget(target, 'source'), 'file');
        for (const key of ['mode', 'voice', 'retry']) setClipSetting(role, key, asset[key]);
    }

    function setClipSetting(slot, field, value) {
        if (value === undefined || !slot) return;
        const target = nodes.get(slot + (field === 'voice' ? '-analyze' : '-transcribe'))?.node;
        if (target) setValue(target, widget(target, field === 'retry' ? 'retry_tail_padding' : field), value);
    }

    function transcriptFor(entry) {
        return transcripts.get(transcriptKey(entry)) ?? storedTranscript(node.properties.humcomposer_transcripts, entry);
    }

    function saveTranscript(key, transcript) {
        const sourceFile = transcript.sourceFile ?? node.properties.humcomposer_transcripts?.[key]?.sourceFile
            ?? hummingEntries().find(clip => transcriptKey(clip) === key)?.file;
        transcript = { ...transcript, sourceFile };
        transcripts.set(key, transcript);
        node.properties.humcomposer_transcripts ??= {};
        node.properties.humcomposer_transcripts[key] = { abc: transcript.abc, bars: transcript.bars, generatedAbc: transcript.generatedAbc, savedPath: transcript.savedPath,
            sourceFile, ...(transcript.useScoreTitle ? { useScoreTitle: true } : {}) };
        node.graph?.change();
    }

    async function previewTranscript(abc, signal) {
        const score = await requestScore({ action: 'preview', abc }, signal);
        return { timeline: playbackTimeline(score), bars: Math.max(0, ...score.voices.map(voice => voice.measures.length)) };
    }

    function loadBarCount(entry, transcript) {
        const key = transcriptKey(entry);
        const abc = transcript.abc;
        if (barRequests.get(key) === abc) return;
        barRequests.set(key, abc);
        requestScore({ action: 'measure_count', abc }, lifecycle?.signal).then(({ bars }) => {
            if (barRequests.get(key) === abc) barRequests.delete(key);
            const current = transcriptFor(entry);
            if (current?.abc === abc) saveTranscript(key, { ...current, bars });
            refreshLibrary();
        }).catch(error => {
            if (error.name === 'AbortError') barRequests.delete(key);
            else if (transcriptFor(entry)?.abc === abc) {
                transcripts.set(key, { abc, countError: error.message });
                refreshLibrary();
            }
        });
    }

    function replaceClipFile(entry, file, history, version, changes = {}) {
        const rows = referenceAssets();
        const old = rows.find(asset => asset.id === entry.id);
        if (!old && rows.length >= 64) throw Error(tr('멜로디는 최대 64개까지 저장할 수 있습니다.', 'Save up to 64 melodies.'));
        const updated = { ...(old ?? { id: 'file-' + crypto.randomUUID(), label: entry.label }),
            mode: entry.mode ?? old?.mode, voice: entry.voice ?? old?.voice, retry: entry.retry ?? old?.retry,
            file, history, version, ...changes };
        const transcript = entry.file !== file && transcriptFor(entry);
        if (entry.file !== file) identifyMelodyRecords(entry);
        for (const role of linkedRoles(entry)) setSlotAudio(role, updated);
        if (transcript) saveTranscript(transcriptKey(updated), { ...transcript, sourceFile: file });
        saveReferenceAssets(old ? rows.map(asset => asset.id === old.id ? updated : asset) : [...rows, updated]);
        return updated.id;
    }

    function melodyUrl(path, digest) {
        const parts = path.split('/');
        const url = outputUrl({ filename: parts.pop(), subfolder: parts.join('/'), type: 'input' });
        return digest ? url + '&v=' + encodeURIComponent(digest) : url;
    }

    async function melodyDigest(file) {
        const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    }

    async function storeMelody(file, label, entry, signal, rename = false, original) {
        if (!assetWidget || (!referenceAssets().some(asset => asset.id === entry?.id) && referenceAssets().length >= 64))
            throw Error(tr('이 프로젝트에 멜로디를 더 저장할 수 없습니다.', 'Cannot add another melody to this project.'));
        const directory = await melodyDirectory();
        const parts = entry?.file.split('/') ?? [];
        const oldName = parts.pop();
        const oldFolder = parts.join('/');
        let owned = oldFolder === directory || (entry?.ownerProjectId === node.properties.humcomposer_project_id &&
            oldFolder.split('/').pop().startsWith('Project - '));
        if (oldFolder && /^project-[0-9a-f]{32}$/.test(oldFolder.split('/').pop())) {
            const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(node.properties.humcomposer_project_id));
            const legacyKey = Array.from(new Uint8Array(digest).slice(0, 16), byte => byte.toString(16).padStart(2, '0')).join('');
            owned = oldFolder.endsWith('/project-' + legacyKey);
        }
        const suffix = rename && owned ? oldName.slice(oldName.lastIndexOf('.')) : '.wav';
        const stem = label.toLowerCase().endsWith(suffix.toLowerCase()) ? label.slice(0, -suffix.length) : label;
        if (!validDirectory(stem) || stem.includes('/') || stem !== stem.trim()) {
            throw Error(tr('파일 이름으로 사용할 수 없는 멜로디 이름입니다.', 'Enter a valid melody filename.'));
        }
        const filename = stem + suffix;
        const normalize = name => name.replace(/\.(wav|mp3|flac|ogg|oga|opus|m4a|aac|aiff?|webm|weba)$/i, '').toLowerCase();
        if (hummingEntries().some(other => other.id !== entry?.id && normalize(other.label) === normalize(stem))) {
            throw Error(tr('같은 이름의 멜로디가 있습니다.', 'A melody with that name already exists.'));
        }
        const subfolder = owned ? oldFolder : directory;
        const existing = owned && (rename || oldName.toLowerCase() === filename.toLowerCase());
        let digest = entry?.digest;
        if (existing && (original || !digest)) {
            if (!original) {
                const response = await fetch(melodyUrl(entry.file), {signal, cache:'no-store'});
                if (!response.ok) throw Error('HTTP ' + response.status);
                original = await response.blob();
            }
            digest = await melodyDigest(original);
        }
        const form = new FormData();
        form.append('metadata', JSON.stringify({ ...studioFileContext(), subfolder, filename, melodyId:entry && transcriptKey(entry),
            ...(existing ? {name: oldName, digest} : {}) }));
        if (file && !(rename && existing)) form.append('audio', typeof file === 'function' ? await file() : file, filename);
        const save = () => api.fetchApi('/humcomposer/storage/melody', {
            method:'POST', headers:{'X-HumComposer':'Studio'}, body:form, signal,
        });
        const response = await withProjectFileLock(save, signal);
        if (response.status === 404) throw Error(tr('멜로디 저장을 사용하려면 ComfyUI를 재시작하세요.', 'Restart ComfyUI to enable melody storage.'));
        const result = await response.json();
        if (response.status === 409) throw Error(tr('같은 이름의 파일이 이미 있습니다. 다른 이름을 선택하세요.', 'That filename already exists. Choose another name.'));
        if (!response.ok) throw Error(result.error || 'HTTP ' + response.status);
        if (result.oldScore && result.newScore) {
            const props = node.properties;
            for (const record of Object.values(props.humcomposer_open_scores ?? {}))
                if (record.savedPath === result.oldScore) record.savedPath = result.newScore;
            for (const [key, record] of Object.entries(props.humcomposer_transcripts ?? {}))
                if (record.savedPath === result.oldScore) saveTranscript(key, {...(transcripts.get(key) ?? record), savedPath:result.newScore});
            if (props.humcomposer_final_score_path === result.oldScore) props.humcomposer_final_score_path = result.newScore;
            if (props.humcomposer_score_files) props.humcomposer_score_files = props.humcomposer_score_files.map(path =>
                path === result.oldScore ? result.newScore : path);
        }
        return {file:result.file, digest:result.digest, label:stem, ownerProjectId:node.properties.humcomposer_project_id};
    }

    function identifyMelodyRecords(entry) {
        const records = node.properties.humcomposer_transcripts ?? {};
        for (const key of new Set([entry.id, transcriptKey(entry)])) {
            if (!Object.hasOwn(records, key)) continue;
            const record = records[key];
            if (record && !record.sourceFile) {
                records[key] = { ...(typeof record === 'string' ? { abc: record } : record), sourceFile: entry.file };
                node.graph?.change();
            }
        }
    }

    function removeHumming(entry) {
        identifyMelodyRecords(entry);
        const roles = linkedRoles(entry);
        for (const role of roles) {
            const enabled = nodes.get(role + '-enabled')?.node;
            if (enabled) setValue(enabled, widget(enabled, 'value'), false);
            const target = nodes.get(role).node;
            setValue(target, widget(target, 'audio'), '');
        }
        const rows = assignments();
        const remaining = rows.filter(row => row?.mode === 'AI' || (row?.clip !== entry.id && !roles.includes(row?.clip)));
        if (remaining.length !== rows.length) setValue(node, widget(node, 'section_plan'), JSON.stringify(remaining));
        saveReferenceAssets(referenceAssets().filter(asset => asset.id !== entry.id));
    }

    const humming = mountHummingWorkspace(shadow.getElementById('hum'), tr, {
        mountMelodyMenu, refreshDevices,
        pickAudio: async signal => pickStudioFile(dialog, 'melodies', await melodyDirectory(), tr, signal, pickerMenu),
        confirmInterruption,
        list: hummingEntries, busyReason: runBusyReason, onSavingChange: refreshProjectControls,
        error: error => message(error, true),
        storageReason: () => !assetWidget ? 'assetInput' : referenceAssets().length >= 64 && 'melodyLimit',
        recordingReason: () => !nodes.has('theme') && 'recordNode',
        transcriptionReason: () => !sourceWidget ? 'scoreSource' : !request ? 'requestInput' : (!transcribeWidget || !nodes.has('theme-report')) && 'transcribeNode',
        record: options => startStudioRecording(nodes.get('theme')?.node, options),
        beginCapture: () => beginStudioCapture(nodes.get('theme')?.node),
        stopRecording: cancel => stopStudioRecording(nodes.get('theme')?.node, cancel),
        pauseSong: () => player.pause(),
        url: path => melodyUrl(path, hummingEntries().find(clip => clip.file === path)?.digest),
        fetch: (url, options) => fetch(url, options),
        upload: storeMelody,
        add(file, label, kind, digest) {
            const assets = referenceAssets();
            const present = hummingEntries().find(clip => clip.file === file);
            if (present) return present.id;
            if (assets.length >= 64) throw Error(tr('멜로디는 최대 64개까지 저장할 수 있습니다.', 'Save up to 64 melodies.'));
            const asset = { id: 'file-' + crypto.randomUUID(), file, label, kind, digest,
                ownerProjectId:node.properties.humcomposer_project_id, created: new Date().toISOString(),
                mode: 'melody', voice: 'auto', retry: true };
            saveReferenceAssets([...assets, asset]);
            return asset.id;
        },
        edit(entry, saved) {
            return replaceClipFile(entry, saved.file, undefined, undefined, saved);
        },
        revision(entry, direction) {
            const version = entry.version + direction;
            if (entry.history?.[version]) replaceClipFile(entry, entry.history[version], entry.history, version);
        },
        remove: removeHumming,
        async deleteFile(entry, original) {
            const signal = lifecycle.signal;
            let digest = original ? await melodyDigest(original) : entry.digest;
            if (!digest) {
                const response = await fetch(melodyUrl(entry.file), {signal, cache:'no-store'});
                if (!response.ok) throw Error('HTTP ' + response.status);
                digest = await melodyDigest(await response.blob());
            }
            if (signal.aborted) return false;
            return deleteOneFile({...storedFile('melodies', entry.file), digest}, entry.label);
        },
        settings(entry, field, value) {
            for (const role of linkedRoles(entry)) setClipSetting(role, field, value);
            if (!melodyRoles.includes(entry.id)) saveReferenceAssets(referenceAssets().map(asset =>
                asset.id === entry.id ? { ...asset, [field]: value } : asset));
            else inputs();
        },
        transcribe: clip => run('transcribe', clip),
        transcript: clip => clip && transcriptFor(clip),
        previewTranscript,
        async editScore(clip) {
            if (transcriptFor(clip)?.abc && await showPage('abc')) openMelodyTab(clip);
        },
    });

    function startScoreInTab(key, name, abc) {
        if (key === 'final') {
            openSourceScore(abc);
            node.properties.humcomposer_final_edited = true;
        } else {
            loadFileTab(key, { name, group: 'scores', edited: true, useScoreTitle: true }, abc);
            selectTab(key);
        }
        currentEditor()?.setEditing(true);
        node.graph?.change();
        inputs();
    }

    function openMelodyTab(entry) {
        if (!entry || inserting) return;
        const key = transcriptKey(entry);
        const transcript = transcriptFor(entry);
        if (!transcript?.abc) return;
        if (!tabs.getTab(key)) {
            const tab = makeTab(key, entry.label);
            tab.originalMelody = transcript.generatedAbc ? { ...transcript, abc: transcript.generatedAbc } : transcript;
            tab.host.addEventListener('scorepreview', ({ detail }) => {
                const current = transcriptFor(entry);
                if (current?.abc !== detail.source) return;
                const bars = Math.max(0, ...detail.voices.map(voice => voice.measures.length));
                const updated = { ...current, abc: current.abc, bars, timeline: playbackTimeline(detail) };
                if (bars !== current.bars) saveTranscript(key, updated);
                else transcripts.set(key, updated);
            });
            attachTabEditor(key, transcript.abc, abc => {
                const current = transcriptFor(entry);
                if (current?.abc !== abc) saveTranscript(key, { abc, generatedAbc: current?.generatedAbc, useScoreTitle: current?.useScoreTitle, savedPath:current?.savedPath });
            });
        }
        selectTab(key);
    }
    shadow.querySelector('.score-documents').addEventListener('editmodechange', () => refreshLibrary());
    shadow.querySelector('.score-documents').addEventListener('dblclick', event => {
        const title = event.composedPath()[0];
        if (event.target === currentEditor()?.element && title.hasAttribute?.('data-score-title')) editScoreName(title);
    });
    shadow.querySelector('.score-documents').addEventListener('scoredraftchange', event => {
        if (event.target !== currentEditor()?.element) return;
        refreshScoreAction();
        refreshLibrary();
    });
    shadow.querySelector('.score-documents').addEventListener('scoreavailabilitychange', () => {
        refreshScoreAction();
        refreshLibrary();
    });
    shadow.querySelector('.score-documents').addEventListener('scorepreview', () => {
        refreshScoreAction();
        tabs.refreshLabels();
        refreshLibrary();
    });

    const sectionPanel = document.createElement('div');
    sectionPanel.dataset.sectionView = '';
    sectionPanel.slot = 'score-sections';
    sectionPanel.hidden = true;
    shadow.querySelector('.score-documents').addEventListener('scoreviewchange', refreshLibrary);
    const sectionView = createSectionView({
        sectionNames: () => lyricSectionNames(inputValue('lyrics', 'value') ?? ''),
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
                language: english, busy: !!runBusyReason(), error: editor?.sectionError(), ...editor?.sectionHistory() };
        },
        openPart(id, index) { currentEditor()?.openSectionPart(id, index); },
        async apply(action, state) {
            if (!state.editor || !await state.editor.editSection(action, state.abc))
                throw Error(tr('악보가 바뀌었습니다. 다시 시도하세요.', 'The score changed. Try again.'));
            refreshGenerate();
        },
    });

    shadow.querySelector('.score-documents').addEventListener('sectionpositionchange', event => {
        if (event.target === currentEditor()?.element && !sectionPanel.hidden) sectionView.setPosition(event.detail);
    });

    const partSelect = libraryForm.elements.voice;
    partSelect.onchange = () => currentEditor()?.selectPlacementVoice(partSelect.value);
    shadow.querySelector('.score-documents').addEventListener('placementvoice', event => {
        if (!event.target.closest('.score-wrap')?.hidden) partSelect.value = event.detail;
    });

    function refreshLibrary() {
        if (pageId !== 'abc') return;
        const unloaded = !emptyActions.hidden;
        const sections = !unloaded && !!currentEditor()?.inSectionView();
        sectionPanel.hidden = !sections;
        libraryForm.hidden = unloaded || sections;
        melodyLibrary.querySelector('.field-hint').hidden = unloaded || sections;
        sectionView.render();
        const entries = hummingEntries();
        if (!entries.some(entry => entry.id === librarySelection && transcriptFor(entry)?.abc)) {
            librarySelection = entries.find(entry => transcriptFor(entry)?.abc)?.id ?? '';
        }
        const editor = currentEditor();
        const placementReason = runBusyReason() || (unloaded ? 'openScore' : editor ? editor.placementReason() : 'noEditor');
        libraryItems.replaceChildren(...entries.map(entry => {
            const row = document.createElement('button');
            const transcript = transcriptFor(entry);
            const ready = Boolean(transcript?.abc);
            if (ready && transcript.bars == null && !transcript.countError) loadBarCount(entry, transcript);
            row.type = 'button';
            row.dataset.libraryId = entry.id;
            setDisabled(row, runBusyReason() || (melodyLibrary.inert && 'loadingScore') || (!ready && 'transcribeFirst'));
            row.draggable = !row.disabled && (unloaded || sections || !placementReason);
            row.setAttribute('aria-pressed', String(entry.id === librarySelection));
            const count = transcript?.bars;
            const detail = !ready ? tr('채보 필요','Transcribe first') : count != null ?
                tr(`${count}마디`, `${count} ${count === 1 ? 'bar' : 'bars'}`) :
                transcript.countError ? tr('마디 확인 불가','Bar count unavailable') : tr('마디 계산 중','Counting bars…');
            row.textContent = entry.label + ' · ' + detail;
            if (transcript?.countError) setControlTitle(row, transcript.countError);
            const item = document.createElement('div');
            item.className = 'media-file-item';
            item.append(row);
            mountMelodyMenu(item)(entry);
            return item;
        }));
        if (!entries.length) libraryItems.textContent = tr('허밍에서 멜로디를 녹음하거나 가져오세요.', 'Record or import a melody in Humming.');
        const placement = editor?.placementVoices();
        partSelect.replaceChildren(...(placement?.voices ?? []).map(voice => new Option(voice.name, voice.id)));
        partSelect.value = placement?.selected ?? '';
        setDisabled(partSelect, placementReason);
        setDisabled(libraryForm.elements.bar, placementReason);
        setDisabled(libraryForm.querySelector('button'), placementReason || (!librarySelection && 'selectTranscript'));
    }

    async function insertLibraryMelody(id, measure, voice) {
        const entry = hummingEntries().find(item => item.id === id);
        const abc = entry && transcriptFor(entry)?.abc;
        const editor = currentEditor();
        if (!abc || !editor?.isEditing() || inserting || job || projectBusy || pageId !== 'abc') return;
        inserting = true;
        librarySelection = id;
        refreshTaskControls();
        try {
            const applied = await editor.insertMelody(abc, entry.voice ?? 'auto', measure, voice);
            if (applied) {
                message(tr(`${measure + 1}마디에 ${entry.label} 삽입됨`, `Inserted ${entry.label} at bar ${measure + 1}.`));
            } else if (pageId === 'abc') {
                message(tr('악보가 변경되어 삽입이 취소됐습니다.', 'Insertion cancelled because the score changed.'), true);
            }
        } catch (error) {
            message(error.message, true);
        } finally {
            inserting = false;
            refreshTaskControls();
        }
    }
    libraryItems.addEventListener('click', event => {
        const row = event.target.closest('[data-library-id]');
        if (!row || row.disabled) return;
        librarySelection = row.dataset.libraryId;
        for (const item of libraryItems.children) item.setAttribute('aria-pressed', String(item === row));
    });
    libraryItems.addEventListener('dragstart', event => {
        const row = event.target.closest('[data-library-id]');
        if (!row?.draggable) return;
        event.dataTransfer.setData(melodyDragType, row.dataset.libraryId);
        event.dataTransfer.effectAllowed = 'copy';
    });
    const scoreDocuments = shadow.querySelector('.score-documents');
    function canOpenLibraryDrop(event) {
        return pageId === 'abc' && !emptyActions.hidden && !runBusyReason() && !tabAbc(tabs.activeKey).trim() &&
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

    function message(text = '', error = false) {
        status.classList.toggle('error', error);
        status.textContent = text;
    }

    function runBusyReason() {
        return job ? 'job' : projectBusy ? 'projectTask' : inserting && 'inserting';
    }

    function projectActionReason(action) {
        if (humming.saving()) return 'editingAudio';
        if (projectBusy || projectLibrary.busy() || recovery.busy) return 'projectTask';
        return job && action !== 'open' && 'job';
    }

    function refreshProjectControls() {
        projectLibrary.refreshAvailability();
        for (const button of shadow.querySelectorAll('[data-action="top-save"], [data-action="top-save-as"], [data-song-delete]')) {
            setDisabled(button, projectActionReason('save'));
        }
        for (const button of shadow.querySelectorAll('[data-project-path]')) {
            setDisabled(button, button.getAttribute('aria-current') === 'true' ? 'currentProject' :
                (projectBusy || projectLibrary.busy()) && 'projectTask');
        }
    }

    function refreshTaskControls() {
        refreshProjectControls();
        if (pageId === 'home') refreshHomeMelodies();
        if (pageId === 'library') renderMediaLibrary();
        setDisabled(shadow.querySelector('[data-preference-action="reset"]'), job && 'job');
        cancel.hidden = !job;
        refreshLibrary();
        setDisabled(cancel, job?.cancelRequested && 'cancelling');
        for (const item of shadow.querySelectorAll('[data-action$="-score"],[data-action$="-audio"]:not([data-action="play-audio"]),[data-action="diagnostics"]')) setDisabled(item, runBusyReason());
        tabs.refreshControls();
        refreshScoreAction();
        refreshGenerate();
        refreshFolderControls();
        outputs();
    }

    function setJob(next) {
        job = next;
        refreshTaskControls();
    }

    function sourceABC() { return widget(node, 'source_abc')?.value ?? ''; }

    function chooseScoreTab(key) {
        selectedScoreTab = key;
        node.properties.humcomposer_generate_tab = key;
        node.graph?.change();
        refreshGenerate();
    }

    function refreshGenerate() {
        const options = [new Option(tr('없음 · 프롬프트만', 'None · Prompt only'), '')];
        for (const key of openTabKeys()) {
            if (tabAbc(key).trim() && !isEmptyArrangement(tabAbc(key))) options.push(new Option(tabName(key), key));
        }
        scoreSource.replaceChildren(...options);
        const usingScore = selectedScoreTab && options.some(option => option.value === selectedScoreTab);
        scoreSource.value = usingScore ? selectedScoreTab : '';
        setDisabled(scoreSource, job ? 'job' : !sourceWidget && 'scoreSource');
        sourceHint.textContent = usingScore
            ? tr('선택한 악보에 프롬프트의 곡 스타일과 가사를 적용합니다.', 'Use the selected score with the style and lyrics from Prompt.')
            : tr('프롬프트에서 바로 오디오를 생성합니다.', 'Generate audio directly from Prompt.');
        cotControl.closest('.field').hidden = !usingScore;
        cotControl.value = cotWidget?.value === 'melody' ? 'melody' : 'full';
        setDisabled(cotControl, job ? 'job' : !cotWidget ? 'workflowInput' : !usingScore && 'selectScore');
        const workflowReason = !sourceWidget ? 'scoreSource' : !request && 'requestInput';
        for (const button of shadow.querySelectorAll('[data-action="text-score"], .prompt-score-dialog [type="submit"]')) {
            setDisabled(button, runBusyReason() || workflowReason || (!scoreNameWidget && 'scoreNameInput') ||
                (!scoreReports.some(role => nodes.has(role)) && 'reportNode'));
        }
        setDisabled(composeDialog.querySelector('[type="submit"]'), runBusyReason() || workflowReason ||
            ((!composeWidget || !nodes.has('base-abc')) && 'composeNode'));
        setDisabled(generate, runBusyReason() || workflowReason || (!nodes.has('audio') && 'audioNode') ||
            (usingScore && !sourceAbcWidget && 'scoreAbc'));
        setDisabled(shadow.querySelector('[data-action="diagnostics"]'), runBusyReason() || (!usingScore && 'selectScore') ||
            workflowReason || (!sourceAbcWidget && 'scoreAbc') || (!diagnostics.some(role => nodes.has(role)) && 'reportNode'));
        for (const field of shadow.querySelectorAll('#generate .generation-fields [data-bind]')) {
            const [role, name] = field.dataset.bind.split(':');
            setDisabled(field, job ? 'job' : !widget(nodes.get(role)?.node ?? {}, name) && 'workflowInput');
        }
        const variations = inputValue('audio-latent', 'batch_size');
        const duration = inputValue('music-generation', 'max_duration');
        shadow.querySelector('[data-generation-summary]').textContent = variations != null && duration != null
            ? tr(`변형 ${variations}개 · 최대 ${duration}초`, `${variations} variation${variations === 1 ? '' : 's'} · Max ${duration} s`) : '';
        for (const button of shadow.querySelectorAll('[data-song-score-action]')) {
            setDisabled(button, (job && 'job') || button.dataset.songScoreReason);
        }
        humming.refresh();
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

    function syncBoundControl(control) {
        const [role, name] = control.dataset.bind.split(':');
        const item = widget(nodes.get(role)?.node ?? {}, name);
        setDisabled(control, !item && 'workflowInput');
        if (item && control.hasAttribute('data-node-range')) {
            const options = item.options ?? {};
            control.min = options.min ?? '';
            control.max = name === 'seed' ? Math.min(options.max ?? Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER) : options.max ?? '';
            control.step = ['seed','top_k','steps','max_abc_tokens','penalty_window','batch_size'].includes(name) ? '1' : 'any';
        }
        if (control.hasAttribute('data-widget-options') && Array.isArray(item?.options?.values) && !control.options.length) {
            for (const value of item.options.values) control.add(new Option(value === 'auto' ? tr('자동','Auto') : value, value));
        }
        if (control.type === 'checkbox') control.checked = Boolean(item?.value);
        else control.value = item?.value ?? '';
        syncDecimalStep(control, true);
    }

    function inputs() {
        refreshLibrary();
        for (const control of dialog.querySelectorAll('[data-bind]')) syncBoundControl(control);
        if (pageId === 'text') refreshPrompt();
        expandedEditor.sync();
        cotUnavailable.hidden = Boolean(cotWidget);
        if (!cotWidget) cotControl.setAttribute('aria-describedby', cotUnavailable.id);
        else cotControl.removeAttribute('aria-describedby');
        refreshGenerate();
    }

    function songLabel(song, { includeTitle = true } = {}) {
        if (!song) return '';
        const date = new Date(song.created).toLocaleString(getLocale());
        if (includeTitle && song.displayTitle) return song.displayTitle + ' · ' + date;
        return (includeTitle && song.title ? song.title + ' · ' : '') + date + (song.count > 1 ? ' · ' + song.variation + '/' + song.count : '');
    }

    function compositionReason(song) {
        if (song?.hasCompositionScore) return null;
        return song && typeof song.hasCompositionScore !== 'boolean' ? 'scoreServer' : 'noComposition';
    }

    function scoreAvailability(song) {
        const reason = compositionReason(song);
        return reason ? t('disabled.' + reason) : tr('생성에 사용한 악보 열기','Open input score');
    }

    async function openSongScore(song, kind = 'composition') {
        if (job || !song || !lifecycle) return;
        const composition = kind === 'composition';
        if (composition && !song.hasCompositionScore) throw Error(scoreAvailability(song));
        const signal = lifecycle.signal;
        const key = (composition ? 'composition:' : 'recording:') + song.id;
        if (!tabs.getTab(key)) {
            const endpoint = composition ? 'song-score' : 'song-transcription';
            const response = await api.fetchApi('/humcomposer/' + endpoint + '?' + new URLSearchParams({ id: song.id }), { signal, cache: 'no-store' });
            if (!response.ok) throw Error(tr('저장된 악보를 열 수 없습니다.','Could not open the saved score.'));
            const abc = await response.text();
            if (signal.aborted) return;
            if (!tabs.getTab(key)) {
                const name = (composition ? tr('작곡 악보','Composition') : tr('채보 악보','Transcription')) + ' · ' + songLabel(song);
                makeTab(key, name);
                loadFileTab(key, { name }, abc);
            }
        }
        if (await showPage('abc')) selectTab(key);
    }

    function songAction(element, icon, label) {
        element.innerHTML = studioIcon(icon);
        setControlTitle(element, label);
        element.setAttribute('aria-label', label);
        return element;
    }

    function projectName() {
        return node.properties.humcomposer_project_name ||
            projectPathTitle(node.properties.humcomposer_project_path ?? '') ||
            tr('제목 없는 프로젝트', 'Untitled project');
    }

    function projectContentKey(graph) {
        // File identity and version history change on a successful Save as.
        const { nodes, links, groups, definitions, config } = graph;
        return JSON.stringify([nodes, links, groups, definitions, config], (key, value) =>
            key === 'humcomposer_project_name' || key === 'humcomposer_project_path' ? undefined : value);
    }

    function refreshHeader() {
        if (!dialog.open) return;
        topName.textContent = projectName();
        const state = savePhase || (node.properties.humcomposer_project_path && namedBaseline !== undefined &&
            projectContentKey(app.rootGraph.serialize()) === namedBaseline ? 'saved' : 'unsaved');
        const labels = {
            saved: tr('저장됨','Saved'), unsaved: tr('저장되지 않음','Unsaved'),
            saving: tr('저장 중…','Saving…'), error: tr('저장 실패','Save failed'),
        };
        if (topStatus.textContent !== labels[state]) topStatus.textContent = labels[state];
        topStatus.dataset.state = state;
    }

    async function recoverNamedBaseline(entries, signal) {
        const path = node.properties.humcomposer_project_path;
        if (!path || !entries.some(file => file.path === path)) return;
        if (namedBaseline !== undefined || readingBaseline === signal) return;
        readingBaseline = signal;
        try {
            const response = await api.getUserData(path, { signal, cache: 'no-store' });
            if (!response.ok) throw Error(`HTTP ${response.status}`);
            const graph = await response.json();
            if (!signal.aborted && namedBaseline === undefined && path === node.properties.humcomposer_project_path) {
                namedBaseline = projectContentKey(graph);
                refreshHeader();
            }
        } catch (error) {
            if (!signal.aborted) message(tr('저장 상태를 확인할 수 없습니다. ', 'Could not check save status. ') + error.message, true);
        } finally {
            if (readingBaseline === signal) readingBaseline = undefined;
        }
    }

    function queueHeaderRefresh() {
        clearTimeout(headerTimer);
        headerTimer = setTimeout(refreshHeader, 220);
    }
    for (const event of ['input','change','click']) dialog.addEventListener(event, queueHeaderRefresh);
    for (const menu of [switchMenu, saveMenu]) {
        const trigger = shadow.querySelector(`[popovertarget="${menu.id}"]`);
        menu.addEventListener('beforetoggle', event => {
            if (event.newState !== 'open') return;
            const rect = trigger.getBoundingClientRect();
            menu.style.top = (rect.bottom + 4) + 'px';
            if (menu === switchMenu) {
                menu.style.left = Math.max(4, Math.min(rect.left, innerWidth - Math.min(370, innerWidth - 24))) + 'px';
                void refreshProjects();
            } else menu.style.right = Math.max(4, innerWidth - rect.right) + 'px';
        });
    }

    const coverInput = shadow.querySelector('[data-cover-file]');
    const coverPicker = shadow.querySelector('[data-pick-cover]');
    const coverRemove = shadow.querySelector('[data-remove-cover]');
    let coverRequest = 0;

    function refreshCover() {
        const source = node.properties.humcomposer_album_cover;
        const present = typeof source === 'string' && (source.startsWith('data:image/webp;base64,') || source.startsWith('data:image/png;base64,'));
        const image = coverPicker.querySelector('img');
        if (present && image.getAttribute('src') !== source) image.src = source;
        if (!present) image.removeAttribute('src');
        image.hidden = !present;
        coverRemove.hidden = !present;
        coverPicker.querySelector('span').hidden = present;
        coverPicker.title = present ? tr('앨범 커버 교체','Replace album cover') : tr('앨범 커버 추가','Add album cover');
        coverPicker.setAttribute('aria-label', coverPicker.title);
    }

    function setCover(source) {
        if (source) node.properties.humcomposer_album_cover = source;
        else delete node.properties.humcomposer_album_cover;
        node.graph?.change();
        refreshCover();
        refreshHeader();
        void refreshSongs();
    }

    coverPicker.onclick = () => coverInput.click();
    coverRemove.onclick = () => {
        ++coverRequest;
        setCover('');
        coverPicker.focus();
    };
    coverInput.onchange = async () => {
        const file = coverInput.files[0];
        coverInput.value = '';
        if (!file || !lifecycle) return;
        const request = ++coverRequest;
        const { signal } = lifecycle;
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            message(tr('JPG, PNG 또는 WebP 이미지를 선택하세요.', 'Choose a JPG, PNG or WebP image.'), true);
            return;
        }
        let bitmap;
        try {
            bitmap = await createImageBitmap(file);
            if (signal.aborted || request !== coverRequest) return;
            const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            setCover(canvas.toDataURL('image/webp', 0.86));
        } catch {
            if (!signal.aborted && request === coverRequest)
                message(tr('이미지를 읽을 수 없습니다. 다른 파일을 선택하세요.', 'Could not read the image. Choose another file.'), true);
        } finally {
            bitmap?.close();
        }
    };

    function refreshCurrentProject() {
        refreshCover();
        const name = projectName();
        shadow.querySelector('[data-home-title]').textContent = name;
        const file = projectFiles.find(file => file.path === node.properties.humcomposer_project_path);
        shadow.querySelector('[data-home-edited]').textContent = Number.isFinite(file?.modified)
            ? tr('마지막 저장 ', 'Last saved ') + new Date(file.modified * 1000).toLocaleString(getLocale())
            : tr('현재 열려 있는 프로젝트', 'Current project');
        const stages = {
            text: Boolean(inputValue('style','value')?.trim() || inputValue('lyrics','value')?.trim()),
            hum: hummingEntries().length, abc: openTabKeys().some(key => tabAbc(key).trim()),
            generate: Boolean(currentAudioOutput()),
        };
        const empty = node.properties.humcomposer_empty_workspace && !node.properties.humcomposer_project_path &&
            !node.properties.humcomposer_album_cover && !node.properties.humcomposer_song_title && !Object.values(stages).some(Boolean);
        shadow.querySelector('.current-project-body').hidden = Boolean(empty);
        shadow.querySelector('[data-home-empty]').hidden = !empty;
        for (const badge of shadow.querySelectorAll('[data-stage]')) {
            const value = stages[badge.dataset.stage];
            const count = typeof value === 'number';
            badge.textContent = count ? String(value) : '';
            badge.dataset.ready = String(Boolean(value));
            const state = count ? String(value) : value ? tr('준비됨','Ready') : tr('비어 있음','Empty');
            const button = badge.parentElement;
            button.title = button.querySelector('span').textContent + ' · ' + state;
            button.setAttribute('aria-label', button.title);
        }
    }

    function songCover(song) {
        if (!song) return '';
        if (song.cover) return outputUrl(song.cover);
        if (song.embeddedCover) return api.apiURL('/humcomposer/song-cover?' + new URLSearchParams({ id: song.id }));
        const props = node.properties;
        const owner = songIndex.bySong.get(song.id);
        const path = [song.audio.subfolder, song.audio.filename].join('/');
        const activeOwner = owner ? owner.path === props.humcomposer_project_path :
            song.project?.id ? song.project.id === props.humcomposer_project_id : props.humcomposer_song_files?.includes(path);
        const cover = activeOwner ? props.humcomposer_album_cover : owner?.cover;
        return typeof cover === 'string' && /^data:image\/(?:webp|png);base64,/.test(cover) ? cover : '';
    }

    function displayArt(tile, source) {
        const image = tile.querySelector('img');
        if (source) {
            if (image?.getAttribute('src') === source) return;
            const next = document.createElement('img');
            next.alt = '';
            next.src = source;
            tile.replaceChildren(next);
        } else if (!tile.querySelector('svg')) tile.innerHTML = studioIcon('wave');
    }

    function mediaTile(song) {
        const tile = document.createElement('i');
        tile.className = 'media-art';
        displayArt(tile, songCover(song));
        return tile;
    }

    function listenButton(url, melody = '') {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.listenUrl = url;
        songAction(button, 'play', tr('재생','Play'));
        button.onclick = async () => {
            if (audioUrl === url && !player.paused) { player.pause(); return; }
            if (deletedAudioUrls.has(url)) return;
            const current = currentAudioOutput();
            lastOutputUrl = current ? outputUrl(current) : '';
            selectedSongUrl = url;
            selectedMelody = melody;
            outputs();
            try { await player.play(); } catch (error) { message(error.message, true); }
        };
        return button;
    }

    const newestMelody = (a, b) => (Date.parse(b.created) || 0) - (Date.parse(a.created) || 0);

    function refreshHomeMelodies() {
        const list = shadow.querySelector('[data-home-melodies]');
        const recent = hummingEntries().reverse().sort(newestMelody).slice(0, 3);
        list.replaceChildren(...recent.map(entry => renderMelodyRow(entry)));
        if (!recent.length) list.textContent = tr('아직 녹음하거나 불러온 멜로디가 없습니다.','No recorded or imported melodies yet.');
    }

    async function openFolder(file) {
        try {
            const response = await api.fetchApi('/humcomposer/storage/open-folder', {
                method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(file),
            });
            if (!response.ok) throw Error(response.status === 403 ? tr('로컬 Studio에서 열어 주세요.', 'Open this in local Studio.') :
                (await response.json().catch(() => ({}))).error || ('HTTP ' + response.status));
        } catch (error) { message(error.message, true); }
    }

    function folderAction(file) {
        const button = songAction(document.createElement('button'), 'folder', tr('폴더에서 열기','Open in folder'));
        button.type = 'button';
        button.disabled = !file;
        button.onclick = () => openFolder(file);
        return button;
    }

    function storedFile(kind, path) {
        const parts = path.split('/');
        const name = parts.pop();
        return {kind, name, subfolder:parts.join('/')};
    }

    function appendFileMenu(row, label, location, target, onDeleted, onError = error => message(error.message, true)) {
        const actions = [folderAction(location)];
        if (target) {
            const remove = songAction(document.createElement('button'), 'trash', tr('파일 삭제','Delete file'));
            remove.type = 'button';
            remove.className = 'file-delete';
            remove.onclick = async () => {
                setDisabled(remove, 'deletingFile');
                try {
                    if (await deleteOneFile(target)) await onDeleted?.();
                } catch (error) { onError(error); }
                finally { setDisabled(remove, null); }
            };
            actions.push(remove);
        }
        appendMediaMenu(row, label, actions);
    }

    function pickerMenu(row, file, refresh, onError) {
        const path = [file.subfolder, file.name].filter(Boolean).join('/');
        appendFileMenu(row, tr('파일 옵션','File options') + ' · ' + file.name,
            {kind:file.type, path}, storedFile(file.group, path), refresh, onError);
    }

    function scoreFile(id) {
        if (id.startsWith('composition:') || id.startsWith('recording:')) {
            const [kind, songId] = id.split(':');
            return {kind, id:songId};
        }
        const p = node.properties;
        const path = id === 'final' ? p.humcomposer_final_score_path :
            p.humcomposer_open_scores?.[id]?.savedPath || p.humcomposer_transcripts?.[id]?.savedPath;
        return path && {kind:'output', path};
    }

    function appendMediaMenu(row, label, actions) {
        const more = songAction(document.createElement('button'), 'more', label);
        more.type = 'button';
        const menu = document.createElement('div');
        menu.className = 'projects-menu media-actions-menu';
        menu.popover = 'auto';
        more.popoverTargetElement = menu;
        for (const action of actions) action.append(action.getAttribute('aria-label'));
        menu.append(...actions);
        menu.addEventListener('click', event => {
            if (event.target.closest('button:enabled, a[href]') && menu.matches(':popover-open')) menu.hidePopover();
        });
        row.append(more, menu);
        return more;
    }

    function mountMelodyMenu(row, { humming = false, owner } = {}) {
        return createMelodyMenu(row, { humming, owner, tr, appendMenu: appendMediaMenu, actionButton: songAction,
            busy: runBusyReason, hasScore: (clip, project) => project ? clip.hasScore : transcriptFor(clip)?.abc?.trim(),
            run: runMelodyAction });
    }

    async function runMelodyAction(action, entry, owner) {
        const signal = lifecycle?.signal;
        if (!signal || signal.aborted || runBusyReason()) return;
        try {
            if (action === 'folder') { await openFolder({kind:'input', path:entry.file}); return; }
            if (owner) {
                if (action === 'project') { await openProject(owner.path); return; }
                if (action === 'score') { await openProject(owner.path, { melodyToOpen: entry }); return; }
                // Apply edits in the owning graph so other projects keep their own clips and transcripts.
                const installed = await openProject(owner.path, { initialPage: 'library' });
                await installed?.actOnSavedMelody(owner.path, action, entry);
                return;
            }
            if (action === 'score') {
                if (await showPage('abc')) openMelodyTab(entry);
                return;
            }
            if (action === 'rename' && pageId !== 'hum' && !await showPage('hum')) return;
            await humming.melodyAction(action, entry, signal);
            if (!signal.aborted && (action === 'remove' || action === 'delete-file')) {
                if (pageId === 'home') refreshHomeMelodies();
                if (pageId === 'library') renderMediaLibrary();
            }
        } catch (error) { if (!signal.aborted) message(error.message, true); }
    }

    function renderMelodyRow(entry, projectLabel = '', owner) {
        const row = document.createElement('div');
        const url = melodyUrl(entry.file, entry.digest);
        const title = document.createElement('span');
        title.textContent = entry.label;
        const detail = document.createElement('small');
        const created = Date.parse(entry.created);
        const date = Number.isFinite(created) ? new Date(created).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '';
        const showDuration = seconds => {
            detail.textContent = [projectLabel, Number.isFinite(seconds) ? formatTime(seconds) : '', date].filter(Boolean).join(' · ');
        };
        showDuration(melodyDurations.get(url));
        if (!projectLabel && !melodyDurations.has(url)) {
            const probe = document.createElement('audio');
            probe.preload = 'metadata';
            probe.onloadedmetadata = () => {
                if (Number.isFinite(probe.duration)) {
                    melodyDurations.set(url, probe.duration);
                    showDuration(probe.duration);
                }
            };
            probe.src = url;
            row.append(probe);
        }
        title.append(detail);
        row.append(listenButton(url, entry.label), mediaTile(), title);
        mountMelodyMenu(row, { owner })(entry);
        return row;
    }

    function rememberFile(property, value) {
        if (!value) return;
        node.properties[property] = [...new Set([...(node.properties[property] || []), value])];
        node.graph?.change();
    }

    function studioFileContext(item = {}, project = node.properties.humcomposer_project_path || '') {
        const props = node.properties;
        const workflows = app.extensionManager?.workflow;
        const openWorkflows = [], openWorkflowNames = [];
        for (const workflow of workflows?.openWorkflows || []) {
            if (workflow === workflows.activeWorkflow) continue;
            const graph = workflow.graph?.serialize?.() ?? workflow.activeState ?? workflow.changeTracker?.activeState;
            if (graph?.nodes) {
                openWorkflows.push(graph);
                openWorkflowNames.push(workflow.filename || '');
            }
        }
        if (item.kind === 'project' && project !== props.humcomposer_project_path) {
            openWorkflows.push(app.rootGraph.serialize());
            openWorkflowNames.push(projectName() || '');
        }
        const currentProject = item.kind === 'project' && project === props.humcomposer_project_path ? app.rootGraph.serialize() : undefined;
        return {project, melodies: preferences.melodies, openWorkflows, openWorkflowNames, currentProject,
            recoveryPath: recovery.path, projectId: props.humcomposer_project_id};
    }

    async function deleteStudioAssets(item, project = node.properties.humcomposer_project_path || '', preview = false) {
        const response = await api.fetchApi(preview ? '/humcomposer/storage/delete-preview' : '/humcomposer/storage/delete', {
            method: 'POST', headers: {'Content-Type':'application/json'},
            body: JSON.stringify(item.kind === 'song' ? item : {...item, ...studioFileContext(item, project)}),
        });
        if (response.status === 404) throw Error(tr('파일 삭제를 사용하려면 ComfyUI를 재시작하세요.', 'Restart ComfyUI to enable file deletion.'));
        const result = await response.json();
        if (response.status === 409 && result.preview) {
            const error = Error(tr('파일 사용 현황이 바뀌었습니다. 갱신된 목록을 확인한 뒤 삭제하세요.', 'File usage changed. Review the updated list before deleting.'));
            error.preview = result.preview;
            throw error;
        }
        if (!response.ok) throw Error(result.error || 'HTTP ' + response.status);
        return result;
    }

    function forgetDeletedFiles(result) {
        const inputs = new Set(result.inputs), outputs = new Set(result.outputs);
        for (const entry of hummingEntries()) {
            if (!inputs.has(entry.file)) continue;
            removeHumming(entry);
        }
        const assets = referenceAssets();
        if (assets.some(asset => asset.history?.some(path => inputs.has(path)))) {
            saveReferenceAssets(assets.map(asset => {
                if (!asset.history) return asset;
                const history = asset.history.filter(file => !inputs.has(file));
                return {...asset, history, version: history.indexOf(asset.file)};
            }));
        }
        for (const key of ['humcomposer_score_files', 'humcomposer_song_files']) {
            if (Array.isArray(node.properties[key])) node.properties[key] = node.properties[key].filter(file => !outputs.has(file));
        }
        const props = node.properties;
        if (outputs.has(props.humcomposer_final_score_path)) delete props.humcomposer_final_score_path;
        for (const record of [...Object.values(props.humcomposer_open_scores ?? {}),
            ...Object.values(props.humcomposer_transcripts ?? {}), ...transcripts.values(),
            ...openTabKeys().map(key => tabs.getTab(key)?.originalMelody)]) {
            if (outputs.has(record?.savedPath)) delete record.savedPath;
        }
        if (outputs.size && pageId === 'abc') selectTab(tabs.activeKey);
        for (const [type, paths] of [['input', inputs], ['output', outputs]]) {
            for (const path of paths) {
                if (type === 'output' && !path.toLowerCase().endsWith('.wav')) continue;
                const parts = path.split('/');
                const url = outputUrl({type, filename: parts.pop(), subfolder: parts.join('/')});
                deletedAudioUrls.add(url);
                if (type === 'input' && audioUrl.startsWith(url + '&v=')) deletedAudioUrls.add(audioUrl);
                latestSongFiles.delete(url);
            }
        }
        const current = currentAudioOutput();
        lastOutputUrl = current ? outputUrl(current) : '';
        if (deletedAudioUrls.has(audioUrl) || deletedAudioUrls.has(selectedSongUrl)) {
            selectedSongUrl = selectedMelody = audioUrl = '';
            player.pause();
            player.removeAttribute('src');
            player.load();
        }
        savedSongs = savedSongs.filter(song => !deletedAudioUrls.has(outputUrl(song.audio)));
        node.graph?.change();
        renderSongLists();
        if (!songsLoaded) outputs();
        refreshPlayer();
    }

    function linkedMelodyRecords(file) {
        const entries = hummingEntries();
        const keys = new Set(['audio:' + file, ...entries.filter(clip => clip.file === file).map(transcriptKey)]);
        const records = node.properties.humcomposer_transcripts ?? {};
        for (const clip of entries) {
            if (clip.file === file && Object.hasOwn(records, clip.id) && (!records[clip.id]?.sourceFile || records[clip.id].sourceFile === file)) {
                keys.add(clip.id);
            }
        }
        for (const [key, record] of Object.entries(records)) {
            if (key.startsWith('[')) {
                try { if (JSON.parse(key)[0] === file) keys.add(key); } catch { /* Not a legacy melody key. */ }
            } else if (record?.sourceFile === file && !entries.some(clip => transcriptKey(clip) === key && clip.file !== file)) {
                keys.add(key);
            }
        }
        return { melodyKeys: [...keys], transcriptionPaths: [...new Set([...keys].map(key => records[key]?.savedPath).filter(Boolean))] };
    }

    async function chooseMelodyDeletion(label, filenames) {
        const panel = deleteMelodyDialog;
        panel.querySelector('[data-delete-melody-name]').textContent = label;
        const list = panel.querySelector('[data-delete-transcriptions]');
        if (!filenames.length) filenames = [tr('프로젝트에 저장된 ABC 채보', 'ABC transcription stored in this project')];
        list.replaceChildren(...filenames.map(name => {
            const row = document.createElement('li');
            row.textContent = name;
            return row;
        }));
        panel.returnValue = 'cancel';
        panel.showModal();
        await new Promise(resolve => panel.addEventListener('close', resolve, {once: true}));
        return panel.returnValue;
    }

    async function deleteOneFile(item, label = item.name) {
        if (job || projectBusy || recovery.busy || projectLibrary.busy()) throw Error(tr('현재 작업이 끝나면 다시 시도하세요.', 'Try again after the current task.'));
        const session = lifecycle?.signal;
        projectBusy = true;
        refreshTaskControls();
        try {
            let choice;
            if (item.kind === 'melodies') {
                item = {...item, ...linkedMelodyRecords([item.subfolder, item.name].filter(Boolean).join('/'))};
                const {transcriptions: names} = await deleteStudioAssets(item, undefined, true);
                if (session?.aborted) return false;
                if (names.length || item.melodyKeys.some(key => node.properties.humcomposer_transcripts?.[key])) {
                    choice = await chooseMelodyDeletion(label, names);
                    if (session?.aborted || !['audio', 'both'].includes(choice)) return false;
                    if (choice === 'both') item.deleteTranscriptions = names;
                }
            }
            if (!choice) {
                const question = item.kind === 'song' ? tr('이 음원 파일을 삭제할까요?', 'Delete this audio file?')
                    : tr(`‘${label}’ 파일을 디스크에서 삭제할까요? 다른 프로젝트에서 사용 중이면 보존합니다.`,
                        `Delete “${label}” from disk? Files used by another project will be kept.`);
                if (!window.confirm(question)) return false;
            }
            const run = () => deleteStudioAssets(item);
            const result = await withProjectFileLock(run);
            if (result.kept) throw Error(tr('다른 프로젝트에서 사용하는 파일이라 보존했습니다.', 'Kept this file because another project uses it.'));
            if (choice === 'both') {
                for (const key of item.melodyKeys) {
                    const tab = tabs.getTab(key);
                    if (tab?.originalMelody) removeTab(key);
                    delete node.properties.humcomposer_transcripts?.[key];
                    transcripts.delete(key);
                }
            }
            forgetDeletedFiles(result);
            await refreshSongs();
            message(tr('파일을 삭제했습니다.', 'File deleted.'));
            return true;
        } finally { projectBusy = false; refreshTaskControls(); }
    }

    function renderSongRow(song, showOrigin = true) {
        const row = document.createElement('div');
        const title = document.createElement('span');
        const displayTitle = song.displayTitle || (song.title || tr('제목 없는 곡', 'Untitled song')) +
            (song.count > 1 ? ' - Take ' + song.variation : '');
        title.textContent = displayTitle;
        const created = new Date(song.created);
        if (Number.isFinite(created.getTime())) {
            const timestamp = document.createElement('time');
            timestamp.dateTime = created.toISOString();
            timestamp.textContent = created.toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
            title.append(timestamp);
        }
        const listen = listenButton(outputUrl(song.audio));
        const download = document.createElement('a');
        download.href = outputUrl(song.audio);
        download.download = displayTitle + '.wav';
        songAction(download, 'download', tr('다운로드','Download'));
        const cover = songCover(song);
        if (cover && !song.embeddedCover) download.onclick = async event => {
            event.preventDefault();
            try {
                const response = await api.fetchApi('/humcomposer/song-download', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: song.id, cover: cover.startsWith('data:') ? cover : undefined }),
                });
                if (!response.ok) throw Error(tr('커버가 포함된 WAV를 다운로드할 수 없습니다.', 'Could not download the WAV with its cover.') + ' HTTP ' + response.status);
                downloadBlob(await response.blob(), download.download, 60000);
            } catch (error) { message(error.message, true); }
        };
        const score = document.createElement('button');
        songAction(score, 'abc', tr('생성에 사용한 악보 열기','Open input score'));
        score.dataset.songScoreAction = song.hasCompositionScore ? 'composition' : 'unavailable';
        if (!song.hasCompositionScore) score.dataset.songScoreReason = compositionReason(song);
        setDisabled(score, job ? 'job' : score.dataset.songScoreReason);
        score.onclick = () => openSongScore(song).catch(error => message(error.message, true));
        const transcription = document.createElement('button');
        songAction(transcription, 'wave', song.hasTranscription ? tr('채보본 열기', 'Open transcription') : tr('음원 채보하기', 'Transcribe recording'));
        transcription.dataset.songScoreAction = 'transcription';
        setDisabled(transcription, job && 'job');
        transcription.onclick = () => (song.hasTranscription ? openSongScore(song, 'transcription') : run('song-transcription', song))
            .catch(error => message(error.message, true));
        const remove = songAction(document.createElement('button'), 'trash', tr('곡 파일 삭제','Delete song file'));
        remove.dataset.songDelete = '';
        setDisabled(remove, projectActionReason('delete'));
        const path = [song.audio.subfolder, song.audio.filename].filter(Boolean).join('/');
        remove.onclick = () => deleteOneFile({kind: 'song', id: song.id, path})
            .catch(error => message(error.message, true));
        row.append(listen, mediaTile(song), title);
        const actions = [score, transcription, download, folderAction({kind:'output', path}), remove];
        if (showOrigin) {
            const owner = songIndex.bySong.get(song.id);
            const name = song.project?.name || projectPathTitle(owner?.path);
            const project = document.createElement('button');
            const label = tr('프로젝트 열기', 'Open project');
            songAction(project, 'projects', label);
            setDisabled(project, !owner && (name ? 'projectMissing' : 'projectUnknown'));
            project.dataset.songProject = owner?.path || '';
            project.onclick = () => {
                if (owner.path === node.properties.humcomposer_project_path &&
                    (!node.properties.humcomposer_project_id || owner.id === node.properties.humcomposer_project_id)) {
                    showPage('home');
                    message(tr('현재 열려 있는 프로젝트입니다.', 'This project is already open.'));
                } else void openProject(owner.path);
            };
            if (name) {
                const origin = document.createElement('small');
                origin.className = 'song-project-name';
                origin.textContent = name;
                title.append(origin);
            }
            actions.unshift(project);
        }
        appendMediaMenu(row, tr('곡 옵션','Song options') + ' · ' + displayTitle, actions);
        return row;
    }

    function openMediaLibrary(tab, scope) {
        mediaTab = tab;
        mediaScope = scope;
        if (pageId === 'library') renderMediaLibrary();
        else showPage('library');
    }

    function renderMediaLibrary() {
        const props = node.properties;
        const currentPath = props.humcomposer_project_path;
        const currentId = props.humcomposer_project_id || projectRecords.find(record => record.path === currentPath)?.id;
        const others = new Map();
        for (const record of projectRecords) {
            if (record.id === currentId || record.path === currentPath || record.path === recovery.path) continue;
            const previous = others.get(record.id);
            if (!previous || (previous.recovery && !record.recovery)) others.set(record.id, record);
        }
        const labelOf = record => projectPathTitle(record.path);
        scopeSelect.replaceChildren(new Option(tr('전체 프로젝트','All projects'), 'all'),
            new Option(tr('현재 프로젝트','Current project') + ' · ' + projectName(), 'current'),
            ...Array.from(others.values(), item => new Option(labelOf(item), item.path)));
        if (mediaScope !== 'current' && ![...scopeSelect.options].some(option => option.value === mediaScope)) mediaScope = 'all';
        scopeSelect.value = mediaScope;
        showTabPanel(mediaTabs, mediaTabs.find(tab => tab.dataset.mediaTab === mediaTab));
        const list = shadow.getElementById('media-panel-' + mediaTab);
        list.replaceChildren();
        if (mediaTab === 'songs') {
            const selected = [...others.values()].find(record => record.path === mediaScope);
            const songs = savedSongs.filter(song => {
                if (mediaScope === 'all') return true;
                const id = song.project?.id || songIndex.bySong.get(song.id)?.id;
                if (mediaScope !== 'current') return id === selected?.id;
                return id ? id === currentId : props.humcomposer_song_files?.includes([song.audio.subfolder, song.audio.filename].join('/'));
            });
            for (const song of songs) list.append(renderSongRow(song));
        } else {
            const entries = [];
            if (mediaScope === 'all' || mediaScope === 'current') {
                for (const entry of hummingEntries().reverse()) entries.push({ entry, label: projectName() });
            }
            for (const owner of others.values()) {
                if (mediaScope !== 'all' && mediaScope !== owner.path) continue;
                for (const entry of [...owner.melodies].reverse()) entries.push({ entry, label: labelOf(owner), owner });
            }
            entries.sort((a,b) => newestMelody(a.entry,b.entry));
            for (const {entry, label, owner} of entries) list.append(renderMelodyRow(entry, label, owner));
        }
        if (!list.childElementCount) list.textContent = mediaTab === 'songs'
            ? tr('저장된 곡이 없습니다.','No saved songs.') : tr('저장된 멜로디가 없습니다.','No saved melodies.');
        refreshPlayer();
    }

    scopeSelect.onchange = () => openMediaLibrary(mediaTab, scopeSelect.value);
    for (const tab of mediaTabs) {
        tab.onclick = () => openMediaLibrary(tab.dataset.mediaTab, mediaScope);
        tab.onkeydown = event => {
            const index = nextTabIndex(event.key, mediaTabs.indexOf(tab), mediaTabs.length);
            if (index === undefined) return;
            event.preventDefault();
            event.stopPropagation();
            openMediaLibrary(mediaTabs[index].dataset.mediaTab, mediaScope);
            mediaTabs[index].focus();
        };
    }

    function renderSongLists() {
        const props = node.properties;
        const records = projectRecords.map(record => {
            if (record.path !== props.humcomposer_project_path || !Array.isArray(props.humcomposer_song_files) ||
                (props.humcomposer_project_id && props.humcomposer_project_id !== record.id)) return record;
            return {...record, songFiles: [...new Set([...record.songFiles, ...props.humcomposer_song_files])]};
        });
        songIndex = indexProjectSongs(savedSongs, records, records.length === projectFiles.length);
        if (pageId === 'projects') projectLibrary.render(projectFiles);
        if (pageId === 'library') renderMediaLibrary();
        if (!songsLoaded) return;
        const lists = shadow.querySelectorAll('[data-song-list]');
        for (const list of lists) {
            const latest = list.dataset.songList === 'latest';
            const songs = latest ? savedSongs.filter(song => latestSongFiles.has(outputUrl(song.audio))) : savedSongs.slice(0, 3);
            list.replaceChildren(...songs.map(song => renderSongRow(song)));
            if (latest) list.closest('[data-latest-result]').hidden = !songs.length;
            else if (!songs.length) list.textContent = tr('아직 저장된 곡이 없습니다.','No saved songs yet.');
        }
        outputs();
        refreshPlayer();
    }

    async function refreshSongs() {
        const version = ++songListVersion;
        const signal = lifecycle?.signal;
        if (!signal || signal.aborted) return;
        const lists = shadow.querySelectorAll('[data-song-list]');
        try {
            const response = await api.fetchApi('/humcomposer/songs', { signal, cache: 'no-store' });
            if (!response.ok) throw Error(response.status === 404 ? tr('곡 보관함을 사용하려면 ComfyUI 서버를 재시작하세요.','Restart ComfyUI to enable the song library.') :
                tr('저장된 곡을 불러올 수 없습니다.','Could not load saved songs.'));
            const songs = await response.json();
            if (signal.aborted || version !== songListVersion) return;
            savedSongs = songs;
            songsLoaded = true;
            renderSongLists();
        } catch (error) {
            if (signal.aborted || version !== songListVersion) return;
            for (const list of lists) list.textContent = error.message;
            message(error.message, true);
        }
    }

    const result = role => app.nodeOutputs?.[nodes.get(role)?.outputId];

    function currentAudioOutput() {
        return result('audio')?.audio?.find(file => {
            const url = outputUrl(file);
            if (deletedAudioUrls.has(url)) return false;
            if (node.properties.humcomposer_empty_workspace &&
                !node.properties.humcomposer_song_files?.includes([file.subfolder, file.filename].join('/'))) return false;
            return !songsLoaded || latestSongFiles.has(url) || savedSongs.some(song => outputUrl(song.audio) === url);
        });
    }

    function outputs() {
        if (!dialog.open) return;
        const generated = Boolean(result('generated-score')?.text?.[0]?.trim());
        const reportText = [...scoreReports.slice(1), 'draft-report', 'validate'].flatMap(role => {
            const lines = result(role)?.text ?? [];
            return role === 'harmony-report' ? lines.filter(line => !String(line).startsWith('{"keys":')) : lines;
        }).join('\n\n');
        if (reports.textContent !== reportText) reports.textContent = reportText;
        refreshCompositionResult();
        reportDetails.hidden = !reportText;
        const file = currentAudioOutput();
        const output = file ? outputUrl(file) : '';
        if (output && output !== lastOutputUrl) { selectedSongUrl = undefined; selectedMelody = ''; }
        if (pageId === 'home') refreshCurrentProject();
        lastOutputUrl = output;
        const url = selectedSongUrl ?? output;
        const playingSong = savedSongs.find(song => outputUrl(song.audio) === url);
        shadow.querySelector('.result-info strong').textContent = selectedMelody ? tr('멜로디', 'Melody') :
            playingSong ? playingSong.title || tr('제목 없는 곡', 'Untitled song') : tr('완성곡', 'Generated song');
        displayArt(shadow.querySelector('.result-art'), songCover(playingSong));
        generatedScoreAction.hidden = !playingSong;
        setControlTitle(generatedScoreAction, playingSong ? scoreAvailability(playingSong) : '');
        setDisabled(generatedScoreAction, job ? 'job' : compositionReason(playingSong));
        generatedScoreAction.textContent = tr('악보 열기','Open score');
        const revealResult = resultOptions.querySelector('[data-action="result-folder"]');
        revealResult.hidden = !url;
        revealResult.onclick = () => {
            resultOptions.open = false;
            const query = new URL(url, location.href).searchParams;
            void openFolder({kind:query.get('type'), path:[query.get('subfolder'), query.get('filename')].filter(Boolean).join('/')});
        };
        resultOptions.hidden = generatedScoreAction.hidden && reportDetails.hidden && !url;
        if (resultOptions.hidden) resultOptions.open = false;
        caption.textContent = url && url === audioUrl && player.error ? tr('오디오를 불러올 수 없습니다','Could not load audio') :
            url ? selectedMelody || songLabel(playingSong, { includeTitle: false }) || tr('생성 결과','Generation result') :
            generated ? tr('악보 준비됨','Score ready') : tr('생성된 곡 없음','No song generated yet');
        if (url === audioUrl) return;
        audioUrl = url;
        player.pause();
        if (url) player.src = url;
        else { player.removeAttribute('src'); player.load(); }
        refreshPlayer();
    }

    function unmountPage() {
        if (pageId === 'abc') {
            sectionPanel.hidden = true;
            sectionPanel.remove();
            tabs.suspend();
        }
        mounts.splice(0).forEach(unmount => unmount());
        auditionPlaying = false;
    }

    function onDraftPlaybackChange(playing) {
        auditionPlaying = playing;
        if (playing) player.pause();
    }

    async function showPage(id, focus = true) {
        if (id === pageId) return true;
        if (!pages.some(page => page.id === id)) return false;
        if (pageId === 'hum' && humming.activeTask() &&
            !await allowLeaving(tr('화면 이동', 'Switch page'), false)) return false;
        expandedEditor.close();
        shadow.querySelector('[popover]:popover-open')?.hidePopover();
        unmountPage();
        pageId = id;
        if (['text','hum','abc','generate'].includes(id)) lastWorkPage = id;
        if (id === 'home') refreshHomeMelodies();
        if (id === 'library') renderMediaLibrary();
        for (const page of pages) page.hidden = page.id !== id;
        for (const item of navigation) {
            if (item.dataset.route === id) item.setAttribute('aria-current', 'page');
            else item.removeAttribute('aria-current');
        }
        resultOptions.open = false;
        if (id === 'abc') { selectTab(tabs.activeKey); tabs.getTab(tabs.activeKey)?.view?.resume(); }
        if (id === 'hum') {
            mounts.push(humming.mount(), connectStudioRecorder(nodes.get('theme')?.node, {
                state: humming.captureState, take: humming.captureTake, samples: humming.captureSamples,
            }));
        }
        inputs();
        refreshProjectControls();
        outputs();
        if (['home', 'generate', 'abc', 'projects','library'].includes(id)) void refreshSongs();
        if (['home','projects','library'].includes(id) || (id === 'generate' && !projectRecords.length)) void refreshProjects();
        if (id === 'settings') { void refreshDevices(); void readFolders(); }
        workspace.scrollTop = 0;
        if (focus) shadow.getElementById(id).querySelector('h1').focus({ preventScroll: true });
        return true;
    }

    function projectSnapshot() {
        const graph = app.rootGraph.serialize();
        return JSON.stringify({ ...graph, extra: { ...graph.extra, linearMode: true,
            humcomposer_workspace: { page: lastWorkPage || 'home', tab: tabs.activeKey } } });
    }

    async function autosaveProject() {
        if (retiredProject || !preferences.autosave || !lifecycle || projectBusy || humming.saving() || projectLibrary.busy() || !app.rootGraph.nodes.includes(node)) return;
        let snapshot;
        try { snapshot = projectSnapshot(); }
        catch (error) { message(error.message, true); return; }
        try { await recovery.save(snapshot); }
        catch (error) { message(tr('자동 저장 실패 · ', 'Auto-save failed · ') + error.message, true); }
    }

    function generationValues() {
        return Object.fromEntries(Object.keys(generationDefaults).map(key => [key, inputValue(...key.split(':'))]));
    }

    function applyGeneration(values) {
        for (const [key, fallback] of Object.entries(generationDefaults)) {
            const value = values?.[key];
            const [role, name] = key.split(':');
            const target = nodes.get(role)?.node;
            const control = target && widget(target, name);
            if (!control || typeof value !== typeof fallback) continue;
            const { min, max, values: choices } = control.options ?? {};
            if (typeof value === 'number' && (!Number.isFinite(value) || value < min || value > max)) continue;
            if (Array.isArray(choices) && !choices.includes(value)) continue;
            setValue(target, control, value);
        }
    }

    const { readFolders, refreshFolderControls } = mountFolderSettings(shadow.querySelector('[data-directory-form]'), {
        tr, message, getSignal: () => lifecycle.signal, isJobActive: () => Boolean(job),
    });

    async function applyOutputDevice(device = preferences.outputDevice) {
        await Promise.all([...shadow.querySelectorAll('audio')].map(audio => routeAudio(audio, device)));
    }

    let deviceRefresh = 0;
    async function refreshDevices() {
        const media = navigator.mediaDevices;
        const signal = lifecycle?.signal;
        const revision = ++deviceRefresh;
        setDisabled(shadow.querySelector('[data-pref="outputDevice"]'), !player.setSinkId && 'systemOutput');
        if (!media?.enumerateDevices) return;
        try {
            const devices = await media.enumerateDevices();
            if (signal?.aborted || revision !== deviceRefresh) return;
            for (const select of shadow.querySelectorAll('[data-hum-device], [data-pref="inputDevice"], [data-pref="outputDevice"]')) {
                const microphone = select.hasAttribute('data-hum-device');
                const output = select.dataset.pref === 'outputDevice';
                const chosen = output ? preferences.outputDevice : preferences.inputDevice;
                const list = devices.filter(item => item.kind === (output ? 'audiooutput' : 'audioinput') &&
                    item.deviceId && (microphone || item.deviceId !== 'default'));
                const fallback = microphone ? tr('마이크 ', 'Microphone ') : tr('장치 ', 'Device ');
                select.replaceChildren(new Option(tr('시스템 기본값','System default'), ''),
                    ...list.map((item, i) => new Option(item.label || fallback + (i + 1), item.deviceId)));
                const available = list.some(item => item.deviceId === chosen);
                if (!microphone && chosen && !available) {
                    select.add(new Option(tr('선택한 장치 (연결 확인)','Selected device (check connection)'), chosen));
                }
                if (output && media.selectAudioOutput) select.add(new Option(tr('다른 출력 장치 선택…','Choose another output…'), '__choose__'));
                select.value = microphone && !available ? '' : chosen;
            }
        } catch (error) {
            if (signal?.aborted || revision !== deviceRefresh) return;
            if (pageId === 'hum') console.warn('HumComposer microphones:', error);
            else message(error.message, true);
        }
    }

    const swatches = shadow.querySelector('[data-swatches]');
    const accentEditor = shadow.querySelector('#accent-editor');
    const hex = accentEditor.querySelector('[data-accent-hex]');
    bindAccentPicker(accentEditor);
    let drawnPalette, drawnLocale;
    function renderPalette() {
        if (drawnPalette === preferences.palette && drawnLocale === getLocale()) return;
        drawnPalette = preferences.palette;
        drawnLocale = getLocale();
        const labels = [tr('로즈','Rose'), tr('바이올렛','Violet'), tr('블루','Blue'), tr('틸','Teal')];
        swatches.replaceChildren(...preferences.palette.map(color => {
            const label = document.createElement('label'), radio = document.createElement('input');
            label.style.setProperty('--swatch', color);
            label.title = labels[accents.indexOf(color)] ?? color;
            Object.assign(radio, { type: 'radio', name: 'studio-accent', value: color, checked: color === preferences.accent });
            radio.dataset.pref = 'accent';
            radio.setAttribute('aria-label', label.title);
            label.append(radio);
            return label;
        }));
        setDisabled(shadow.querySelector('[data-delete-accent]'), !preferences.palette.length && 'emptyPalette');
    }
    accentEditor.addEventListener('submit', event => {
        event.preventDefault();
        const color = hex.value.toUpperCase();
        if (!/^#[0-9A-F]{6}$/.test(color)) { hex.reportValidity(); return; }
        try {
            savePreferences({ accent: color, palette: [...new Set([...preferences.palette, color])] });
            showPreferences();
            hex.value = '';
            accentEditor.hidePopover();
        } catch (error) { message(error.message, true); }
    });
    shadow.querySelector('[data-delete-accent]').addEventListener('click', () => {
        const index = preferences.palette.indexOf(preferences.accent);
        if (index < 0) return;
        const palette = preferences.palette.filter((_, i) => i !== index);
        try {
            savePreferences({ palette, accent: palette[Math.min(index, palette.length - 1)] ?? accents[0] });
            showPreferences();
        } catch (error) { message(error.message, true); }
    });

    function showPreferences() {
        renderPalette();
        host.style.setProperty('--studio-accent', preferences.accent);
        const { ink, outline } = accentAppearance(preferences.accent);
        host.style.setProperty('--studio-accent-ink', ink);
        host.style.setProperty('--studio-switch-outline', outline);
        for (const field of shadow.querySelectorAll('[data-pref]')) {
            const value = preferences[field.dataset.pref];
            if (field.type === 'checkbox') field.checked = value;
            else if (field.type === 'radio') field.checked = field.value === value;
            else field.value = value;
        }
    }

    function suspend() {
        projectLibrary.close();
        clearInterval(autosaveTimer);
        clearTimeout(headerTimer);
        if (lifecycle && pageId) void autosaveProject();
        if (projectPicker.open) projectPicker.close();
        if (interruptDialog.open) interruptDialog.close('stay');
        if (deleteMelodyDialog.open) deleteMelodyDialog.close('cancel');
        if (nameDialog.open) nameDialog.close();
        if (composeDialog.open) composeDialog.close();
        if (promptScoreDialog.open) promptScoreDialog.close();
        expandedEditor.close();
        lifecycle?.abort();
        lifecycle = undefined;
        unmountPage();
        tabs.dispose();
        pageId = undefined;
        selectedSongUrl = undefined;
        audioUrl = lastOutputUrl = selectedMelody = '';
        resultOptions.open = false;
        reportDetails.open = false;
        player.pause();
        player.removeAttribute('src');
        player.load();
        host.remove();
    }

    async function open(initialPage, fromSavedFile = false, melodyToOpen) {
        if (retiredProject || lifecycle || !app.isGraphReady) return;
        nodes = studioNodes(app.rootGraph);
        if (nodes.get('studio')?.node !== node) return;
        lifecycle = new AbortController();
        const { signal } = lifecycle;
        if (fromSavedFile !== true) {
            const props = node.properties;
            const path = props.humcomposer_project_path;
            // Earlier versions detached a deleted project by clearing both strings but retaining its ID.
            const detached = path === '' && props.humcomposer_project_name === '' && Boolean(props.humcomposer_project_id);
            try {
                let missing = detached;
                if (path) {
                    const response = await api.fetchApi('/userdata/' + encodeURIComponent(path), {
                        method: 'HEAD', signal, cache: 'no-store',
                    });
                    if (!response.ok && response.status !== 404) throw Error('HTTP ' + response.status);
                    missing = response.status === 404;
                }
                if (signal.aborted) return;
                if (studioNodes(app.rootGraph).get('studio')?.node !== node) { suspend(); return; }
                if (missing) {
                    await openEmptyWorkspace('home');
                    if (lifecycle) suspend();
                    return;
                }
            } catch (error) {
                if (!signal.aborted) {
                    suspend();
                    window.alert(tr('저장 프로젝트를 확인할 수 없습니다. 다시 열어 주세요.', 'Could not check the saved project. Please reopen Studio.') + ' ' + error.message);
                }
                return;
            }
        }
        const styled = await new Promise(resolve => {
            function finish(event) {
                stylesheet.removeEventListener('load', finish);
                stylesheet.removeEventListener('error', finish);
                signal.removeEventListener('abort', finish);
                resolve(event.type === 'load');
            }

            stylesheet.addEventListener('load', finish);
            stylesheet.addEventListener('error', finish);
            signal.addEventListener('abort', finish);
            document.body.append(host);
            if (stylesheet.sheet) finish({ type: 'load' });
        });
        if (signal.aborted) return;
        if (!styled) {
            suspend();
            window.alert(tr('스튜디오 디자인을 불러오지 못했습니다. 다시 열어 주세요.','Studio styles could not load. Please try opening Studio again.'));
            return;
        }
        if (!app.isGraphReady || studioNodes(app.rootGraph).get('studio')?.node !== node) {
            suspend();
            return;
        }
        if (!studioFontsRequested) {
            const fonts = document.createElement('link');
            fonts.rel = 'stylesheet';
            fonts.href = studioFontStylesheet;
            document.head.append(fonts);
            studioFontsRequested = true;
        }
        showPreferences();
        void applyOutputDevice().catch(error => message(error.message, true));
        navigator.mediaDevices?.addEventListener('devicechange', refreshDevices, { signal });
        if (!initializedGeneration) {
            const values = generationValues();
            if (preferences.remember && !node.properties.humcomposer_generation_configured &&
                Object.entries(values).every(([key,value]) => value === undefined || value === generationDefaults[key])) {
                applyGeneration(rememberedGeneration);
            }
            initializedGeneration = true;
        }
        dialog.showModal();
        const restored = initialPage === 'restore' ? app.rootGraph.extra?.humcomposer_workspace : undefined;
        tabs.restore(restored?.tab);
        const savedTab = node.properties.humcomposer_generate_tab;
        selectedScoreTab = savedTab === undefined && ['abc', 'draft'].includes(sourceWidget?.value) ? 'final' : savedTab ?? '';
        if (!tabAbc(selectedScoreTab).trim()) selectedScoreTab = '';
        if (restored?.tab && restored.tab !== 'final' && !tabs.getTab(restored.tab)) {
            const melody = hummingEntries().find(entry => transcriptKey(entry) === restored.tab || legacyTranscriptKey(entry) === restored.tab);
            if (melody) openMelodyTab(melody);
        }
        const restoredPage = ['text','hum','abc','generate'].includes(restored?.page) ? restored.page : 'home';
        if (initialPage === 'library') {
            mediaTab = 'melodies';
            mediaScope = 'current';
        }
        showPage(melodyToOpen ? 'abc' : ['projects','text','library'].includes(initialPage) ? initialPage : restoredPage, false);
        if (melodyToOpen) {
            const entry = hummingEntries().find(item => item.id === melodyToOpen.id && item.file === melodyToOpen.file) || melodyToOpen;
            if (transcriptFor(entry)?.abc) openMelodyTab(entry);
            else message(tr('이 멜로디의 채보 악보를 찾을 수 없습니다.','The melody transcription is unavailable.'), true);
        }
        recovery.setBaseline(preferences.autosave ? projectSnapshot() : undefined);
        if (fromSavedFile === true) namedBaseline = projectContentKey(app.rootGraph.serialize());
        refreshHeader();
        if (!['home','projects'].includes(pageId)) void refreshProjects();
        autosaveTimer = setInterval(() => { refreshHeader(); void autosaveProject(); }, 5000);
    }

    let projectListRequest = 0;
    async function refreshProjects() {
        const request = ++projectListRequest;
        const signal = lifecycle?.signal;
        if (!signal) return;
        const lists = shadow.querySelectorAll('[data-projects]');
        try {
            const paths = [...new Set([preferences.projects, ...preferences.previousProjects])];
            const groups = await Promise.all(paths.map(async path => {
                const dir = 'workflows/' + path;
                const response = await api.fetchApi('/v2/userdata?path=' + encodeURIComponent(dir), { signal });
                if (response.status === 404) return [];
                if (!response.ok) throw Error(`HTTP ${response.status}`);
                return (await response.json()).filter(file => file.type === 'file' && file.name.endsWith('.json') && file.path === dir + '/' + file.name);
            }));
            if (signal.aborted || request !== projectListRequest) return;
            const entries = groups.flat().sort((a, b) => b.modified - a.modified);
            projectFiles = entries;
            const records = await projectLibrary.setFiles(entries);
            if (signal.aborted || request !== projectListRequest) return;
            projectRecords = records;
            renderSongLists();
            void recoverNamedBaseline(entries, signal);
            if (pageId === 'home') refreshCurrentProject();
            const date = new Intl.DateTimeFormat(english ? 'en' : 'ko', { dateStyle: 'medium', timeStyle: 'short' });
            for (const list of lists) {
                if (list.dataset.projects === 'all') {
                    continue;
                }
                list.replaceChildren();
                for (const file of list.dataset.projects === 'recent' ? entries.slice(0, 3) : entries) {
                    const row = document.createElement('button');
                    row.type = 'button';
                    row.className = 'project-row';
                    row.dataset.projectPath = file.path;
                    if (list === switchMenu && file.path === node.properties.humcomposer_project_path) {
                        row.setAttribute('aria-current','true');
                        setDisabled(row, 'currentProject');
                    }
                    row.innerHTML = studioIcon('projects') + '<strong></strong><time></time>' + studioIcon('chevron');
                    row.querySelector('strong').textContent = file.name.slice(0, -5);
                    const stamp = row.querySelector('time');
                    if (Number.isFinite(file.modified)) {
                        const modified = new Date(file.modified * 1000);
                        stamp.dateTime = modified.toISOString();
                        stamp.textContent = date.format(modified);
                    }
                    if (list.dataset.projects === 'recent') {
                        const item = document.createElement('div');
                        item.className = 'media-file-item';
                        item.append(row);
                        projectLibrary.addMenu(item, file);
                        list.append(item);
                    } else list.append(row);
                }
                if (!list.childElementCount) list.textContent = tr('저장된 프로젝트가 없습니다.','No saved projects yet.');
            }
            refreshProjectControls();
        } catch (error) {
            if (!signal.aborted && request === projectListRequest) for (const list of lists) list.textContent =
                tr('프로젝트 목록을 불러오지 못했습니다.','Could not load saved projects.') + ' ' + error.message;
        }
    }

    async function blankProject() {
        const extension = new URL('.', import.meta.url).pathname.split('/').filter(Boolean).pop();
        const response = await api.fetchApi('/workflow_templates/' + extension + '/yue2_studio_app.json', { signal: lifecycle.signal });
        if (!response.ok) throw Error(tr('새 프로젝트 양식을 열 수 없습니다.', 'Could not load the new project template.') + ' HTTP ' + response.status);
        const graph = await response.json();
        graph.id = crypto.randomUUID();
        graph.extra = { ...graph.extra, humcomposer_workspace: { page: 'text', tab: 'final' } };
        projectStudio(graph).properties.humcomposer_project_id = graph.id;
        projectStudio(graph).properties.humcomposer_song_files = [];
        for (const group of [graph, ...(graph.definitions?.subgraphs || [])]) {
            for (const item of group.nodes) {
                const role = item.properties?.[studioRole];
                if (!['style','lyrics','editor'].includes(role)) continue;
                item.widgets_values[0] = '';
                if (item.widgets_values_named) item.widgets_values_named[role === 'editor' ? 'abc' : 'value'] = '';
            }
        }
        return graph;
    }

    async function openEmptyWorkspace(page, prepared) {
        const graph = prepared ?? await blankProject();
        if (!lifecycle || studioNodes(app.rootGraph).get('studio')?.node !== node) return;
        projectStudio(graph).properties.humcomposer_empty_workspace = true;
        await openProject('', { fresh: true, prepared: graph, initialPage: page });
    }

    async function openProject(path, { file, fresh = false, prepared, melodyToOpen, initialPage } = {}) {
        if (projectBusy || !lifecycle) return;
        const { signal } = lifecycle;
        projectBusy = true;
        refreshTaskControls();
        try {
            const action = fresh ? tr('새 프로젝트', 'New project') : tr('프로젝트 열기', 'Open project');
            if (!await allowLeaving(action) || signal.aborted) return;
            if (switchMenu.matches(':popover-open')) switchMenu.hidePopover();
            if (projectPicker.open) projectPicker.close();
            let graph;
            if (prepared) graph = prepared;
            else if (fresh) graph = await blankProject();
            else if (file) {
                graph = JSON.parse(await file.text());
            } else {
                const response = await api.getUserData(path, { signal });
                if (!response.ok) throw Error(`HTTP ${response.status}`);
                graph = await response.json();
            }
            if (signal.aborted) return;
            const studio = projectStudio(graph);
            if (!studio) {
                throw Error(tr('HumComposer 프로젝트 파일이 아닙니다.','This file is not a HumComposer project.'));
            }
            const name = fresh ? tr('새 프로젝트', 'New project') + ' ' + graph.id.slice(0, 6) :
                projectPathTitle(file ? file.name : path);
            detachHistory(graph);
            studio.properties.humcomposer_project_id ||= projectKey(graph, path || studio.properties.humcomposer_project_path) || crypto.randomUUID();
            studio.properties.humcomposer_project_name = name;
            studio.properties.humcomposer_project_path = path || '';
            if (await app.loadGraphData(graph, true, true, name) === false) throw Error(tr('프로젝트를 열 수 없습니다.', 'Could not open project.'));
            if (dialog.open) dialog.close();
            const replacement = studioNodes(app.rootGraph).get('studio')?.node;
            if (replacement) replacement.properties.humcomposer_generation_configured = true;
            const installed = installations.get(replacement);
            await installed?.open(initialPage ?? (fresh ? 'text' : 'restore'), Boolean(path), melodyToOpen);
            return installed;
        } catch (error) {
            if (!signal.aborted && initialPage) throw error;
            if (!signal.aborted) message(error.message, true);
        } finally { projectBusy = false; refreshTaskControls(); }
    }

    projectFile.addEventListener('change', () => {
        const file = projectFile.files[0];
        projectFile.value = '';
        if (!file) return;
        void openProject(undefined, { file });
    });

    const projectLibrary = mountProjectLibrary(shadow.getElementById('projects'), {
        api, tr, icon: studioIcon, directory: projectsDirectory, serialize: () => JSON.parse(projectSnapshot()),
        current: () => ({ path: node.properties.humcomposer_project_path, id: node.properties.humcomposer_project_id, name: projectName(),
            revision: app.rootGraph.extra?.humcomposer_project_revision ?? '' }),
        openFolder: path => openFolder({kind:'project', path:path.replace(/^workflows\//, '')}),
        songsFor: id => songsLoaded ? songIndex.byProject.get(id) || [] : null,
        renderSongRow: song => renderSongRow(song, false),
        syncPlayer: refreshPlayer,
        previewRelated: path => deleteStudioAssets({kind: 'project'}, path, true),
        deleteRelated: async (path, previewToken, selectedFiles) => {
            const result = await deleteStudioAssets({kind: 'project', previewToken, selectedFiles}, path);
            forgetDeletedFiles(result);
            const {deleted, kept} = result;
            await refreshSongs();
            message(tr(`파일 ${deleted}개 삭제 · 파일 ${kept}개 보존`, `Deleted ${deleted} files · kept ${kept} files`));
        },
        bind(path, revision, writtenGraph, originId) {
            if (originId) node.properties.humcomposer_project_id = originId;
            if (writtenGraph) {
                const props = projectStudio(writtenGraph).properties;
                node.properties.humcomposer_project_id = props.humcomposer_project_id;
                if (Array.isArray(props.humcomposer_song_files)) node.properties.humcomposer_song_files = props.humcomposer_song_files;
            }
            node.properties.humcomposer_project_path = path;
            node.properties.humcomposer_project_name = path ? path.split('/').pop().slice(0, -5) : '';
            app.rootGraph.extra ??= {};
            app.rootGraph.extra.humcomposer_project_revision = revision;
            if (writtenGraph) namedBaseline = projectContentKey(writtenGraph);
            if (!path) namedBaseline = undefined;
            refreshHeader();
        },
        resetCurrent: async graph => {
            const workflows = app.extensionManager?.workflow;
            const original = workflows?.activeWorkflow;
            retiredProject = true;
            await openEmptyWorkspace('projects', graph);
            // The user confirmed closing this project. Retire its temporary ComfyUI tab and its startup draft as well.
            if (original?.isTemporary && original !== workflows.activeWorkflow && workflows.openWorkflows.includes(original)) {
                await workflows.closeWorkflow?.(original);
            }
        },
        open: (path, graph) => openProject(path, { prepared: graph }),
        template: blankProject, refresh: refreshProjects, report: message,
        saveState(state = '') { savePhase = state; refreshHeader(); },
        busy: action => !lifecycle ? 'projectTask' : projectActionReason(action),
        onWorkingChange: refreshProjectControls,
    });

    function confirmInterruption(task, action) {
        if (!lifecycle || interruptDialog.open) return Promise.resolve(false);
        interruptDialog.querySelector('p').textContent = tr(
            `진행 중인 작업(${task})을 취소하고 ‘${action}’ 동작을 진행할까요?`,
            `Continuing with “${action}” will stop the current task (${task}).`);
        interruptDialog.returnValue = 'stay';
        const answer = new Promise(resolve => interruptDialog.addEventListener('close',
            () => resolve(interruptDialog.returnValue === 'interrupt'), { once: true }));
        interruptDialog.showModal();
        interruptDialog.querySelector('[value="stay"]').focus();
        return answer;
    }

    async function allowLeaving(action, includeJob = true) {
        if (pageId === 'hum' && humming.saving()) {
            message(tr('멜로디 파일 저장이 끝나면 다시 시도하세요.', 'Try again when the melody file has finished saving.'));
            return false;
        }
        const active = includeJob ? job : null;
        const tasks = [];
        if (active) {
            if (active.action === 'diagnostics') tasks.push(tr('악보 분석', 'Score analysis'));
            else if (['transcribe', 'song-transcription'].includes(active.stage)) tasks.push(tr('채보', 'Transcription'));
            else if (active.stage === 'audio') tasks.push(tr('곡 생성', 'Music generation'));
            else tasks.push(tr('악보 생성', 'Score generation'));
        }
        const localTask = pageId === 'hum' && humming.activeTask();
        if (localTask) tasks.push(localTask);
        if (!tasks.length) return true;
        const session = lifecycle;
        if (!await confirmInterruption(tasks.join(' · '), action) || session !== lifecycle) return false;
        if (active && job === active && !await cancelRun(active)) return false;
        return session === lifecycle && (!includeJob || !job);
    }

    async function requestStudioClose() {
        if (!projectBusy && await allowLeaving(tr('Studio 닫기', 'Close Studio')) && dialog.open) dialog.close();
    }

    function cancelRun(active) {
        if (active.cancellation) return active.cancellation;
        active.cancelRequested = true;
        setDisabled(cancel, 'cancelling');
        message(tr('작업 취소 중…', 'Cancelling task…'));
        active.cancellation = (async () => {
            try {
                await active.submission;
                if (job !== active) return true;
                await api.cancelJob(active.id);
                // A queued job disappears immediately. A running job can take time to stop.
                while (job === active) {
                    const response = await api.fetchApi('/jobs/' + active.id, { signal: active.signal, cache: 'no-store' });
                    if (response.status === 404) break;
                    if (!response.ok) throw Error('HTTP ' + response.status);
                    const { status } = await response.json();
                    if (['completed', 'cancelled', 'failed'].includes(status)) break;
                    if (!['in_progress', 'pending'].includes(status)) {
                        throw Error(tr('알 수 없는 작업 상태입니다.', 'Unrecognized task status.'));
                    }
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
                if (job === active) {
                    message(tr('실행을 취소했습니다.', 'Run cancelled.'));
                    setJob(null);
                }
                return true;
            } catch (error) {
                if (job !== active) return true;
                active.cancelRequested = false;
                active.cancellation = undefined;
                setDisabled(cancel, null);
                message(tr('작업 취소를 확인할 수 없습니다. ', 'Could not confirm cancellation. ') + error.message, true);
                return false;
            }
        })();
        return active.cancellation;
    }

    const prepareRunInputs = createRunInputPreparer({
        tabs, tr, sourceAbcWidget, ensureSongOrigin: projectLibrary.ensureSongOrigin,
        getDurationLimit: () => inputValue('music-generation', 'max_duration'),
    });

    async function run(action, clip, composition) {
        if (job || projectBusy || inserting) return;
        const { stage, source, roles, scoreKey } = planStudioRun(action, scoreSource.value);
        const melodyOnly = cotWidget?.value === 'melody';
        if (source === 'text' && action === 'diagnostics') {
            message(tr('이 작업에는 악보가 필요합니다. Generate에서 악보를 선택하세요.',
                'Select a score in Generate to run diagnostics.'), true);
            return;
        }
        const queueNodeIds = roles.flatMap(role => nodes.has(role) ? [nodes.get(role).executionId] : []);
        if (!queueNodeIds.length || !request || !sourceWidget) {
            message(tr('작업에 필요한 노드를 찾을 수 없습니다.','This workflow is missing an output node.'), true); return;
        }
        const id = crypto.randomUUID();
        const active = { id, action, stage, source, clip, cancelRequested: false, signal: lifecycle.signal };
        let finishSubmission;
        active.submission = new Promise(resolve => { finishSubmission = resolve; });
        if (action === 'text-score' || action === 'compose-score') active.scoreName = composition?.scoreName;
        if (action === 'compose-score') {
            active.destination = tabs.captureDestination();
        }
        setJob(active);
        function canSubmit(reportCancellation = false) {
            if (job !== active) return false;
            if (!active.cancelRequested && dialog.open && !active.signal.aborted) return true;
            if (reportCancellation) message(tr('실행을 취소했습니다.','Run cancelled.'));
            setJob(null);
            return false;
        }

        try {
            const inputs = await prepareRunInputs(active, scoreKey, melodyOnly, composition, canSubmit);
            if (!inputs || !canSubmit()) return;
            message(tr('실행을 대기 중입니다.','Waiting in queue.'));
            const accepted = await queueInputs.withSubmission(inputs,
                () => app.queuePrompt(0, 1, { queueNodeIds }));
            if (job !== active) return;
            if (!accepted) {
                const detail = Object.values(app.extensionManager?.lastNodeErrors ?? {}).flatMap(entry =>
                    (entry.errors ?? []).map(error => error.details || error.message)).filter(Boolean).join('\n');
                message(detail || tr('실행할 수 없습니다. 입력값과 ComfyUI 오류를 확인하세요.','Check the inputs and the ComfyUI error.'), true);
                setJob(null);
            }
        } catch (error) {
            if (job?.id === id) { message(error.message, true); setJob(null); }
        } finally {
            finishSubmission();
        }
    }

    function missingSavePath() {
        return Error(tr('저장된 파일의 경로를 확인할 수 없습니다.', 'Could not verify the saved file path.'));
    }

    async function readRunOutput(active, select, missing = missingSavePath) {
        for (let attempt = 0; attempt < 12; attempt++) {
            if (job !== active || active.signal.aborted || active.cancelRequested) return;
            const response = await api.fetchApi('/history/' + active.id, { signal: active.signal, cache: 'no-store' });
            if (!response.ok) throw Error(`HTTP ${response.status}`);
            const history = await response.json();
            if (job !== active || active.signal.aborted || active.cancelRequested) return;
            const result = select(history[active.id]?.outputs ?? {});
            if (result) return result;
            await new Promise(resolve => setTimeout(resolve, 80));
        }
        throw missing();
    }

    async function finishTranscription(active) {
        const signal = lifecycle?.signal;
        try {
            if (!signal || active.signal !== signal) return;
            const outputId = nodes.get('theme-report')?.executionId;
            const saved = await readRunOutput(active, outputs => {
                const abc = outputs[outputId]?.text?.[0];
                const archive = Object.values(outputs).find(output => output.saved_transcription_path?.[0]);
                const path = archive?.saved_transcription_path[0];
                return typeof abc === 'string' && abc.trim() && path && { abc, path, relative: archive.saved_transcription_relative?.[0] };
            });
            if (!saved || job !== active || signal.aborted || active.cancelRequested) return;
            const { abc, path } = saved;
            const notice = tr('허밍 채보 악보를 저장했습니다.', 'Humming transcription saved.') + '\n' + path;
            const key = transcriptKey(active.clip);
            const transcript = { abc, generatedAbc: abc, savedPath:saved.relative, sourceFile:active.clip.file };
            rememberFile('humcomposer_score_files', saved.relative);
            try {
                Object.assign(transcript, await previewTranscript(abc, signal));
            } catch (error) {
                if (job !== active || signal.aborted || active.cancelRequested) return;
                message(notice + '\n' + tr('피아노 롤을 열 수 없습니다. ', 'Could not load the piano roll. ') + error.message, true);
                transcript.previewError = error.message;
            }
            const tab = tabs.getTab(key);
            await tab?.view?.whenEditsSettled();
            if (job !== active || signal.aborted || active.cancelRequested) return;
            const previous = transcriptFor(active.clip);
            const draft = tab?.view?.getDraft() ?? previous?.abc;
            // Old projects have no generated baseline. Preserve ambiguous drafts as well.
            if (typeof draft === 'string' && draft !== abc && draft !== previous?.generatedAbc) {
                const copy = crypto.randomUUID();
                const name = active.clip.label + tr(' (편집본)', ' (edited)');
                makeTab(copy, name);
                loadFileTab(copy, { name, group: 'scores', edited: true }, draft);
                if (tabs.activeKey === key) selectTab(copy);
            }
            saveTranscript(key, transcript);
            if (tab) tab.originalMelody = transcript;
            if (tab && tab.view.getDraft() !== abc) tab.view.loadDraft(abc);
            if (!transcript.previewError) message(notice);
        } catch (error) {
            if (!signal?.aborted && job === active) message(error.message, true);
        } finally {
            if (job === active) setJob(null);
        }
    }

    async function openCreatedPromptScore(active) {
        const { signal } = active;
        try {
            if (signal.aborted || active.cancelRequested) return;
            // Execution history also covers a missed composer output event.
            active.scoreOutput ??= await readRunOutput(active, outputs =>
                Object.values(outputs).find(output => output.saved_score_path?.[0] && output.saved_file_paths?.[0]));
            if (job !== active || signal.aborted || active.cancelRequested) return;
            const path = active.scoreOutput.saved_score_path[0];
            rememberFile('humcomposer_score_files', path);
            const parts = path.split('/');
            const name = parts.pop();
            const abc = await readScoreFile({ name, subfolder: parts.join('/'), type: 'output' }, signal);
            if (job !== active || active.cancelRequested || signal.aborted || !dialog.open) return;
            const key = crypto.randomUUID();
            makeTab(key, name);
            loadFileTab(key, { name, group: 'scores', savedPath:path }, abc);
            currentEditor()?.closeOverview();
            selectTab(key);
            showPage('abc');
            message(tr('악보를 저장했습니다.', 'Score saved.') + '\n' + active.scoreOutput.saved_file_paths[0]);
        } catch (error) {
            if (!signal.aborted && job === active)
                message(tr('생성한 악보를 열 수 없습니다. ', 'Could not open the generated score. ') +
                    [error.message, active.scoreOutput?.saved_file_paths?.[0]].filter(Boolean).join('\n'), true);
        } finally {
            if (job === active) { setJob(null); outputs(); }
        }
    }

    async function finishScoreResult(active) {
        const signal = lifecycle?.signal;
        try {
            if (!signal || active.signal !== signal) return;
            const outputId = nodes.get('base-abc')?.executionId;
            const generated = await readRunOutput(active, outputs => {
                const text = outputs[outputId]?.text?.[0];
                return typeof text === 'string' && text.trim() ? text : undefined;
            }, () => Error(tr('생성된 악보를 불러오지 못했습니다.', 'Could not load the generated score.')));
            if (!generated || job !== active || signal.aborted || active.cancelRequested) return;
            const abc = active.scoreName ? withScoreTitle(generated, active.scoreName) : generated;
            const archive = await requestScore({ action: 'archive_confirmed_score', abc, run_id: active.id }, signal);
            if (!archive.path || !archive.absolute_path) throw missingSavePath();
            if (!signal.aborted) rememberFile('humcomposer_score_files', archive.path);
            if (job !== active || signal.aborted || active.cancelRequested) return;
            const applied = tabs.applyComposition({ destination: active.destination,
                continuing: active.action === 'continue-score', sourceName: active.sourceName,
                useScoreTitle: Boolean(active.scoreName), path: archive.path, abc });
            if (!applied) {
                message(tr('생성 중 악보가 변경되어 편집 내용을 유지했습니다. 새 악보는 출력 폴더에 저장했습니다.',
                    'The score changed during generation. Your edits were kept and the new score was saved in the output folder.') + '\n' + archive.absolute_path);
                return;
            }
            inputs();
            message([tr('새 악보를 생성했습니다.', 'New score generated.'), archive.absolute_path].join('\n'));
        } catch (error) {
            if (!signal?.aborted && job === active) message(error.message, true);
        } finally {
            if (job === active) { setJob(null); outputs(); }
        }
    }

    async function readScoreFile(item, signal) {
        let blob = item.file;
        if (!blob) {
            const url = outputUrl({ filename: item.name, subfolder: item.subfolder, type: item.type });
            const response = await fetch(url, { signal, cache: 'no-store' });
            if (!response.ok) throw Error(`HTTP ${response.status}`);
            if (Number(response.headers.get('Content-Length')) > 8_000_000) throw Error(tr('ABC 파일이 너무 큽니다.', 'The ABC file is too large.'));
            blob = await response.blob();
        }
        if (blob.size > 8_000_000) throw Error(tr('ABC 파일이 너무 큽니다.', 'The ABC file is too large.'));
        const abc = await blob.text();
        if (!abc.trim()) throw Error(tr('선택한 ABC 파일이 비어 있습니다.', 'The selected ABC file is empty.'));
        return abc;
    }

    async function openScoreFile(sourceTab = tabs.activeKey, emptyTab = false) {
        const signal = lifecycle?.signal;
        if (!signal || inserting) return;
        const tab = tabs.getTab(sourceTab);
        const storedGroup = sourceTab === 'final' ? node.properties.humcomposer_final_score_group :
            node.properties.humcomposer_open_scores?.[sourceTab]?.group;
        const group = storedGroup || (sourceTab.startsWith('composition:') ? 'inputScores' :
            sourceTab.startsWith('recording:') ? 'songTranscriptions' : tab?.originalMelody ? 'transcriptions' : 'scores');
        try {
            const item = await pickStudioFile(dialog, group, preferences.melodies, tr, signal, pickerMenu);
            if (!item || signal.aborted) return;
            const abc = await readScoreFile(item, signal);
            if (signal.aborted || tabs.activeKey !== sourceTab || pageId !== 'abc') return;
            if (!item.file) rememberFile('humcomposer_score_files', item.subfolder + '/' + item.name);
            const file = { name: item.file?.name ?? item.name, group: item.group, savedPath:item.file ? undefined : item.subfolder + '/' + item.name };
            if (sourceTab === 'final') {
                openSourceScore(abc, file.name, file.group, file.savedPath);
            } else {
                const key = emptyTab ? sourceTab : crypto.randomUUID();
                if (!emptyTab) makeTab(key, file.name);
                currentEditor()?.closeOverview();
                loadFileTab(key, file, abc);
                selectTab(key);
            }
            inputs();
        } catch (error) {
            if (!signal.aborted) message(error.message, true);
        }
    }

    dialog.addEventListener('openscorefile', () => { void openScoreFile(); });
    dialog.addEventListener('close', () => { if (!dialog.open) suspend(); });
    dialog.addEventListener('cancel', event => {
        if (event.target === dialog) { event.preventDefault(); void requestStudioClose(); }
    });
    dialog.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || event.isComposing || !dialog.open) return;
        if (event.composedPath()[0]?.matches?.('.staff-title-input, .bpm-label input')) return;
        if (event.target.closest('.humming-save-dialog, [data-melody-name-input], .score-tab-name')) return;
        event.preventDefault();
        event.stopPropagation();
        const filePicker = dialog.querySelector('.studio-file-picker[open]');
        if (filePicker) { filePicker.close(); return; }
        if (projectPicker.open) { projectPicker.close(); return; }
        const libraryDialog = shadow.querySelector('.projects-dialog[open]');
        if (libraryDialog) { if (!projectLibrary.busy()) libraryDialog.close(); return; }
        if (expandedEditor.close()) return;
        const popover = shadow.querySelector('[popover]:popover-open');
        if (popover) {
            popover.hidePopover();
            if (popover.classList.contains('humming-settings-popover')) {
                shadow.querySelector(`[popovertarget="${popover.id}"]`)?.focus({ preventScroll: true });
            }
            return;
        }
        const tagToggle = shadow.querySelector('#text:not([hidden]) [data-toggle-tag][aria-expanded="true"]');
        if (tagToggle) {
            tagToggle.click();
            return;
        }
        if (resultOptions.open) {
            resultOptions.open = false;
            resultOptions.querySelector('summary').focus();
            return;
        }
        if (!event.repeat) void requestStudioClose();
    }, { capture: true });
    // ComfyUI checks document.activeElement during window capture. Across the
    // shadow boundary it sees the host, even when a prompt textarea has focus.
    const promptFields = '#text textarea, #text input[type="text"], #studio-expanded-editor textarea';
    Object.defineProperty(host, 'isContentEditable', {
        get: () => shadow.activeElement?.matches(promptFields) ?? false,
    });
    dialog.addEventListener('keydown', event => {
        const [target] = event.composedPath();
        if (!(target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)) return;
        const historyKey = (event.ctrlKey || event.metaKey) && !event.altKey && /^[zy]$/i.test(event.key);
        if (/^Arrow(Up|Down|Left|Right)$/.test(event.key) || (historyKey && target.matches(promptFields))) {
            event.stopPropagation();
        }
    });
    dialog.addEventListener('change', async event => {
        const input = event.target;
        if (input.dataset.pref) {
            const key = input.dataset.pref;
            let value = input.type === 'checkbox' ? input.checked : input.value;
            try {
                if (key === 'outputDevice') {
                    if (value === '__choose__') value = (await navigator.mediaDevices.selectAudioOutput()).deviceId;
                    await applyOutputDevice(value);
                }
                savePreferences({ [key]: value }, key === 'remember' ? (value ? generationValues() : {}) : rememberedGeneration);
                if (key === 'language') setLocale(value === 'auto' ? app.ui.settings.getSettingValue('Comfy.Locale') : value);
                if (key === 'outputDevice') await refreshDevices();
                if (key === 'autosave') recovery.setBaseline(value ? projectSnapshot() : undefined);
            } catch (error) {
                if (key === 'outputDevice') await applyOutputDevice().catch(() => {});
                message(error.message, true);
            }
            showPreferences();
            return;
        }
        if (input === scoreSource) {
            chooseScoreTab(input.value);
            return;
        }
        if (!input.dataset.bind) return;
        const [role, name] = input.dataset.bind.split(':');
        const target = nodes.get(role)?.node;
        if (!target) return;
        const value = input.type === 'checkbox' ? input.checked : input.type === 'number' ? input.valueAsNumber : input.value;
        if (typeof value === 'number' && (!Number.isFinite(value) || !input.checkValidity())) {
            input.reportValidity();
            inputs();
            return;
        }
        setValue(target, widget(target, name), value);
        if (input.closest('#generate') && Object.hasOwn(generationDefaults, input.dataset.bind)) {
            node.properties.humcomposer_generation_configured = true;
            if (preferences.remember) {
                try { savePreferences({}, generationValues()); } catch (error) { message(error.message, true); }
            }
        }
        for (const mirror of shadow.querySelectorAll('[data-bind]')) {
            if (mirror !== input && mirror.dataset.bind === input.dataset.bind) mirror.value = value;
        }
        if (!job && role === 'studio' && (['cot', 'section_mode'].includes(name) ||
            name.startsWith('merge_') || name.startsWith('prepare_'))) message();
        if (melodyRoles.some(clip => role === clip + '-enabled') ||
            (role === 'studio' && ['cot', 'section_mode'].includes(name))) inputs();
        else refreshGenerate();
    });
    dialog.addEventListener('click', async event => {
        if (resultOptions.open && !resultOptions.contains(event.target)) resultOptions.open = false;
        const control = event.target.closest('button');
        if (!control) return;
        if (control.dataset.preferenceAction === 'devices') {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                stream.getTracks().forEach(track => track.stop());
                await refreshDevices();
            } catch (error) { message(error.message, true); }
            return;
        }
        if (control.dataset.preferenceAction === 'cache') {
            clearScorePreviewCache();
            message(tr('악보 미리보기 캐시를 비웠습니다.','Score preview cache cleared.'));
            return;
        }
        if (control.dataset.preferenceAction === 'reset') {
            if (job) return;
            applyGeneration(generationDefaults);
            node.properties.humcomposer_generation_configured = true;
            try { savePreferences({}, {}); } catch (error) { message(error.message, true); return; }
            inputs();
            message(tr('곡 생성 설정을 기본값으로 복원했습니다.','Generation defaults restored.'));
            return;
        }
        if (control.dataset.route) {
            if (control.dataset.route === 'library') openMediaLibrary('songs', 'all');
            else showPage(control.dataset.route);
            return;
        }
        if (control.dataset.projectPath) {
            if (projectLibrary.busy()) return;
            await openProject(control.dataset.projectPath);
            return;
        }
        const action = control.dataset.action;
        if (action === 'top-save' || action === 'top-save-as') {
            saveMenu.hidePopover();
            if (node.properties.humcomposer_project_path && !projectFiles.length) await refreshProjects();
            await projectLibrary.save(action === 'top-save-as');
            return;
        }
        if (action === 'close') { await requestStudioClose(); return; }
        if (action === 'new-project') { await openProject(undefined, { fresh: true }); return; }
        if (action === 'all-melodies') { openMediaLibrary('melodies', 'current'); return; }
        if (action === 'all-projects') { showPage('projects'); return; }
        if (action === 'all-songs') { openMediaLibrary('songs', 'all'); return; }
        if (action === 'continue-project') {
            showPage(lastWorkPage || (tabAbc('final').trim() ? 'abc' : hummingEntries().length ? 'hum' : 'text'));
            return;
        }
        if (action === 'open-project') {
            projectPicker.querySelector('[data-project-folder]').textContent = projectsDirectory();
            projectPicker.showModal();
            void refreshProjects();
            return;
        }
        if (action === 'close-project-picker') { projectPicker.close(); return; }
        if (action === 'browse-project') { projectFile.click(); return; }
        if (action === 'open-empty-score') { await openScoreFile(tabs.activeKey, true); return; }
        if (action === 'new-blank-score') { openNewScoreDialog(); return; }
        if (action === 'text-score') {
            if (job || projectBusy) return;
            if (!scoreNameWidget) {
                message(tr('악보 파일 이름을 지정하려면 ComfyUI 서버를 재시작하세요.', 'Restart ComfyUI to enable named score files.'), true);
                return;
            }
            scoreNameField.value = (node.properties.humcomposer_song_title || tr('제목 없는 악보', 'Untitled score')).slice(0, scoreNameField.maxLength);
            scoreNameField.setCustomValidity('');
            promptScoreDialog.showModal();
            scoreNameField.select();
            return;
        }
        if (action === 'open-compose-score') {
            if (!composeScore.disabled) openComposeScore(currentEditor()?.continuationReason() === 'draftNotes' ? '' : tabs.activeKey);
            return;
        }
        if (action === 'play-audio') {
            try { if (player.paused) await player.play(); else player.pause(); }
            catch (error) { message(error.message, true); }
            return;
        }
        if (action === 'toggle-mute') { player.muted = !player.muted; return; }
        if (action === 'cancel' && job) {
            await cancelRun(job);
            return;
        }
        if (action === 'use-generated') {
            resultOptions.open = false;
            if (control === generatedScoreAction) {
                const song = savedSongs.find(item => outputUrl(item.audio) === audioUrl);
                try { await openSongScore(song); } catch (error) { message(error.message, true); }
                return;
            }
            const abc = result('generated-score')?.text?.[0];
            if (!abc?.trim()) {
                message(tr('가져올 ABC 악보가 없습니다.','There is no ABC score to open.'), true);
                return;
            }
            const editor = nodes.get('editor')?.node;
            if (editor) {
                delete node.properties.humcomposer_final_tab_closed;
                if (abc?.trim() && (abc !== inputValue('editor', 'abc') || inputValue('editor', 'follow_input'))) {
                    useStudioDraft(editor, abc);
                }
                showPage('abc');
                selectTab('final');
            }
            return;
        }
        if (action && action !== 'cancel') await run(action);
    });
    // Keep playback in one place when switching between the result and local auditions.
    dialog.addEventListener('play', event => {
        if (!(event.target instanceof HTMLAudioElement) || event.target.paused) return;
        if (event.target === player) {
            if (auditionPlaying) currentEditor()?.togglePlayback();
            humming.pause();
        } else {
            player.pause();
        }
    }, { capture: true });
    seek.addEventListener('input', () => {
        if (Number.isFinite(player.duration)) player.currentTime = seek.valueAsNumber / 1000 * player.duration;
    });
    const formatTime = value => {
        const seconds = Math.floor(Number.isFinite(value) ? value : 0);
        return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    };
    function refreshPlayer() {
        const ready = Boolean(audioUrl) && !player.error;
        const seekable = ready && Number.isFinite(player.duration) && player.duration > 0;
        const reason = !audioUrl ? 'noAudio' : player.error && 'audioError';
        setDisabled(play, reason);
        setDisabled(mute, reason);
        setDisabled(seek, reason || (!seekable && 'duration'));
        time.textContent = seekable ? formatTime(player.currentTime) + ' / ' + formatTime(player.duration) : '';
        seek.value = seekable ? player.currentTime / player.duration * 1000 : 0;
        seek.style.setProperty('--played', seek.valueAsNumber / 10 + '%');
        seek.setAttribute('aria-valuetext', formatTime(player.currentTime));
        const icon = player.paused ? 'play' : 'pause';
        for (const button of shadow.querySelectorAll('[data-listen-url]')) {
            const playing = button.dataset.listenUrl === audioUrl && !player.paused;
            const label = playing ? tr('일시 정지','Pause') : tr('재생','Play');
            if (button.title !== label) songAction(button, playing ? 'pause' : 'play', label);
        }
        if (play.dataset.icon !== icon) {
            play.dataset.icon = icon;
            play.innerHTML = studioIcon(icon);
            play.setAttribute('aria-label', player.paused ? tr('재생','Play') : tr('일시 정지','Pause'));
            setControlTitle(play, play.getAttribute('aria-label'));
        }
    }
    for (const event of ['loadedmetadata', 'timeupdate', 'play', 'pause', 'ended', 'emptied', 'error']) {
        player.addEventListener(event, refreshPlayer);
    }
    function refreshMute() {
        mute.setAttribute('aria-pressed', String(player.muted));
        mute.innerHTML = studioIcon(player.muted ? 'muted' : 'volume');
        setControlTitle(mute, player.muted ? tr('음소거 해제','Unmute') : tr('음소거','Mute'));
    }
    player.addEventListener('volumechange', refreshMute);
    player.addEventListener('error', () => {
        if (audioUrl && dialog.open) caption.textContent = tr('오디오를 불러올 수 없습니다','Could not load audio');
    });
    setJob(null);
    refreshPlayer();
    refreshMute();

    const listeners = new AbortController();
    async function finishGeneratedSong(active) {
        try {
            const id = nodes.get('audio')?.executionId;
            const output = active.audioOutput ?? await readRunOutput(active, outputs => outputs[id]);
            if (job !== active || active.signal.aborted || active.cancelRequested) return;
            const files = output?.audio;
            const paths = output?.saved_file_paths;
            if (!Array.isArray(files) || !files.length || !Array.isArray(paths) || paths.length !== files.length ||
                !files.every(file => file.type === 'output' && file.filename) || !paths.every(path => typeof path === 'string' && path))
                throw missingSavePath();
            latestSongFiles = new Set(files.map(outputUrl));
            for (const url of latestSongFiles) deletedAudioUrls.delete(url);
            const relative = files.map(file => [file.subfolder, file.filename].join('/'));
            node.properties.humcomposer_song_files = [...new Set([...(node.properties.humcomposer_song_files ?? []), ...relative])];
            const heading = files.length === 1 ? tr('곡을 저장했습니다.', 'Song saved.') :
                tr(`테이크 ${files.length}개를 저장했습니다.`, `Saved ${files.length} takes.`);
            message([heading, ...paths].join('\n'));
        } catch (error) {
            if (job === active && !active.signal.aborted) message(error.message, true);
        } finally {
            if (job === active) { setJob(null); void refreshSongs(); outputs(); }
        }
    }

    api.addEventListener('executed', ({ detail }) => {
        if (!job || job.id !== detail?.prompt_id) return;
        if (job.action === 'text-score' && detail.output?.saved_score_path?.[0] && detail.output.saved_file_paths?.[0])
            job.scoreOutput = detail.output;
        if (job.action === 'generate-audio' && String(detail.node) === nodes.get('audio')?.executionId)
            job.audioOutput = detail.output;
    }, { signal: listeners.signal });
    api.addEventListener('reconnecting', () => {
        if (job) message(tr('ComfyUI 연결이 끊겼습니다. 다시 연결하는 중입니다.','ComfyUI disconnected. Reconnecting.'), true);
    }, { signal: listeners.signal });
    for (const eventName of ['execution_start', 'progress', 'execution_error', 'execution_interrupted', 'execution_success']) {
        api.addEventListener(eventName, ({ detail }) => {
            if (!job || detail?.prompt_id !== job.id) return;
            if (eventName === 'execution_start') message(tr('처리 중…','Processing…'));
            if (eventName === 'progress' && detail.max > 0) message(tr('처리 중','Processing') + ` · ${detail.value} / ${detail.max}`);
            if (eventName === 'execution_error') {
                const error = detail.exception_message || tr('실행이 실패했습니다.','Execution failed.');
                message(error, true);
                setJob(null);
            }
            if (eventName === 'execution_interrupted') { message(tr('실행을 취소했습니다.','Run cancelled.')); setJob(null); }
            if (eventName === 'execution_success') {
                if (job.action === 'text-score') { void openCreatedPromptScore(job); return; }
                if (job.stage === 'compose') { void finishScoreResult(job); return; }
                if (job.stage === 'transcribe') { void finishTranscription(job); return; }
                if (job.stage === 'song-transcription') {
                    const song = job.clip;
                    setJob(null);
                    void openSongScore(song, 'transcription').catch(error => message(error.message, true));
                    void refreshSongs();
                    return;
                }
                if (job.action === 'generate-audio') { void finishGeneratedSong(job); return; }
                message(tr('완료','Complete'));
                setJob(null);
                void refreshSongs();
                outputs();
            }
        }, { signal: listeners.signal });
    }
    installations.set(node, {
        async actOnSavedMelody(path, action, listed) {
            if (!dialog.open || path !== node.properties.humcomposer_project_path) return;
            const clip = hummingEntries().find(item => item.id === listed.id && item.file === listed.file);
            if (!clip || (listed.digest && listed.digest !== clip.digest)) {
                message(tr('멜로디가 변경되었습니다. 다시 선택하세요.', 'The melody changed. Select it again.'), true);
                return;
            }
            await runMelodyAction(action, clip);
        },
        open,
        outputs,
        destroy() {
            if (dialog.open) dialog.close();
            suspend();
            unsubscribeLanguage();
            sectionView.destroy();
            destroyPrompt();
            listeners.abort();
            queueInputs.destroy();
        },
    });
    const label = tr('스튜디오 열기','Open Studio');
    const registered = node.addWidget('button', 'studio_workspace', label, () => open(), { serialize: false });
    registered.label = label;
    registered.serialize = false;
    const unsubscribeLanguage = onLocaleChange(() => {
        english = getLocale() !== 'ko';
        host.lang = getLocale();
        updateLayoutLanguage(english);
        translateTree(shadow);
        renderPalette();
        registered.label = registered.value = tr('스튜디오 열기','Open Studio');
        refreshScoreAction();
        refreshHeader();
        if (!dialog.open) return;
        inputs();
        outputs();
        if (pageId === 'home') refreshHomeMelodies();
        if (pageId === 'settings') void refreshDevices();
        if (['home','projects','library'].includes(pageId)) void refreshProjects();
        if (['home','generate','abc','projects','library'].includes(pageId)) void refreshSongs();
    });
    const onRemoved = node.onRemoved;
    node.onRemoved = function () {
        installations.get(this)?.destroy();
        installations.delete(this);
        return onRemoved?.apply(this, arguments);
    };
}

app.registerExtension({
    name: 'YuE2.HumComposer.Studio',
    loadedGraphNode(node) {
        if (node.type === 'YuE2StudioControls' && node.properties?.[studioRole] === 'studio' && !installations.has(node)) attachStudio(node);
    },
    onNodeOutputsUpdated() {
        if (!app.isGraphReady) return;
        for (const node of app.rootGraph.nodes) installations.get(node)?.outputs();
    },
});
