import { appendActionMenu, setActionIcon } from '../files/menu.mjs';
import { setDisabled, setControlTitle } from '../../i18n.mjs?v=20261211-studio';

const commands = [
    ['score', 'abc', '채보 악보 열기', 'Open transcribed score'],
    ['rename', 'text', '이름 변경', 'Rename'],
    ['folder', 'folder', '폴더에서 열기', 'Open in folder'],
    ['export', 'download', 'WAV 내보내기', 'Export WAV'],
    ['remove', 'minus', '목록에서 빼기 (파일 유지)', 'Remove from list (keep file)'],
    ['delete-file', 'trash', '파일 삭제', 'Delete file'],
    ['project', 'projects', '프로젝트 열기', 'Open project'],
];

export function createMelodyMenu(row, { tr, hasScore, run, busy, humming, owner }) {
    let entry;
    const items = [];
    for (const [name, icon, ko, en] of commands) {
        if (name === 'project' && !owner) continue;
        const button = setActionIcon(document.createElement('button'), icon, tr(ko, en));
        button.type = 'button';
        button.dataset.melodyAction = name;
        button.onclick = () => { if (!button.disabled && !busy()) void run(name, entry, owner); };
        items.push({ name, button, ko, en });
    }
    const more = appendActionMenu(row, tr('멜로디 옵션','Melody options'), items.map(item => item.button));
    if (humming) {
        more.dataset.humMore = '';
        more.classList.add('project-more');
        more.popoverTargetElement.classList.add('humming-melody-menu');
    }
    return (clip, blocked, draft = false) => {
        entry = clip;
        const title = tr('멜로디 옵션','Melody options') + ' · ' + clip.label;
        more.setAttribute('aria-label', title);
        setControlTitle(more, title);
        setDisabled(more, blocked || busy());
        if (more.disabled && more.popoverTargetElement.matches(':popover-open')) more.popoverTargetElement.hidePopover();
        for (const { name, button, ko, en } of items) {
            let reason;
            if (name === 'score' && (draft || !hasScore(clip, owner))) reason = 'transcribeFirst';
            if (name === 'folder' && typeof clip.file !== 'string') reason = 'melodyFile';
            if (['remove', 'delete-file'].includes(name) && draft) reason = 'pendingTake';
            if (name !== 'rename' && !clip.file) reason = 'melodyFile';
            setDisabled(button, reason);
            const label = tr(ko, en);
            if (button.getAttribute('aria-label') !== label) {
                button.setAttribute('aria-label', label);
                setControlTitle(button, label);
                button.lastChild.textContent = label;
            }
        }
    };
}
