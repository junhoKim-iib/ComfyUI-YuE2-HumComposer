import { api } from '../../../../scripts/api.js';
import { getLocale, setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { preferences, savePreferences, validDirectory } from '../preferences.mjs?v=20261211-studio';

export function mountFolderSettings(folderForm, { tr, message, getSignal, isJobActive }) {
    let loadedFolders, folderReadReason = 'loadingFolders', folderReadVersion = 0;
    let pickingDirectory = false, savingFolders = false;

    function refreshFolderControls() {
        setDisabled(folderForm.querySelector('[type="submit"]'), folderReadReason || (savingFolders && 'savingFolders') || (isJobActive() && 'job'));
        for (const button of folderForm.querySelectorAll('[data-pick-directory]')) {
            setDisabled(button, folderReadReason || (pickingDirectory && 'choosingFolder'));
        }
    }
    async function readFolders() {
        if (savingFolders) return;
        const version = ++folderReadVersion;
        folderReadReason = 'loadingFolders';
        loadedFolders = undefined;
        refreshFolderControls();
        try {
            const signal = getSignal();
            const response = await api.fetchApi('/humcomposer/storage', { signal, cache: 'no-store' });
            if (!response.ok) throw Error(tr('저장 경로를 불러오려면 ComfyUI 서버를 재시작하세요.', 'Restart ComfyUI to load the storage settings.'));
            const folders = await response.json();
            if (signal.aborted || version !== folderReadVersion) return;
            loadedFolders = folders;
            for (const field of folderForm.querySelectorAll('input')) field.value = folders[field.dataset.directory] ?? preferences[field.dataset.directory];
            folderReadReason = null;
        } catch (error) {
            if (error.name !== 'AbortError' && version === folderReadVersion) {
                folderReadReason = 'folderError';
                message(error.message, true);
            }
        }
        refreshFolderControls();
    }
    folderForm.addEventListener('click', async event => {
        const button = event.target.closest('[data-pick-directory]');
        if (!button || !loadedFolders || pickingDirectory) return;
        const kind = button.dataset.pickDirectory;
        const field = folderForm.querySelector(`[data-directory="${kind}"]`);
        const trigger = getSignal();
        pickingDirectory = true;
        refreshFolderControls();
        try {
            const response = await api.fetchApi('/humcomposer/storage/select-directory', { method: 'POST', signal: trigger,
                headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, current: validDirectory(field.value) ? field.value : '',
                    output: folderForm.querySelector('[data-directory="output"]').value, locale: getLocale() }) });
            if (response.status === 403) throw Error(tr('시스템 탐색기는 로컬 Studio(localhost)에서 열 수 있습니다.', 'Open Studio on localhost to use the system folder chooser.'));
            if (response.status === 404) throw Error(tr('폴더 선택 기능을 사용하려면 ComfyUI를 재시작하세요.', 'Restart ComfyUI to enable the folder chooser.'));
            const result = await response.json();
            if (!response.ok) throw Error(result.error || `HTTP ${response.status}`);
            if (!trigger.aborted && result.directory !== null) field.value = result.directory;
        } catch (error) { if (!trigger.aborted) message(error.message, true); }
        finally { pickingDirectory = false; refreshFolderControls(); }
    });
    folderForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (!loadedFolders || isJobActive() || savingFolders) return;
        const fields = [...folderForm.querySelectorAll('input')];
        const values = Object.fromEntries(fields.map(field => [field.dataset.directory, field.value.trim()]));
        if (!Object.values(values).every(validDirectory)) {
            message(tr('각 경로 오른쪽의 폴더 버튼으로 유효한 폴더를 선택하세요.', 'Choose a valid folder with the button next to each path.'), true); return;
        }
        const { projects, melodies, ...folders } = values;
        savingFolders = true;
        refreshFolderControls();
        try {
            const response = await api.fetchApi('/humcomposer/storage', { method: 'POST', signal: getSignal(),
                headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(folders) });
            const result = await response.json();
            if (!response.ok) throw Error(result.error || `HTTP ${response.status}`);
            savePreferences({ projects, melodies, previousProjects: [...new Set([...preferences.previousProjects, preferences.projects])].filter(p => p !== projects) });
            loadedFolders = result;
            message(tr('새 파일에 적용할 저장 경로를 저장했습니다.','Saved folders for new files.'));
        } catch (error) { message(error.message, true); }
        finally { savingFolders = false; refreshFolderControls(); }
    });

    return { readFolders, refreshFolderControls };
}
