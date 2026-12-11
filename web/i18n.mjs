import en from './locales/en.mjs?v=20261211-studio';
import ko from './locales/ko.mjs?v=20261211-studio';

const catalogs = { en, ko };
const listeners = new Set();
const bindings = new WeakMap();
let locale = 'en';

export function normalizeLocale(value) {
    const language = typeof value === 'string' ? value.toLowerCase().split(/[-_]/)[0] : 'en';
    return Object.hasOwn(catalogs, language) ? language : 'en';
}

export const getLocale = () => locale;

export function matchesTranslation(key, value) {
    return Object.values(catalogs).some(catalog => Object.hasOwn(catalog, key) && catalog[key] === value);
}

export function setLocale(value) {
    const next = normalizeLocale(value);
    if (next === locale) return;
    locale = next;
    for (const listener of listeners) listener();
}

export function onLocaleChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function t(key, params = {}) {
    const template = catalogs[locale][key] ?? en[key] ?? key;
    return template.replace(/\{(\w+)\}/g, (match, name) => {
        if (!Object.hasOwn(params, name)) return match;
        const value = params[name];
        return value && typeof value === 'object' && value.key ? t(value.key, value.params) : String(value);
    });
}

export const msg = (key, params = {}) => ({ key, params });

// Keep the normal hover label current while a disabled reason takes its place.
const normalHints = new WeakMap();

export function setControlTitle(element, title) {
    const hint = normalHints.get(element);
    if (hint) hint.title = title;
    else element.title = title;
}

export function setDisabledHint(element, reason) {
    if (reason) {
        const key = 'disabled.' + reason;
        if (bindings.get(element)?.get('disabledHint')?.key === key) return;
        if (!normalHints.has(element)) normalHints.set(element, {
            title: element.getAttribute('title'), description: element.getAttribute('aria-description'),
        });
        bind(element, msg(key), 'disabledHint');
    } else if (normalHints.has(element)) {
        const { title, description } = normalHints.get(element);
        normalHints.delete(element);
        bindings.get(element).delete('disabledHint');
        if (description === null) element.removeAttribute('aria-description');
        else element.setAttribute('aria-description', description);
        if (title === null) element.removeAttribute('title');
        else element.title = title;
    }
}

const ownDisabledReasons = new WeakMap();

export function disabledHint(element) {
    return bindings.get(element)?.get('disabledHint')?.key.slice('disabled.'.length);
}

function syncDisabledHint(control) {
    let reason = ownDisabledReasons.get(control);
    // The first legend is exempt from its fieldset's native disabled state.
    for (let group = control.parentElement?.closest('fieldset[disabled]'); group;
        group = group.parentElement?.closest('fieldset[disabled]')) {
        if (!group.querySelector(':scope > legend')?.contains(control)) reason = ownDisabledReasons.get(group) || reason;
    }
    setDisabledHint(control, reason);
    for (const label of control.labels ?? []) setDisabledHint(label, reason);
}

export function setDisabled(element, reason) {
    if (element.disabled !== Boolean(reason)) element.disabled = Boolean(reason);
    if (reason) ownDisabledReasons.set(element, reason);
    else ownDisabledReasons.delete(element);
    syncDisabledHint(element);
    if (element.localName === 'fieldset') {
        for (const control of element.elements) syncDisabledHint(control);
    }
}

function bind(element, descriptor, attribute) {
    let entries = bindings.get(element);
    if (!entries) {
        entries = new Map();
        bindings.set(element, entries);
        element.setAttribute('data-hum-i18n', '');
    }
    entries.set(attribute, descriptor);
    const translated = t(descriptor.key, descriptor.params);
    if (attribute === 'textContent') element.textContent = translated;
    else if (attribute === 'title') setControlTitle(element, translated);
    else if (attribute === 'disabledHint') {
        element.title = translated;
        element.setAttribute('aria-description', translated);
    } else element.setAttribute(attribute, translated);
}

export function setContent(element, content) {
    if (content && typeof content === 'object' && typeof content.key === 'string') bind(element, content, 'textContent');
    else {
        bindings.get(element)?.delete('textContent');
        element.textContent = content;
    }
}

export function setTranslatedAttribute(element, attribute, descriptor) {
    bind(element, descriptor, attribute);
}

export function translateTree(root) {
    for (const element of [root, ...root.querySelectorAll('[data-hum-i18n]')]) {
        for (const [attribute, descriptor] of bindings.get(element) ?? []) bind(element, descriptor, attribute);
    }
}

export function scoreMessages(payload) {
    return (payload?.messages ?? []).map((message, index) => {
        const descriptor = payload.messageDetails?.[index];
        return descriptor ? t(descriptor.key, descriptor.params) : message;
    });
}
