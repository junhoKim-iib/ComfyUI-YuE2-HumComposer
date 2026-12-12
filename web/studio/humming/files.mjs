import { validDirectory, preferences } from '../preferences.mjs?v=20261211-studio';
import { withProjectFileLock } from '../files/actions.mjs';
import { storedFile } from '../files/management.mjs';
import { transcriptKey } from '../workflow/content.mjs';

export const melodyStem = name => name.replace(/\.(wav|mp3|flac|ogg|oga|opus|m4a|aac|aiff?|webm|weba)$/i, '');

export async function melodyDigest(file) {
    const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function createMelodyFiles(node, {
    api, tr, outputUrl, projectName, graphId, studioFileContext,
    melodies, renameScore, deleteOneFile,
}) {
    let folder;
    function melodyDirectory() {
        const props = node.properties;
        if (!props.humcomposer_project_id) {
            const path = props.humcomposer_project_path;
            props.humcomposer_project_id = path ? JSON.stringify([graphId() || '', path]) : crypto.randomUUID();
            node.graph?.change();
        }
        const base = preferences.melodies;
        const projectId = props.humcomposer_project_id;
        if (folder && folder.base === base && folder.projectId === projectId) return folder.promise;
        const promise = requestDirectory(base, projectId);
        folder = { base, projectId, promise };
        promise.catch(() => {
            if (folder?.promise === promise) folder = undefined;
        });
        return promise;
    }

    async function requestDirectory(base, projectId) {
        const response = await api.fetchApi('/humcomposer/storage/melody-directory', {
            method:'POST', headers:{'Content-Type':'application/json', 'X-HumComposer':'Studio'},
            body:JSON.stringify({base, projectId, title:projectName()}),
        });
        if (!response.ok) throw Error(response.status === 404 ? tr('ComfyUI를 재시작하세요.', 'Restart ComfyUI.') : 'HTTP ' + response.status);
        return (await response.json()).directory;
    }

    function melodyUrl(path, digest) {
        const parts = path.split('/');
        const url = outputUrl({ filename: parts.pop(), subfolder: parts.join('/'), type: 'input' });
        return digest ? url + '&v=' + encodeURIComponent(digest) : url;
    }

    async function fileDigest(entry, original, signal) {
        if (original) return melodyDigest(original);
        if (entry.digest) return entry.digest;
        const response = await fetch(melodyUrl(entry.file), { signal, cache: 'no-store' });
        if (!response.ok) throw Error('HTTP ' + response.status);
        return melodyDigest(await response.blob());
    }

    async function deleteMelody(entry, original, signal) {
        const digest = await fileDigest(entry, original, signal);
        if (signal.aborted) return false;
        return deleteOneFile({ ...storedFile('melodies', entry.file), digest }, entry.label);
    }

    async function storeMelody(file, label, entry, signal, rename = false, original) {
        if (melodies.storageReason(entry))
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
        const normalize = name => melodyStem(name).toLowerCase();
        if (melodies.entries().some(other => other.id !== entry?.id && normalize(other.label) === normalize(stem))) {
            throw Error(tr('같은 이름의 멜로디가 있습니다.', 'A melody with that name already exists.'));
        }
        const subfolder = owned ? oldFolder : directory;
        const existing = owned && (rename || oldName.toLowerCase() === filename.toLowerCase());
        const digest = existing ? await fileDigest(entry, original, signal) : entry?.digest;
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
        if (result.oldScore && result.newScore) renameScore(result.oldScore, result.newScore);
        return {file:result.file, digest:result.digest, label:stem, ownerProjectId:node.properties.humcomposer_project_id};
    }

    return { melodyDirectory, melodyUrl, storeMelody, deleteMelody };
}
