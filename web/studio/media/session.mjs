import { mountStudioHome } from './home.mjs';
import { createProjectSongs, mountMediaLibrary } from './library.mjs';
import { mountResultPlayer } from './player.mjs';
import { createSongCatalog } from './catalog.mjs';
import { scoreReports } from '../execution/inputs.mjs';

export function mountStudioMedia(node, {
    api, host, session, graph, score, melodies, humming, studioFiles, recovery,
    outputUrl, projectName, jobActive, showPage, run,
    projectFiles, projectActionReason, openProject, renderProjects, refreshProjectHeader,
}) {
    const { shadow, dialog, tr, message } = host;
    const { getSignal } = session;
    const { result, inputValue } = graph;
    const { tabs, scores, scoreDialogs } = score;
    const { openTabKeys, tabAbc } = tabs;
    const { openSongScore, scoreAvailability } = scores;
    const { openFolder, folderAction, deleteOneFile } = studioFiles;
    const { melodyUrl, mountMelodyMenu } = humming;
    const hummingEntries = melodies.entries;
    const catalog = createSongCatalog(outputUrl);
    const projectSongs = createProjectSongs(node, { api, catalog, outputUrl });
    const reports = shadow.querySelector('[data-reports]');

    function refreshVisibleMelodies() {
        if (session.page === 'home') refreshHomeMelodies();
        if (session.page === 'library') renderMediaLibrary();
    }

    const renderCurrentProject = mountStudioHome(shadow, node, {
        tr, message, getSignal,
        onCoverChange() {
            refreshProjectHeader();
            renderSongLists();
            if (!catalog.loaded) outputs();
        },
    });

    function refreshCurrentProject(output = currentOutputUrl()) {
        const file = projectFiles().find(file => file.path === node.properties.humcomposer_project_path);
        renderCurrentProject({
            name: projectName(), modified: file?.modified,
            stages: {
                text: Boolean(inputValue('style','value')?.trim() || inputValue('lyrics','value')?.trim()),
                hum: hummingEntries().length, abc: openTabKeys().some(key => tabAbc(key).trim()),
                generate: Boolean(output),
            },
        });
    }

    async function applyDeletion(result, transcriptKeys = []) {
        for (const key of transcriptKeys) score.removeTranscript(key);
        const deletedInputs = new Set(result.inputs), deletedOutputs = new Set(result.outputs);
        melodies.forgetFiles(deletedInputs);
        const songs = node.properties.humcomposer_song_files;
        if (Array.isArray(songs)) node.properties.humcomposer_song_files = songs.filter(path => !deletedOutputs.has(path));
        scores.forgetFiles(deletedOutputs);
        const deletedAudioUrls = catalog.forgetFiles(deletedInputs, deletedOutputs);
        playback.forget(deletedAudioUrls);
        node.graph?.change();
        renderSongLists();
        if (!catalog.loaded) { outputs(); refreshPlayer(); }
        await mediaLibrary.refreshSongs();
    }

    function renderSongLists(records) {
        projectSongs.indexProjects(projectFiles().length, records);
        if (session.page === 'projects') renderProjects();
        if (session.page === 'library') renderMediaLibrary(!catalog.loaded);
        if (!catalog.loaded) return;
        mediaLibrary.renderRecentSongs();
        outputs();
        refreshPlayer();
    }

    const playback = mountResultPlayer(shadow, {
        tr, message, player: host.player, resultOptions: host.resultOptions,
        catalog, currentOutputUrl, openFolder, openSongScore, scoreAvailability,
        songCover: projectSongs.songCover, onSelect: outputs, isBusy: jobActive,
        pauseAuditions() {
            tabs.pauseAudition();
            humming.pause();
        },
    });
    const { refreshPlayer } = playback;
    const mediaLibrary = mountMediaLibrary(shadow, node, {
        api, tr, message, catalog, playback, recovery, projectSongs, melodyUrl, hummingEntries,
        getSignal, onSongsLoaded: renderSongLists,
        projectName, showPage, isLibrary: () => session.page === 'library', isBusy: jobActive,
        projectActionReason,
        mountMelodyMenu, folderAction, deleteOneFile, openSongScore, openProject,
        transcribe: song => run('song-transcription', song),
    });
    const { refreshHomeMelodies, renderMediaLibrary } = mediaLibrary;

    function currentOutputUrl() {
        return catalog.currentOutputUrl(result('audio')?.audio, node.properties);
    }

    function outputs() {
        if (!dialog.open) return;
        const generated = Boolean(score.generatedScore()?.trim());
        const reportText = [...scoreReports.slice(1), 'draft-report', 'validate'].flatMap(role => {
            const lines = result(role)?.text ?? [];
            return role === 'harmony-report' ? lines.filter(line => !String(line).startsWith('{"keys":')) : lines;
        }).join('\n\n');
        if (reports.textContent !== reportText) reports.textContent = reportText;
        scoreDialogs.refreshCompositionResult();
        const output = currentOutputUrl();
        if (session.page === 'home') refreshCurrentProject(output);
        playback.render(output, generated, Boolean(reportText));
    }

    function onIndexed(records) {
        renderSongLists(records);
        if (!catalog.loaded && session.page === 'home') refreshCurrentProject();
    }

    return {
        playback, mediaLibrary, catalog, outputs, renderSongLists, refreshVisibleMelodies,
        onIndexed, songsFor: projectSongs.songsFor, applyDeletion,
    };
}
