import { preferences, savePreferences } from '../studio/preferences.mjs?v=20261211-studio';
import { msg, setContent, setTranslatedAttribute } from '../i18n.mjs?v=20261211-studio';

const names = ['piano', 'electricPiano', 'organ', 'guitar', 'bass', 'violin', 'cello', 'trumpet', 'clarinet', 'flute'];
const changes = new EventTarget();
const selected = () => names.includes(preferences.instrument) ? preferences.instrument : 'piano';
export function onInstrumentChange(listener) {
    changes.addEventListener('change', listener);
    return () => changes.removeEventListener('change', listener);
}

export function bindInstrumentMenu(select) {
    const label = msg('viewer.playbackInstrument');
    setTranslatedAttribute(select, 'aria-label', label);
    setTranslatedAttribute(select, 'title', label);
    for (const name of names) {
        const option = document.createElement('option');
        option.value = name;
        setContent(option, msg('instrument.' + name));
        select.append(option);
    }
    select.value = selected();
    select.onchange = () => {
        savePreferences({ instrument: select.value });
        changes.dispatchEvent(new Event('change'));
    };
    return onInstrumentChange(() => { select.value = selected(); });
}

const directory = new URL('../assets/musescore-general/', import.meta.url);
const banks = new Map();
let manifest;
async function fetchAsset(file) {
    const response = await fetch(new URL(file, directory));
    if (!response.ok) throw new Error('MuseScore General · ' + file + ' (HTTP ' + response.status + ')');
    return response;
}

async function decodeBank(context, name) {
    manifest ??= fetchAsset('instruments.json').then(r => r.json()).catch(error => {
        manifest = undefined;
        throw error;
    });
    const [zones, packed] = await Promise.all([manifest, fetchAsset(name + '.bin').then(r => r.arrayBuffer())]);
    const buffers = new Map();
    return Promise.all(zones[name].map(async zone => {
        const [start, length] = zone.sample;
        if (!buffers.has(start)) buffers.set(start, context.decodeAudioData(packed.slice(start, start + length)));
        const buffer = await buffers.get(start);
        let loop = zone.loop;
        // Vorbis decoders can trim edge frames. Keep the loop period when its
        // original endpoint extends past the browser's last decoded frame.
        if (loop && loop[1] > buffer.duration) {
            const period = loop[1] - loop[0];
            loop = period < buffer.duration ? [buffer.duration - period, buffer.duration] : null;
        }
        return { ...zone, buffer, loop };
    }));
}

export function loadInstrument(context, name = selected()) {
    if (!banks.has(name)) banks.set(name, decodeBank(context, name).catch(error => {
        banks.delete(name);
        throw error;
    }));
    return banks.get(name);
}

export function playSample(context, bank, midi, length, at, sources) {
    // Some orchestral presets cover only their natural range. Extend the nearest zone.
    const distance = zone => Math.max(0, zone.keys[0] - midi, midi - zone.keys[1]);
    const nearest = Math.min(...bank.map(distance));
    for (const zone of bank) {
        if (distance(zone) !== nearest) continue;
        const source = context.createBufferSource();
        source.buffer = zone.buffer;
        source.playbackRate.value = 2 ** ((midi - zone.root + zone.cents / 100) / 12);
        if (zone.loop) {
            source.loop = true;
            [source.loopStart, source.loopEnd] = zone.loop;
        }
        const amp = context.createGain();
        const pan = context.createStereoPanner();
        pan.pan.value = zone.pan;
        source.connect(amp).connect(pan).connect(context.destination);
        const peak = zone.gain * .55;
        const attack = Math.min(zone.attack, length);
        const hold = Math.min(zone.hold, length - attack);
        const decay = Math.min(zone.decay, Math.max(0, length - attack - hold));
        const sustain = Math.max(.00001, zone.sustain);
        const level = Math.max(.000001, peak * (attack / zone.attack));
        const end = at + length;
        amp.gain.setValueAtTime(0, at);
        amp.gain.linearRampToValueAtTime(level, at + attack);
        amp.gain.setValueAtTime(level, at + attack + hold);
        const decayed = level * sustain ** (decay / zone.decay);
        amp.gain.exponentialRampToValueAtTime(decayed, at + attack + hold + decay);
        amp.gain.setValueAtTime(decayed, end);
        const release = Math.max(.012, zone.release);
        amp.gain.exponentialRampToValueAtTime(.000001, end + release);
        source.onended = () => {
            sources.delete(source);
            source.disconnect();
            amp.disconnect();
            pan.disconnect();
        };
        sources.add(source);
        source.start(at, zone.offset);
        source.stop(end + release);
    }
}
