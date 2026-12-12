import { setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { projectPathTitle } from './content.mjs';

export function createDeletionReview({ tr, dialog, form, fields, errorText, make, previewRelated, setReviewReason }) {
    let reviewedPlan, checkedFiles, previewSequence = 0;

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

    function reset() {
        previewSequence++;
        reviewedPlan = undefined;
        checkedFiles = undefined;
    }

    function show(file, currentPath) {
        const panel = make('div', null, 'project-deletion-preview');
        panel.hidden = true;
        panel.setAttribute('aria-live', 'polite');
        fields.append(make('p', projectPathTitle(file.name)));
        if (file.path === currentPath) fields.append(make('small', tr('삭제하면 현재 작업도 닫힙니다. 저장하지 않은 변경 사항은 사라집니다.', 'Deleting closes the current project and discards unsaved edits.')));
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
    }

    function selection() {
        if (form.elements.deleteMode.value !== 'files') return { includeFiles: false };
        if (!reviewedPlan?.token) return;
        return { includeFiles: true, token: reviewedPlan.token, files: selectedDeletionFiles() };
    }

    function reviewConflict(plan) {
        checkedFiles = new Set(selectedDeletionFiles());
        renderDeletionPlan(fields.querySelector('.project-deletion-preview'), plan);
        reviewedPlan = plan;
    }

    return { reset, show, selection, reviewConflict };
}
