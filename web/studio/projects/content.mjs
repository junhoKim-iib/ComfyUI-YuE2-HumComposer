import { studioRole as role, followedScoreSource, melodyRoles, melodyProcessors, melodyAssets, listMelodies, storedTranscript } from '../workflow/content.mjs';

export const projectPathTitle = (path = '') => path.split('/').pop().replace(/\.json$/i, '');

export function projectStudio(graph) {
    return graph?.nodes?.find?.(item => role(item) === 'studio' && item.type === 'YuE2StudioControls');
}

function recoveryFile(path) {
    return /(?:^|\/)Autosave \d{4}(?:-\d{2}){4}(?: [\da-f]{8}|-\d{2}(?: \(\d+\))?)\.json$/i.test(path);
}

export function projectKey(graph, path) {
    const props = projectStudio(graph)?.properties;
    if (props?.humcomposer_project_id) return props.humcomposer_project_id;
    const original = recoveryFile(path) && props?.humcomposer_project_path || path;
    return original ? JSON.stringify([graph.id || '', original]) : '';
}

export function indexProjectSongs(songs, records, complete = true) {
    const owners = new Map(), legacy = new Map(), byProject = new Map(), bySong = new Map();
    for (const record of records) {
        if (!owners.has(record.id)) owners.set(record.id, []);
        owners.get(record.id).push(record);
        for (const path of record.songFiles) {
            if (!legacy.has(path)) legacy.set(path, new Set());
            legacy.get(path).add(record.id);
        }
    }
    for (const song of songs) {
        const matches = legacy.get([song.audio.subfolder, song.audio.filename].join('/'));
        const id = song.project?.id || (complete && matches?.size === 1 ? matches.values().next().value : '');
        if (!id) continue;
        if (!byProject.has(id)) byProject.set(id, []);
        byProject.get(id).push(song);
        const candidates = owners.get(id) || [];
        const named = candidates.filter(record => !recoveryFile(record.path));
        const original = named.filter(record => projectPathTitle(record.path) === song.project?.name);
        const owner = named.length === 1 ? named[0] : original.length === 1 ? original[0] : !named.length ? candidates[0] : null;
        if (owner) bySong.set(song.id, owner);
    }
    return { byProject, bySong };
}

export function projectContents(graph, path = '') {
    const byRole = new Map();
    for (const group of [graph, ...(graph.definitions?.subgraphs ?? [])]) {
        for (const item of group.nodes ?? []) {
            const key = role(item);
            if (!key) continue;
            byRole.set(key, item);
            if (melodyRoles.includes(key)) {
                for (const [suffix, processor] of melodyProcessors(group.nodes)) byRole.set(key + '-' + suffix, processor);
            }
        }
    }
    const value = (item, key, index) => item?.widgets_values?.[index] ?? item?.widgets_values_named?.[key];
    const studio = projectStudio(graph);
    const props = studio?.properties ?? {};
    const values = studio?.widgets_values;
    const songFiles = Array.isArray(props.humcomposer_song_files) ? props.humcomposer_song_files : undefined;
    const legacyOffset = ['full','melody','off'].includes(values?.[2]) ? 1 : 0;
    const assetList = studio?.widgets_values_named?.section_assets ?? values?.[16 - legacyOffset];
    const melodies = listMelodies(melodyAssets(assetList), (role, name, index) => value(byRole.get(role), name, index),
        role => byRole.get(role)?.properties?.humcomposer_melody_title);
    const editor = byRole.get('editor');
    const score = followedScoreSource(value(studio, 'source_abc', 1), value(editor, 'follow_input', 1)) || value(editor, 'abc', 0)?.trim();
    return {
        vocal: Boolean(value(byRole.get('lyrics'), 'value', 0)?.replace(/\[[^\]]*\]/g, '').trim()),
        hum: melodies.length,
        melodies: melodies.map(entry => {
            const saved = storedTranscript(props.humcomposer_transcripts, entry);
            return { id: entry.id, file: entry.file, label: entry.label, created: entry.created, digest: entry.digest,
                mode: entry.mode, voice: entry.voice, retry: entry.retry,
                hasScore: Boolean(saved?.abc?.trim()) };
        }),
        recovery: recoveryFile(path),
        abc: Number(Boolean(score)) + Object.values(props.humcomposer_open_scores ?? {}).filter(tab => tab?.abc?.trim()).length
            + Object.values(props.humcomposer_transcripts ?? {}).filter(item => (typeof item === 'string' ? item : item?.abc)?.trim()).length,
        id: projectKey(graph, path), path, cover: props.humcomposer_album_cover,
        songFiles: songFiles ?? [],
        songCount: songFiles && new Set(songFiles).size,
    };
}
