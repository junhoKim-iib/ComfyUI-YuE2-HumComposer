import { createMelodyFiles } from './files.mjs';
import { createMelodyMenu } from './menu.mjs';
import { mountHummingWorkspace } from './workspace.mjs?v=shared-menus';
import { beginStudioCapture, connectStudioRecorder, startStudioRecording, stopStudioRecording } from '../../humming_audio.js';
import { pickStudioFile } from '../files/picker.mjs?v=shared-menus';

export function mountStudioHumming(node, {
    app, api, host, session, graph, settings, queueInputs, melodies, transcripts, studioFiles, scores,
    projectName, outputUrl, confirmInterruption, runBusyReason, run, showPage,
    openProject, refreshVisibleMelodies, onSavingChange,
}) {
    const { shadow, dialog, tr, message, pauseSong } = host;
    const { getSignal } = session;
    const { targetNode } = graph;
    const { sourceWidget, request, transcribeWidget } = queueInputs;
    const { studioFileContext, pickerMenu, openFolder, deleteOneFile } = studioFiles;
    const { transcriptFor } = transcripts;
    const hummingEntries = melodies.entries;
    const { melodyDirectory, melodyUrl, storeMelody, deleteMelody } = createMelodyFiles(node, {
        api, tr, outputUrl, projectName, graphId: () => app.rootGraph.id, studioFileContext,
        melodies, renameScore: scores.renameScore, deleteOneFile,
    });

    const workspace = mountHummingWorkspace(shadow.getElementById('hum'), tr, {
        mountMelodyMenu, refreshDevices: settings.refreshDevices,
        pickAudio: async signal => pickStudioFile(dialog, 'melodies', await melodyDirectory(), tr, signal, pickerMenu),
        confirmInterruption,
        list: hummingEntries, busyReason: runBusyReason, onSavingChange,
        error: error => message(error, true),
        storageReason: melodies.storageReason,
        recordingReason: () => !targetNode('theme') && 'recordNode',
        transcriptionReason: () => !sourceWidget ? 'scoreSource' : !request ? 'requestInput' : (!transcribeWidget || !targetNode('theme-report')) && 'transcribeNode',
        record: options => startStudioRecording(targetNode('theme'), options),
        beginCapture: () => beginStudioCapture(targetNode('theme')),
        stopRecording: cancel => stopStudioRecording(targetNode('theme'), cancel),
        pauseSong,
        url: path => melodyUrl(path, hummingEntries().find(clip => clip.file === path)?.digest),
        fetch: (url, options) => fetch(url, options),
        upload: storeMelody,
        add: melodies.add, edit: melodies.edit, revision: melodies.revision,
        remove: melodies.remove, settings: melodies.settings,
        deleteFile: (entry, original) => deleteMelody(entry, original, getSignal()),
        transcribe: clip => run('transcribe', clip),
        transcript: clip => clip && transcriptFor(clip),
        previewTranscript: scores.previewTranscript,
        async editScore(clip) {
            if (transcriptFor(clip)?.abc && await showPage('abc')) scores.openMelodyTab(clip);
        },
    });

    function mountMelodyMenu(row, { humming = false, owner } = {}) {
        return createMelodyMenu(row, { humming, owner, tr,
            busy: runBusyReason, hasScore: (clip, project) => project ? clip.hasScore : transcriptFor(clip)?.abc?.trim(),
            run: runMelodyAction });
    }

    async function runMelodyAction(action, entry, owner) {
        const signal = getSignal();
        if (!signal || signal.aborted || runBusyReason()) return;
        try {
            if (action === 'folder') { await openFolder({kind:'input', path:entry.file}); return; }
            if (owner) {
                if (action === 'project') { await openProject(owner.path); return; }
                if (action === 'score') { await openProject(owner.path, { melodyToOpen: entry }); return; }
                // Apply edits in the owning graph so other projects keep their own clips and transcripts.
                const installed = await openProject(owner.path, { initialPage: 'library' });
                await installed?.actOnSavedMelody(owner.path, action, entry);
                return;
            }
            if (action === 'score') {
                if (await showPage('abc')) scores.openMelodyTab(entry);
                return;
            }
            if (action === 'rename' && session.page !== 'hum' && !await showPage('hum')) return;
            await workspace.melodyAction(action, entry, signal);
            if (!signal.aborted && (action === 'remove' || action === 'delete-file')) {
                refreshVisibleMelodies();
            }
        } catch (error) { if (!signal.aborted) message(error.message, true); }
    }

    async function actOnSavedMelody(path, action, listed) {
        if (!dialog.open || path !== node.properties.humcomposer_project_path) return;
        const clip = hummingEntries().find(item => item.id === listed.id && item.file === listed.file);
        if (!clip || (listed.digest && listed.digest !== clip.digest)) {
            message(tr('멜로디가 변경되었습니다. 다시 선택하세요.', 'The melody changed. Select it again.'), true);
            return;
        }
        await runMelodyAction(action, clip);
    }

    function mount() {
        const unmount = workspace.mount();
        const disconnect = connectStudioRecorder(targetNode('theme'), {
            state: workspace.captureState, take: workspace.captureTake, samples: workspace.captureSamples,
        });
        return () => {
            unmount();
            disconnect();
        };
    }

    return {
        mount, melodyUrl, mountMelodyMenu, actOnSavedMelody,
        saving: workspace.saving, activeTask: workspace.activeTask, pause: workspace.pause, refresh: workspace.refresh,
    };
}
