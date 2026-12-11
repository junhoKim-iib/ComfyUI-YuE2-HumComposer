// Version local imports together so older immutable browser caches cannot retain Korean-only modules.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { createScoreEditor } from "./score/editor.mjs?v=20261211-studio";
import { getLocale, setLocale, onLocaleChange, t } from "./i18n.mjs?v=20261211-studio";
import { localizeWorkflow } from "./workflow_i18n.mjs?v=20261211-studio";

import { preferences } from './studio/preferences.mjs?v=20261211-studio';

const views = new WeakMap();
const viewHomes = new WeakMap();
const retainedViews = new Map();
const viewTokens = new WeakMap();
let localeTransitionUntil = 0;

export function mountStudioEditor(node, host, onPlaybackChange, melodyLibrary) {
    const view = views.get(node);
    const home = viewHomes.get(node);
    if (!view || !home) return () => {};
    const abc = node.widgets.find(widget => widget.name === 'abc');
    if (view.getDraft() !== abc.value) view.loadDraft(abc.value);
    view.setStudioHost(true, melodyLibrary);
    view.attach(host);
    view.resume();
    const unsubscribePlayback = view.onPlaybackChange(onPlaybackChange);
    return () => {
        view.suspend();
        unsubscribePlayback();
        view.setStudioHost(false);
        if (views.get(node) === view) view.attach(home);
    };
}

export function useStudioDraft(node, abc) {
    const follow = node.widgets.find(widget => widget.name === 'follow_input');
    follow.value = false;
    const view = views.get(node);
    view?.loadDraft(abc, { opening: true });
}

export function toggleStudioDraftPlayback(node) {
    views.get(node)?.togglePlayback();
}

export function studioScoreEditor(node) {
    return views.get(node);
}

let previews = new Map();
export function clearScorePreviewCache() { previews = new Map(); }

export async function requestScore(data, signal) {
    const cache = previews;
    const key = data.action === 'preview' && data.abc?.length < 20000 ? JSON.stringify([getLocale(), data]) : '';
    if (key && cache.has(key)) {
        signal?.throwIfAborted();
        return JSON.parse(cache.get(key));
    }
    const response = await api.fetchApi('/humcomposer/score', { method: 'POST', signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, locale: getLocale() }) });
    if (response.status === 404) throw new Error(t('editor.apiMissing'));
    const payload = await response.json();
    if (!response.ok || payload.error) throw new Error(payload.error ?? `HTTP ${response.status}`);
    if (key) {
        const serialized = JSON.stringify(payload);
        if (serialized.length <= 256000) {
            if (cache.size >= 12) cache.delete(cache.keys().next().value);
            cache.set(key, serialized);
        }
    }
    return payload;
}

function updateScoreOutputs(graph, outputs, graphIsRoot = true) {
    for (const node of graph.nodes ?? []) {
        const id = graphIsRoot ? String(node.id) : `${graph.id}:${node.id}`;
        if (outputs[id]?.editor) views.get(node)?.update(outputs[id].editor);
        if (node.subgraph) updateScoreOutputs(node.subgraph, outputs, false);
    }
}

function releaseRetainedView(token) {
    const entry = retainedViews.get(token);
    if (!entry) return;
    clearTimeout(entry.timer);
    retainedViews.delete(token);
    viewTokens.delete(entry.view);
    if (entry.detached) entry.view.destroy();
}

app.registerExtension({
    name: "YuE2.HumComposer.ScoreViewer",
    init() {
        const locale = () => preferences.language === 'auto' ? app.ui.settings.getSettingValue('Comfy.Locale') : preferences.language;
        setLocale(locale());
        onLocaleChange(() => localizeWorkflow(app.rootGraph ?? app.graph));
        app.ui.settings.addEventListener('Comfy.Locale.change', (event) => {
            // ComfyUI refreshes node definitions and reloads the graph after this event.
            localeTransitionUntil = Date.now() + 30_000;
            setLocale(preferences.language === 'auto' ? event.detail.value : preferences.language);
        });
    },
    afterConfigureGraph() {
        localizeWorkflow(app.rootGraph ?? app.graph);
    },
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (!['YuE2HumMelodyAnalyze', 'YuE2KeyModeCandidates', 'YuE2ChordProgressionRecommend',
              'YuE2MelodyAnchor', 'YuE2AppendMelodyAnchor', 'YuE2HumSongComposer', 'YuE2ABCValidate',
              'YuE2ABCScoreEditor', 'YuE2HumTranscribe', 'YuE2HumGenerateABC'].includes(nodeData.name)) return;
        const onSerialize = nodeType.prototype.onSerialize;
        nodeType.prototype.onSerialize = function (data) {
            const result = onSerialize?.apply(this, arguments);
            // Attach the submitting client's language without changing live workflow properties.
            data.properties = { ...data.properties, humcomposer_locale: getLocale() };
            const view = views.get(this);
            if (view && Date.now() < localeTransitionUntil) {
                let token = viewTokens.get(view);
                if (!token) {
                    token = crypto.randomUUID();
                    viewTokens.set(view, token);
                    retainedViews.set(token, { view, id: data.id, type: data.type,
                        timer: setTimeout(() => releaseRetainedView(token), 30_000) });
                }
                data.properties.humcomposer_view_session = token;
            }
            return result;
        };
        if (nodeData.name !== 'YuE2ABCScoreEditor') return;
        const onCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = onCreated?.apply(this, arguments);
            const abc = this.widgets.find((widget) => widget.name === 'abc');
            const follow = this.widgets.find((widget) => widget.name === 'follow_input');
            const changed = () => { this.graph?.change(); this.setDirtyCanvas(true); };
            const updateLabels = () => {
                if (follow) {
                    follow.options.on = t('editor.followInput');
                    follow.options.off = t('editor.useDraft');
                    this.setDirtyCanvas(true);
                }
            };
            updateLabels();
            const unsubscribeLocale = onLocaleChange(updateLabels);
            abc.type = 'hidden'; abc.computeSize = () => [0, -4];
            if (abc.element) abc.element.style.display = 'none';
            const callbacks = {
                followInput: () => follow.value,
                setFollowInput: (value) => { follow.value = value; changed(); },
                onChange: (text) => { abc.value = text; changed(); },
            };
            let view = createScoreEditor({
                initialAbc: abc.value,
                ...callbacks,
                request: requestScore,
            });
            views.set(this, view);
            const host = document.createElement('div');
            host.style.cssText = 'width:100%;height:100%';
            viewHomes.set(this, host);
            view.attach(host);
            this.addDOMWidget("score", "score", host, {
                serialize: false,
                hideOnZoom: false,
                // This widget owns one DOM element; do not mount it again in the inspector.
                hideInPanel: true,
                getMinHeight: () => 700,
            });
            this.setSize([Math.max(this.size[0], 1040), Math.max(this.size[1], 850)]);
            const onConfigure = this.onConfigure;
            this.onConfigure = function (data) {
                onConfigure?.apply(this, arguments);
                const token = data?.properties?.humcomposer_view_session;
                const entry = retainedViews.get(token);
                if (this.properties) delete this.properties.humcomposer_view_session;
                const sameDraft = entry?.view.getDraft() === abc.value;
                if (entry && sameDraft && entry.id === data.id && entry.type === data.type && (entry.detached || entry.view === view)) {
                    localeTransitionUntil = 0;
                    clearTimeout(entry.timer);
                    retainedViews.delete(token);
                    viewTokens.delete(entry.view);
                    if (view !== entry.view) view.destroy();
                    view = entry.view;
                    view.rebind(callbacks);
                    view.attach(host);
                    views.set(this, view);
                } else {
                    if (entry?.detached) releaseRetainedView(token);
                    view.loadDraft(abc.value);
                }
            };
            view.loadDraft(abc.value);

            const onExecuted = this.onExecuted;
            this.onExecuted = function (message) {
                onExecuted?.apply(this, arguments);
                view.update(message.editor ?? []);
            };
            const onRemoved = this.onRemoved;
            this.onRemoved = function () {
                unsubscribeLocale();
                const token = viewTokens.get(view);
                const entry = retainedViews.get(token);
                if (entry) {
                    entry.detached = true;
                    clearTimeout(entry.timer);
                    entry.timer = setTimeout(() => releaseRetainedView(token), 5_000);
                } else view.destroy();
                views.delete(this);
                viewHomes.delete(this);
                return onRemoved?.apply(this, arguments);
            };
            return result;
        };
    },
    onNodeOutputsUpdated(outputs) {
        if (app.isGraphReady) updateScoreOutputs(app.rootGraph, outputs);
    },
});
