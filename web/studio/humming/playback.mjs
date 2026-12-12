import { setDisabled } from '../../i18n.mjs?v=20261211-studio';

export const formatTime = time => {
    const centiseconds = Number.isFinite(time) ? Math.max(0, Math.round(time * 100)) : 0;
    return `${String(Math.floor(centiseconds / 6000)).padStart(2, '0')}:${((centiseconds % 6000) / 100).toFixed(2).padStart(5, '0')}`;
};

export const clamp = (value, max) => Math.max(0, Math.min(max, value));

export function mountHummingPlayback(root, tr, { fetchAudio, melodyUrl, pauseSong, say, onChange }) {
    const find = selector => root.querySelector(selector);
    const play = find('[data-hum-action="play"]');
    const player = find('[data-hum-player]'), wave = find('[data-hum-wave]');
    const waveMessage = find('[data-hum-wave-message]');
    const liveWave = find('[data-hum-live-wave]'), livePeaks = [];
    const seek = find('[data-hum-seek]'), loop = find('[data-hum-loop]');
    const start = find('[data-hum-field="start"]'), end = find('[data-hum-field="end"]');
    let load, current, currentDigest, loadedFile, audio, peaks, dragStart, previewUrl, playFrame;
    let loadingAudio = false, loadFailure;

    function drawWave() {
        if (!audio || !peaks) return;
        const ctx = wave.getContext('2d'), width = wave.width, height = wave.height;
        ctx.clearRect(0, 0, width, height);
        const scale = width / audio.duration;
        const accent = getComputedStyle(wave).getPropertyValue('--studio-accent').trim();
        if (start.valueAsNumber > 0 || end.valueAsNumber < audio.duration) {
            ctx.fillStyle = accent;
            ctx.globalAlpha = .22;
            ctx.fillRect(start.valueAsNumber * scale, 0, Math.max(0, end.valueAsNumber - start.valueAsNumber) * scale, height);
            ctx.globalAlpha = 1;
        }
        drawPeaks(ctx, peaks, 0);
        ctx.fillStyle = accent;
        ctx.fillRect(player.currentTime * scale, 0, 2, height);
    }

    function drawPeaks(ctx, bars, offset) {
        const height = ctx.canvas.height;
        ctx.fillStyle = getComputedStyle(ctx.canvas).color;
        for (const [index, [low, high]] of bars.entries()) {
            ctx.fillRect(offset + index * 4 + 1, (1 - high) * height / 2, 2, Math.max(1, (high - low) * height / 2));
        }
    }

    function captureSamples(block, sampleRate, channelCount, floatPCM) {
        if (liveWave.hidden) return;
        const samples = floatPCM ? new Float32Array(block) : new Int16Array(block);
        const frames = samples.length / channelCount;
        const scale = floatPCM ? 1 : 32768;
        const columns = Math.max(1, Math.round(frames / (sampleRate * .02)));
        for (let column = 0; column < columns; column++) {
            const start = Math.floor(column * frames / columns) * channelCount;
            const end = Math.floor((column + 1) * frames / columns) * channelCount;
            let low = 0, high = 0;
            for (let i = start; i < end; i++) {
                low = Math.min(low, samples[i]);
                high = Math.max(high, samples[i]);
            }
            livePeaks.push([low / scale, high / scale]);
        }
        const capacity = Math.floor(liveWave.width / 4);
        if (livePeaks.length > capacity) livePeaks.splice(0, livePeaks.length - capacity);
        const ctx = liveWave.getContext('2d');
        ctx.clearRect(0, 0, liveWave.width, liveWave.height);
        drawPeaks(ctx, livePeaks, liveWave.width - livePeaks.length * 4);
    }

    function resetPlayer() {
        player.pause();
        player.removeAttribute('src');
        player.load();
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = undefined;
    }

    async function decodeMelody(file, signal) {
        const media = typeof file === 'string' ? await fetchAudio(melodyUrl(file), {signal, cache:'no-store'}) : file;
        if (typeof file === 'string' && !media.ok) throw Error(`HTTP ${media.status}`);
        const data = await media.arrayBuffer();
        signal.throwIfAborted();
        // Match the source sample rate when the media decoder provides a PCM WAV header.
        const header = new DataView(data);
        const wavRate = header.byteLength >= 44 && header.getUint32(0) === 0x52494646 &&
            header.getUint32(12) === 0x666d7420 ? header.getUint32(24, true) : 0;
        const context = new AudioContext(wavRate >= 8000 && wavRate <= 96000 ? { sampleRate: wavRate } : {});
        try { return await context.decodeAudioData(data); }
        finally { await context.close(); }
    }

    async function loadAudio(entry, localFile) {
        load?.abort();
        loadedFile = undefined;
        loadFailure = undefined;
        loadingAudio = Boolean(localFile || entry?.file);
        audio = peaks = undefined;
        dragStart = undefined;
        resetPlayer();
        waveMessage.textContent = loadingAudio
            ? tr('오디오를 불러오는 중입니다.', 'Loading audio…')
            : tr('녹음하거나 오디오를 가져오면 파형이 표시됩니다.', 'Record or import audio to see its waveform.');
        seek.value = start.value = end.value = 0;
        seek.style.setProperty('--played', '0%');
        find('[data-hum-time]').textContent = formatTime(0) + ' / ' + formatTime(0);
        play.textContent = tr('재생', 'Play');
        find('[data-hum-format]').textContent = '';
        say('');
        if (!localFile && !entry?.file) return;
        load = new AbortController();
        const { signal } = load;
        const url = localFile ? undefined : melodyUrl(entry.file);
        try {
            let file = localFile;
            if (!file) {
                const response = await fetchAudio(url, {signal, cache:'no-store'});
                if (!response.ok) throw Error('HTTP ' + response.status);
                file = await response.blob();
            }
            const decoded = await decodeMelody(file, signal);
            if (signal.aborted) return;
            loadedFile = file;
            audio = decoded;
            loadingAudio = false;
            const samples = audio.getChannelData(0);
            peaks = Array.from({ length: Math.floor(wave.width / 4) }, (_, index) => {
                const count = Math.ceil(wave.width / 4);
                const first = Math.floor(index * samples.length / count), last = Math.floor((index + 1) * samples.length / count);
                let low = 0, high = 0;
                for (let sample = first; sample < last; sample += Math.max(1, Math.floor((last - first) / 150))) {
                    low = Math.min(low, samples[sample]); high = Math.max(high, samples[sample]);
                }
                return [low, high];
            });
            previewUrl = URL.createObjectURL(file);
            player.src = previewUrl;
            for (const input of [seek, start, end]) input.max = audio.duration;
            seek.value = start.value = 0;
            end.value = audio.duration;
            const channelLabel = audio.numberOfChannels === 2 ? tr('스테레오', 'Stereo') :
                audio.numberOfChannels === 1 ? tr('모노', 'Mono') : `${audio.numberOfChannels} ch`;
            find('[data-hum-format]').textContent = `${formatTime(audio.duration)} · ${(audio.sampleRate / 1000).toFixed(1)} kHz · ${channelLabel}`;
            say('');
            onChange();
            drawWave();
        } catch (error) {
            if (!signal.aborted) {
                loadingAudio = false;
                loadFailure = 'audioError';
                onChange();
                if (!audio) waveMessage.textContent = tr('파형을 불러올 수 없습니다.', 'Waveform unavailable.');
                say(error.message);
            }
        }
    }

    function timeChanged() {
        if (!audio) return;
        if (loop.checked && end.valueAsNumber > start.valueAsNumber && (player.ended || player.currentTime >= end.valueAsNumber)) {
            player.currentTime = start.valueAsNumber;
            if (player.ended) void player.play().catch(error => say(error.message));
        }
        seek.value = player.currentTime;
        seek.style.setProperty('--played', `${clamp(player.currentTime / audio.duration, 1) * 100}%`);
        find('[data-hum-time]').textContent = formatTime(player.currentTime) + ' / ' + formatTime(audio.duration);
        play.textContent = player.paused ? tr('재생', 'Play') : tr('일시 정지', 'Pause');
        drawWave();
    }
    function followPlayback() {
        if (player.paused) return;
        timeChanged();
        playFrame = requestAnimationFrame(followPlayback);
    }
    player.addEventListener('play', followPlayback);
    player.addEventListener('pause', () => cancelAnimationFrame(playFrame));
    for (const event of ['pause', 'timeupdate', 'loadedmetadata', 'ended']) player.addEventListener(event, timeChanged);
    seek.addEventListener('input', () => { player.currentTime = seek.valueAsNumber; });
    for (const input of [start, end]) input.addEventListener('change', () => {
        if (!input.checkValidity() || !(end.valueAsNumber > start.valueAsNumber)) {
            say(tr('시작보다 뒤에 있는 종료 지점을 입력하세요.', 'Use an end point after the start.'));
            start.value = 0; end.value = audio.duration;
        }
        drawWave();
    });
    function waveTime(event) {
        const rect = wave.getBoundingClientRect();
        return clamp((event.clientX - rect.left) / rect.width, 1) * audio.duration;
    }
    wave.addEventListener('pointerdown', event => {
        if (!audio) return;
        dragStart = { time: waveTime(event), start: start.value, end: end.value };
        wave.setPointerCapture(event.pointerId);
    });
    wave.addEventListener('pointermove', event => {
        if (dragStart == null || !audio) return;
        const time = waveTime(event);
        start.value = Math.min(time, dragStart.time).toFixed(2);
        end.value = Math.min(audio.duration, Math.max(time, dragStart.time)).toFixed(2);
        drawWave();
    });
    wave.addEventListener('pointerup', event => {
        if (dragStart == null || !audio) return;
        if (Math.abs(waveTime(event) - dragStart.time) < .035) {
            player.currentTime = dragStart.time;
            start.value = dragStart.start;
            end.value = dragStart.end;
        }
        dragStart = undefined;
        drawWave();
    });
    wave.addEventListener('pointercancel', () => { dragStart = undefined; });
    async function toggle() {
        if (!player.paused) player.pause();
        else {
            pauseSong();
            if (loop.checked && (player.currentTime < start.valueAsNumber || player.currentTime >= end.valueAsNumber)) player.currentTime = start.valueAsNumber;
            await player.play();
        }
    }

    function sync(entry, localFile, phase) {
        const key = localFile ?? entry?.file ?? '';
        if (key !== current || currentDigest !== entry?.digest) {
            current = key;
            currentDigest = entry?.digest;
            void loadAudio(entry, localFile);
        }
        const audioReady = Boolean(audio);
        const audioReason = !key ? (entry ? 'melodyFile' : 'noMelody') : !audioReady && (loadFailure || 'loadingAudio');
        const showLiveWave = phase === 'recording' || phase === 'finishing';
        for (const control of [seek, loop, start, end]) setDisabled(control, showLiveWave ? (phase === 'finishing' ? 'finishingTake' : 'recording') : audioReason);
        liveWave.hidden = !showLiveWave;
        wave.hidden = !audioReady || showLiveWave;
        waveMessage.hidden = audioReady || showLiveWave;
        return audioReason;
    }

    function resetCapture() {
        livePeaks.length = 0;
        liveWave.getContext('2d').clearRect(0, 0, liveWave.width, liveWave.height);
    }

    function dispose() {
        load?.abort();
        cancelAnimationFrame(playFrame);
        load = current = currentDigest = loadedFile = audio = peaks = dragStart = undefined;
        loadingAudio = false;
        resetPlayer();
    }

    return {
        sync, toggle, captureSamples, resetCapture, dispose, decodeMelody,
        pause: () => player.pause(),
        fileFor: entry => entry?.file === current ? loadedFile : undefined,
        audioFor: entry => entry?.file === current ? audio : undefined,
        get loading() { return loadingAudio; },
        get signal() { return load?.signal; },
        get audio() { return audio; },
        get start() { return start.valueAsNumber; },
        get end() { return end.valueAsNumber; },
    };
}
