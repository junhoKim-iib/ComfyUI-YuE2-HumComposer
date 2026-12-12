import { downloadBlob } from '../files/actions.mjs';
import { melodyStem } from './files.mjs';
import { editChannels, encodeWav } from '../../audio/humming_dsp.mjs?v=score-notes';

const channels = buffer => Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));

export function createMelodyEditing(playback, { upload, edit, add, fetch: fetchAudio, url }) {
    const history = new Map();

    function availability(entry) {
        const edits = history.get(entry?.id);
        if (edits) return { undo: edits.index > 0, redo: edits.index + 1 < edits.files.length };
        return { undo: entry?.version > 0, redo: entry?.version + 1 < entry?.history?.length };
    }

    function render(operation) {
        const { audio, start, end } = playback;
        const edited = editChannels(channels(audio), audio.sampleRate, operation, start, end);
        return edited && encodeWav(edited, audio.sampleRate);
    }

    async function asWav(file, signal) {
        if (file instanceof Blob) {
            const header = await file.slice(0, 12).text();
            if (header.startsWith('RIFF') && header.endsWith('WAVE')) return file;
        }
        const buffer = await playback.decodeMelody(file, signal);
        return encodeWav(channels(buffer), buffer.sampleRate);
    }

    async function save(file, label, entry, kind, signal, direction = 0) {
        const wav = await asWav(file, signal);
        const original = playback.fileFor(entry);
        let edits = history.get(entry?.id);
        if (entry && !edits) {
            edits = { files: [await asWav(original ?? entry.file, signal)], index: 0 };
        }
        if (entry && !entry.digest && entry.kind !== 'take') label = melodyStem(label);
        signal.throwIfAborted();
        const saved = await upload(wav, label, entry, signal, false, original);
        signal.throwIfAborted();
        if (!entry) return add(saved.file, saved.label, kind, saved.digest);

        // Only advance undo/redo once both the WAV and its workflow entry are saved.
        const id = edit(entry, saved);
        if (direction) edits.index += direction;
        else {
            edits.files.splice(edits.index + 1, Infinity, wav);
            edits.index++;
        }
        if (id !== entry.id) history.delete(entry.id);
        history.set(id, edits);
        return id;
    }

    async function rename(entry, label, signal) {
        const saved = await upload(() => asWav(entry.file, signal), label, entry, signal, true, playback.fileFor(entry));
        signal.throwIfAborted();
        const id = edit(entry, saved);
        if (id !== entry.id && history.has(entry.id)) {
            history.set(id, history.get(entry.id));
            history.delete(entry.id);
        }
        return id;
    }

    async function exportWav(entry, signal) {
        let wav;
        if (entry.kind === 'take') {
            if (entry.file instanceof Blob) wav = entry.file;
            else {
                const response = await fetchAudio(url(entry.file), { signal });
                if (!response.ok) throw Error(`HTTP ${response.status}`);
                wav = await response.blob();
            }
        } else {
            const buffer = playback.audioFor(entry) ?? await playback.decodeMelody(entry.file, signal);
            wav = encodeWav(channels(buffer), buffer.sampleRate);
        }
        if (signal.aborted) return;
        downloadBlob(wav, (entry.kind === 'take' ? entry.label : entry.label.replace(/\.[^.]+$/, '')) + '.wav', 1000);
    }

    function revision(entry, direction) {
        const edits = history.get(entry.id);
        return edits && edits.files[edits.index + direction];
    }

    return { availability, render, save, rename, exportWav, revision, forget: id => history.delete(id) };
}
