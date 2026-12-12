// ComfyUI calls these serializers when it builds a prompt, independently of workflow saves.
export function bindQueueInputs(node, getScoreName) {
    const widget = name => node.widgets?.find(item => item.name === name);
    const sourceWidget = widget('source');
    const sourceAbcWidget = widget('source_abc');
    const cotWidget = widget('cot');
    const request = widget('studio_request_id');
    const transcribeWidget = widget('transcribe_clip');
    const composeWidget = widget('compose_score');
    const scoreNameWidget = widget('prompt_score_name');
    const originals = new Map();
    let submission;

    function bind(item, serialize) {
        if (!item) return;
        originals.set(item, item.serializeValue);
        item.serializeValue = serialize;
    }

    function bindSource(item, field) {
        bind(item, function (...args) {
            const override = submission?.[field];
            if (override != null) return override;
            const original = originals.get(item);
            return original ? original.apply(this, args) : this.value;
        });
    }

    if (request) {
        // Earlier saves omitted the request slot, shifting the mode into its position.
        if (cotWidget && ['full', 'melody', 'off'].includes(request.value)) cotWidget.value = request.value;
        request.value = '';
    }
    for (const item of [request, transcribeWidget, composeWidget, scoreNameWidget]) {
        if (item) item.hidden = true;
    }
    for (const name of ['merge_start', 'merge_end', 'section_plan', 'section_assets']) {
        const item = widget(name);
        if (item) item.hidden = true;
    }
    bindSource(sourceWidget, 'source');
    bindSource(sourceAbcWidget, 'abc');
    bind(request, () => submission?.id ?? '');
    bind(transcribeWidget, () => submission?.transcription ?? '');
    bind(composeWidget, () => submission?.composition ?? '');
    bind(scoreNameWidget, getScoreName);

    return {
        sourceWidget, sourceAbcWidget, cotWidget, request, transcribeWidget, composeWidget, scoreNameWidget,
        async withSubmission(inputs, queue) {
            submission = inputs;
            try {
                return await queue();
            } finally {
                if (submission === inputs) submission = undefined;
            }
        },
        destroy() {
            for (const [item, original] of originals) item.serializeValue = original;
        },
    };
}
