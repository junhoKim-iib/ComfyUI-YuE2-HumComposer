import { createStudioGraph } from './studio/workflow/graph.mjs';
import { studioRole } from './studio/workflow/content.mjs';
import { createTranscriptStore } from './studio/humming/transcripts.mjs';
import { createMelodyAssets, createMelodyIndex } from './studio/humming/assets.mjs';
import { createStudioFiles } from './studio/files/management.mjs';
import { mountGeneration } from './studio/execution/generation.mjs';
import { bindStudioControls } from './studio/controls.mjs';
import { mountScoreWorkspace } from './studio/score/workspace.mjs';
import { mountStudioMedia } from './studio/media/session.mjs';
import { createRunSubmission } from './studio/execution/submission.mjs';
import { createRunResultHandler } from './studio/execution/results.mjs';
import { createStudioJobs } from './studio/execution/jobs.mjs';
import { bindQueueInputs } from './studio/execution/queue_inputs.mjs';
import { app } from '../../scripts/app.js';
import { api } from '../../scripts/api.js';
import { createStudioUpdates } from './studio/updates.mjs';
import { onLocaleChange } from './i18n.mjs?v=20261211-studio';
import { clearScorePreviewCache, requestScore } from './score_viewer.js';
import { mountSettings } from './studio/settings/panel.mjs';
import { mountStudioProjects, createProjectRecovery, currentProjectName } from './studio/projects/session.mjs';
import { createInterruptionDialog, createLeaveGuard } from './studio/interruption.mjs';
import { mountStudioHumming } from './studio/humming/session.mjs';
import { createStudioSession } from './studio/session.mjs';
import { createStudioHost } from './studio/host.mjs';
import { mountPrompt } from './studio/prompt/panel.mjs?v=section-name-tags';
import { mountExpandedEditor } from './studio/prompt/expanded_editor.mjs';

const installations = new WeakMap();

function outputUrl(file) {
    const parameters = new URLSearchParams({ filename: file.filename, type: file.type ?? 'output', subfolder: file.subfolder ?? '' });
    return api.apiURL('/view?' + parameters);
}

function attachStudio(node) {
    const host = createStudioHost();
    const { shadow, dialog, tr, message } = host;
    const session = createStudioSession(host);
    const { getSignal, isOpen } = session;
    const expandedEditor = mountExpandedEditor(shadow);
    const confirmInterruption = createInterruptionDialog(host, session);

    const graph = createStudioGraph(app);
    const { executionId } = graph;
    const jobs = createStudioJobs({
        api, tr, message, missingSavePath,
        isOpen, audioNodeId: () => executionId('audio'),
    });
    const jobActive = () => Boolean(jobs.current);
    const queueInputs = bindQueueInputs(node, () => jobs.current?.action === 'text-score' ? jobs.current.scoreName || '' : '');

    const projectName = () => currentProjectName(node, tr);
    const recovery = createProjectRecovery(api, {
        onBusyChange: () => projects.refreshProjectControls(),
        onSaved() {
            if (dialog.open && ['home','projects'].includes(session.page)) void projects.projectBrowser.refreshProjects();
        },
    });

    const index = createMelodyIndex(node, { graph, tr });
    const transcripts = createTranscriptStore(node, { entries: index.entries, requestScore, signal: getSignal });
    const melodies = createMelodyAssets(node, { graph, tr, index, transcripts, onChange: inputs });
    const studioFiles = createStudioFiles(node, {
        app, api, host, transcripts, projectName, recovery, getSignal,
        setProjectBusy: busy => projects.setProjectBusy(busy), busy: () => projects.fileBusy(),
        onDeletedFiles: (result, keys) => media.applyDeletion(result, keys),
    });

    const composeDialog = shadow.querySelector('[aria-labelledby="compose-score-title"]');
    const controls = bindStudioControls(shadow, node, {
        tr, message, dialog, composeDialog, graph,
        inputs, updateSummary: () => generation.updateSummary(), isBusy: jobActive,
    });
    const score = mountScoreWorkspace(node, {
        api, host, session, graph, studioFiles, queueInputs, melodies, transcripts, outputUrl,
        inputs, showPage, jobActive, runBusyReason, run, missingSavePath,
        composeDialog, controls, mountMelodyMenu: row => humming.mountMelodyMenu(row),
        onScoreChange: () => generation.refresh(),
        onTabRemoved: key => generation.removeTab(key),
        onTabsRestored: () => generation.restore(),
        onInsertionChange: () => updates.insertionChanged(),
    });
    const { tabs, scores } = score;
    const generation = mountGeneration(shadow, node, {
        tabs, tr, composeDialog, queueInputs, graph, runBusyReason,
    });
    const prompt = mountPrompt(shadow.querySelector('[data-prompt]'), tr, controls.prompt);
    const settings = mountSettings(shadow, node, {
        tr, message, controls, inputs, clearScorePreviewCache,
        getSignal, isBusy: jobActive, isHumming: () => session.page === 'hum',
        resetRecovery: () => projects.projectSave.resetRecovery(),
        defaultLocale: () => app.ui.settings.getSettingValue('Comfy.Locale'),
    });

    const humming = mountStudioHumming(node, {
        app, api, host, session, graph, settings, queueInputs, melodies, transcripts, studioFiles, scores,
        projectName, outputUrl, confirmInterruption, runBusyReason, run, showPage, openProject,
        refreshVisibleMelodies: () => media.refreshVisibleMelodies(),
        onSavingChange: () => projects.refreshProjectControls(),
    });

    const media = mountStudioMedia(node, {
        api, host, session, graph, score, melodies, humming, studioFiles, recovery,
        outputUrl, projectName, jobActive, showPage, run, openProject,
        projectFiles: () => projects.projectIndex.files,
        projectActionReason: action => projects.projectActionReason(action),
        renderProjects: () => projects.projectLibrary.render(),
        refreshProjectHeader: () => projects.projectSave.refreshHeader(),
    });
    const { mediaLibrary, catalog } = media;

    const allowLeaving = createLeaveGuard({ tr, session, jobs, humming, message, confirmInterruption });
    const projects = mountStudioProjects(node, {
        app, api, host, session, jobs, tabs, humming, recovery, projectName, studioFiles, media,
        allowLeaving, getInstallation: replacement => installations.get(replacement),
        onBusyChange: () => updates.projectTaskChanged(),
    });

    const updates = createStudioUpdates(shadow, {
        session, jobs, projects, score, controls, generation, media, prompt, expandedEditor, humming, settings,
    });
    const navigation = session.bind({
        app, node, graph, settings, expandedEditor, score, humming, melodies, media, projects, allowLeaving, updates,
    });

    const completeRun = createRunResultHandler(node, {
        jobs, executionId, catalog, tabs, scores, transcripts, requestScore, tr, message,
        isOpen, showPage: navigation.showPage, inputs: updates.inputs, missingSavePath,
    });
    jobs.connect({
        onChange: updates.jobChanged, onCancelling: updates.cancelling,
        complete: active => active.signal === getSignal() && completeRun(active),
        afterCompletion(active) {
            if (active.stage === 'song-transcription') {
                void scores.openSongScore(active.clip, 'transcription').catch(error => message(error.message, true));
            }
            if (active.stage === 'song-transcription' || active.stage === 'audio') void mediaLibrary.refreshSongs();
        },
    });
    const submitRun = createRunSubmission({
        app, api, graph, jobs, tabs, generation, queueInputs, requestScore,
        ensureSongOrigin: projects.ensureSongOrigin, getSignal, runBusyReason, tr, message,
    });

    function missingSavePath() {
        return Error(tr('저장된 파일의 경로를 확인할 수 없습니다.', 'Could not verify the saved file path.'));
    }

    function runBusyReason() {
        return jobs.current ? 'job' : projects.busy ? 'projectTask' : score.inserting && 'inserting';
    }

    // These callbacks are invoked by user actions once the workspace is mounted.
    function inputs(options) { updates.inputs(options); }
    function showPage(id) { return navigation.showPage(id); }
    function openProject(path, options) { return projects.openProject(path, options); }
    function run(action, clip, composition) { return submitRun(action, clip, composition); }

    bindStudioActions(host, { navigation, projects, score, mediaLibrary, expandedEditor, run: submitRun, jobs });
    updates.jobChanged();
    registerStudioNode(node, host, {
        navigation, updates, score, prompt, jobs, queueInputs,
        outputs: media.outputs, actOnSavedMelody: humming.actOnSavedMelody,
    });
}

function bindStudioActions(host, { navigation, projects, score, mediaLibrary, expandedEditor, run, jobs }) {
    const { dialog, message, resultOptions } = host;
    const { continueProject, showPage } = navigation;
    const { projectLibrary, projectBrowser, openProject, requestStudioClose } = projects;
    const { saveProject, showProjectPicker } = projectBrowser;
    const { tabs, scores, scoreDialogs } = score;
    const { openScoreFile } = scores;
    const { openMediaLibrary } = mediaLibrary;

    dialog.addEventListener('openscorefile', () => { void openScoreFile(); });
    host.bindKeys({
        closeProjectPicker: projectBrowser.closePicker, projectLibraryBusy: projectLibrary.busy,
        closeExpandedEditor: expandedEditor.close, requestStudioClose,
    });

    const actions = {
        'top-save': () => saveProject(false),
        'top-save-as': () => saveProject(true),
        'new-project': () => openProject(undefined, { fresh: true }),
        'continue-project': continueProject,
        'open-project': showProjectPicker,
        'close-project-picker': projectBrowser.closePicker,
        'browse-project': projectBrowser.browse,
        'all-melodies': () => openMediaLibrary('melodies', 'current'),
        'all-projects': () => showPage('projects'),
        'all-songs': () => openMediaLibrary('songs', 'all'),
        'open-empty-score': () => openScoreFile(tabs.activeKey, true),
        'new-blank-score': scoreDialogs.openNewScoreDialog,
        'text-score': scoreDialogs.openPromptScore,
        'generate-audio': () => run('generate-audio'),
        diagnostics: () => run('diagnostics'),
        cancel: () => jobs.cancel(jobs.current),
        close: requestStudioClose,
    };

    dialog.addEventListener('click', async event => {
        if (resultOptions.open && !resultOptions.contains(event.target)) resultOptions.open = false;
        const control = event.target.closest('button');
        if (!control || control.disabled) return;
        const { route, projectPath, action } = control.dataset;
        try {
            if (route === 'library') actions['all-songs']();
            else if (route) await showPage(route);
            else if (projectPath) {
                if (!projectLibrary.busy()) await openProject(projectPath);
            } else if (action && Object.hasOwn(actions, action)) await actions[action]();
        } catch (error) {
            message(error.message, true);
        }
    });
}

function registerStudioNode(node, host, {
    navigation, updates, score, prompt, jobs, queueInputs, outputs, actOnSavedMelody,
}) {
    const { dialog, tr } = host;
    const { open, suspend } = navigation;
    installations.set(node, {
        open, outputs, actOnSavedMelody,
        destroy() {
            if (dialog.open) dialog.close();
            suspend();
            unsubscribeLanguage();
            score.destroy();
            prompt.destroy();
            jobs.destroy();
            queueInputs.destroy();
        },
    });
    const studioLabel = () => tr('스튜디오 열기','Open Studio');
    const label = studioLabel();
    const registered = node.addWidget('button', 'studio_workspace', label, () => open(), { serialize: false });
    registered.label = label;
    registered.serialize = false;
    const unsubscribeLanguage = onLocaleChange(() => {
        host.translate();
        registered.label = registered.value = studioLabel();
        updates.localeChanged();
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
        if (node.type === 'YuE2StudioControls' && studioRole(node) === 'studio' && !installations.has(node)) attachStudio(node);
    },
    onNodeOutputsUpdated() {
        if (!app.isGraphReady) return;
        for (const node of app.rootGraph.nodes) installations.get(node)?.outputs();
    },
});
