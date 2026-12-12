import { transcriptKey, storedTranscript } from '../workflow/content.mjs';

export function createTranscriptStore(node, { entries: getEntries, requestScore, signal, onCount }) {
    // Timeline and error details belong to this session, not the workflow schema.
    const cache = new Map();
    const requests = new Map();

    function transcriptFor(entry) {
        return cache.get(transcriptKey(entry)) ?? storedTranscript(node.properties.humcomposer_transcripts, entry);
    }

    function saveTranscript(key, transcript) {
        const sourceFile = transcript.sourceFile ?? node.properties.humcomposer_transcripts?.[key]?.sourceFile
            ?? getEntries().find(clip => transcriptKey(clip) === key)?.file;
        transcript = { ...transcript, sourceFile };
        requests.delete(key);
        cache.set(key, transcript);
        node.properties.humcomposer_transcripts ??= {};
        node.properties.humcomposer_transcripts[key] = { abc: transcript.abc, bars: transcript.bars, generatedAbc: transcript.generatedAbc, savedPath: transcript.savedPath,
            sourceFile, ...(transcript.useScoreTitle ? { useScoreTitle: true } : {}) };
        node.graph?.change();
    }

    function restoreTranscript(key, original) {
        // Discard edits to the score, but keep any file renames or deletions made while the tab was open.
        const current = cache.get(key) ?? node.properties.humcomposer_transcripts?.[key] ?? original;
        saveTranscript(key, { ...original, savedPath: current.savedPath, sourceFile: current.sourceFile });
    }

    function identifyMelodyRecords(entry) {
        const records = node.properties.humcomposer_transcripts ?? {};
        for (const key of new Set([entry.id, transcriptKey(entry)])) {
            if (!Object.hasOwn(records, key)) continue;
            const record = records[key];
            if (record && !record.sourceFile) {
                records[key] = { ...(typeof record === 'string' ? { abc: record } : record), sourceFile: entry.file };
                node.graph?.change();
            }
        }
    }

    function linkedMelodyRecords(file) {
        const entries = getEntries();
        const keys = new Set(['audio:' + file, ...entries.filter(clip => clip.file === file).map(transcriptKey)]);
        const records = node.properties.humcomposer_transcripts ?? {};
        for (const clip of entries) {
            if (clip.file === file && Object.hasOwn(records, clip.id) && (!records[clip.id]?.sourceFile || records[clip.id].sourceFile === file)) {
                keys.add(clip.id);
            }
        }
        for (const [key, record] of Object.entries(records)) {
            if (key.startsWith('[')) {
                try { if (JSON.parse(key)[0] === file) keys.add(key); } catch { /* Not a legacy melody key. */ }
            } else if (record?.sourceFile === file && !entries.some(clip => transcriptKey(clip) === key && clip.file !== file)) {
                keys.add(key);
            }
        }
        return { melodyKeys: [...keys], transcriptionPaths: [...new Set([...keys].map(key => records[key]?.savedPath).filter(Boolean))] };
    }

    async function loadBarCount(entry, transcript, notify = onCount) {
        const key = transcriptKey(entry);
        const abc = transcript.abc;
        const session = signal();
        const pending = requests.get(key);
        if (session?.aborted || (pending?.abc === abc && pending.signal === session)) return;
        const request = { abc, signal: session };
        requests.set(key, request);
        let result, failure, currentRequest;
        try {
            result = await requestScore({ action: 'measure_count', abc }, session);
        } catch (error) {
            if (error.name === 'AbortError') return;
            failure = error;
        } finally {
            currentRequest = requests.get(key) === request;
            if (currentRequest) requests.delete(key);
        }
        if (!currentRequest || session?.aborted) return;
        const current = transcriptFor(entry);
        if (current?.abc !== abc || current.bars != null) return;
        if (failure) cache.set(key, { ...current, countError: failure.message });
        else saveTranscript(key, { ...current, bars: result.bars });
        notify(entry);
    }

    function remove(key) {
        requests.delete(key);
        cache.delete(key);
        delete node.properties.humcomposer_transcripts?.[key];
    }

    function clear() {
        requests.clear();
        cache.clear();
    }

    return {
        transcriptFor, saveTranscript, restoreTranscript, loadBarCount, identifyMelodyRecords, linkedMelodyRecords, remove, clear,
        get: key => cache.get(key) ?? node.properties.humcomposer_transcripts?.[key],
        cachePreview: (key, value) => cache.set(key, value),
        values: () => cache.values(),
    };
}
