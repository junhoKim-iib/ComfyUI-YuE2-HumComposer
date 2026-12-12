import { getLocale } from '../i18n.mjs?v=20261211-studio';

const timeFormats = new Map();

export function formatStudioDate(value, timeStyle) {
    const date = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    const locale = getLocale();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const label = locale === 'ko' ? `${year}/${month}/${day}` : `${month}/${day}/${year}`;
    if (!timeStyle) return label;

    const key = locale + ':' + timeStyle;
    if (!timeFormats.has(key)) timeFormats.set(key, new Intl.DateTimeFormat(locale, { timeStyle }));
    return label + ' ' + timeFormats.get(key).format(date);
}
