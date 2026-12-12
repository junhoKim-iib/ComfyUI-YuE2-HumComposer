import { projectStudio, projectKey, projectPathTitle } from './content.mjs';
import { withProjectFileLock } from '../files/actions.mjs';
import { detachHistory, projectRevision, projectVersions, markSaved, appendVersion, unpackSnapshot } from './history.mjs';

const namePattern = /[/\\:*?"<>|\x00-\x1f]|[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu;

export function createProjectOperations({
    api, tr, current, bind, serialize, directory, template, open, resetCurrent, refresh, deleteRelated,
}) {
    function check(response) {
        if (!response.ok) throw Error(response.status === 409 ? tr('같은 이름의 프로젝트가 있습니다.','A project with that name already exists.') : `HTTP ${response.status}`);
        return response;
    }
    function validate(graph) {
        if (!Array.isArray(graph?.nodes) || !projectStudio(graph)) throw Error(tr('HumComposer 프로젝트 파일을 선택하세요.','Choose a HumComposer project file.'));
        return graph;
    }
    const read = async (path, signal) => validate(await check(await api.getUserData(path, { signal, cache:'no-store' })).json());
    async function write(path, graph, overwrite = false) {
        check(await api.storeUserData(path, graph, { stringify:true, overwrite, throwOnError:false }));
    }
    function identify(graph, path) {
        validate(graph);
        const props = projectStudio(graph).properties;
        props.humcomposer_project_id ||= projectKey(graph, path);
        props.humcomposer_project_path = path;
        props.humcomposer_project_name = projectPathTitle(path);
    }

    async function saveVersion(file, next, previous) {
        await appendVersion(file, next, previous);
        identify(next, file.path);
        await write(file.path, next, true);
    }

    async function renameProject(file, path, active) {
        if (path === file.path) return;
        const graph = await read(file.path);
        if (!projectStudio(graph).properties.humcomposer_project_id) {
            identify(graph, file.path);
            await write(file.path, graph, true);
        }
        check(await api.fetchApi(`/userdata/${encodeURIComponent(file.path)}/move/${encodeURIComponent(path)}?overwrite=false`, {method:'POST'}));
        if (file.path === active.path) bind(path, active.revision, undefined, projectKey(graph, file.path));
    }

    async function deleteProject(file, selection, active) {
        const replacement = file.path === active.path ? await template() : null;
        if (selection.includeFiles) {
            await deleteRelated(file.path, selection.token, selection.files);
        } else check(await api.fetchApi('/userdata/' + encodeURIComponent(file.path), {method:'DELETE'}));
        if (replacement) await resetCurrent(replacement);
    }

    async function restoreVersion(file, revisionId, active) {
        const previous = await read(file.path);
        const revision = projectVersions(previous).find(item => item.id === revisionId);
        if (!revision) throw Error(tr('버전을 다시 선택하세요.','Select the version again.'));
        const next = validate(await unpackSnapshot(revision));
        projectStudio(next).properties.humcomposer_project_id = projectKey(previous, file.path);
        await saveVersion(file, next, previous);
        if (file.path === active.path) await open(file.path, next);
    }

    async function saveCurrent(file, path, active) {
        const previous = await read(path);
        if (projectRevision(previous) !== active.revision) throw Error(tr('다른 창에서 저장한 프로젝트입니다. 새 이름으로 저장하거나 다시 열어 주세요.','This project changed in another window. Save with a new name or reopen it.'));
        const next = serialize();
        next.id = previous.id;
        await saveVersion(file ?? {path}, next, previous);
        bind(path, projectRevision(next), next);
    }

    async function writeNewProject(action, path, active, { file, imported, indexedIds }) {
        let graph;
        if (action === 'new') graph = await template();
        else if (action === 'import') graph = validate(JSON.parse(await imported.text()));
        else if (action === 'duplicate') graph = detachHistory(await read(file.path));
        else graph = serialize();
        const importedId = action === 'import' ? projectKey(graph, projectStudio(graph).properties.humcomposer_project_path) : '';
        if (action !== 'save') graph.id = crypto.randomUUID();
        const props = projectStudio(graph).properties;
        if (action === 'import') {
            props.humcomposer_project_id = importedId || graph.id;
            if (indexedIds.has(importedId)) {
                props.humcomposer_project_id = graph.id;
                props.humcomposer_song_files = [];
            }
        }
        if (action === 'new' || action === 'duplicate' || (action === 'saveAs' && active.path)) {
            props.humcomposer_project_id = action === 'saveAs' ? crypto.randomUUID() : graph.id;
            props.humcomposer_song_files = [];
        }
        identify(graph, path);
        markSaved(graph);
        await write(path, graph);
        if (action === 'save' || action === 'saveAs') bind(path, projectRevision(graph), graph);
        else await open(path, graph);
    }

    function perform(action, options) {
        const active = current();
        const { file, name, selection, revisionId } = options;
        if (action === 'delete') return deleteProject(file, selection, active);
        if (action === 'history') return restoreVersion(file, revisionId, active);

        const source = action === 'import' ? '' : file?.path;
        const dir = source ? source.slice(0, source.lastIndexOf('/')) : directory();
        const path = `${dir}/${name}.json`;
        if (action === 'rename') return renameProject(file, path, active);
        if (action === 'save' && active.path === path) return saveCurrent(file, path, active);
        return writeNewProject(action, path, active, options);
    }

    async function ensureSongOrigin(signal) {
        const active = current();
        if (active.path && active.id) return;
        const graph = serialize();
        const props = projectStudio(graph).properties;
        if (active.path) {
            props.humcomposer_project_id ||= projectKey(await read(active.path, signal), active.path);
            signal.throwIfAborted();
            bind(active.path, active.revision, undefined, props.humcomposer_project_id);
            return;
        }
        const title = (active.name || '').replace(/[/\\:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 70).replace(/[. ]+$/, '');
        const stem = !title || namePattern.test(title) ? tr('새 프로젝트','New project') : title;
        props.humcomposer_project_id ||= crypto.randomUUID();
        markSaved(graph);
        for (let number = 1; ; number++) {
            signal.throwIfAborted();
            const path = directory() + '/' + stem + (number === 1 ? '' : ' (' + number + ')') + '.json';
            identify(graph, path);
            const response = await api.storeUserData(path, graph, { stringify:true, overwrite:false, throwOnError:false, signal });
            signal.throwIfAborted();
            if (response.status === 409) continue;
            check(response);
            bind(path, projectRevision(graph), graph);
            await refresh();
            return;
        }
    }

    return {
        read,
        async readVersion(version) { return validate(await unpackSnapshot(version)); },
        async exportGraph(path) {
            const graph = await read(path);
            identify(graph, path);
            return graph;
        },
        async commit(action, options) {
            const { name } = options;
            if (name !== undefined && (!name || namePattern.test(name))) throw Error(tr('유효한 프로젝트 이름을 입력하세요.','Enter a valid project name.'));
            return withProjectFileLock(() => perform(action, options));
        },
        ensureSongOrigin(signal) {
            const save = () => ensureSongOrigin(signal);
            return withProjectFileLock(save, signal);
        },
    };
}
