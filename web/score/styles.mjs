import { getLocale } from '../i18n.mjs?v=20261211-studio';

const sheets = new Map();

function loadSheet(filename) {
    if (!sheets.has(filename)) {
        const url = new URL(filename, import.meta.url);
        const request = fetch(url).then(async response => {
            if (!response.ok) throw new Error(`HTTP ${response.status} loading ${filename}`);
            const sheet = new CSSStyleSheet({ baseURL: url.href });
            return sheet.replace(await response.text());
        }).catch(error => {
            sheets.delete(filename);
            throw error;
        });
        sheets.set(filename, request);
    }
    return sheets.get(filename);
}

export function applyScoreStyles(shadow, filenames) {
    // Keep the component measurable for notation layout during the first fetch.
    const gate = document.createElement('style');
    gate.textContent = ':host > :not([data-style-retry]) { visibility: hidden; }';
    shadow.append(gate);
    async function apply() {
        try {
            shadow.adoptedStyleSheets = await Promise.all(filenames.map(loadSheet));
            gate.remove();
        } catch (error) {
            console.error(error);
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.dataset.styleRetry = '';
            retry.textContent = getLocale() === 'ko' ? '악보 스타일 다시 불러오기' : 'Retry loading score styles';
            retry.onclick = () => { retry.remove(); void apply(); };
            shadow.append(retry);
        }
    }
    void apply();
}
