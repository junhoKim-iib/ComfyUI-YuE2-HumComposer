import { setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { api } from '../../../../scripts/api.js';

export function pickStudioFile(parent, initial, melodies, tr, signal, fileMenu) {
    if (signal.aborted || parent.querySelector('.studio-file-picker[open]')) return Promise.resolve(null);
    const audio = initial === 'melodies';
    const locations = audio ? [['melodies', tr('허밍 원본', 'Humming melodies')]] : [
        ['scores', tr('작업 악보', 'Working scores')], ['inputScores', tr('곡 생성에 사용한 악보', 'Song input scores')],
        ['transcriptions', tr('허밍 채보', 'Humming transcriptions')], ['songTranscriptions', tr('완성 음원 채보', 'Finished song transcriptions')],
    ];
    const picker = document.createElement('dialog');
    picker.className = 'project-picker studio-file-picker';
    const heading = audio ? tr('오디오 가져오기', 'Import audio') : tr('ABC 파일 열기', 'Open ABC');
    picker.setAttribute('aria-label', heading);
    picker.innerHTML = `<div class="compose-heading"><h2>${heading}</h2>
        <button class="compose-close" aria-label="${tr('닫기','Close')}">×</button></div>
        <label class="field">${tr('저장 위치','Storage folder')}<select></select></label>
        <p class="field-hint" data-path></p><div class="project-list" aria-live="polite"></div>
        <button class="secondary" data-browse>${tr('다른 위치에서 가져오기','Browse another location')}</button>
        <input hidden type="file" accept="${audio ? 'audio/*' : '.abc,.txt,text/plain'}">`;
    const select = picker.querySelector('select');
    for (const [key, label] of locations) select.add(new Option(label, key));
    select.value = initial;
    select.parentElement.hidden = audio;
    const path = picker.querySelector('[data-path]');
    const list = picker.querySelector('.project-list');
    const input = picker.querySelector('input');
    const controller = new AbortController();
    let revision = 0, selection = null;
    async function refresh() {
        const ticket = ++revision, group = select.value;
        const params = new URLSearchParams({ kind: group });
        if (audio) params.set('melodies', melodies);
        path.textContent = '';
        list.textContent = tr('불러오는 중…', 'Loading…');
        try {
            const response = await api.fetchApi('/humcomposer/storage/files?' + params, { signal: controller.signal, cache: 'no-store' });
            if (!response.ok) throw Error(response.status === 404
                ? tr('저장 폴더 목록을 사용하려면 ComfyUI를 재시작하세요.', 'Restart ComfyUI to load the storage folder.') : `HTTP ${response.status}`);
            const { type, subfolder, files } = await response.json();
            if (ticket !== revision || controller.signal.aborted) return;
            path.textContent = type + '/' + subfolder;
            list.replaceChildren();
            for (const name of files) {
                const row = document.createElement('button');
                row.className = 'project-row studio-file-row';
                row.textContent = name;
                const parts = name.split('/');
                const file = {name:parts.pop(), subfolder:[subfolder, ...parts].join('/'), type, group};
                row.onclick = () => { selection = file; picker.close(); };
                const item = document.createElement('div');
                item.className = 'studio-file-item';
                item.append(row);
                fileMenu(item, file, refresh, error => { path.textContent = error.message; });
                list.append(item);
            }
            if (!files.length) list.textContent = tr('저장된 파일이 없습니다.', 'No saved files.');
        } catch (error) {
            if (ticket === revision && !controller.signal.aborted) list.textContent = error.message;
        }
    }
    select.onchange = refresh;
    picker.querySelector('.compose-close').onclick = () => picker.close();
    const browse = picker.querySelector('[data-browse]');
    let native = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    browse.onclick = async () => {
        if (!native) { input.click(); return; }
        for (const control of [browse, select]) setDisabled(control, 'choosingFile');
        try {
            const response = await api.fetchApi('/humcomposer/storage/browse', {
                method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ kind: select.value, melodies, locale: tr('ko', 'en') }),
            });
            if (response.status === 204) return;
            if (!response.ok) throw Error((await response.json().catch(() => ({}))).error || 'HTTP ' + response.status);
            const name = decodeURIComponent(response.headers.get('X-Studio-Filename'));
            const blob = await response.blob();
            if (controller.signal.aborted) return;
            selection = { file: new File([blob], name, { type: blob.type }) };
            picker.close();
        } catch (error) {
            if (!controller.signal.aborted) {
                native = false;
                path.textContent = error.message + ' · ' + tr('다시 누르면 브라우저 파일 선택기를 엽니다.', 'Choose Browse again to use the browser file picker.');
            }
        } finally { for (const control of [browse, select]) setDisabled(control, null); }
    };
    input.onchange = () => { if (input.files[0]) { selection = { file: input.files[0] }; picker.close(); } };
    parent.append(picker);
    picker.showModal();
    void refresh();
    return new Promise(resolve => {
        const close = () => picker.close();
        signal.addEventListener('abort', close, { once: true });
        picker.addEventListener('close', () => {
            controller.abort();
            signal.removeEventListener('abort', close);
            picker.remove();
            resolve(signal.aborted ? null : selection);
        }, { once: true });
    });
}
