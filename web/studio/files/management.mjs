import { setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { preferences } from '../preferences.mjs?v=20261211-studio';
import { appendActionMenu, setActionIcon } from './menu.mjs';
import { withProjectFileLock } from './actions.mjs';

export function storedFile(kind, path) {
    const parts = path.split('/');
    const name = parts.pop();
    return {kind, name, subfolder:parts.join('/')};
}

export function createStudioFiles(node, {
    app, api, host, transcripts, projectName, recovery, getSignal, setProjectBusy, onDeletedFiles, busy,
}) {
    const { tr, message, deleteMelodyDialog } = host;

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
        const button = setActionIcon(document.createElement('button'), 'folder', tr('폴더에서 열기','Open in folder'));
        button.type = 'button';
        button.disabled = !file;
        button.onclick = () => openFolder(file);
        return button;
    }

    function appendFileMenu(row, label, location, target, onDeleted, onError = error => message(error.message, true)) {
        const actions = [folderAction(location)];
        if (target) {
            const remove = setActionIcon(document.createElement('button'), 'trash', tr('파일 삭제','Delete file'));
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
        appendActionMenu(row, label, actions);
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

    function addScoreMenu(row, id, name) {
        const location = scoreFile(id);
        const props = node.properties;
        const group = id === 'final' ? props.humcomposer_final_score_group :
            props.humcomposer_open_scores?.[id]?.group || (props.humcomposer_transcripts?.[id] && 'transcriptions');
        const target = location?.kind === 'output' && ['scores','transcriptions','inputScores','songTranscriptions'].includes(group) ? storedFile(group, location.path) : null;
        appendFileMenu(row, tr('악보 옵션','Score options') + ' · ' + name, location, target);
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
        if (busy()) throw Error(tr('현재 작업이 끝나면 다시 시도하세요.', 'Try again after the current task.'));
        const session = getSignal();
        setProjectBusy(true);
        try {
            let choice;
            if (item.kind === 'melodies') {
                item = {...item, ...transcripts.linkedMelodyRecords([item.subfolder, item.name].filter(Boolean).join('/'))};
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
            const result = await withProjectFileLock(() => deleteStudioAssets(item), session);
            if (result.kept) throw Error(tr('다른 프로젝트에서 사용하는 파일이라 보존했습니다.', 'Kept this file because another project uses it.'));
            await onDeletedFiles(result, choice === 'both' ? item.melodyKeys : []);
            message(tr('파일을 삭제했습니다.', 'File deleted.'));
            return true;
        } finally { setProjectBusy(false); }
    }

    return { studioFileContext, pickerMenu, addScoreMenu, openFolder, folderAction, deleteOneFile, deleteStudioAssets };
}
