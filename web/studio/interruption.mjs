export function createInterruptionDialog({ shadow, tr }, { getSignal }) {
    const interruptDialog = shadow.querySelector('.interrupt-task-dialog');
    return function confirmInterruption(task, action) {
        if (!getSignal() || interruptDialog.open) return Promise.resolve(false);
        interruptDialog.querySelector('p').textContent = tr(
            `진행 중인 작업(${task})을 취소하고 ‘${action}’ 동작을 진행할까요?`,
            `Continuing with “${action}” will stop the current task (${task}).`);
        interruptDialog.returnValue = 'stay';
        const answer = new Promise(resolve => interruptDialog.addEventListener('close',
            () => resolve(interruptDialog.returnValue === 'interrupt'), { once: true }));
        interruptDialog.showModal();
        interruptDialog.querySelector('[value="stay"]').focus();
        return answer;
    };
}

export function createLeaveGuard({ tr, session, jobs, humming, message, confirmInterruption }) {
    const { getSignal } = session;
    return async function allowLeaving(action, includeJob = true) {
        if (session.page === 'hum' && humming.saving()) {
            message(tr('멜로디 파일 저장이 끝나면 다시 시도하세요.', 'Try again when the melody file has finished saving.'));
            return false;
        }
        const active = includeJob ? jobs.current : null;
        const tasks = [];
        if (active) {
            if (active.action === 'diagnostics') tasks.push(tr('악보 분석', 'Score analysis'));
            else if (['transcribe', 'song-transcription'].includes(active.stage)) tasks.push(tr('채보', 'Transcription'));
            else if (active.stage === 'audio') tasks.push(tr('곡 생성', 'Music generation'));
            else tasks.push(tr('악보 생성', 'Score generation'));
        }
        const localTask = session.page === 'hum' && humming.activeTask();
        if (localTask) tasks.push(localTask);
        if (!tasks.length) return true;
        const signal = getSignal();
        if (!await confirmInterruption(tasks.join(' · '), action) || signal !== getSignal()) return false;
        if (active && jobs.current === active && !await jobs.cancel(active)) return false;
        return signal === getSignal() && (!includeJob || !jobs.current);
    };
}
