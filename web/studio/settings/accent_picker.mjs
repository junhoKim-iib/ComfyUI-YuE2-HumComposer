import { getLocale, setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { accentAppearance, accents, preferences, savePreferences, validAccentColor } from '../preferences.mjs?v=20261211-studio';

function bindAccentPicker(form) {
    const plane = form.querySelector('[data-color-plane]');
    const hue = form.querySelector('[data-color-hue]');
    const hex = form.querySelector('[data-accent-hex]');
    const addButton = form.querySelector('button[type="submit"]');
    let saturation = 1, brightness = 1;

    function render(writeHex) {
        const degrees = hue.valueAsNumber;
        if (writeHex) {
            const channel = offset => {
                const k = (offset + degrees / 60) % 6;
                const rgb = brightness * (1 - saturation * Math.max(0, Math.min(k, 4 - k, 1)));
                return Math.round(255 * rgb).toString(16).padStart(2, '0');
            };
            hex.value = ('#' + channel(5) + channel(3) + channel(1)).toUpperCase();
        }
        plane.style.setProperty('--picker-hue', String(degrees));
        plane.style.setProperty('--picker-x', saturation * 100 + '%');
        plane.style.setProperty('--picker-y', (1 - brightness) * 100 + '%');
        plane.style.setProperty('--picker-color', hex.value);
        const { ink, outline } = accentAppearance(hex.value);
        addButton.style.backgroundColor = hex.value;
        addButton.style.color = ink;
        addButton.style.borderColor = outline;
    }

    function readHex() {
        if (!validAccentColor(hex.value)) return;
        const [r, g, b] = hex.value.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255);
        brightness = Math.max(r, g, b);
        const chroma = brightness - Math.min(r, g, b);
        if (brightness > 0) saturation = chroma / brightness;
        if (chroma > 0) {
            const sector = brightness === r ? (g - b) / chroma : brightness === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma;
            hue.value = String((sector * 60 + 360) % 360);
        }
        render(false);
    }

    const clamp = value => Math.max(0, Math.min(1, value));
    function sample(event) {
        const box = plane.getBoundingClientRect();
        saturation = clamp((event.clientX - box.left) / box.width);
        brightness = 1 - clamp((event.clientY - box.top) / box.height);
        render(true);
    }
    plane.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        plane.setPointerCapture(event.pointerId);
        sample(event);
    });
    plane.addEventListener('pointermove', event => { if (plane.hasPointerCapture(event.pointerId)) sample(event); });
    plane.addEventListener('keydown', event => {
        const step = event.shiftKey ? .1 : .01;
        switch (event.key) {
            case 'ArrowLeft': saturation = clamp(saturation - step); break;
            case 'ArrowRight': saturation = clamp(saturation + step); break;
            case 'ArrowUp': brightness = clamp(brightness + step); break;
            case 'ArrowDown': brightness = clamp(brightness - step); break;
            default: return;
        }
        event.preventDefault();
        event.stopPropagation();
        render(true);
    });
    hue.addEventListener('input', () => render(true));
    hex.addEventListener('input', readHex);
    form.addEventListener('beforetoggle', event => {
        if (event.newState === 'open') {
            hex.value = preferences.accent;
            readHex();
        }
    });
}

export function mountAccentPicker(shadow, { tr, message, showPreferences }) {
    const swatches = shadow.querySelector('[data-swatches]');
    const accentEditor = shadow.querySelector('#accent-editor');
    const hex = accentEditor.querySelector('[data-accent-hex]');
    bindAccentPicker(accentEditor);
    let drawnPalette, drawnLocale;
    function renderPalette() {
        if (drawnPalette === preferences.palette && drawnLocale === getLocale()) return;
        drawnPalette = preferences.palette;
        drawnLocale = getLocale();
        const labels = [tr('로즈','Rose'), tr('바이올렛','Violet'), tr('블루','Blue'), tr('틸','Teal')];
        swatches.replaceChildren(...preferences.palette.map(color => {
            const label = document.createElement('label'), radio = document.createElement('input');
            label.style.setProperty('--swatch', color);
            label.title = labels[accents.indexOf(color)] ?? color;
            Object.assign(radio, { type: 'radio', name: 'studio-accent', value: color, checked: color === preferences.accent });
            radio.dataset.pref = 'accent';
            radio.setAttribute('aria-label', label.title);
            label.append(radio);
            return label;
        }));
        setDisabled(shadow.querySelector('[data-delete-accent]'), !preferences.palette.length && 'emptyPalette');
    }
    accentEditor.addEventListener('submit', event => {
        event.preventDefault();
        const color = hex.value.toUpperCase();
        if (!validAccentColor(color)) { hex.reportValidity(); return; }
        try {
            savePreferences({ accent: color, palette: [...new Set([...preferences.palette, color])] });
            showPreferences();
            hex.value = '';
            accentEditor.hidePopover();
        } catch (error) { message(error.message, true); }
    });
    shadow.querySelector('[data-delete-accent]').addEventListener('click', () => {
        const index = preferences.palette.indexOf(preferences.accent);
        if (index < 0) return;
        const palette = preferences.palette.filter((_, i) => i !== index);
        try {
            savePreferences({ palette, accent: palette[Math.min(index, palette.length - 1)] ?? accents[0] });
            showPreferences();
        } catch (error) { message(error.message, true); }
    });

    return renderPalette;
}
