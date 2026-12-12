import { studioRole, melodyRoles, melodyProcessors } from './content.mjs';

// The role index keeps the last match in depth-first order. A session guard only
// needs that node, so it can stop at the first match in reverse order.
export function currentStudioNode(graph) {
    const nodes = graph.nodes;
    for (let index = nodes.length - 1; index >= 0; --index) {
        const node = nodes[index];
        if (node.subgraph) {
            const nested = currentStudioNode(node.subgraph);
            if (nested) return nested;
        }
        if (studioRole(node) === 'studio') return node;
    }
}

function studioNodes(graph, result = new Map(), path = []) {
    for (const node of graph.nodes) {
        const role = studioRole(node);
        if (!role && !node.subgraph) continue;
        const segments = [...path, node.id];
        if (role) {
            result.set(role, {
                node, executionId: segments.join(':'), outputId: path.length ? `${graph.id}:${node.id}` : String(node.id),
            });
            if (melodyRoles.includes(role)) {
                for (const [suffix, processor] of melodyProcessors(graph.nodes)) {
                    result.set(role + '-' + suffix, { node: processor });
                }
            }
            if (role === 'sampler') {
                const latents = graph.nodes.filter(candidate => candidate.type === 'EmptyYuE2LatentAudio');
                if (latents.length === 1) result.set('audio-latent', { node: latents[0] });
            }
            if (role === 'generated-score') {
                const composers = graph.nodes.filter(candidate => candidate.type === 'YuE2HumSongComposer');
                if (composers.length === 1) result.set('arrangement-composer', { node: composers[0] });
            }
        }
        if (node.subgraph) studioNodes(node.subgraph, result, segments);
    }
    return result;
}

const widget = (node, name) => node?.widgets?.find(item => item.name === name);

// Rebuild the index on open. ComfyUI execution events and canvas outputs use different subgraph IDs.
export function createStudioGraph(app) {
    let nodes = new Map();
    const targetNode = role => nodes.get(role)?.node;
    const inputValue = (role, name) => widget(targetNode(role), name)?.value;
    const executionId = role => nodes.get(role)?.executionId;
    const result = role => app.nodeOutputs?.[nodes.get(role)?.outputId];

    function setValue(node, item, value) {
        if (!item || Object.is(item.value, value)) return;
        const previous = item.value;
        item.value = value;
        item.callback?.(value, app.canvas, node);
        node.onWidgetChanged?.(item.name, value, previous, item);
        node.graph?.change();
        node.setDirtyCanvas(true, true);
    }

    return {
        refresh() { nodes = studioNodes(app.rootGraph); },
        targetNode, inputValue, executionId, result, widget, setValue,
    };
}
