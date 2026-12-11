const storageKey = 'humcomposer.studio.preferences.v1';

export const accents = ['#E32658', '#8356C5', '#376BB2', '#187A72'];
const defaults = { language: 'auto', accent: accents[0], autosave: true, noise: false, instrument: 'piano', remember: true, inputDevice: '', outputDevice: '', projects: 'HumComposer', melodies: 'humcomposer-melodies' };
let stored;
try { stored = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? '{}'); } catch { stored = {}; }
export const preferences = { ...defaults };
for (const key of Object.keys(defaults)) {
    if (typeof stored?.[key] === typeof defaults[key]) preferences[key] = stored[key];
}
const isColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const savedPalette = Array.isArray(stored?.palette) ? stored.palette : [...accents, ...(Array.isArray(stored?.colors) ? stored.colors : [])];
preferences.palette = [...new Set(savedPalette.filter(isColor).map(color => color.toUpperCase()))];
preferences.previousProjects = Array.isArray(stored?.previousProjects) ? stored.previousProjects.filter(validDirectory) : [];
for (const key of ['projects', 'melodies']) if (!validDirectory(preferences[key])) preferences[key] = defaults[key];
preferences.accent = isColor(preferences.accent) && preferences.palette.includes(preferences.accent.toUpperCase())
    ? preferences.accent.toUpperCase() : preferences.palette[0] ?? accents[0];
export let rememberedGeneration = stored?.generation ?? {};
export function savePreferences(change, generation = rememberedGeneration) {
    const next = { ...preferences, ...change };
    localStorage.setItem(storageKey, JSON.stringify({ ...next, generation }));
    Object.assign(preferences, next);
    rememberedGeneration = generation;
}

export function validDirectory(value) {
    return typeof value === 'string' && value.length <= 220 && value.split('/').every(part =>
        part && !part.startsWith('.') && !/[. ]$|[<>:"\\\\|?*\u0000-\u001f]/u.test(part) &&
        !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part));
}

export async function routeAudio(target, device = preferences.outputDevice) {
    if (typeof target?.setSinkId === 'function' && target.sinkId !== device) await target.setSinkId(device);
}
