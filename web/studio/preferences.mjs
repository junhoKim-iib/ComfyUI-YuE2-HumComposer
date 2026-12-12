const storageKey = 'humcomposer.studio.preferences.v1';

export const accents = ['#E32658', '#8356C5', '#376BB2', '#187A72'];
const defaults = { language: 'auto', accent: accents[0], autosave: true, noise: false, instrument: 'piano', remember: true, inputDevice: '', outputDevice: '', projects: 'HumComposer', melodies: 'humcomposer-melodies' };
let stored;
try { stored = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? '{}'); } catch { stored = {}; }
export const preferences = { ...defaults };
for (const key of Object.keys(defaults)) {
    if (typeof stored?.[key] === typeof defaults[key]) preferences[key] = stored[key];
}
export const validAccentColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const savedPalette = Array.isArray(stored?.palette) ? stored.palette : [...accents, ...(Array.isArray(stored?.colors) ? stored.colors : [])];
preferences.palette = [...new Set(savedPalette.filter(validAccentColor).map(color => color.toUpperCase()))];
preferences.previousProjects = Array.isArray(stored?.previousProjects) ? stored.previousProjects.filter(validDirectory) : [];
for (const key of ['projects', 'melodies']) if (!validDirectory(preferences[key])) preferences[key] = defaults[key];
preferences.accent = validAccentColor(preferences.accent) && preferences.palette.includes(preferences.accent.toUpperCase())
    ? preferences.accent.toUpperCase() : preferences.palette[0] ?? accents[0];
export let rememberedGeneration = stored?.generation ?? {};
export function savePreferences(change, generation = rememberedGeneration) {
    const next = { ...preferences, ...change };
    localStorage.setItem(storageKey, JSON.stringify({ ...next, generation }));
    Object.assign(preferences, next);
    rememberedGeneration = generation;
}

// Generate page values in the bundled Studio workflow.
export const generationDefaults = {
    'studio:cot': 'full', 'music-generation:max_duration': 180, 'music-generation:seed': 0,
    'music-generation:control_after_generate': 'fixed', 'audio-latent:batch_size': 1, 'sampler:steps': 8,
    'music-generation:temperature': 1, 'music-generation:top_p': .95, 'music-generation:top_k': 100,
    'music-generation:repetition_penalty': 1.2, 'music-generation:cfg_scale': 1,
    'sampler:seed': 0, 'sampler:sampler_name': 'euler', 'sampler:scheduler': 'simple', 'sampler:cfg': 1, 'sampler:denoise': 1,
};

export function validDirectory(value) {
    return typeof value === 'string' && value.length <= 220 && value.split('/').every(part =>
        part && !part.startsWith('.') && !/[. ]$|[<>:"\\\\|?*\u0000-\u001f]/u.test(part) &&
        !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part));
}

export async function routeAudio(target, device = preferences.outputDevice) {
    if (typeof target?.setSinkId === 'function' && target.sinkId !== device) await target.setSinkId(device);
}

export function accentAppearance(color) {
    const [r, g, b] = color.slice(1).match(/../g).map(hex => {
        const channel = parseInt(hex, 16) / 255;
        return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    });
    const luminance = .2126 * r + .7152 * g + .0722 * b;
    return { ink: luminance > .179 ? '#111111' : '#ffffff', outline: luminance < .12 ? '#ccccd2' : color };
}
