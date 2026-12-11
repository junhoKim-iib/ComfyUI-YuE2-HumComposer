import { followedScoreSource, melodyRoles, melodyProcessors, melodyAssets, listMelodies, storedTranscript } from './workflow_content.mjs';
import { downloadBlob, withProjectFileLock } from './file_actions.mjs';
import { setDisabled } from '../i18n.mjs?v=20261211-studio';

const role = item => item?.properties?.humcomposer_studio_role;
export const projectPathTitle = (path = '') => path.split('/').pop().replace(/\.json$/i, '');
const versionKey = 'humcomposer_project_versions';
const revisionKey = 'humcomposer_project_revision';
const namePattern = /[/\\:*?"<>|\x00-\x1f]|[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu;

export function projectStudio(graph) {
    return graph?.nodes?.find?.(item => role(item) === 'studio' && item.type === 'YuE2StudioControls');
}

function recoveryFile(path) {
    return /(?:^|\/)Autosave \d{4}(?:-\d{2}){4}(?: [\da-f]{8}|-\d{2}(?: \(\d+\))?)\.json$/i.test(path);
}

export function projectKey(graph, path) {
    const props = projectStudio(graph)?.properties;
    if (props?.humcomposer_project_id) return props.humcomposer_project_id;
    const original = recoveryFile(path) && props?.humcomposer_project_path || path;
    return original ? JSON.stringify([graph.id || '', original]) : '';
}

export function indexProjectSongs(songs, records, complete = true) {
    const owners = new Map(), legacy = new Map(), byProject = new Map(), bySong = new Map();
    for (const record of records) {
        if (!owners.has(record.id)) owners.set(record.id, []);
        owners.get(record.id).push(record);
        for (const path of record.songFiles) {
            if (!legacy.has(path)) legacy.set(path, new Set());
            legacy.get(path).add(record.id);
        }
    }
    for (const song of songs) {
        const matches = legacy.get([song.audio.subfolder, song.audio.filename].join('/'));
        const id = song.project?.id || (complete && matches?.size === 1 ? matches.values().next().value : '');
        if (!id) continue;
        if (!byProject.has(id)) byProject.set(id, []);
        byProject.get(id).push(song);
        const candidates = owners.get(id) || [];
        const named = candidates.filter(record => !recoveryFile(record.path));
        const original = named.filter(record => projectPathTitle(record.path) === song.project?.name);
        const owner = named.length === 1 ? named[0] : original.length === 1 ? original[0] : !named.length ? candidates[0] : null;
        if (owner) bySong.set(song.id, owner);
    }
    return { byProject, bySong };
}

export function projectContents(graph, path = '') {
    const byRole = new Map();
    for (const group of [graph, ...(graph.definitions?.subgraphs ?? [])]) {
        for (const item of group.nodes ?? []) {
            const key = role(item);
            if (!key) continue;
            byRole.set(key, item);
            if (melodyRoles.includes(key)) {
                for (const [suffix, processor] of melodyProcessors(group.nodes)) byRole.set(key + '-' + suffix, processor);
            }
        }
    }
    const value = (item, key, index) => item?.widgets_values?.[index] ?? item?.widgets_values_named?.[key];
    const studio = projectStudio(graph);
    const props = studio?.properties ?? {};
    const values = studio?.widgets_values;
    const legacyOffset = ['full','melody','off'].includes(values?.[2]) ? 1 : 0;
    const assetList = studio?.widgets_values_named?.section_assets ?? values?.[16 - legacyOffset];
    const melodies = listMelodies(melodyAssets(assetList), (role, name, index) => value(byRole.get(role), name, index),
        role => byRole.get(role)?.properties?.humcomposer_melody_title);
    const editor = byRole.get('editor');
    const score = followedScoreSource(value(studio, 'source_abc', 1), value(editor, 'follow_input', 1)) || value(editor, 'abc', 0)?.trim();
    return {
        vocal: Boolean(value(byRole.get('lyrics'), 'value', 0)?.replace(/\[[^\]]*\]/g, '').trim()),
        hum: melodies.length,
        melodies: melodies.map(entry => {
            const saved = storedTranscript(props.humcomposer_transcripts, entry);
            return { id: entry.id, file: entry.file, label: entry.label, created: entry.created, digest: entry.digest,
                mode: entry.mode, voice: entry.voice, retry: entry.retry,
                hasScore: Boolean(saved?.abc?.trim()) };
        }),
        recovery: recoveryFile(path),
        abc: Number(Boolean(score)) + Object.values(props.humcomposer_open_scores ?? {}).filter(tab => tab?.abc?.trim()).length
            + Object.values(props.humcomposer_transcripts ?? {}).filter(item => (typeof item === 'string' ? item : item?.abc)?.trim()).length,
        id: projectKey(graph, path), path, cover: props.humcomposer_album_cover,
        songFiles: Array.isArray(props.humcomposer_song_files) ? props.humcomposer_song_files : [],
    };
}

export function detachHistory(graph) {
    if (graph.extra) delete graph.extra[versionKey];
    return graph;
}

async function packSnapshot(graph) {
    const blob = await new Response(new Blob([JSON.stringify(graph)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

async function unpackSnapshot(version) {
    const bytes = Uint8Array.from(atob(version.snapshot), ch => ch.charCodeAt(0));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}

export function projectsLayout(tr, icon) {
    return `<div class="projects-toolbar">
        <button type="button" class="primary" data-library-action="new">${icon('plus')}${tr('새 프로젝트','New project')}</button>
        <button type="button" class="secondary" data-library-action="import">${tr('가져오기','Import')}</button>
        <button type="button" class="secondary" data-library-action="save">${tr('프로젝트 저장','Save project')}</button>
        <input type="file" accept=".json,application/json" data-library-import hidden>
        <div class="project-filters">
            <select data-library-sort aria-label="${tr('정렬','Sort')}">
                <option value="modified">${tr('최근 수정순','Last modified')}</option>
                <option value="name">${tr('이름순','Name (A–Z)')}</option>
            </select>
            <input type="search" data-library-search placeholder="${tr('프로젝트 검색','Search projects')}" aria-label="${tr('프로젝트 검색','Search projects')}">
        </div></div>
        <p class="projects-count" data-library-count aria-live="polite"></p>
        <div class="projects-table-wrap"><table class="projects-table">
        <thead><tr><th>${tr('프로젝트 이름','Project name')}</th><th>${tr('콘텐츠','Contents')}</th>
        <th>${tr('수정일','Modified')}</th><th aria-label="${tr('작업','Actions')}"></th></tr></thead>
        <tbody data-projects="all"></tbody></table></div>
        <div class="projects-menu" popover="auto"></div>
        <dialog class="compose-score-dialog projects-dialog" aria-labelledby="project-dialog-heading">
        <form><div class="compose-heading"><h2 id="project-dialog-heading"></h2></div>
        <div data-project-fields></div><p role="alert" hidden></p>
        <div class="actions"><button type="button" class="secondary" data-library-action="cancel">${tr('취소','Cancel')}</button>
        <button class="primary" type="submit"></button></div></form></dialog>`;
}
export function mountProjectLibrary(root, { api, tr, icon, current, bind, serialize, directory, template, open, resetCurrent, refresh, report, busy, onWorkingChange, saveState, songsFor, renderSongRow, syncPlayer, previewRelated, deleteRelated, openFolder }) {
    const find = selector => root.querySelector(selector);
    const body = find('[data-projects="all"]'), search = find('[data-library-search]'), sort = find('[data-library-sort]');
    const dialog = find('.projects-dialog'), menu = find('.projects-menu'), form = dialog.querySelector('form');
    const fields = find('[data-project-fields]'), errorText = dialog.querySelector('[role="alert"]');
    const submit = form.querySelector('[type="submit"]'), importer = find('[data-library-import]');
    root.closest('.studio-dialog').append(dialog, menu);
    const cancel = dialog.querySelector('[data-library-action="cancel"]');
    cancel.onclick = () => { if (!working) dialog.close(); };
    const details = new Map();
    let reviewedPlan, checkedFiles, previewSequence = 0;
    let expandedPath = '';
    let indexedIds = new Set();
    const loadRow = new WeakMap();
    const visibleRows = new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            visibleRows.unobserve(entry.target);
            loadRow.get(entry.target)?.();
        }
    }, {root:root.closest('.workspace'), rootMargin:'200px'});
    let files = [], operation, selected, working = false, priorFile, menuAnchor;
    let reviewReason;
    function busyReason(action) {
        const reason = busy(action);
        return reason === true ? 'projectTask' : reason;
    }
    function refreshAvailability() {
        for (const button of [...root.querySelectorAll('[data-library-action]'), ...menu.querySelectorAll('[data-library-action]')]) {
            setDisabled(button, working ? 'projectTask' : busyReason(button.dataset.libraryAction));
        }
        setDisabled(cancel, working && 'projectTask');
        setDisabled(submit, working ? 'projectTask' : reviewReason || busyReason());
    }
    function setReviewReason(reason) {
        reviewReason = reason;
        setDisabled(submit, working ? 'projectTask' : reason || busyReason());
    }
    const make = (tag, text, className) => {
        const el = document.createElement(tag);
        if (text != null) el.textContent = text;
        if (className) el.className = className;
        return el;
    };
    const label = action => ({
        new: tr('새 프로젝트','New project'), save: tr('프로젝트 저장','Save project'), import: tr('가져오기','Import'),
        saveAs: tr('다른 이름으로 저장','Save as'), open: tr('열기','Open'), rename: tr('이름 변경','Rename'), duplicate: tr('복제','Duplicate'),
        folder: tr('폴더에서 열기','Open in folder'), export: tr('내보내기','Export'), delete: tr('삭제','Delete'), history: tr('버전 기록','Version history'),
    })[action];
    const date = (ms, time = false) => new Date(ms).toLocaleString(root.getRootNode().host.lang,
        time ? {dateStyle:'medium', timeStyle:'medium'} : {dateStyle:'medium'});
    function check(response) {
        if (!response.ok) throw Error(response.status === 409 ? tr('같은 이름의 프로젝트가 있습니다.','A project with that name already exists.') : `HTTP ${response.status}`);
        return response;
    }
    function validate(graph) {
        if (!Array.isArray(graph?.nodes) || !projectStudio(graph)) throw Error(tr('HumComposer 프로젝트 파일을 선택하세요.','Choose a HumComposer project file.'));
        return graph;
    }
    const read = async path => validate(await check(await api.getUserData(path, {cache:'no-store'})).json());
    async function write(path, graph, overwrite = false) {
        check(await api.storeUserData(path, graph, { stringify:true, overwrite, throwOnError:false }));
    }
    function identify(graph, path) {
        validate(graph);
        const props = projectStudio(graph).properties;
        props.humcomposer_project_id ||= projectKey(graph, path);
        props.humcomposer_project_path = path;
        props.humcomposer_project_name = path.split('/').pop().slice(0,-5);
    }
    function version(graph) { return graph.extra?.[revisionKey] ?? ''; }
    function contents(cell, summary, subtitle) {
        subtitle.textContent = summary.vocal ? tr('보컬','Vocal') : tr('연주곡','Instrumental');
        cell.replaceChildren();
        for (const [key, name] of [['hum',tr('허밍','Melodies')], ['abc',tr('악보','Scores')]]) {
            const stat = make('span');
            stat.innerHTML = icon(key);
            stat.append(String(summary[key] ?? '—'));
            stat.title = `${name} · ${summary[key] ?? tr('이 저장본에는 연결 정보가 없습니다.', 'No links recorded in this save.')}`;
            stat.setAttribute('aria-label', stat.title);
            cell.append(stat);
        }
        const songs = songsFor(summary.id);
        const toggle = make('button');
        toggle.type = 'button';
        const expanded = expandedPath === summary.path;
        toggle.innerHTML = icon('wave') + (songs ? String(songs.length) : '…') + icon('down');
        toggle.title = tr('프로젝트 곡 보기','View project songs');
        toggle.setAttribute('aria-label', toggle.title + ' · ' + (songs?.length ?? ''));
        setDisabled(toggle, !songs && 'songList');
        toggle.setAttribute('aria-expanded', String(expanded));
        cell.append(toggle);
        const row = cell.parentElement;
        function showSongs() {
            const detail = make('tr', null, 'project-song-detail');
            const container = detail.insertCell();
            container.colSpan = 4;
            const list = make('div', null, 'media-list');
            if (!songs?.length) list.textContent = tr('이 프로젝트에서 생성된 곡이 없습니다.','No songs from this project.');
            else for (const song of songs) list.append(renderSongRow(song));
            container.append(list);
            row.after(detail);
            syncPlayer();
        }
        if (expanded && songs) showSongs();
        toggle.onclick = () => {
            body.querySelector('.project-song-detail')?.remove();
            const previous = body.querySelector('[aria-expanded=true].project-songs-toggle');
            previous?.setAttribute('aria-expanded','false');
            expandedPath = expandedPath === summary.path ? '' : summary.path;
            toggle.setAttribute('aria-expanded', String(Boolean(expandedPath)));
            if (expandedPath) showSongs();
        };
        toggle.className = 'project-songs-toggle';
    }
    function readSummary(file) {
        const key = JSON.stringify([file.path, file.modified, file.size]);
        if (!details.has(key)) details.set(key, read(file.path).then(graph => projectContents(graph, file.path))
            .catch(error => { details.delete(key); throw error; }));
        return details.get(key);
    }
    function render() {
        menu.hidePopover();
        visibleRows.disconnect();
        body.replaceChildren();
        const query = search.value.trim().toLocaleLowerCase();
        const list = files.filter(file => projectPathTitle(file.name).toLocaleLowerCase().includes(query)).sort((a,b) =>
            (sort.value === 'modified' ? b.modified - a.modified : 0) || a.name.localeCompare(b.name, undefined, {numeric:true}));
        find('[data-library-count]').textContent = tr(`프로젝트 ${list.length}개`, `${list.length} project${list.length === 1 ? '' : 's'}`);
        for (const file of list) {
            const row = body.insertRow();
            const nameCell = row.insertCell(), counts = row.insertCell(), modified = row.insertCell(), actions = row.insertCell();
            const button = make('button', null, 'project-name-button');
            button.type = 'button';
            button.dataset.projectPath = file.path;
            const folder = make('i');
            folder.innerHTML = icon('projects');
            const title = make('span'), sub = make('small');
            title.append(make('strong', projectPathTitle(file.name)), sub);
            button.append(folder, title);
            nameCell.append(button);
            modified.append(make('time', date(file.modified * 1000)));
            if (file.path === current().path) modified.append(make('small', tr('현재 프로젝트','Current project'), 'current-project'));
            addMenu(actions, file);
            counts.className = 'project-counts';
            loadRow.set(row, () => {
                readSummary(file).then(info => { if (row.isConnected) contents(counts, info, sub); }).catch(error => {
                    counts.textContent = '—';
                    counts.title = error.message;
                });
            });
            visibleRows.observe(row);
        }
        if (!list.length) {
            const cell = body.insertRow().insertCell();
            cell.colSpan = 4;
            cell.className = 'project-empty';
            cell.textContent = query ? tr('검색 결과가 없습니다.','No matching projects.') : tr('저장된 프로젝트가 없습니다.','No saved projects yet.');
        }
    }
    function addMenu(row, file) {
        const trigger = make('button', null, 'project-more');
        trigger.type = 'button';
        trigger.innerHTML = icon('more');
        trigger.setAttribute('aria-label', tr('프로젝트 옵션','Project options') + ' · ' + file.name);
        trigger.setAttribute('aria-expanded', 'false');
        trigger.onclick = () => showMenu(trigger, file);
        row.append(trigger);
    }
    function showMenu(anchor, file) {
        if (menu.matches(':popover-open') && menuAnchor === anchor) { menu.hidePopover(); return; }
        menu.hidePopover();
        menuAnchor?.setAttribute('aria-expanded','false');
        menuAnchor = anchor;
        menu.replaceChildren();
        for (const action of ['open','rename','duplicate','export','folder','history','delete']) {
            const btn = make('button',label(action));
            btn.type = 'button';
            btn.dataset.libraryAction = action;
            btn.onclick = () => { menu.hidePopover(); dispatch(action, file); };
            menu.append(btn);
        }
        refreshAvailability();
        menu.showPopover();
        anchor.setAttribute('aria-expanded','true');
        const box = anchor.getBoundingClientRect();
        menu.style.left = `${Math.max(4, box.right - menu.offsetWidth)}px`;
        menu.style.top = `${box.bottom + menu.offsetHeight < innerHeight ? box.bottom : Math.max(4, box.top - menu.offsetHeight)}px`;
        menu.firstElementChild.focus();
    }
    menu.addEventListener('toggle', () => {
        if (!menu.matches(':popover-open')) menuAnchor?.setAttribute('aria-expanded','false');
    });
    root.closest('.workspace')?.addEventListener('scroll', () => menu.hidePopover(), {passive:true});
    function selectedDeletionFiles() {
        return reviewedPlan.items.filter(item => item.delete && checkedFiles.has(item.id) &&
            item.usedBySongs.every(id => checkedFiles.has(id))).map(item => item.id);
    }

    function renderDeletionPlan(panel, plan) {
        if (!plan.token || !Array.isArray(plan.items) || !plan.items.every(item => typeof item.id === 'string' && Array.isArray(item.usedBySongs))) {
            throw Error(tr('파일을 선택하려면 ComfyUI를 재시작하세요.', 'Restart ComfyUI to enable file selection.'));
        }
        const eligible = plan.items.filter(item => item.delete);
        checkedFiles = new Set(eligible.filter(item => !checkedFiles || checkedFiles.has(item.id)).map(item => item.id));
        panel.replaceChildren();
        const controls = [];
        const bulkActions = [];
        function bulkButtons(items, title, all = false) {
            const bar = make('div', null, 'deletion-bulk');
            bar.setAttribute('role', 'group');
            bar.setAttribute('aria-label', title);
            for (const select of [true, false]) {
                const caption = select ? tr('전체 선택', 'Select all') : tr('전체 해제', 'Clear all');
                const button = make('button', caption);
                button.type = 'button';
                button.setAttribute('aria-label', title + ' · ' + caption);
                button.onclick = () => {
                    for (const item of items) {
                        if (select) {
                            if (all || item.usedBySongs.every(id => checkedFiles.has(id))) checkedFiles.add(item.id);
                        } else checkedFiles.delete(item.id);
                    }
                    updateChoices();
                };
                bulkActions.push({button, items, select, all});
                bar.append(button);
            }
            return bar;
        }
        const songNames = new Map(plan.items.filter(item => item.type === 'song').map(item => [item.id, item.name + (item.take ? tr(' · 테이크 ', ' · Take ') + item.take : '')]));
        let selectionHeading;
        function updateChoices() {
            let count = 0;
            for (const {item, box, hint} of controls) {
                const retainedSongs = item.usedBySongs.filter(id => !checkedFiles.has(id));
                setDisabled(box, retainedSongs.length > 0 && 'keptSong');
                box.checked = !box.disabled && checkedFiles.has(item.id);
                if (box.checked) count++;
                hint.hidden = !box.disabled;
                hint.textContent = box.disabled ? tr('남길 곡에서 사용 · ', 'Used by a song you’re keeping · ') + retainedSongs.map(id => songNames.get(id)).join(', ') : '';
            }
            for (const {button, items, select, all} of bulkActions) {
                const available = items.some(item => select
                    ? !checkedFiles.has(item.id) && (all || item.usedBySongs.every(id => checkedFiles.has(id)))
                    : checkedFiles.has(item.id));
                setDisabled(button, !available && (select ? 'nothingToSelect' : 'nothingToClear'));
            }
            selectionHeading.textContent = tr('삭제할 파일 선택', 'Select files to delete') + ' · ' + count + ' / ' + eligible.length;
        }
        const kinds = [['humming', tr('허밍','Humming')], ['score', tr('악보','Scores')], ['song', tr('생성곡','Songs')]];
        const reasonLabel = ([type, name]) => {
            if (type === 'history') return tr(name + ' (버전 기록)', name + ' (version history)');
            if (type === 'open') return name ? tr(name + ' (열린 프로젝트)', name + ' (open project)') : tr('제목 없는 열린 프로젝트', 'Untitled open project');
            if (type === 'otherUser') return tr('다른 사용자의 프로젝트', 'Another user’s project');
            if (type === 'song') return tr('생성곡 ‘' + name + '’', 'Song “' + name + '”');
            return name;
        };
        for (const deleting of [true, false]) {
            const items = plan.items.filter(item => item.delete === deleting);
            const section = make(deleting ? 'fieldset' : 'section');
            if (deleting) {
                selectionHeading = make('legend');
                section.append(selectionHeading);
                if (items.length) section.append(bulkButtons(items, tr('모든 파일', 'All files'), true));
            } else section.append(make('h3', tr('보존','Kept') + ' · ' + items.length));
            if (!items.length) section.append(make('small', tr('해당 파일 없음', 'No files')));
            for (const [type, title] of kinds) {
                const group = items.filter(item => item.type === type);
                if (!group.length) continue;
                const heading = make('div', null, 'deletion-kind-heading');
                heading.append(make('h4', title));
                if (deleting) heading.append(bulkButtons(group, title));
                section.append(heading);
                const list = make('ul');
                for (const item of group) {
                    const row = make('li');
                    const take = item.take ? tr(' · 테이크 ', ' · Take ') + item.take : '';
                    const title = make('strong', item.name + take);
                    const path = make('small', item.path);
                    if (deleting) {
                        const label = make('label');
                        const box = make('input');
                        box.type = 'checkbox';
                        box.value = item.id;
                        box.onchange = () => {
                            if (box.checked) checkedFiles.add(item.id);
                            else checkedFiles.delete(item.id);
                            updateChoices();
                        };
                        const hint = make('small');
                        const info = make('span');
                        info.append(title, path);
                        label.append(box, info);
                        row.append(label, hint);
                        controls.push({item, box, hint});
                    } else {
                        row.append(title, path, make('span', tr('사용 중 · ', 'Used by · ') + item.reasons.map(reasonLabel).join(', ')));
                    }
                    list.append(row);
                }
                section.append(list);
            }
            panel.append(section);
        }
        updateChoices();
        if (plan.autosaves.length) {
            const copies = make('details');
            copies.append(make('summary', tr('함께 삭제할 자동 저장본', 'Autosaves to delete') + ' · ' + plan.autosaves.length));
            for (const name of plan.autosaves) copies.append(make('small', name));
            panel.append(copies);
        }
    }

    async function updateDeletionPreview(file, panel) {
        const ticket = ++previewSequence;
        reviewedPlan = undefined;
        errorText.hidden = true;
        panel.hidden = form.elements.deleteMode.value !== 'files';
        setReviewReason(!panel.hidden && 'checkingFiles');
        if (panel.hidden) return;
        panel.textContent = tr('파일 사용 현황을 확인하는 중…', 'Checking file usage…');
        try {
            const plan = await previewRelated(file.path);
            if (ticket !== previewSequence || !dialog.open || !panel.isConnected) return;
            renderDeletionPlan(panel, plan);
            reviewedPlan = plan;
            setReviewReason(null);
        } catch (error) {
            if (ticket !== previewSequence || !dialog.open || !panel.isConnected) return;
            setReviewReason('checkFailed');
            const retry = make('button', tr('다시 확인', 'Retry'), 'secondary');
            retry.type = 'button';
            retry.onclick = () => updateDeletionPreview(file, panel);
            panel.replaceChildren(make('p', error.message), retry);
        }
    }

    async function prepare(action, file, imported) {
        previewSequence++;
        reviewedPlan = undefined;
        checkedFiles = undefined;
        operation = action;
        selected = file;
        priorFile = imported;
        fields.replaceChildren();
        errorText.hidden = true;
        const heading = dialog.querySelector('#project-dialog-heading');
        heading.textContent = label(action);
        submit.textContent = action === 'history' ? tr('복원','Restore') : label(action);
        setReviewReason(null);
        if (action === 'history') {
            const graph = await read(file.path);
            const versions = graph.extra?.[versionKey] ?? [];
            fields.append(make('strong', projectPathTitle(file.name)), make('p', tr('현재 저장본 · ','Current save · ') + date(file.modified * 1000, true)));
            if (!versions.length) {
                fields.append(make('p', tr('이전 버전이 없습니다. 프로젝트를 다시 저장하면 이전 상태가 여기에 남습니다.','No earlier versions. Save the project again to keep its previous state here.')));
                setReviewReason('noRevision');
            } else {
                const select = make('select');
                select.name = 'revision';
                select.setAttribute('aria-label', tr('이전 저장 상태','Previous saves'));
                for (const item of [...versions].reverse()) select.add(new Option(date(item.time,true), item.id));
                const preview = make('p');
                const excerpt = make('div', null, 'project-version-excerpt');
                const previewVersion = async () => {
                    const id = select.value;
                    excerpt.replaceChildren();
                    setReviewReason('loadingRevision');
                    try {
                        const graph = validate(await unpackSnapshot(versions.find(item => item.id === id)));
                        if (select.value !== id) return;
                        const data = projectContents(graph);
                        preview.textContent = tr(`허밍 ${data.hum} · 악보 ${data.abc} · 곡 ${data.wave ?? '—'}`,
                            `Melodies ${data.hum} · Scores ${data.abc} · Songs ${data.wave ?? '—'}`);
                        for (const [key, title] of [['style',tr('스타일','Style')], ['lyrics',tr('가사','Lyrics')]]) {
                            const node = graph.nodes.find(item => role(item) === key);
                            const text = node?.widgets_values?.[0] ?? node?.widgets_values_named?.value;
                            if (typeof text === 'string' && text.trim()) {
                                const section = make('details');
                                section.append(make('summary', title), make('p', text));
                                excerpt.append(section);
                            }
                        }
                        setReviewReason(null);
                    } catch (error) { if (select.value === id) { preview.textContent = error.message; setReviewReason('revisionError'); } }
                };
                select.onchange = previewVersion;
                fields.append(select, preview, excerpt, make('small', tr('복원하면 현재 저장본도 버전 기록에 남습니다.','Restoring also keeps the current save in version history.')));
                await previewVersion();
            }
        } else if (action === 'delete') {
            const panel = make('div', null, 'project-deletion-preview');
            panel.hidden = true;
            panel.setAttribute('aria-live', 'polite');
            fields.append(make('p', projectPathTitle(file.name)));
            if (file.path === current().path) fields.append(make('small', tr('삭제하면 현재 작업도 닫힙니다. 저장하지 않은 변경 사항은 사라집니다.', 'Deleting closes the current project and discards unsaved edits.')));
            for (const [value, text] of [['project', tr('프로젝트와 버전 기록만 삭제','Delete project and version history only')],
                ['files', tr('프로젝트와 전용 허밍·악보·생성곡도 삭제','Also delete its humming, scores and songs')]]) {
                const option = make('label');
                const radio = make('input');
                radio.type = 'radio'; radio.name = 'deleteMode'; radio.value = value;
                radio.checked = value === 'project';
                radio.onchange = () => updateDeletionPreview(file, panel);
                option.append(radio, ' ', text);
                fields.append(option);
            }
            fields.append(make('small', tr('함께 삭제하면 이 프로젝트의 자동 저장 복사본도 삭제합니다. 다른 프로젝트에서 사용하는 파일은 보존합니다.', 'Deleting related files also removes this project’s linked autosaves. Files used by other projects are kept.')), panel);
        } else {
            const field = make('label', tr('프로젝트 이름','Project name'), 'field');
            const input = make('input');
            input.name = 'title';
            input.required = true;
            input.maxLength = 80;
            const original = file ? projectPathTitle(file.name) : '';
            input.value = action === 'duplicate' || (action === 'saveAs' && current().path) ? (original || current().name) + tr(' 복사본',' copy') :
                action === 'new' ? tr('제목 없는 프로젝트','Untitled project') : original || current().name || '';
            field.append(input);
            fields.append(field);
        }
        dialog.showModal();
        if (form.elements.title?.select) form.elements.title.select();
    }
    async function saveVersion(file, next, previous) {
        const versions = [...(previous.extra?.[versionKey] ?? [])];
        const time = previous.extra?.humcomposer_project_saved_at ?? (Number.isFinite(file.modified) ? file.modified * 1000 : Date.now());
        versions.push({ id:crypto.randomUUID(), time, snapshot:await packSnapshot(detachHistory(previous)) });
        next.extra = {...next.extra, humcomposer_project_saved_at:Date.now(), [revisionKey]:crypto.randomUUID(), [versionKey]:versions};
        identify(next, file.path);
        await write(file.path, next, true);
    }
    async function perform(action, file, name) {
        const active = current();
        const sourcePath = action === 'import' ? '' : file?.path;
        const dir = sourcePath ? sourcePath.slice(0,sourcePath.lastIndexOf('/')) : directory();
        const path = `${dir}/${name}.json`;
        if (action === 'rename') {
            if (path === file.path) return;
            const graph = await read(file.path);
            if (!projectStudio(graph).properties.humcomposer_project_id) {
                identify(graph, file.path);
                await write(file.path, graph, true);
            }
            check(await api.fetchApi(`/userdata/${encodeURIComponent(file.path)}/move/${encodeURIComponent(path)}?overwrite=false`, {method:'POST'}));
            if (file.path === active.path) bind(path, active.revision, undefined, projectKey(graph, file.path));
        } else if (action === 'delete') {
            const replacement = file.path === active.path ? await template() : null;
            if (form.elements.deleteMode.value === 'files') {
                await deleteRelated(file.path, reviewedPlan.token, selectedDeletionFiles());
            } else check(await api.fetchApi('/userdata/' + encodeURIComponent(file.path), {method:'DELETE'}));
            if (replacement) await resetCurrent(replacement);
        } else if (action === 'history') {
            const previous = await read(file.path);
            const revision = previous.extra?.[versionKey]?.find(item => item.id === form.elements.revision.value);
            if (!revision) throw Error(tr('버전을 다시 선택하세요.','Select the version again.'));
            const next = validate(await unpackSnapshot(revision));
            projectStudio(next).properties.humcomposer_project_id = projectKey(previous, file.path);
            await saveVersion(file, next, previous);
            if (file.path === active.path) await open(file.path, next);
        } else if (action === 'save' && active.path === path) {
            const previous = await read(path);
            if (version(previous) !== active.revision) throw Error(tr('다른 창에서 저장한 프로젝트입니다. 새 이름으로 저장하거나 다시 열어 주세요.','This project changed in another window. Save with a new name or reopen it.'));
            const next = serialize();
            next.id = previous.id;
            await saveVersion(file ?? {path}, next, previous);
            bind(path, version(next), next);
        } else {
            const graph = action === 'new' ? await template() : action === 'import' ? validate(JSON.parse(await priorFile.text())) :
                action === 'duplicate' ? detachHistory(await read(file.path)) : serialize();
            const importedId = action === 'import' ? projectKey(graph, projectStudio(graph).properties.humcomposer_project_path) : '';
            if (action !== 'save') graph.id = crypto.randomUUID();
            if (action === 'import') {
                const props = projectStudio(graph).properties;
                props.humcomposer_project_id = importedId || graph.id;
                if (indexedIds.has(importedId)) {
                    props.humcomposer_project_id = graph.id;
                    props.humcomposer_song_files = [];
                }
            }
            if (action === 'new' || action === 'duplicate' || (action === 'saveAs' && active.path)) {
                const props = projectStudio(graph).properties;
                props.humcomposer_project_id = action === 'saveAs' ? crypto.randomUUID() : graph.id;
                props.humcomposer_song_files = [];
            }
            identify(graph, path);
            graph.extra = {...graph.extra, humcomposer_project_saved_at:Date.now(), [revisionKey]:crypto.randomUUID()};
            await write(path, graph);
            if (action === 'save' || action === 'saveAs') bind(path, version(graph), graph);
            else await open(path, graph);
        }
    }
    async function dispatch(action, file, imported) {
        if (action === 'cancel') { if (!working) dialog.close(); return; }
        if (working || busy(action)) { report(tr('현재 작업이 끝나면 다시 시도하세요.', 'Try again when the current task finishes.'), true); return; }
        if (action === 'import' && !imported) { importer.click(); return; }
        try {
            if (action === 'open') { await open(file.path); return; }
            if (action === 'folder') { await openFolder(file.path); return; }
            if (action === 'export') {
                const graph = await read(file.path);
                identify(graph, file.path);
                downloadBlob(new Blob([JSON.stringify(graph,null,2)], {type:'application/json'}), file.name, 60000);
                return;
            }
            if (action === 'save') file = files.find(item => item.path === current().path);
            await prepare(action, file, imported);
        } catch (error) { report(error.message, true); }
    }
    async function commit(action, file, name) {
        if (working || (dialog.open && reviewReason) || (action === 'delete' && form.elements.deleteMode.value === 'files' && !reviewedPlan?.token)) return;
        const saving = action === 'save' || action === 'saveAs';
        try {
            if (busy()) throw Error(tr('현재 작업이 끝나면 다시 시도하세요.', 'Try again when the current task finishes.'));
            if (name !== undefined && (!name || namePattern.test(name))) throw Error(tr('유효한 프로젝트 이름을 입력하세요.','Enter a valid project name.'));
            working = true;
            onWorkingChange?.();
            for (const control of fields.querySelectorAll('[name=deleteMode], [name=revision], [name=title], .project-deletion-preview fieldset')) setDisabled(control, 'projectTask');
            refreshAvailability();
            if (saving) saveState('saving');
            const execute = () => perform(action, file, name);
            await withProjectFileLock(execute);
            if (dialog.open) dialog.close();
            details.clear();
            if (saving) saveState();
            await refresh();
        } catch (error) {
            if (saving) saveState('error');
            if (dialog.open) {
                if (action === 'delete' && error.preview) {
                    checkedFiles = new Set(selectedDeletionFiles());
                    reviewedPlan = error.preview;
                    renderDeletionPlan(fields.querySelector('.project-deletion-preview'), reviewedPlan);
                }
                errorText.textContent = error.message;
                errorText.hidden = false;
            } else report(error.message, true);
        } finally {
            working = false;
            for (const control of fields.querySelectorAll('[name=deleteMode], [name=revision], [name=title], .project-deletion-preview fieldset')) setDisabled(control, null);
            refreshAvailability();
            onWorkingChange?.();
        }
    }
    form.addEventListener('submit', async event => {
        event.preventDefault();
        await commit(operation, selected, fields.querySelector('input[name="title"]')?.value.trim());
    });
    root.addEventListener('click', event => {
        const btn = event.target.closest('[data-library-action]');
        if (btn && !menu.contains(btn)) void dispatch(btn.dataset.libraryAction);
    });
    importer.addEventListener('change', () => {
        const file = importer.files[0];
        importer.value = '';
        if (file) void dispatch('import', file, file);
    });
    async function ensureSongOrigin(signal) {
        const active = current();
        if (active.path && active.id) return;
        const graph = serialize();
        const props = projectStudio(graph).properties;
        if (active.path) {
            props.humcomposer_project_id ||= projectKey(await read(active.path), active.path);
            signal.throwIfAborted();
            bind(active.path, active.revision, undefined, props.humcomposer_project_id);
            return;
        }
        const title = (active.name || '').replace(/[/\\:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 70).replace(/[. ]+$/, '');
        const stem = !title || namePattern.test(title) ? tr('새 프로젝트','New project') : title;
        props.humcomposer_project_id ||= crypto.randomUUID();
        graph.extra = {...graph.extra, humcomposer_project_saved_at:Date.now(), [revisionKey]:crypto.randomUUID()};
        for (let number = 1; ; number++) {
            signal.throwIfAborted();
            const path = directory() + '/' + stem + (number === 1 ? '' : ' (' + number + ')') + '.json';
            identify(graph, path);
            const response = await api.storeUserData(path, graph, { stringify:true, overwrite:false, throwOnError:false, signal });
            signal.throwIfAborted();
            if (response.status === 409) continue;
            check(response);
            bind(path, version(graph), graph);
            await refresh();
            return;
        }
    }

    search.oninput = sort.onchange = render;
    return {
        async setFiles(entries) {
            files = entries;
            const keys = new Set(entries.map(file => JSON.stringify([file.path, file.modified, file.size])));
            for (const key of details.keys()) if (!keys.has(key)) details.delete(key);
            const records = [];
            const pending = entries.values();
            async function readNext() {
                for (const file of pending) {
                    try { records.push(await readSummary(file)); }
                    catch (error) { if (files === entries) report(file.name + ' · ' + error.message, true); }
                    if (files !== entries) return;
                }
            }
            await Promise.all(Array.from({length: Math.min(entries.length, 4)}, readNext));
            if (files === entries) indexedIds = new Set(records.map(record => record.id));
            const order = new Map(entries.map((file, index) => [file.path, index]));
            return records.sort((a,b) => order.get(a.path) - order.get(b.path));
        },
        render(entries) { files = entries; render(); },
        ensureSongOrigin(signal) {
            const save = () => ensureSongOrigin(signal);
            return withProjectFileLock(save, signal);
        },
        async save(asCopy = false) {
            if (working || busy()) {
                report(tr('현재 작업이 끝난 뒤 저장하세요.','Wait for the current operation before saving.'));
                return;
            }
            const path = current().path;
            const file = files.find(item => item.path === path);
            if (asCopy || !path) { await prepare(asCopy ? 'saveAs' : 'save', file); return; }
            if (!file) {
                saveState('error');
                report(tr('저장한 프로젝트를 찾을 수 없습니다. 다른 이름으로 저장하세요.','Saved project not found. Use Save as.'), true);
                return;
            }
            await commit('save', file, projectPathTitle(file.name));
        },
        close() { visibleRows.disconnect(); if (menu.matches(':popover-open')) menu.hidePopover(); if (dialog.open) dialog.close(); },
        addMenu, refreshAvailability,
        busy: () => working,
    };
}
