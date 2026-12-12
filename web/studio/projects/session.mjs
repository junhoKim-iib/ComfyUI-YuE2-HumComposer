import { createProjectIndex, mountProjectBrowser, projectsDirectory } from './browser.mjs';
import { mountProjectSave } from './save.mjs';
import { createRecoverySave } from './recovery.mjs';
import { createProjectOperations } from './operations.mjs';
import { projectRevision } from './history.mjs';
import { createProjectLoader } from './loader.mjs';
import { projectStudio, projectPathTitle } from './content.mjs';
import { mountProjectLibrary } from './library.mjs?v=shared-menus';
import { studioIcon } from '../icons.mjs';
import { currentStudioNode } from '../workflow/graph.mjs';
import { setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { preferences } from '../preferences.mjs?v=20261211-studio';

export function currentProjectName(node, tr) {
    return node.properties.humcomposer_project_name ||
        projectPathTitle(node.properties.humcomposer_project_path ?? '') ||
        tr('제목 없는 프로젝트', 'Untitled project');
}

export function createProjectRecovery(api, { onBusyChange, onSaved }) {
    return createRecoverySave({
        directory: projectsDirectory,
        enabled: () => preferences.autosave,
        store: (path, snapshot, options) => api.storeUserData(path, snapshot, options),
        onBusyChange, onSaved,
    });
}

export function mountStudioProjects(node, {
    app, api, host, session, jobs, tabs, humming, recovery, projectName, studioFiles, media,
    allowLeaving, getInstallation, onBusyChange,
}) {
    const { tr, dialog, shadow, message } = host;
    const { getSignal } = session;
    const { playback, mediaLibrary } = media;
    const { openFolder, deleteStudioAssets } = studioFiles;
    let projectBusy = false, retiredProject = false;
    const projectLoader = createProjectLoader({ api, tr, getSignal });
    const projectSave = mountProjectSave(dialog, node, {
        api, tr, message, projectName, recovery, autosave: () => preferences.autosave,
        serialize: () => app.rootGraph.serialize(),
        workspace: () => ({ page: session.lastWorkPage || 'home', tab: tabs.activeKey }),
        canSave: () => !retiredProject && getSignal() && !projectBusy && !humming.saving() &&
            !projectLibrary.busy() && app.rootGraph.nodes.includes(node),
    });

    function setProjectBusy(busy) {
        projectBusy = busy;
        onBusyChange();
    }

    function projectActionReason(action) {
        if (humming.saving()) return 'editingAudio';
        if (projectBusy || projectLibrary.busy() || recovery.busy) return 'projectTask';
        return jobs.current && action !== 'open' && 'job';
    }

    function refreshProjectControls() {
        projectLibrary.refreshAvailability();
        const saveReason = projectActionReason('save');
        for (const button of shadow.querySelectorAll('[data-action="top-save"], [data-action="top-save-as"], [data-song-delete]')) {
            setDisabled(button, saveReason);
        }
        for (const button of shadow.querySelectorAll('[data-project-path]')) {
            setDisabled(button, button.getAttribute('aria-current') === 'true' ? 'currentProject' :
                (projectBusy || projectLibrary.busy()) && 'projectTask');
        }
    }

    async function openEmptyWorkspace(page, prepared) {
        const signal = getSignal();
        if (!signal) return;
        const graph = prepared ?? await projectLoader.blankProject();
        if (signal !== getSignal() || currentStudioNode(app.rootGraph) !== node) return;
        projectStudio(graph).properties.humcomposer_empty_workspace = true;
        await openProject('', { fresh: true, prepared: graph, initialPage: page });
    }

    async function openProject(path, { file, fresh = false, prepared, melodyToOpen, initialPage } = {}) {
        if (projectBusy || !getSignal()) return;
        const signal = getSignal();
        setProjectBusy(true);
        try {
            const action = fresh ? tr('새 프로젝트', 'New project') : tr('프로젝트 열기', 'Open project');
            if (!await allowLeaving(action) || signal.aborted) return;
            projectBrowser.dismiss();
            const project = await projectLoader.load(path, { file, fresh, prepared }, signal);
            if (signal.aborted) return;
            const { graph, name } = project;
            if (await app.loadGraphData(graph, true, true, name) === false) throw Error(tr('프로젝트를 열 수 없습니다.', 'Could not open project.'));
            if (dialog.open) dialog.close();
            const replacement = currentStudioNode(app.rootGraph);
            if (replacement) replacement.properties.humcomposer_generation_configured = true;
            const installed = getInstallation(replacement);
            await installed?.open(initialPage ?? (fresh ? 'text' : 'restore'), Boolean(path), melodyToOpen);
            return installed;
        } catch (error) {
            if (!signal.aborted && initialPage) throw error;
            if (!signal.aborted) message(error.message, true);
        } finally { setProjectBusy(false); }
    }

    const current = () => ({
        path: node.properties.humcomposer_project_path, id: node.properties.humcomposer_project_id,
        name: projectName(), revision: projectRevision(app.rootGraph),
    });
    const open = (path, graph) => openProject(path, { prepared: graph });
    const refresh = () => refreshProjects();
    const operations = createProjectOperations({
        api, tr, current, open, refresh, directory: projectsDirectory, template: projectLoader.blankProject,
        serialize: () => JSON.parse(projectSave.snapshot()),
        deleteRelated: async (path, previewToken, selectedFiles) => {
            const result = await deleteStudioAssets({kind: 'project', previewToken, selectedFiles}, path);
            await media.applyDeletion(result);
            const {deleted, kept} = result;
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
            node.properties.humcomposer_project_name = projectPathTitle(path);
            app.rootGraph.extra ??= {};
            app.rootGraph.extra.humcomposer_project_revision = revision;
            projectSave.bind(path, writtenGraph);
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
    });
    const projectIndex = createProjectIndex(operations.read, message);
    const projectLibrary = mountProjectLibrary(shadow.getElementById('projects'), {
        tr, icon: studioIcon, current, open, refresh, operations, projectIndex,
        openFolder: path => openFolder({kind:'project', path:path.replace(/^workflows\//, '')}),
        songsFor: media.songsFor,
        renderSongRow: song => mediaLibrary.renderSongRow(song, false),
        syncPlayer: playback.refreshPlayer,
        previewRelated: path => deleteStudioAssets({kind: 'project'}, path, true),
        report: message,
        saveState: projectSave.saveState,
        busy: action => !getSignal() ? 'projectTask' : projectActionReason(action),
        onWorkingChange: refreshProjectControls,
    });

    const projectBrowser = mountProjectBrowser(shadow, node, {
        api, tr, getSignal, projectLibrary, projectIndex, openProject, refreshProjectControls,
        onIndexed(records, entries, signal) {
            media.onIndexed(records);
            void projectSave.recoverNamedBaseline(entries, signal);
        },
    });
    const { refreshProjects } = projectBrowser;

    async function requestStudioClose() {
        if (!projectBusy && await allowLeaving(tr('Studio 닫기', 'Close Studio')) && dialog.open) dialog.close();
    }

    return {
        get busy() { return projectBusy; },
        get retired() { return retiredProject; },
        fileBusy: () => jobs.current || projectBusy || recovery.busy || projectLibrary.busy(),
        setProjectBusy, refreshProjectControls, projectActionReason, openProject, requestStudioClose,
        projectIndex, projectLibrary, projectBrowser, projectSave, ensureSongOrigin: operations.ensureSongOrigin,
        isMissing: signal => projectLoader.isMissing(node.properties, signal),
        openEmptyWorkspace,
        stop(flush) {
            projectLibrary.close();
            projectSave.stop(flush);
            projectBrowser.closePicker();
        },
    };
}
