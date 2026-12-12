const versionKey = 'humcomposer_project_versions';
const revisionKey = 'humcomposer_project_revision';

export function detachHistory(graph) {
    if (graph.extra) delete graph.extra[versionKey];
    return graph;
}

async function packSnapshot(graph) {
    const blob = await new Response(new Blob([JSON.stringify(graph)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

export async function unpackSnapshot(version) {
    const bytes = Uint8Array.from(atob(version.snapshot), ch => ch.charCodeAt(0));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}

export function projectRevision(graph) {
    return graph.extra?.[revisionKey] ?? '';
}

export function projectVersions(graph) {
    return graph.extra?.[versionKey] ?? [];
}

export function markSaved(graph) {
    graph.extra = { ...graph.extra, humcomposer_project_saved_at: Date.now(), [revisionKey]: crypto.randomUUID() };
}

export async function appendVersion(file, next, previous) {
    const time = previous.extra?.humcomposer_project_saved_at ?? (Number.isFinite(file.modified) ? file.modified * 1000 : Date.now());
    const versions = [...projectVersions(previous)];
    versions.push({ id: crypto.randomUUID(), time, snapshot: await packSnapshot(detachHistory(previous)) });
    markSaved(next);
    next.extra[versionKey] = versions;
}
