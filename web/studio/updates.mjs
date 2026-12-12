import { setDisabled } from '../i18n.mjs?v=20261211-studio';

export function createStudioUpdates(shadow, {
    session, jobs, projects, score, controls, generation, media, prompt, expandedEditor, humming, settings,
}) {
    const { tabs, scoreLibrary, scoreDialogs } = score;
    const { playback, mediaLibrary, refreshVisibleMelodies, outputs } = media;
    const cancel = shadow.querySelector('[data-action="cancel"]');
    const reset = shadow.querySelector('[data-preference-action="reset"]');

    function inputs({ library = true } = {}) {
        if (library && session.isScorePage()) scoreLibrary.refresh();
        controls.sync();
        if (session.page === 'text') prompt.refresh();
        expandedEditor.sync();
        generation.refresh();
        if (session.page === 'hum') humming.refresh();
    }

    // These controls share the job, project operation and insertion lock.
    function refreshRunControls() {
        refreshVisibleMelodies();
        if (session.isScorePage()) {
            scoreLibrary.refresh();
            scoreDialogs.refreshScoreAction();
        }
        generation.refresh();
        if (session.page === 'hum') humming.refresh();
    }

    function insertionChanged() {
        tabs.refreshControls();
        refreshRunControls();
    }

    function projectTaskChanged() {
        projects.refreshProjectControls();
        refreshRunControls();
    }

    function cancelling(requested) {
        const idle = !jobs.current;
        cancel.hidden = idle;
        setDisabled(cancel, idle ? 'noJob' : requested && 'cancelling');
    }

    function jobChanged() {
        projectTaskChanged();
        const active = jobs.current;
        setDisabled(reset, active && 'job');
        cancelling(active?.cancelRequested);
        for (const button of shadow.querySelectorAll('[data-song-score-action]')) {
            setDisabled(button, (active && 'job') || button.dataset.songScoreReason);
        }
        settings.refreshFolderControls();
        outputs();
    }

    function localeChanged() {
        settings.renderPalette();
        scoreDialogs.refreshScoreAction();
        projects.projectSave.refreshHeader();
        if (!session.isOpen()) return;
        inputs();
        outputs();
        if (session.page === 'home') mediaLibrary.refreshHomeMelodies();
        if (session.page === 'settings') void settings.refreshDevices();
        playback.refreshPlayer();
        playback.refreshMute();
        if (['home','projects','library'].includes(session.page)) void projects.projectBrowser.refreshProjects();
        if (['home','generate','abc','projects','library'].includes(session.page)) media.renderSongLists();
    }

    return { inputs, insertionChanged, projectTaskChanged, jobChanged, cancelling, localeChanged };
}
