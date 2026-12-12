export const scoreReports = ['generated-score', 'generation-report', 'composition-report', 'key-report', 'harmony-report',
    'theme-report', 'intro-report', 'bridge-report'];
export const diagnostics = [...scoreReports, 'base-abc', 'draft-report', 'editor', 'validate', 'audio'];

export function planStudioRun(action, selectedScoreKey) {
    switch (action) {
        case 'compose-score':
        case 'continue-score':
            return { stage: 'compose', source: 'text', roles: ['base-abc'] };
        case 'transcribe':
        case 'song-transcription':
            return { stage: action, source: 'humming', roles: ['theme-report'] };
    }
    if (action.endsWith('-score')) return { stage: 'score', source: 'text', roles: scoreReports };
    return { stage: 'audio', source: selectedScoreKey ? 'abc' : 'text', scoreKey: selectedScoreKey,
        roles: action === 'diagnostics' ? diagnostics : ['audio'] };
}

export function createRunInputPreparer({ api, requestScore, tabs, tr, sourceAbcWidget, getDurationLimit, ensureSongOrigin }) {
    async function readAudioScore(action, scoreKey, melodyOnly, signal) {
        let abc;
        if (scoreKey) {
            await tabs.editorFor(scoreKey)?.whenEditsSettled();
            signal.throwIfAborted();
            abc = tabs.tabAbc(scoreKey);
            if (!abc.trim() || !sourceAbcWidget) {
                throw Error(tr('선택한 악보를 불러올 수 없습니다.', 'Could not load the selected score.'));
            }
        }
        if (action === 'generate-audio') {
            const info = await api.fetchApi('/object_info/YuE2StudioSaveSong', { signal });
            if (!info.ok || !(await info.json()).YuE2StudioSaveSong) {
                throw Error(tr('음원 저장 기능을 활성화하려면 ComfyUI 서버를 재시작하세요.', 'Restart ComfyUI to enable song saving.'));
            }
        }
        if (scoreKey) {
            const result = await requestScore({ action: 'check_score', abc }, signal);
            if (melodyOnly && result.hasChords) {
                throw Error(tr('코드 진행을 유지하려면 생성 방식에서 멜로디와 코드를 선택하세요.',
                    'Choose Melody and chords as the generation mode to keep the chord progression.'));
            }
        }
        return abc;
    }

    return async function prepareRunInputs(active, scoreKey, melodyOnly, composition, canSubmit) {
        const { action, stage, source, id } = active;
        const signal = AbortSignal.any([active.signal, active.preparation.signal]);
        const inputs = { source, id };
        if (stage === 'audio') inputs.abc = await readAudioScore(action, scoreKey, melodyOnly, signal);
        if (!canSubmit(true)) return;

        switch (action) {
            case 'generate-audio':
                await ensureSongOrigin(signal);
                break;
            case 'continue-score': {
                const { sourceTab, mode } = composition;
                await tabs.editorFor(sourceTab)?.whenEditsSettled();
                if (!canSubmit()) return;
                const prefix = tabs.tabAbc(sourceTab);
                if (!prefix.trim()) throw Error(tr('이어 쓸 악보가 비어 있습니다.', 'The score to continue is empty.'));
                active.sourceName = tabs.tabName(sourceTab);
                inputs.composition = JSON.stringify({ prefix, mode, durationLimit: getDurationLimit() });
                break;
            }
            case 'compose-score':
                inputs.composition = JSON.stringify({ prefix: composition.prefix, mode: composition.mode });
                break;
            case 'transcribe':
                inputs.transcription = active.clip.id;
                break;
            case 'song-transcription':
                inputs.transcription = 'song:' + active.clip.id;
                break;
        }
        return inputs;
    };
}
