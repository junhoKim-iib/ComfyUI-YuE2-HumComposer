import { setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { formatStudioDate } from '../date.mjs';
import { studioIcon } from '../icons.mjs';
import { preferences } from '../preferences.mjs?v=20261211-studio';
import { projectContents } from './content.mjs';
import { createListLoader } from '../files/list_loader.mjs';

export const projectsDirectory = () => 'workflows/' + preferences.projects;
const projectFolders = () => [preferences.projects, ...preferences.previousProjects];

export async function listProjectFiles(api, folders, signal) {
    const groups = await Promise.all([...new Set(folders)].map(async path => {
        const dir = 'workflows/' + path;
        const response = await api.fetchApi('/v2/userdata?path=' + encodeURIComponent(dir), { signal });
        if (response.status === 404) return [];
        if (!response.ok) throw Error(`HTTP ${response.status}`);
        return (await response.json()).filter(file => file.type === 'file' &&
            file.name.endsWith('.json') && file.path === dir + '/' + file.name);
    }));
    return groups.flat().sort((a, b) => b.modified - a.modified);
}

const parallelSummaryReads = 4;

export function createProjectIndex(read, report) {
    const details = new Map();
    let files = [], indexedIds = new Set(), listSignal;
    const summaryKey = file => JSON.stringify([file.path, file.modified, file.size]);

    async function readSummary(file, signal) {
        signal.throwIfAborted();
        const key = summaryKey(file);
        const cached = details.get(key);
        if (cached && !cached.signal?.aborted) return cached.promise;
        const entry = { signal, promise: read(file.path, signal).then(graph => projectContents(graph, file.path)) };
        details.set(key, entry);
        try {
            const summary = await entry.promise;
            signal.throwIfAborted();
            entry.signal = undefined;
            return summary;
        } catch (error) {
            if (details.get(key) === entry) details.delete(key);
            throw error;
        }
    }

    async function setFiles(entries, signal, current) {
        const records = new Array(entries.length);
        const pending = entries.entries();
        async function readNext() {
            for (const [index, file] of pending) {
                if (!current()) return;
                try { records[index] = await readSummary(file, signal); }
                catch (error) { if (current()) report(file.name + ' · ' + error.message, true); }
            }
        }
        await Promise.all(Array.from({ length: Math.min(entries.length, parallelSummaryReads) }, readNext));
        if (!current()) return;
        const keys = new Set(entries.map(summaryKey));
        for (const key of details.keys()) if (!keys.has(key)) details.delete(key);
        listSignal = signal;
        files = entries;
        const summaries = records.filter(Boolean);
        indexedIds = new Set(summaries.map(record => record.id));
        return summaries;
    }

    return {
        get files() { return files; },
        get ids() { return indexedIds; },
        get signal() { return listSignal; },
        setFiles, readSummary,
        invalidate() { details.clear(); },
    };
}

export function mountProjectBrowser(shadow, node, {
    api, tr, getSignal, projectLibrary, projectIndex, openProject, refreshProjectControls, onIndexed,
}) {
    const projectPicker = shadow.querySelector('.project-picker');
    const projectFile = shadow.querySelector('[data-project-file]');
    const switchMenu = shadow.getElementById('studio-project-switch');
    const saveMenu = shadow.getElementById('studio-save-menu');
    const refreshProjects = createListLoader(getSignal, loadProjects, () => JSON.stringify(projectFolders()));

    function projectRow(file, inSwitcher) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'project-row';
        row.dataset.projectPath = file.path;
        if (inSwitcher && file.path === node.properties.humcomposer_project_path) {
            row.setAttribute('aria-current','true');
            setDisabled(row, 'currentProject');
        }
        row.innerHTML = studioIcon('projects') + '<strong></strong><time></time>' + studioIcon('chevron');
        row.querySelector('strong').textContent = file.name.slice(0, -5);
        const stamp = row.querySelector('time');
        if (Number.isFinite(file.modified)) {
            const modified = new Date(file.modified * 1000);
            stamp.dateTime = modified.toISOString();
            stamp.textContent = formatStudioDate(modified, 'short');
        }
        return row;
    }

    function renderLists(lists, entries) {
        for (const list of lists) {
            if (list.dataset.projects === 'all') continue;
            list.replaceChildren();
            for (const file of list.dataset.projects === 'recent' ? entries.slice(0, 3) : entries) {
                const row = projectRow(file, list === switchMenu);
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
    }

    async function loadProjects(signal, current) {
        const lists = shadow.querySelectorAll('[data-projects]');
        try {
            const entries = await listProjectFiles(api, projectFolders(), signal);
            if (!current()) return;
            const records = await projectIndex.setFiles(entries, signal, current);
            if (!current()) return;
            onIndexed(records, entries, signal);
            renderLists(lists, entries);
            refreshProjectControls();
        } catch (error) {
            if (current()) for (const list of lists) list.textContent =
                tr('프로젝트 목록을 불러오지 못했습니다.','Could not load saved projects.') + ' ' + error.message;
        }
    }

    async function saveProject(saveAs) {
        saveMenu.hidePopover();
        if (node.properties.humcomposer_project_path && !projectIndex.files.length) await refreshProjects({ reuse: true });
        await projectLibrary.save(saveAs);
    }

    function showProjectPicker() {
        projectPicker.querySelector('[data-project-folder]').textContent = projectsDirectory();
        projectPicker.showModal();
        void refreshProjects({ reuse: true });
    }

    function closePicker() {
        if (!projectPicker.open) return false;
        projectPicker.close();
        return true;
    }

    function dismiss() {
        if (switchMenu.matches(':popover-open')) switchMenu.hidePopover();
        closePicker();
    }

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

    projectFile.addEventListener('change', () => {
        const file = projectFile.files[0];
        projectFile.value = '';
        if (!file) return;
        void openProject(undefined, { file });
    });

    return { refreshProjects, saveProject, showProjectPicker, browse: () => projectFile.click(), closePicker, dismiss };
}
