import { createDeletionReview } from './deletion.mjs';
import { studioRole as role } from '../workflow/content.mjs';
import { projectPathTitle, projectContents } from './content.mjs';
import { projectVersions } from './history.mjs';
import { downloadBlob } from '../files/actions.mjs';
import { formatStudioDate } from '../date.mjs';
import { setDisabled } from '../../i18n.mjs?v=20261211-studio';

export function mountProjectLibrary(root, {
    tr, icon, current, operations, projectIndex, open, refresh, report, busy, onWorkingChange, saveState,
    songsFor, renderSongRow, syncPlayer, previewRelated, openFolder,
}) {
    const { read } = operations;
    const find = selector => root.querySelector(selector);
    const body = find('[data-projects="all"]'), search = find('[data-library-search]'), sort = find('[data-library-sort]');
    const dialog = find('.projects-dialog'), menu = find('.projects-menu'), form = dialog.querySelector('form');
    const fields = find('[data-project-fields]'), errorText = dialog.querySelector('[role="alert"]');
    const submit = form.querySelector('[type="submit"]'), importer = find('[data-library-import]');
    root.closest('.studio-dialog').append(dialog, menu);
    const cancel = dialog.querySelector('[data-library-action="cancel"]');
    cancel.onclick = () => { if (!working) dialog.close(); };
    let expandedPath = '';
    const loadRow = new WeakMap();
    const visibleRows = new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            visibleRows.unobserve(entry.target);
            loadRow.get(entry.target)?.();
        }
    }, {root:root.closest('.workspace'), rootMargin:'200px'});
    let operation, selected, working = false, priorFile, menuAnchor;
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
    const deletion = createDeletionReview({ tr, dialog, form, fields, errorText, make, previewRelated, setReviewReason });
    const label = action => ({
        new: tr('새 프로젝트','New project'), save: tr('프로젝트 저장','Save project'), import: tr('가져오기','Import'),
        saveAs: tr('다른 이름으로 저장','Save as'), open: tr('열기','Open'), rename: tr('이름 변경','Rename'), duplicate: tr('복제','Duplicate'),
        folder: tr('폴더에서 열기','Open in folder'), export: tr('내보내기','Export'), delete: tr('삭제','Delete'), history: tr('버전 기록','Version history'),
    })[action];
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
    function render() {
        menu.hidePopover();
        visibleRows.disconnect();
        body.replaceChildren();
        const query = search.value.trim().toLocaleLowerCase();
        const list = projectIndex.files.filter(file => projectPathTitle(file.name).toLocaleLowerCase().includes(query)).sort((a,b) =>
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
            modified.append(make('time', formatStudioDate(file.modified * 1000)));
            if (file.path === current().path) modified.append(make('small', tr('현재 프로젝트','Current project'), 'current-project'));
            addMenu(actions, file);
            counts.className = 'project-counts';
            loadRow.set(row, () => {
                const signal = projectIndex.signal;
                if (!signal || signal.aborted) return;
                projectIndex.readSummary(file, signal).then(info => {
                    if (!signal.aborted && row.isConnected) contents(counts, info, sub);
                }).catch(error => {
                    if (signal.aborted || !row.isConnected) return;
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
    async function prepare(action, file, imported) {
        deletion.reset();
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
            const versions = projectVersions(graph);
            fields.append(make('strong', projectPathTitle(file.name)), make('p', tr('현재 저장본 · ','Current save · ') + formatStudioDate(file.modified * 1000, 'medium')));
            if (!versions.length) {
                fields.append(make('p', tr('이전 버전이 없습니다. 프로젝트를 다시 저장하면 이전 상태가 여기에 남습니다.','No earlier versions. Save the project again to keep its previous state here.')));
                setReviewReason('noRevision');
            } else {
                const select = make('select');
                select.name = 'revision';
                select.setAttribute('aria-label', tr('이전 저장 상태','Previous saves'));
                for (const item of [...versions].reverse()) select.add(new Option(formatStudioDate(item.time, 'medium'), item.id));
                const preview = make('p');
                const excerpt = make('div', null, 'project-version-excerpt');
                const previewVersion = async () => {
                    const id = select.value;
                    excerpt.replaceChildren();
                    setReviewReason('loadingRevision');
                    try {
                        const graph = await operations.readVersion(versions.find(item => item.id === id));
                        if (select.value !== id) return;
                        const data = projectContents(graph);
                        preview.textContent = tr(`허밍 ${data.hum} · 악보 ${data.abc} · 곡 ${data.songCount ?? '—'}`,
                            `Melodies ${data.hum} · Scores ${data.abc} · Songs ${data.songCount ?? '—'}`);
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
            deletion.show(file, current().path);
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
    async function dispatch(action, file, imported) {
        if (action === 'cancel') { if (!working) dialog.close(); return; }
        if (working || busy(action)) { report(tr('현재 작업이 끝나면 다시 시도하세요.', 'Try again when the current task finishes.'), true); return; }
        if (action === 'import' && !imported) { importer.click(); return; }
        try {
            if (action === 'open') { await open(file.path); return; }
            if (action === 'folder') { await openFolder(file.path); return; }
            if (action === 'export') {
                const graph = await operations.exportGraph(file.path);
                downloadBlob(new Blob([JSON.stringify(graph,null,2)], {type:'application/json'}), file.name, 60000);
                return;
            }
            if (action === 'save') file = projectIndex.files.find(item => item.path === current().path);
            await prepare(action, file, imported);
        } catch (error) { report(error.message, true); }
    }
    async function commit(action, file, name) {
        if (working || (dialog.open && reviewReason)) return;
        const selection = action === 'delete' ? deletion.selection() : undefined;
        if (action === 'delete' && !selection) return;
        const saving = action === 'save' || action === 'saveAs';
        try {
            if (busy()) throw Error(tr('현재 작업이 끝나면 다시 시도하세요.', 'Try again when the current task finishes.'));
            working = true;
            onWorkingChange?.();
            for (const control of fields.querySelectorAll('[name=deleteMode], [name=revision], [name=title], .project-deletion-preview fieldset')) setDisabled(control, 'projectTask');
            refreshAvailability();
            if (saving) saveState('saving');
            await operations.commit(action, {
                file, name, selection, indexedIds: projectIndex.ids, imported: priorFile,
                revisionId: action === 'history' ? form.elements.revision.value : undefined,
            });
            if (dialog.open) dialog.close();
            projectIndex.invalidate();
            if (saving) saveState();
            await refresh();
        } catch (error) {
            if (saving) saveState('error');
            if (dialog.open) {
                if (action === 'delete' && error.preview) deletion.reviewConflict(error.preview);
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
    search.oninput = sort.onchange = render;
    return {
        render,
        async save(asCopy = false) {
            if (working || busy()) {
                report(tr('현재 작업이 끝난 뒤 저장하세요.','Wait for the current operation before saving.'));
                return;
            }
            const path = current().path;
            const file = projectIndex.files.find(item => item.path === path);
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
