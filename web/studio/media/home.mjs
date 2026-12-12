import { formatStudioDate } from '../date.mjs';

export function mountStudioHome(shadow, node, { tr, message, getSignal, onCoverChange }) {
    const coverInput = shadow.querySelector('[data-cover-file]');
    const coverPicker = shadow.querySelector('[data-pick-cover]');
    const coverRemove = shadow.querySelector('[data-remove-cover]');
    let coverRequest = 0;

    function refreshCover() {
        const source = node.properties.humcomposer_album_cover;
        const present = typeof source === 'string' && (source.startsWith('data:image/webp;base64,') || source.startsWith('data:image/png;base64,'));
        const image = coverPicker.querySelector('img');
        if (present && image.getAttribute('src') !== source) image.src = source;
        if (!present) image.removeAttribute('src');
        image.hidden = !present;
        coverRemove.hidden = !present;
        coverPicker.querySelector('span').hidden = present;
        coverPicker.title = present ? tr('앨범 커버 교체','Replace album cover') : tr('앨범 커버 추가','Add album cover');
        coverPicker.setAttribute('aria-label', coverPicker.title);
    }

    function setCover(source) {
        if (source) node.properties.humcomposer_album_cover = source;
        else delete node.properties.humcomposer_album_cover;
        node.graph?.change();
        refreshCover();
        onCoverChange();
    }

    coverPicker.onclick = () => coverInput.click();
    coverRemove.onclick = () => {
        ++coverRequest;
        setCover('');
        coverPicker.focus();
    };
    coverInput.onchange = async () => {
        const file = coverInput.files[0];
        coverInput.value = '';
        const signal = getSignal();
        if (!file || !signal) return;
        const request = ++coverRequest;
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            message(tr('JPG, PNG 또는 WebP 이미지를 선택하세요.', 'Choose a JPG, PNG or WebP image.'), true);
            return;
        }
        let bitmap;
        try {
            bitmap = await createImageBitmap(file);
            if (signal.aborted || request !== coverRequest) return;
            const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            setCover(canvas.toDataURL('image/webp', 0.86));
        } catch {
            if (!signal.aborted && request === coverRequest)
                message(tr('이미지를 읽을 수 없습니다. 다른 파일을 선택하세요.', 'Could not read the image. Choose another file.'), true);
        } finally {
            bitmap?.close();
        }
    };

    return function renderCurrentProject({ name, modified, stages }) {
        refreshCover();
        shadow.querySelector('[data-home-title]').textContent = name;
        shadow.querySelector('[data-home-edited]').textContent = Number.isFinite(modified)
            ? tr('마지막 저장 ', 'Last saved ') + formatStudioDate(modified * 1000, 'medium')
            : tr('현재 열려 있는 프로젝트', 'Current project');
        const empty = node.properties.humcomposer_empty_workspace && !node.properties.humcomposer_project_path &&
            !node.properties.humcomposer_album_cover && !node.properties.humcomposer_song_title && !Object.values(stages).some(Boolean);
        shadow.querySelector('.current-project-body').hidden = Boolean(empty);
        shadow.querySelector('[data-home-empty]').hidden = !empty;
        for (const badge of shadow.querySelectorAll('[data-stage]')) {
            const value = stages[badge.dataset.stage];
            const count = typeof value === 'number';
            badge.textContent = count ? String(value) : '';
            badge.dataset.ready = String(Boolean(value));
            const state = count ? String(value) : value ? tr('준비됨','Ready') : tr('비어 있음','Empty');
            const button = badge.parentElement;
            button.title = button.querySelector('span').textContent + ' · ' + state;
            button.setAttribute('aria-label', button.title);
        }
    };
}
