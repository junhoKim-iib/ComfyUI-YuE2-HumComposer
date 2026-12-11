import { accentAppearance, preferences, routeAudio } from './studio/preferences.mjs?v=20261211-studio';
import { captureWorklet, makeWav, tabAudioFormat, tabCaptureOptions } from './audio/capture_pcm.mjs';
import { app } from '../../scripts/app.js';
import { api } from '../../scripts/api.js';
import { getLocale, onLocaleChange, t } from './i18n.mjs?v=20261211-studio';

const NODE_NAME = 'YuE2HumAudioInput';
const RECORDINGS = 'humcomposer-recordings';
const WORKLET_URL = new URL('./audio/humming_capture_worklet.mjs', import.meta.url);
const recorders = new WeakMap();

export function connectStudioRecorder(node, observer) {
    return recorders.get(node)?.connect(observer) ?? (() => {});
}

export async function startStudioRecording(node, options) {
    const recorder = recorders.get(node);
    if (!recorder) throw Error(t('humming.unsupported'));
    await recorder.start(options);
}

export function beginStudioCapture(node) {
    recorders.get(node)?.begin();
}

export function stopStudioRecording(node, cancel = false) {
    recorders.get(node)?.stop(cancel);
}

export async function prepareStudioAudio(node) {
    await recorders.get(node)?.prepare();
}

export function studioRecordingId(node) {
    return recorders.get(node)?.recordingId();
}

function stopTracks(stream) {
    for (const track of stream?.getTracks() ?? []) track.stop();
}

function recordingError(error) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'humming.permission';
    if (error.name === 'NotFoundError') return 'humming.deviceMissing';
    return 'humming.captureFailed';
}

async function uploadTake(take) {
    const body = new FormData();
    body.append('image', take.wav, take.name);
    body.append('type', 'temp');
    body.append('subfolder', RECORDINGS);
    const response = await api.fetchApi('/upload/image', { method: 'POST', body });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { name, type, subfolder } = await response.json();
    const numbered = typeof name === 'string' && name.replace(/ \(\d+\)\.wav$/, '.wav') === take.name;
    if ((name !== take.name && !numbered) || type !== 'temp' || subfolder !== RECORDINGS) {
        throw new Error('Unexpected recording upload response');
    }
    return `${subfolder}/${name} [temp]`;
}

function attachRecorder(node) {
    const source = node.widgets.find(widget => widget.name === 'source');
    const fileWidgets = node.widgets.filter(widget => ['audio', 'audioUI', 'upload'].includes(widget.name));
    const filePlayer = fileWidgets.find(widget => widget.name === 'audioUI').element;
    fileWidgets.find(widget => widget.name === 'upload').serialize = false;
    const recording = node.widgets.find(widget => widget.name === 'recording');
    recording.type = 'hidden';
    recording.computeSize = () => [0, -4];
    recording.serialize = false;

    const host = document.createElement('div');
    host.style.cssText = 'box-sizing:border-box;width:100%;padding:4px 0;color:var(--input-text);font:13px sans-serif';
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px';
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    status.style.margin = '5px 0';
    const player = document.createElement('audio');
    player.controls = true;
    player.preload = 'none';
    player.style.cssText = 'width:100%;height:32px';
    host.append(actions, status, player);

    let session;
    let take;
    let errorKey;
    let studioCapture;
    const isStudio = () => Boolean(node.properties?.humcomposer_studio_role);

    function button(handler) {
        const element = document.createElement('button');
        element.type = 'button';
        element.style.cssText = 'border:1px solid var(--border-color, #777);border-radius:var(--studio-radius-control, 5px);padding:4px 8px;color:inherit;background:var(--comfy-input-bg, #252525)';
        element.addEventListener('click', handler);
        actions.append(element);
        return element;
    }

    const start = button(startCapture);
    const stop = button(stopCapture);
    const cancel = button(() => {
        releaseCapture();
        errorKey = undefined;
        render();
    });
    const save = button(() => {
        if (!take) return;
        const link = document.createElement('a');
        link.href = take.url;
        link.download = take.name;
        link.click();
    });

    function render() {
        const microphone = source.value === 'microphone';
        for (const widget of fileWidgets) widget.hidden = microphone;
        recorderWidget.hidden = !microphone;
        host.hidden = !microphone;
        start.textContent = t(take ? 'humming.recordAgain' : 'humming.record');
        start.hidden = Boolean(session);
        stop.textContent = t('humming.stop');
        stop.hidden = session?.phase !== 'recording';
        cancel.textContent = t('humming.cancel');
        cancel.hidden = !session;
        save.textContent = t('humming.saveWav');
        save.hidden = !take;
        player.hidden = !microphone || !take;
        player.setAttribute('aria-label', t('humming.playback'));
        const recordingStatus = session ? `humming.${session.phase}` :
            take ? 'humming.ready' : 'humming.empty';
        status.textContent = t(errorKey ?? recordingStatus);
        studioCapture?.state(session?.phase, errorKey ? t(errorKey) : '');
    }

    function releaseCapture() {
        if (!session) return;
        const capture = session;
        session = undefined;
        capture.socket?.close();
        clearTimeout(capture.stopTimer);
        clearTimeout(capture.startTimer);
        clearInterval(capture.clickTimer);
        stopTracks(capture.stream);
        capture.worklet?.port.close();
        if (capture.context && capture.context.state !== 'closed') {
            capture.context.close().catch(error => console.warn('YuE2 microphone cleanup:', error));
        }
    }

    function failCapture(key) {
        releaseCapture();
        errorKey = key;
        render();
    }

    function appendAudioBlock(capture, block, sampleRate) {
        capture.blocks.push(block);
        if (capture.phase === 'recording') studioCapture?.samples?.(block, sampleRate, capture.channels, capture.floatPCM);
    }

    function openChromeCapture(capture) {
        const url = new URL(api.apiURL('/humcomposer/tab-capture/studio'), location.href);
        url.searchParams.set('accent', preferences.accent);
        url.searchParams.set('ink', accentAppearance(preferences.accent).ink);
        url.searchParams.set('lang', getLocale());
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        const socket = new WebSocket(url);
        capture.socket = socket;
        socket.binaryType = 'arraybuffer';
        socket.onopen = () => socket.send('open');
        socket.onclose = () => {
            if (session === capture) failCapture('humming.tabConnection');
        };
        socket.onmessage = ({ data }) => {
            if (session !== capture) return;
            const armed = typeof data === 'string' && /^armed:([1-9]\d*)(?::([12]):f32)?$/.exec(data);
            if (data instanceof ArrayBuffer) {
                if (['recording', 'finishing'].includes(capture.phase)) appendAudioBlock(capture, data, capture.sampleRate);
            } else if (armed) {
                capture.sampleRate = Number(armed[1]);
                capture.channels = Number(armed[2] || 1);
                capture.floatPCM = Boolean(armed[2]);
                capture.phase = 'armed';
                capture.begin = () => socket.send('start');
                render();
            } else if (data === 'recording') {
                capture.phase = 'recording';
                render();
            } else if (data === 'finished' && capture.sampleRate) {
                finishCapture(capture);
            } else {
                const key = ['chromeMissing', 'tabSelection', 'tabEnded', 'tabPermission'].includes(data) ? data : 'tabFailed';
                failCapture('humming.' + key);
            }
        };
    }

    async function startCapture(options) {
        if (session) return;
        const tab = options?.source === 'tab';
        const devices = navigator.mediaDevices;
        const desktop = tab && Boolean(window.__comfyDesktop2 || window.electronAPI || /Electron\//i.test(navigator.userAgent));
        if (!desktop && (!(tab ? devices?.getDisplayMedia : devices?.getUserMedia) || !window.AudioWorkletNode)) {
            failCapture(tab ? 'humming.tabUnsupported' : 'humming.unsupported');
            return;
        }

        player.pause();
        errorKey = undefined;
        const capture = { phase: desktop ? 'openingChrome' : 'starting', blocks: [], channels: 1, floatPCM: false };
        session = capture;
        render();
        try {
            if (desktop) { openChromeCapture(capture); return; }
            const audio = { channelCount: { ideal: 1 }, echoCancellation: false, noiseSuppression: preferences.noise, autoGainControl: false };
            const device = options?.device || preferences.inputDevice;
            if (device) audio.deviceId = { exact: device };
            const stream = tab ? await devices.getDisplayMedia(tabCaptureOptions) : await devices.getUserMedia({ audio });
            if (session !== capture) {
                stopTracks(stream);
                return;
            }
            capture.stream = stream;
            if (tab && (stream.getVideoTracks()[0]?.getSettings().displaySurface !== 'browser' || !stream.getAudioTracks().length)) {
                failCapture('humming.tabSelection');
                return;
            }
            for (const track of tab ? stream.getTracks() : stream.getAudioTracks()) {
                track.addEventListener('ended', () => {
                    if (session !== capture || capture.phase === 'finishing') return;
                    if (tab && capture.phase === 'recording') stopCapture();
                    else failCapture(tab ? 'humming.tabEnded' : 'humming.deviceMissing');
                }, { once: true });
            }
            const format = tab ? tabAudioFormat(stream) : undefined;
            capture.channels = format?.channels ?? 1;
            capture.floatPCM = tab;
            const context = new AudioContext(format ? { sampleRate: format.sampleRate } : {});
            capture.context = context;
            await routeAudio(context);
            await context.audioWorklet.addModule(WORKLET_URL);
            if (session !== capture) return;

            const worklet = captureWorklet(context, capture.channels, capture.floatPCM);
            capture.worklet = worklet;
            worklet.onprocessorerror = () => {
                if (session === capture) failCapture('humming.captureFailed');
            };
            worklet.port.onmessage = ({ data }) => {
                if (session !== capture) return;
                if (data instanceof ArrayBuffer) appendAudioBlock(capture, data, context.sampleRate);
                else if (data === 'finished') finishCapture(capture);
            };
            worklet.connect(context.destination);
            await context.resume();
            if (session !== capture) return;

            const begin = () => {
                if (session !== capture) return;
                context.createMediaStreamSource(stream).connect(worklet);
                capture.phase = 'recording';
                render();
            };
            if (tab) {
                capture.phase = 'armed';
                capture.begin = begin;
                render();
                return;
            }
            if (!options?.click && !options?.count) {
                begin();
                return;
            }
            const beat = 60 / Math.min(240, Math.max(40, Number(options.bpm) || 100));
            const count = options.count ? 4 : 0;
            const first = context.currentTime + .06;
            let next = first, number = 0;
            function schedule() {
                while (next < context.currentTime + .12 && (options.click || number < count)) {
                    const oscillator = context.createOscillator();
                    const gain = context.createGain();
                    oscillator.frequency.value = number++ % 4 ? 850 : 1250;
                    gain.gain.setValueAtTime(.12, next);
                    gain.gain.exponentialRampToValueAtTime(.001, next + .035);
                    oscillator.connect(gain).connect(context.destination);
                    oscillator.start(next);
                    oscillator.stop(next + .04);
                    next += beat;
                }
            }
            schedule();
            capture.clickTimer = setInterval(schedule, 40);
            if (count) {
                capture.phase = 'counting';
                render();
                capture.startTimer = setTimeout(() => {
                    if (!options.click) clearInterval(capture.clickTimer);
                    begin();
                }, (first - context.currentTime + count * beat) * 1000);
            } else begin();
        } catch (error) {
            if (session === capture) {
                const key = recordingError(error);
                failCapture(tab ? (key === 'humming.permission' ? 'humming.tabPermission' : 'humming.tabFailed') : key);
            }
        }
    }

    function stopCapture() {
        if (session?.phase !== 'recording') return;
        session.phase = 'finishing';
        session.stopTimer = setTimeout(() => failCapture('humming.captureFailed'), 3000);
        if (session.socket) session.socket.send('stop');
        else {
            stopTracks(session.stream);
            session.worklet.port.postMessage('finish');
        }
        render();
    }

    function finishCapture(capture) {
        const wav = makeWav(capture.blocks, capture.sampleRate ?? capture.context.sampleRate, capture.channels, capture.floatPCM);
        const observer = studioCapture;
        if (wav && capture.socket?.readyState === WebSocket.OPEN) capture.socket.send('takeReceived');
        releaseCapture();
        if (!wav) {
            failCapture('humming.noSamples');
            return;
        }
        if (observer) {
            observer.take(wav);
            render();
            return;
        }
        player.pause();
        if (take) URL.revokeObjectURL(take.url);
        const timestamp = new Date().toISOString().slice(0, 23).replace('T', ' ').replace(/:/g, '-');
        take = { wav, url: URL.createObjectURL(wav), name: `Recording ${timestamp}.wav` };
        player.src = take.url;
        if (isStudio()) void ensureTakeUpload(take).catch(() => {
            if (!session && take?.path === undefined) { errorKey = 'humming.uploadFailed'; render(); }
        });
        render();
    }

    function ensureTakeUpload(current) {
        current.upload ??= uploadTake(current).then(path => {
            current.path = path;
            return path;
        }).catch(error => {
            delete current.upload;
            throw error;
        });
        return current.upload;
    }

    const valueChanged = source.callback;
    source.callback = function () {
        const result = valueChanged?.apply(this, arguments);
        if (source.value !== 'microphone') {
            releaseCapture();
            player.pause();
        } else {
            filePlayer.pause();
        }
        render();
        node.expandToFitContent?.();
        node.setDirtyCanvas(true, true);
        return result;
    };

    recording.serializeValue = async () => {
        if (source.value !== 'microphone' || !node.outputs[0]?.links?.length) return '';
        const enabledIndex = node.findInputSlot('enabled');
        const toggle = enabledIndex >= 0 ? node.getInputNode(enabledIndex) : null;
        if (toggle?.type === 'PrimitiveBoolean' &&
            toggle.widgets?.find(widget => widget.name === 'value')?.value === false) return '';
        if (isStudio()) return !session && take ? (take.path ?? '') : '';
        if (session || !take) {
            errorKey = session ? 'humming.stopBeforeRunning' : 'humming.recordBeforeRunning';
            render();
            throw new Error(t(errorKey));
        }
        try {
            const path = await uploadTake(take);
            errorKey = undefined;
            render();
            return path;
        } catch (error) {
            errorKey = 'humming.uploadFailed';
            render();
            throw new Error(t(errorKey), { cause: error });
        }
    };

    const home = document.createElement('div');
    home.append(host);
    const recorderWidget = node.addDOMWidget('humming', 'humming', home, {
        serialize: false, hideInPanel: true, getMinHeight: () => 92,
    });
    recorders.set(node, {
        start: startCapture,
        begin() {
            if (session?.phase !== 'armed') return;
            session.phase = 'startingTab';
            render();
            try { session.begin(); }
            catch { failCapture('humming.tabFailed'); }
        },
        stop(cancel) {
            if (!cancel) stopCapture();
            else { releaseCapture(); errorKey = undefined; render(); }
        },
        recordingId: () => take?.name,
        async prepare() {
            if (source.value === 'file') {
                if (!fileWidgets.find(widget => widget.name === 'audio')?.value) {
                    throw new Error(t('humming.selectFile'));
                }
                return;
            }
            if (session || !take) {
                throw new Error(t(session ? 'humming.stopBeforeRunning' : 'humming.recordBeforeRunning'));
            }
            try {
                await ensureTakeUpload(take);
            } catch (error) {
                throw new Error(t('humming.uploadFailed'), { cause: error });
            }
        },
        connect(observer) {
            studioCapture = observer;
            return () => {
                studioCapture = undefined;
                releaseCapture();
                render();
            };
        },
    });
    const onConfigure = node.onConfigure;
    node.onConfigure = function () {
        const result = onConfigure?.apply(this, arguments);
        render();
        return result;
    };
    const unsubscribe = onLocaleChange(render);
    const onRemoved = node.onRemoved;
    node.onRemoved = function () {
        releaseCapture();
        player.pause();
        filePlayer.pause();
        if (take) URL.revokeObjectURL(take.url);
        recorders.delete(node);
        unsubscribe();
        return onRemoved?.apply(this, arguments);
    };
    render();
}

app.registerExtension({
    name: 'YuE2.HumComposer.AudioInput',
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE_NAME) return;
        // The native uploader expects its audio preview widget to be created first.
        nodeData.input.optional.audioUI = ['AUDIO_UI', {}];
        nodeData.input.optional.upload = ['AUDIOUPLOAD', {}];
        const onCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = onCreated?.apply(this, arguments);
            attachRecorder(this);
            return result;
        };
    },
});
