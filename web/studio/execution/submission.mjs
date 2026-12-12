import { createRunInputPreparer, planStudioRun } from './inputs.mjs';

export function createRunSubmission({
    app, api, graph, jobs, tabs, generation, queueInputs, requestScore, ensureSongOrigin,
    getSignal, runBusyReason, tr, message,
}) {
    const { sourceWidget, sourceAbcWidget, cotWidget, request } = queueInputs;
    const prepareRunInputs = createRunInputPreparer({
        api, requestScore, tabs, tr, sourceAbcWidget, ensureSongOrigin,
        getDurationLimit: () => graph.inputValue('music-generation', 'max_duration'),
    });

    return async function run(action, clip, composition) {
        const signal = getSignal();
        if (!signal || signal.aborted || runBusyReason()) return;
        const { stage, source, roles, scoreKey } = planStudioRun(action, generation.source);
        const melodyOnly = cotWidget?.value === 'melody';
        if (source === 'text' && action === 'diagnostics') {
            message(tr('이 작업에는 악보가 필요합니다. Generate에서 악보를 선택하세요.',
                'Select a score in Generate to run diagnostics.'), true);
            return;
        }
        const queueNodeIds = roles.map(graph.executionId).filter(id => id !== undefined);
        if (!queueNodeIds.length || !request || !sourceWidget) {
            message(tr('작업에 필요한 노드를 찾을 수 없습니다.','This workflow is missing an output node.'), true);
            return;
        }
        const id = crypto.randomUUID();
        const active = { id, action, stage, source, clip, cancelRequested: false, signal, preparation: new AbortController() };
        if (action === 'text-score' || action === 'compose-score') active.scoreName = composition?.scoreName;
        if (action === 'compose-score') {
            active.destination = tabs.captureDestination();
        }
        await jobs.submit(active, async canSubmit => {
            const inputs = await prepareRunInputs(active, scoreKey, melodyOnly, composition, canSubmit);
            if (!inputs || !canSubmit()) return;
            // Once queuePrompt starts, cancellation must wait for the server to accept this ID.
            active.preparation = null;
            message(tr('실행을 대기 중입니다.','Waiting in queue.'));
            const accepted = await queueInputs.withSubmission(inputs,
                () => app.queuePrompt(0, 1, { queueNodeIds }));
            if (jobs.current !== active) return;
            if (!accepted) {
                const detail = Object.values(app.extensionManager?.lastNodeErrors ?? {}).flatMap(entry =>
                    (entry.errors ?? []).map(error => error.details || error.message)).filter(Boolean).join('\n');
                throw Error(detail || tr('실행할 수 없습니다. 입력값과 ComfyUI 오류를 확인하세요.','Check the inputs and the ComfyUI error.'));
            }
        });
    };
}
