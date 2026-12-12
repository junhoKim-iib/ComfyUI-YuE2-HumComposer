import { setControlTitle, setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { studioIcon } from '../icons.mjs';
import { setActionIcon } from '../files/menu.mjs';
import { compositionReason, displayArt, songLabel } from './presentation.mjs';

export const formatTime = value => {
    const seconds = Math.floor(Number.isFinite(value) ? value : 0);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

export function mountResultPlayer(shadow, {
    tr, message, player, resultOptions, catalog, currentOutputUrl, openFolder, openSongScore, scoreAvailability,
    songCover, onSelect, isBusy, pauseAuditions,
}) {
    const dialog = shadow.querySelector('dialog');
    const caption = shadow.querySelector('[data-result-caption]');
    const generatedScoreAction = resultOptions.querySelector('[data-action="use-generated"]');
    const reportDetails = resultOptions.querySelector('[data-diagnostics]');
    const seek = shadow.querySelector('[data-seek]');
    const time = shadow.querySelector('[data-time]');
    const play = shadow.querySelector('[data-action="play-audio"]');
    const mute = shadow.querySelector('[data-action="toggle-mute"]');
    const revealResult = resultOptions.querySelector('[data-action="result-folder"]');
    let audioUrl = '', selectedSongUrl, lastOutputUrl = '', selectedMelody = '';

    function syncPlayButton(button, url) {
        const playing = url === audioUrl && !player.paused;
        const label = playing ? tr('일시 정지','Pause') : tr('재생','Play');
        if (!button.firstElementChild || button.getAttribute('aria-label') !== label) setActionIcon(button, playing ? 'pause' : 'play', label);
    }

    function listenButton(url, melody = '') {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.listenUrl = url;
        syncPlayButton(button, url);
        button.onclick = async () => {
            if (audioUrl === url && !player.paused) { player.pause(); return; }
            if (!button.isConnected || (!melody && !catalog.available(url))) return;
            lastOutputUrl = currentOutputUrl();
            selectedSongUrl = url;
            selectedMelody = melody;
            onSelect();
            try { await player.play(); } catch (error) { message(error.message, true); }
        };
        return button;
    }

    function render(output, generated, hasReport) {
        reportDetails.hidden = !hasReport;
        if (output && output !== lastOutputUrl) { selectedSongUrl = undefined; selectedMelody = ''; }
        lastOutputUrl = output;
        const url = selectedSongUrl ?? output;
        const playingSong = catalog.find(url);
        shadow.querySelector('.result-info strong').textContent = selectedMelody ? tr('멜로디', 'Melody') :
            playingSong ? playingSong.title || tr('제목 없는 곡', 'Untitled song') : tr('완성곡', 'Generated song');
        displayArt(shadow.querySelector('.result-art'), songCover(playingSong));
        generatedScoreAction.hidden = !playingSong;
        setControlTitle(generatedScoreAction, playingSong ? scoreAvailability(playingSong) : '');
        setDisabled(generatedScoreAction, isBusy() ? 'job' : compositionReason(playingSong));
        generatedScoreAction.textContent = tr('악보 열기','Open score');
        revealResult.hidden = !url;
        resultOptions.hidden = generatedScoreAction.hidden && reportDetails.hidden && !url;
        if (resultOptions.hidden) resultOptions.open = false;
        caption.textContent = url && url === audioUrl && player.error ? tr('오디오를 불러올 수 없습니다','Could not load audio') :
            url ? selectedMelody || songLabel(playingSong, { includeTitle: false }) || tr('생성 결과','Generation result') :
            generated ? tr('악보 준비됨','Score ready') : tr('생성된 곡 없음','No song generated yet');
        if (url === audioUrl) return;
        audioUrl = url;
        player.pause();
        if (url) player.src = url;
        else { player.removeAttribute('src'); player.load(); }
        refreshPlayer();
    }

    revealResult.onclick = () => {
        resultOptions.open = false;
        const query = new URL(audioUrl, location.href).searchParams;
        void openFolder({ kind: query.get('type'), path: [query.get('subfolder'), query.get('filename')].filter(Boolean).join('/') });
    };
    generatedScoreAction.onclick = async () => {
        resultOptions.open = false;
        try { await openSongScore(catalog.find(audioUrl)); } catch (error) { message(error.message, true); }
    };
    play.onclick = async () => {
        try { if (player.paused) await player.play(); else player.pause(); }
        catch (error) { message(error.message, true); }
    };
    mute.onclick = () => { player.muted = !player.muted; };

    // Keep playback in one place when switching between the result and local auditions.
    dialog.addEventListener('play', event => {
        if (!(event.target instanceof HTMLAudioElement) || event.target.paused) return;
        if (event.target === player) {
            pauseAuditions();
        } else {
            player.pause();
        }
    }, { capture: true });
    seek.addEventListener('input', () => {
        if (Number.isFinite(player.duration)) player.currentTime = seek.valueAsNumber / 1000 * player.duration;
    });
    const canSeek = () => audioUrl && !player.error && Number.isFinite(player.duration) && player.duration > 0;
    function refreshProgress() {
        const seekable = canSeek();
        time.textContent = seekable ? formatTime(player.currentTime) + ' / ' + formatTime(player.duration) : '';
        seek.value = seekable ? player.currentTime / player.duration * 1000 : 0;
        seek.style.setProperty('--played', seek.valueAsNumber / 10 + '%');
        seek.setAttribute('aria-valuetext', formatTime(player.currentTime));
    }

    function refreshPlayer() {
        const reason = !audioUrl ? 'noAudio' : player.error && 'audioError';
        setDisabled(play, reason);
        setDisabled(mute, reason);
        setDisabled(seek, reason || (!canSeek() && 'duration'));
        refreshProgress();
        for (const button of shadow.querySelectorAll('[data-listen-url]')) {
            syncPlayButton(button, button.dataset.listenUrl);
        }
        play.dataset.icon = player.paused ? 'play' : 'pause';
        syncPlayButton(play, audioUrl);
    }
    player.addEventListener('timeupdate', refreshProgress);
    for (const event of ['loadedmetadata', 'durationchange', 'play', 'pause', 'ended', 'emptied', 'error']) {
        player.addEventListener(event, refreshPlayer);
    }
    function refreshMute() {
        mute.setAttribute('aria-pressed', String(player.muted));
        mute.innerHTML = studioIcon(player.muted ? 'muted' : 'volume');
        setControlTitle(mute, player.muted ? tr('음소거 해제','Unmute') : tr('음소거','Mute'));
    }
    player.addEventListener('volumechange', refreshMute);
    player.addEventListener('error', () => {
        if (audioUrl && dialog.open) caption.textContent = tr('오디오를 불러올 수 없습니다','Could not load audio');
    });

    function forget(deleted) {
        lastOutputUrl = currentOutputUrl();
        const missing = url => url && deleted.has(url.split('&v=')[0]);
        if (missing(audioUrl) || missing(selectedSongUrl)) {
            selectedSongUrl = selectedMelody = audioUrl = '';
            player.pause();
            player.removeAttribute('src');
            player.load();
        }
    }

    function reset() {
        selectedSongUrl = undefined;
        audioUrl = lastOutputUrl = selectedMelody = '';
        resultOptions.open = false;
        reportDetails.open = false;
        player.pause();
        player.removeAttribute('src');
        player.load();
    }

    refreshPlayer();
    refreshMute();
    return { listenButton, refreshPlayer, refreshMute, render, forget, reset };
}
