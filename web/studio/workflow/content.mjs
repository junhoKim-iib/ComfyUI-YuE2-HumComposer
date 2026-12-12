export const studioRole = node => node?.properties?.humcomposer_studio_role;

export function followedScoreSource(source, followInput) {
    return followInput !== false && source?.trim() ? source : '';
}

export const melodyRoles = ['theme', 'intro', 'bridge'];

export function melodyProcessors(nodes) {
    const processors = [];
    for (const [suffix, type] of [['transcribe', 'YuE2HumTranscribe'], ['analyze', 'YuE2HumMelodyAnalyze']]) {
        const matches = nodes.filter(node => node.type === type);
        if (matches.length === 1) processors.push([suffix, matches[0]]);
    }
    return processors;
}

export function workflowRows(raw) {
    try {
        const rows = JSON.parse(raw ?? '[]');
        return Array.isArray(rows) ? rows : [];
    } catch {
        return [];
    }
}

export function melodyAssets(raw) {
    return workflowRows(raw)
        .filter(asset => typeof asset?.file === 'string' && asset.file && typeof asset.id === 'string' && asset.id)
        .map(asset => typeof asset.label === 'string' && asset.label ? asset : { ...asset, label: asset.file.split(/[/\\]/).pop() });
}

export function roleMelodyFile(read, role) {
    const path = read(role, 'audio', 1);
    return read(role, 'source', 0) === 'file' && path && path !== '(none)' ? path : '';
}

export function listMelodies(assets, read, titleFor, roleNames = {}) {
    const melodies = [...assets];
    const files = new Set(assets.map(asset => asset.file));
    for (const role of melodyRoles) {
        const file = roleMelodyFile(read, role);
        if (!file || files.has(file)) continue;
        files.add(file);
        const title = titleFor(role);
        melodies.push({ id: role, file, label: (title?.file === file && title.label) || file.split(/[/\\]/).pop() || roleNames[role] || '',
            mode: read(role + '-transcribe', 'mode', 0), voice: read(role + '-analyze', 'voice', 0),
            retry: read(role + '-transcribe', 'retry_tail_padding', 1) });
    }
    return melodies;
}

export function transcriptKey(clip) {
    return clip.id?.startsWith('file-') ? clip.id : 'audio:' + clip.file;
}

export function legacyTranscriptKey(clip) {
    return JSON.stringify([clip.file, clip.mode ?? 'melody', clip.voice ?? 'auto', clip.retry !== false]);
}

export function storedTranscript(records, clip) {
    if (!records) return;
    for (const key of [transcriptKey(clip), 'audio:' + clip.file, clip.id, legacyTranscriptKey(clip)]) {
        if (!Object.hasOwn(records, key)) continue;
        const saved = records[key];
        if (saved == null || (key === clip.id && !clip.id.startsWith('file-') && saved.sourceFile && saved.sourceFile !== clip.file)) continue;
        return typeof saved === 'string' ? { abc: saved } : saved;
    }
}
