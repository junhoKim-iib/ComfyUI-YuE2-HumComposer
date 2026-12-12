const autosaveInterval = 5000;

function projectContentKey(graph) {
    // File identity and version history change on a successful Save as.
    const { nodes, links, groups, definitions, config } = graph;
    return JSON.stringify([nodes, links, groups, definitions, config], (key, value) =>
        key === 'humcomposer_project_name' || key === 'humcomposer_project_path' ? undefined : value);
}

export function mountProjectSave(dialog, node, {
    api, tr, message, projectName, recovery, autosave, serialize, workspace, canSave,
}) {
    let autosaveTimer;
    let namedBaseline, savePhase = '', headerTimer, readingBaseline;
    const topName = dialog.querySelector('[data-top-project]');
    const topStatus = dialog.querySelector('[data-project-status]');

    function refreshHeader(graph, key) {
        if (!dialog.open) return;
        clearTimeout(headerTimer);
        const name = projectName();
        if (topName.textContent !== name) topName.textContent = name;
        const state = savePhase || (node.properties.humcomposer_project_path && namedBaseline !== undefined &&
            (key ?? projectContentKey(graph ?? serialize())) === namedBaseline ? 'saved' : 'unsaved');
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
    dialog.addEventListener('input', queueHeaderRefresh);
    dialog.addEventListener('change', queueHeaderRefresh);
    dialog.addEventListener('click', event => {
        if (event.target.closest('[data-nav],[data-listen-url],[data-seek],[data-action="play-audio"],[data-action="toggle-mute"],[popoverTarget]')) return;
        queueHeaderRefresh();
    });

    function snapshot(graph = serialize()) {
        return JSON.stringify({ ...graph, extra: { ...graph.extra, linearMode: true, humcomposer_workspace: workspace() } });
    }

    function resetRecovery(graph) {
        recovery.setBaseline(autosave() ? snapshot(graph) : undefined);
    }

    // External widget edits and undo can bypass Studio events. Compare the graph periodically.
    async function check(updateHeader) {
        let data;
        try {
            const save = autosave() && canSave();
            const graph = save ? serialize() : undefined;
            if (updateHeader) refreshHeader(graph);
            if (!save) return;
            data = snapshot(graph);
        } catch (error) {
            message(error.message, true);
            return;
        }
        try { await recovery.save(data); }
        catch (error) { message(tr('자동 저장 실패 · ', 'Auto-save failed · ') + error.message, true); }
    }

    function start(fromSavedFile) {
        const graph = autosave() || fromSavedFile ? serialize() : undefined;
        resetRecovery(graph);
        const key = fromSavedFile ? projectContentKey(graph) : undefined;
        if (fromSavedFile) namedBaseline = key;
        refreshHeader(graph, key);
        autosaveTimer = setInterval(() => { void check(true); }, autosaveInterval);
    }

    function stop(flush) {
        clearInterval(autosaveTimer);
        clearTimeout(headerTimer);
        if (flush) void check(false);
    }

    function bind(path, writtenGraph) {
        if (writtenGraph) namedBaseline = projectContentKey(writtenGraph);
        if (!path) namedBaseline = undefined;
        refreshHeader();
    }

    function saveState(state = '') {
        savePhase = state;
        refreshHeader();
    }

    return { snapshot, start, stop, refreshHeader, recoverNamedBaseline, resetRecovery, bind, saveState };
}
