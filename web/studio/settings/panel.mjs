import { setLocale, setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { mountFolderSettings } from './folders.mjs';
import { mountAccentPicker } from './accent_picker.mjs';
import { accentAppearance, preferences, savePreferences,
    generationDefaults, rememberedGeneration, routeAudio } from '../preferences.mjs?v=20261211-studio';

export function mountSettings(shadow, node, {
    tr, message, controls, inputs, getSignal, isBusy, isHumming,
    resetRecovery, defaultLocale, clearScorePreviewCache,
}) {
    const { host } = shadow;
    const { generationValues, applyGeneration } = controls;
    let initializedGeneration = false;
    const { readFolders, refreshFolderControls } = mountFolderSettings(shadow.querySelector('[data-directory-form]'), {
        tr, message, getSignal, isJobActive: isBusy,
    });

    async function applyOutputDevice(device = preferences.outputDevice) {
        await Promise.all([...shadow.querySelectorAll('audio')].map(audio => routeAudio(audio, device)));
    }

    let deviceRefresh = 0;
    async function refreshDevices() {
        const media = navigator.mediaDevices;
        const signal = getSignal();
        const revision = ++deviceRefresh;
        setDisabled(shadow.querySelector('[data-pref="outputDevice"]'), !shadow.querySelector('.result-player').setSinkId && 'systemOutput');
        if (!media?.enumerateDevices) return;
        try {
            const devices = await media.enumerateDevices();
            if (signal?.aborted || revision !== deviceRefresh) return;
            for (const select of shadow.querySelectorAll('[data-hum-device], [data-pref="inputDevice"], [data-pref="outputDevice"]')) {
                const microphone = select.hasAttribute('data-hum-device');
                const output = select.dataset.pref === 'outputDevice';
                const chosen = output ? preferences.outputDevice : preferences.inputDevice;
                const list = devices.filter(item => item.kind === (output ? 'audiooutput' : 'audioinput') &&
                    item.deviceId && (microphone || item.deviceId !== 'default'));
                const fallback = microphone ? tr('마이크 ', 'Microphone ') : tr('장치 ', 'Device ');
                select.replaceChildren(new Option(tr('시스템 기본값','System default'), ''),
                    ...list.map((item, i) => new Option(item.label || fallback + (i + 1), item.deviceId)));
                const available = list.some(item => item.deviceId === chosen);
                if (!microphone && chosen && !available) {
                    select.add(new Option(tr('선택한 장치 (연결 확인)','Selected device (check connection)'), chosen));
                }
                if (output && media.selectAudioOutput) select.add(new Option(tr('다른 출력 장치 선택…','Choose another output…'), '__choose__'));
                select.value = microphone && !available ? '' : chosen;
            }
        } catch (error) {
            if (signal?.aborted || revision !== deviceRefresh) return;
            if (isHumming()) console.warn('HumComposer microphones:', error);
            else message(error.message, true);
        }
    }

    const renderPalette = mountAccentPicker(shadow, { tr, message, showPreferences });

    function showPreferences() {
        renderPalette();
        host.style.setProperty('--studio-accent', preferences.accent);
        const { ink, outline } = accentAppearance(preferences.accent);
        host.style.setProperty('--studio-accent-ink', ink);
        host.style.setProperty('--studio-switch-outline', outline);
        for (const field of shadow.querySelectorAll('[data-pref]')) {
            const value = preferences[field.dataset.pref];
            if (field.type === 'checkbox') field.checked = value;
            else if (field.type === 'radio') field.checked = field.value === value;
            else field.value = value;
        }
    }

    shadow.querySelector('dialog').addEventListener('change', async event => {
        const input = event.target;
        if (!input.dataset.pref) return;
        const key = input.dataset.pref;
        let value = input.type === 'checkbox' ? input.checked : input.value;
        try {
            if (key === 'outputDevice') {
                if (value === '__choose__') value = (await navigator.mediaDevices.selectAudioOutput()).deviceId;
                await applyOutputDevice(value);
            }
            savePreferences({ [key]: value }, key === 'remember' ? (value ? generationValues() : {}) : rememberedGeneration);
            if (key === 'language') setLocale(value === 'auto' ? defaultLocale() : value);
            if (key === 'outputDevice') await refreshDevices();
            if (key === 'autosave') resetRecovery();
        } catch (error) {
            if (key === 'outputDevice') {
                try { await applyOutputDevice(); }
                catch (restoreError) { console.warn('HumComposer output device restore failed', restoreError); }
            }
            message(error.message, true);
        }
        showPreferences();
    });

    shadow.querySelector('[data-preference-action="devices"]').onclick = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            stream.getTracks().forEach(track => track.stop());
            await refreshDevices();
        } catch (error) { message(error.message, true); }
    };
    shadow.querySelector('[data-preference-action="cache"]').onclick = () => {
        clearScorePreviewCache();
        message(tr('악보 미리보기 캐시를 비웠습니다.','Score preview cache cleared.'));
    };
    shadow.querySelector('[data-preference-action="reset"]').onclick = () => {
        if (isBusy()) return;
        applyGeneration(generationDefaults);
        node.properties.humcomposer_generation_configured = true;
        try { savePreferences({}, {}); } catch (error) { message(error.message, true); return; }
        inputs();
        message(tr('곡 생성 설정을 기본값으로 복원했습니다.','Generation defaults restored.'));
    };

    function start(signal) {
        showPreferences();
        void applyOutputDevice().catch(error => message(error.message, true));
        navigator.mediaDevices?.addEventListener('devicechange', refreshDevices, { signal });
        if (!initializedGeneration) {
            const values = generationValues();
            if (preferences.remember && !node.properties.humcomposer_generation_configured &&
                Object.entries(values).every(([key,value]) => value === undefined || value === generationDefaults[key])) {
                applyGeneration(rememberedGeneration);
            }
            initializedGeneration = true;
        }
    }

    return { start, readFolders, refreshFolderControls, refreshDevices, renderPalette };
}
