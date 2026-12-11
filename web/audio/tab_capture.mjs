import { captureWorklet, tabAudioFormat, tabCaptureOptions } from './capture_pcm.mjs';

const token = location.hash.slice(1);
const theme = new URLSearchParams(location.search);
history.replaceState(null, '', location.pathname);
const ko = (theme.get('lang') || navigator.language).startsWith('ko');
for (const [key, property] of [['accent', '--studio-accent'], ['ink', '--studio-accent-ink']]) {
    const color = theme.get(key);
    if (/^#[0-9a-f]{6}$/i.test(color)) document.documentElement.style.setProperty(property, color);
}
const tr = (k, e) => ko ? k : e;
document.documentElement.lang = ko ? 'ko' : 'en';
const select = document.querySelector('#select');
const status = document.querySelector('#status');
const heading = document.querySelector('#heading');
heading.textContent = tr('오디오 캡처', 'Capture audio');
document.title = 'Humming · ' + heading.textContent;
select.textContent = tr('Chrome 탭 선택', 'Select Chrome tab');
status.textContent = tr('Humming에 연결하는 중…', 'Connecting to Humming…');
select.title = status.textContent;
const url = new URL('../chrome', location.href);
url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
const ws = new WebSocket(url);
let stream, context, worklet, source, phase = 'waiting';
function release() {
    stream?.getTracks().forEach(track => track.stop());
    worklet?.port.close();
    if (context && context.state !== 'closed') void context.close();
}
function fail(key) {
    release();
    if (ws.readyState === WebSocket.OPEN) ws.send(key);
    ws.close();
}
function stop() {
    if (['finishing', 'sent', 'received'].includes(phase)) return;
    if (phase !== 'recording') return fail('tabEnded');
    phase = 'finishing';
    source.disconnect();
    worklet.port.postMessage('finish');
}
ws.onopen = () => ws.send(token);
ws.onmessage = ({ data }) => {
    if (data === 'connected') {
        select.disabled = false;
        select.removeAttribute('title');
        status.textContent = tr('녹음할 탭을 선택하고 탭 오디오 공유를 켜세요.', 'Choose a tab and enable tab audio sharing.');
    } else if (data === 'start' && phase === 'armed') {
        source.connect(worklet);
        phase = 'recording';
        document.querySelector('main').dataset.state = 'recording';
        ws.send('recording');
        status.textContent = tr('녹음 중입니다. Humming에서 정지할 수 있습니다.', 'Recording. Stop in Humming.');
    } else if (data === 'stop') stop();
    else if (data === 'takeReceived' && phase === 'sent') {
        phase = 'received';
        window.close();
    }
};
ws.onclose = () => {
    release();
    select.disabled = true;
    document.querySelector('footer').hidden = true;
    document.querySelector('main').dataset.state = 'closed';
    status.textContent = phase === 'received' ? tr('녹음을 마쳤습니다. Humming에서 테이크를 확인하세요.', 'Recording finished. Review your take in Humming.')
        : tr('연결이 종료되었습니다. Humming에서 다시 시작할 수 있습니다.', 'Disconnected. You can start again in Humming.');
    select.title = status.textContent;
};
window.addEventListener('pagehide', () => { release(); ws.close(); });
select.onclick = async () => {
    select.disabled = true;
    select.title = tr('탭 선택과 오디오 연결을 마칠 때까지 기다리세요.', 'Wait for tab selection and audio setup to finish.');
    try {
        stream = await navigator.mediaDevices.getDisplayMedia(tabCaptureOptions);
        if (ws.readyState !== WebSocket.OPEN) return release();
        if (stream.getVideoTracks()[0]?.getSettings().displaySurface !== 'browser' || !stream.getAudioTracks().length) {
            return fail('tabSelection');
        }
        stream.getTracks().forEach(track => track.addEventListener('ended', stop, { once: true }));
        const format = tabAudioFormat(stream);
        context = new AudioContext({ sampleRate: format.sampleRate });
        await context.audioWorklet.addModule('./humming_capture_worklet.mjs');
        await context.resume();
        if (ws.readyState !== WebSocket.OPEN) return release();
        worklet = captureWorklet(context, format.channels, true);
        worklet.onprocessorerror = () => fail('tabFailed');
        worklet.port.onmessage = ({ data }) => {
            if (ws.readyState !== WebSocket.OPEN) return;
            if (ws.bufferedAmount > 4 * 1024 * 1024) return fail('tabFailed');
            ws.send(data);
            if (data === 'finished') { phase = 'sent'; release(); }
        };
        worklet.connect(context.destination);
        source = context.createMediaStreamSource(stream);
        phase = 'armed';
        document.querySelector('footer').hidden = true;
        ws.send(`armed:${context.sampleRate}:${format.channels}:f32`);
        status.textContent = tr('준비되었습니다. 데스크톱 앱의 Humming에서 녹음 시작을 누르세요.', 'Ready. Return to Humming in the desktop app and choose Start recording.');
    } catch (error) {
        fail(error.name === 'NotAllowedError' ? 'tabPermission' : 'tabFailed');
    }
};
