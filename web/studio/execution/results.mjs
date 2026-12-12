import { withScoreTitle } from '../../score/editor.mjs?v=20261211-studio';
import { transcriptKey } from '../workflow/content.mjs';

export function createRunResultHandler(node, {
    jobs, executionId, catalog, tabs, scores, transcripts, requestScore, tr, message,
    isOpen, showPage, inputs, missingSavePath,
}) {
    const { readRunOutput } = jobs;
    const { makeTab, loadFileTab, currentEditor, selectTab } = tabs;
    const { rememberScore, previewTranscript, readScoreFile } = scores;
    const { transcriptFor, saveTranscript } = transcripts;

    async function finishTranscription(active) {
        const { signal } = active;
        const outputId = executionId('theme-report');
        const saved = await readRunOutput(active, outputs => {
            const abc = outputs[outputId]?.text?.[0];
            const archive = Object.values(outputs).find(output => output.saved_transcription_path?.[0]);
            const path = archive?.saved_transcription_path[0];
            return typeof abc === 'string' && abc.trim() && path && { abc, path, relative: archive.saved_transcription_relative?.[0] };
        });
        if (!saved || !jobs.live(active)) return;
        const { abc, path } = saved;
        const notice = tr('허밍 채보 악보를 저장했습니다.', 'Humming transcription saved.') + '\n' + path;
        const key = transcriptKey(active.clip);
        const transcript = { abc, generatedAbc: abc, savedPath:saved.relative, sourceFile:active.clip.file };
        rememberScore(saved.relative);
        try {
            Object.assign(transcript, await previewTranscript(abc, signal));
        } catch (error) {
            if (!jobs.live(active)) return;
            message(notice + '\n' + tr('피아노 롤을 열 수 없습니다. ', 'Could not load the piano roll. ') + error.message, true);
            transcript.previewError = error.message;
        }
        const tab = tabs.getTab(key);
        await tab?.view?.whenEditsSettled();
        if (!jobs.live(active)) return;
        const previous = transcriptFor(active.clip);
        const draft = tab?.view?.getDraft() ?? previous?.abc;
        // Old projects have no generated baseline. Preserve ambiguous drafts as well.
        if (typeof draft === 'string' && draft !== abc && draft !== previous?.generatedAbc) {
            const copy = crypto.randomUUID();
            const name = active.clip.label + tr(' (편집본)', ' (edited)');
            makeTab(copy, name);
            loadFileTab(copy, { name, group: 'scores', edited: true }, draft);
            if (tabs.activeKey === key) selectTab(copy);
        }
        saveTranscript(key, transcript);
        if (tab) tab.originalMelody = transcript;
        if (tab && tab.view.getDraft() !== abc) tab.view.loadDraft(abc);
        if (!transcript.previewError) message(notice);
    }

    async function openCreatedPromptScore(active) {
        const { signal } = active;
        try {
            if (signal.aborted || active.cancelRequested) return;
            // Execution history also covers a missed composer output event.
            active.scoreOutput ??= await readRunOutput(active, outputs =>
                Object.values(outputs).find(output => output.saved_score_path?.[0] && output.saved_file_paths?.[0]));
            if (!jobs.live(active)) return;
            const path = active.scoreOutput.saved_score_path[0];
            rememberScore(path);
            const parts = path.split('/');
            const name = parts.pop();
            const abc = await readScoreFile({ name, subfolder: parts.join('/'), type: 'output' }, signal);
            if (!jobs.live(active) || !isOpen()) return;
            const key = crypto.randomUUID();
            makeTab(key, name);
            loadFileTab(key, { name, group: 'scores', savedPath:path }, abc);
            currentEditor()?.closeOverview();
            selectTab(key);
            showPage('abc');
            message(tr('악보를 저장했습니다.', 'Score saved.') + '\n' + active.scoreOutput.saved_file_paths[0]);
        } catch (error) {
            if (!signal.aborted && jobs.current === active)
                message(tr('생성한 악보를 열 수 없습니다. ', 'Could not open the generated score. ') +
                    [error.message, active.scoreOutput?.saved_file_paths?.[0]].filter(Boolean).join('\n'), true);
        }
    }

    async function finishScoreResult(active) {
        const { signal } = active;
        const outputId = executionId('base-abc');
        const generated = await readRunOutput(active, outputs => {
            const text = outputs[outputId]?.text?.[0];
            return typeof text === 'string' && text.trim() ? text : undefined;
        }, () => Error(tr('생성된 악보를 불러오지 못했습니다.', 'Could not load the generated score.')));
        if (!generated || !jobs.live(active)) return;
        const abc = active.scoreName ? withScoreTitle(generated, active.scoreName) : generated;
        const archive = await requestScore({ action: 'archive_confirmed_score', abc, run_id: active.id }, signal);
        if (!archive.path || !archive.absolute_path) throw missingSavePath();
        if (!signal.aborted) rememberScore(archive.path);
        if (!jobs.live(active)) return;
        const applied = tabs.applyComposition({ destination: active.destination,
            continuing: active.action === 'continue-score', sourceName: active.sourceName,
            useScoreTitle: Boolean(active.scoreName), path: archive.path, abc });
        if (!applied) {
            message(tr('생성 중 악보가 변경되어 편집 내용을 유지했습니다. 새 악보는 출력 폴더에 저장했습니다.',
                'The score changed during generation. Your edits were kept and the new score was saved in the output folder.') + '\n' + archive.absolute_path);
            return;
        }
        inputs();
        message([tr('새 악보를 생성했습니다.', 'New score generated.'), archive.absolute_path].join('\n'));
    }

    async function finishGeneratedSong(active) {
        const id = executionId('audio');
        const output = active.audioOutput ?? await readRunOutput(active, outputs => outputs[id]);
        if (!jobs.live(active)) return;
        const files = output?.audio;
        const paths = output?.saved_file_paths;
        if (!Array.isArray(files) || !files.length || !Array.isArray(paths) || paths.length !== files.length ||
            !files.every(file => file.type === 'output' && file.filename) || !paths.every(path => typeof path === 'string' && path))
            throw missingSavePath();
        catalog.generated(files);
        const relative = files.map(file => [file.subfolder, file.filename].join('/'));
        node.properties.humcomposer_song_files = [...new Set([...(node.properties.humcomposer_song_files ?? []), ...relative])];
        const heading = files.length === 1 ? tr('곡을 저장했습니다.', 'Song saved.') :
            tr(`테이크 ${files.length}개를 저장했습니다.`, `Saved ${files.length} takes.`);
        message([heading, ...paths].join('\n'));
    }

    return function completeRun(active) {
        if (active.action === 'text-score') return openCreatedPromptScore(active);
        if (active.stage === 'compose') return finishScoreResult(active);
        if (active.stage === 'transcribe') return finishTranscription(active);
        if (active.action === 'generate-audio') return finishGeneratedSong(active);
        if (active.stage !== 'song-transcription') message(tr('완료', 'Complete'));
    };
}
