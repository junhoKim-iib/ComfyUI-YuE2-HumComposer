import { studioRole } from '../workflow/content.mjs';
import { projectStudio, projectKey, projectPathTitle } from './content.mjs';
import { detachHistory } from './history.mjs';

const extension = new URL('../..', import.meta.url).pathname.split('/').filter(Boolean).pop();
const templateUrl = '/workflow_templates/' + extension + '/yue2_studio_app.json';

export function createProjectLoader({ api, tr, getSignal }) {
    async function isMissing(props, signal) {
        const path = props.humcomposer_project_path;
        // Earlier versions detached a deleted project by clearing both strings but retaining its ID.
        if (!path) return path === '' && props.humcomposer_project_name === '' && Boolean(props.humcomposer_project_id);
        const response = await api.fetchApi('/userdata/' + encodeURIComponent(path), {
            method: 'HEAD', signal, cache: 'no-store',
        });
        if (!response.ok && response.status !== 404) throw Error('HTTP ' + response.status);
        return response.status === 404;
    }

    async function blankProject() {
        const response = await api.fetchApi(templateUrl, { signal: getSignal() });
        if (!response.ok) throw Error(tr('새 프로젝트 양식을 열 수 없습니다.', 'Could not load the new project template.') + ' HTTP ' + response.status);
        const graph = await response.json();
        graph.id = crypto.randomUUID();
        graph.extra = { ...graph.extra, humcomposer_workspace: { page: 'text', tab: 'final' } };
        const props = projectStudio(graph).properties;
        props.humcomposer_project_id = graph.id;
        props.humcomposer_song_files = [];
        for (const group of [graph, ...(graph.definitions?.subgraphs || [])]) {
            for (const item of group.nodes) {
                const role = studioRole(item);
                if (!['style','lyrics','editor'].includes(role)) continue;
                item.widgets_values[0] = '';
                if (item.widgets_values_named) item.widgets_values_named[role === 'editor' ? 'abc' : 'value'] = '';
            }
        }
        return graph;
    }

    async function readProject(path, { file, fresh, prepared }, signal) {
        if (prepared) return prepared;
        if (fresh) return blankProject();
        if (file) return JSON.parse(await file.text());
        const response = await api.getUserData(path, { signal });
        if (!response.ok) throw Error(`HTTP ${response.status}`);
        return response.json();
    }

    async function load(path, options, signal) {
        const graph = await readProject(path, options, signal);
        if (signal.aborted) return;
        const studio = projectStudio(graph);
        if (!studio) throw Error(tr('HumComposer 프로젝트 파일이 아닙니다.','This file is not a HumComposer project.'));
        const name = options.fresh ? tr('새 프로젝트', 'New project') + ' ' + graph.id.slice(0, 6) :
            projectPathTitle(options.file ? options.file.name : path);
        detachHistory(graph);
        const props = studio.properties;
        props.humcomposer_project_id ||= projectKey(graph, path || props.humcomposer_project_path) || crypto.randomUUID();
        props.humcomposer_project_name = name;
        props.humcomposer_project_path = path || '';
        return { graph, name };
    }

    return { isMissing, blankProject, load };
}
