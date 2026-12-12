import { setDisabled } from '../i18n.mjs?v=20261211-studio';
import { preferences, generationDefaults, savePreferences } from './preferences.mjs?v=20261211-studio';

const promptStyleProperty = 'humcomposer_prompt_style';

export function syncOptions(select, items) {
    const options = select.options;
    if (options.length === items.length && items.every(({ id, name }, index) =>
        options[index].value === id && options[index].textContent === name)) return;
    select.replaceChildren(...items.map(({ id, name }) => new Option(name, id)));
}

export function bindStudioControls(shadow, node, {
    tr, message, dialog, composeDialog, graph,
    inputs, updateSummary, isBusy,
}) {
    const { targetNode, inputValue, widget, setValue } = graph;
    const boundControls = [...dialog.querySelectorAll('[data-bind]')];

    function syncDecimalStep(field, format) {
        if (!field.dataset.decimals || !Number.isFinite(field.valueAsNumber)) return;
        const [mantissa, exponent = '0'] = field.value.toLowerCase().split('e');
        const places = (mantissa.split('.')[1]?.length ?? 0) - Number(exponent);
        const decimals = Number(field.dataset.decimals);
        field.step = '1e-' + Math.max(decimals, places);
        if (format && places < decimals) field.value = field.valueAsNumber.toFixed(decimals);
    }
    for (const formRoot of [dialog, composeDialog]) {
        formRoot.addEventListener('input', event => syncDecimalStep(event.target, false));
        formRoot.addEventListener('change', event => syncDecimalStep(event.target, true));
    }

    function setControlValue(control, value) {
        if (control.type === 'checkbox') control.checked = Boolean(value);
        else control.value = value ?? '';
    }

    const prompt = {
        read: role => role === 'title' ? node.properties.humcomposer_song_title : inputValue(role, 'value'),
        readStyle: () => targetNode('style')?.properties?.[promptStyleProperty],
        write(role, value, style) {
            if (role === 'title') {
                if (value) node.properties.humcomposer_song_title = value;
                else delete node.properties.humcomposer_song_title;
                node.graph?.change();
                return;
            }
            const target = targetNode(role);
            const item = widget(target, 'value');
            if (!item) return;
            if (style) {
                target.properties[promptStyleProperty] = structuredClone(style);
                if (item.value === value) target.graph?.change();
            }
            setValue(target, item, value);
        },
    };

    function syncBoundControl(control) {
        const [role, name] = control.dataset.bind.split(':');
        const item = widget(targetNode(role), name);
        setDisabled(control, !item && 'workflowInput');
        if (item && control.hasAttribute('data-node-range')) {
            const options = item.options ?? {};
            control.min = options.min ?? '';
            control.max = name === 'seed' ? Math.min(options.max ?? Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER) : options.max ?? '';
            control.step = ['seed','top_k','steps','max_abc_tokens','penalty_window','batch_size'].includes(name) ? '1' : 'any';
        }
        if (control.hasAttribute('data-widget-options') && Array.isArray(item?.options?.values) && !control.options.length) {
            for (const value of item.options.values) control.add(new Option(value === 'auto' ? tr('자동','Auto') : value, value));
        }
        setControlValue(control, item?.value);
        syncDecimalStep(control, true);
    }

    function generationValues() {
        return Object.fromEntries(Object.keys(generationDefaults).map(key => [key, inputValue(...key.split(':'))]));
    }

    function applyGeneration(values) {
        for (const [key, fallback] of Object.entries(generationDefaults)) {
            const value = values?.[key];
            const [role, name] = key.split(':');
            const target = targetNode(role);
            const control = target && widget(target, name);
            if (!control || typeof value !== typeof fallback) continue;
            const { min, max, values: choices } = control.options ?? {};
            if (typeof value === 'number' && (!Number.isFinite(value) || value < min || value > max)) continue;
            if (Array.isArray(choices) && !choices.includes(value)) continue;
            setValue(target, control, value);
        }
    }

    dialog.addEventListener('change', event => {
        const input = event.target;
        if (!input.dataset.bind) return;
        const [role, name] = input.dataset.bind.split(':');
        const target = targetNode(role);
        if (!target) return;
        const value = input.type === 'checkbox' ? input.checked : input.type === 'number' ? input.valueAsNumber : input.value;
        if (typeof value === 'number' && (!Number.isFinite(value) || !input.checkValidity())) {
            input.reportValidity();
            inputs();
            return;
        }
        setValue(target, widget(target, name), value);
        if (input.closest('#generate') && Object.hasOwn(generationDefaults, input.dataset.bind)) {
            node.properties.humcomposer_generation_configured = true;
            if (preferences.remember) {
                try { savePreferences({}, generationValues()); } catch (error) { message(error.message, true); }
            }
        }
        if (input.dataset.bind === 'studio:cot') {
            if (!isBusy()) message();
            inputs();
        } else if (['audio-latent:batch_size', 'music-generation:max_duration'].includes(input.dataset.bind)) updateSummary();
    });

    function sync() {
        for (const control of boundControls) syncBoundControl(control);
    }


    function applyComposition(fields) {
        const generator = targetNode('score-generation');
        for (const field of fields) {
            if (field.disabled) continue;
            const [, name] = field.dataset.bind.split(':');
            setValue(generator, widget(generator, name), field.valueAsNumber);
        }
    }

    return { sync, prompt, syncBoundControl, generationValues, applyGeneration, applyComposition };
}
