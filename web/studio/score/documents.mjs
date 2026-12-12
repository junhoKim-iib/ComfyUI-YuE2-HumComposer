import { t } from '../../i18n.mjs?v=20261211-studio';
import { playbackTimeline } from '../../score/playback.mjs?v=20261211-studio';
import { compositionReason, songLabel } from '../media/presentation.mjs';
import { transcriptKey } from '../workflow/content.mjs';

const maxScoreBytes = 8_000_000;

function previewData(score) {
    const bars = Math.max(0, ...score.voices.map(voice => voice.measures.length));
    return { timeline: playbackTimeline(score), bars };
}

export function createScoreDocuments(node, {
    api, tr, message, tabs, transcripts, requestScore, outputUrl, pickFile,
    getSignal, isBusy, isInserting, isScorePage, showPage, inputs,
}) {
    const { currentEditor, makeTab, selectTab, loadFileTab, attachTabEditor, openSourceScore } = tabs;
    const { transcriptFor, saveTranscript } = transcripts;

    function rememberScore(value) {
        if (!value) return;
        node.properties.humcomposer_score_files = [...new Set([...(node.properties.humcomposer_score_files || []), value])];
        node.graph?.change();
    }

    function renameScore(oldPath, newPath) {
        const props = node.properties;
        for (const record of Object.values(props.humcomposer_open_scores ?? {}))
            if (record.savedPath === oldPath) record.savedPath = newPath;
        for (const [key, record] of Object.entries(props.humcomposer_transcripts ?? {}))
            if (record.savedPath === oldPath) saveTranscript(key, {...transcripts.get(key), savedPath:newPath});
        if (props.humcomposer_final_score_path === oldPath) props.humcomposer_final_score_path = newPath;
        if (props.humcomposer_score_files) props.humcomposer_score_files = props.humcomposer_score_files.map(path =>
            path === oldPath ? newPath : path);
    }

    function forgetFiles(paths) {
        const props = node.properties;
        if (Array.isArray(props.humcomposer_score_files)) {
            props.humcomposer_score_files = props.humcomposer_score_files.filter(path => !paths.has(path));
        }
        if (paths.has(props.humcomposer_final_score_path)) delete props.humcomposer_final_score_path;
        for (const record of [...Object.values(props.humcomposer_open_scores ?? {}),
            ...Object.values(props.humcomposer_transcripts ?? {}), ...transcripts.values(),
            ...tabs.openTabKeys().map(key => tabs.getTab(key)?.originalMelody)]) {
            if (paths.has(record?.savedPath)) delete record.savedPath;
        }
        if (paths.size && isScorePage()) selectTab(tabs.activeKey);
    }

    async function previewTranscript(abc, signal) {
        return previewData(await requestScore({ action: 'preview', abc }, signal));
    }

    function startScoreInTab(key, name, abc) {
        if (key === 'final') {
            openSourceScore(abc);
            node.properties.humcomposer_final_edited = true;
        } else {
            loadFileTab(key, { name, group: 'scores', edited: true, useScoreTitle: true }, abc);
            selectTab(key);
        }
        currentEditor()?.setEditing(true);
        node.graph?.change();
        inputs();
    }

    function openMelodyTab(entry) {
        if (!entry || isInserting()) return;
        const key = transcriptKey(entry);
        const transcript = transcriptFor(entry);
        if (!transcript?.abc) return;
        if (!tabs.getTab(key)) {
            const tab = makeTab(key, entry.label);
            tab.originalMelody = transcript.generatedAbc ? { ...transcript, abc: transcript.generatedAbc } : transcript;
            tab.host.addEventListener('scorepreview', ({ detail }) => {
                const current = transcriptFor(entry);
                if (current?.abc !== detail.source) return;
                const updated = { ...current, ...previewData(detail) };
                if (updated.bars !== current.bars) saveTranscript(key, updated);
                else transcripts.cachePreview(key, updated);
            });
            attachTabEditor(key, transcript.abc, abc => {
                const current = transcriptFor(entry);
                if (current?.abc !== abc) saveTranscript(key, { abc, generatedAbc: current?.generatedAbc, useScoreTitle: current?.useScoreTitle, savedPath:current?.savedPath });
            });
        }
        selectTab(key);
    }

    function scoreAvailability(song) {
        const reason = compositionReason(song);
        return reason ? t('disabled.' + reason) : tr('생성에 사용한 악보 열기','Open input score');
    }

    async function openSongScore(song, kind = 'composition') {
        const signal = getSignal();
        if (isBusy() || !song || !signal) return;
        const composition = kind === 'composition';
        if (composition && !song.hasCompositionScore) throw Error(scoreAvailability(song));
        const key = (composition ? 'composition:' : 'recording:') + song.id;
        let abc;
        if (!tabs.getTab(key)) {
            const endpoint = composition ? 'song-score' : 'song-transcription';
            const response = await api.fetchApi('/humcomposer/' + endpoint + '?' + new URLSearchParams({ id: song.id }), { signal, cache: 'no-store' });
            if (!response.ok) throw Error(tr('저장된 악보를 열 수 없습니다.','Could not open the saved score.'));
            abc = await response.text();
            if (signal.aborted) return;
        }
        if (!await showPage('abc') || signal.aborted || getSignal() !== signal) return;
        if (!tabs.getTab(key)) {
            if (abc === undefined) return;
            const name = (composition ? tr('작곡 악보','Composition') : tr('채보 악보','Transcription')) + ' · ' + songLabel(song);
            makeTab(key, name);
            loadFileTab(key, { name }, abc);
        }
        selectTab(key);
    }

    async function readScoreFile(item, signal) {
        let blob = item.file;
        if (!blob) {
            const url = outputUrl({ filename: item.name, subfolder: item.subfolder, type: item.type });
            const response = await fetch(url, { signal, cache: 'no-store' });
            if (!response.ok) throw Error(`HTTP ${response.status}`);
            if (Number(response.headers.get('Content-Length')) > maxScoreBytes) throw Error(tr('ABC 파일이 너무 큽니다.', 'The ABC file is too large.'));
            blob = await response.blob();
        }
        if (blob.size > maxScoreBytes) throw Error(tr('ABC 파일이 너무 큽니다.', 'The ABC file is too large.'));
        const abc = await blob.text();
        if (!abc.trim()) throw Error(tr('선택한 ABC 파일이 비어 있습니다.', 'The selected ABC file is empty.'));
        return abc;
    }

    async function openScoreFile(sourceTab = tabs.activeKey, emptyTab = false) {
        const signal = getSignal();
        if (!signal || isInserting()) return;
        const tab = tabs.getTab(sourceTab);
        const storedGroup = sourceTab === 'final' ? node.properties.humcomposer_final_score_group :
            node.properties.humcomposer_open_scores?.[sourceTab]?.group;
        const group = storedGroup || (sourceTab.startsWith('composition:') ? 'inputScores' :
            sourceTab.startsWith('recording:') ? 'songTranscriptions' : tab?.originalMelody ? 'transcriptions' : 'scores');
        try {
            const item = await pickFile(group, signal);
            if (!item || signal.aborted) return;
            const abc = await readScoreFile(item, signal);
            if (signal.aborted || tabs.activeKey !== sourceTab || !isScorePage()) return;
            const savedPath = item.file ? undefined : item.subfolder + '/' + item.name;
            rememberScore(savedPath);
            const file = { name: item.file?.name ?? item.name, group: item.group, savedPath };
            if (sourceTab === 'final') {
                openSourceScore(abc, file.name, file.group, file.savedPath);
            } else {
                const key = emptyTab ? sourceTab : crypto.randomUUID();
                if (!emptyTab) makeTab(key, file.name);
                currentEditor()?.closeOverview();
                loadFileTab(key, file, abc);
                selectTab(key);
            }
            inputs();
        } catch (error) {
            if (!signal.aborted) message(error.message, true);
        }
    }

    return {
        rememberScore, renameScore, forgetFiles, previewTranscript, startScoreInTab, openMelodyTab,
        scoreAvailability, openSongScore, readScoreFile, openScoreFile,
    };
}
