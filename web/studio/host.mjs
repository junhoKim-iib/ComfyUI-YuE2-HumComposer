import { getLocale, translateTree } from '../i18n.mjs?v=20261211-studio';
import { mountStudioLayout } from './layout.mjs?v=shared-menus';

const studioFontStylesheet = 'https://fonts.googleapis.com/css2?family=Geist:wght@100..900&family=Noto+Sans+KR:wght@100..900&display=swap';
let studioFontsRequested = false;

export function requestStudioFonts() {
    if (studioFontsRequested) return;
    const fonts = document.createElement('link');
    fonts.rel = 'stylesheet';
    fonts.href = studioFontStylesheet;
    document.head.append(fonts);
    studioFontsRequested = true;
}

export function createStudioHost() {
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    let english = getLocale() !== 'ko';
    host.lang = english ? 'en' : 'ko';
    const tr = (ko, en) => english ? en : ko;
    const updateLayoutLanguage = mountStudioLayout(shadow, english);
    const stylesheet = shadow.querySelector('link[rel="stylesheet"]');
    stylesheet.href = new URL('./studio.css?v=shared-menus', import.meta.url).href;
    const dialog = shadow.querySelector('dialog');

    const status = shadow.querySelector('.run-status [role="status"]');
    const deleteMelodyDialog = shadow.querySelector('.delete-melody-dialog');
    const player = shadow.querySelector('.result-player');
    const resultOptions = shadow.querySelector('.result-options');

    function message(text = '', error = false) {
        status.classList.toggle('error', error);
        status.textContent = text;
    }

    function translate() {
        english = getLocale() !== 'ko';
        host.lang = getLocale();
        updateLayoutLanguage(english);
        translateTree(shadow);
    }

    function attach(signal) {
        return new Promise(resolve => {
            function finish(event) {
                stylesheet.removeEventListener('load', finish);
                stylesheet.removeEventListener('error', finish);
                signal.removeEventListener('abort', finish);
                resolve(event.type === 'load');
            }

            stylesheet.addEventListener('load', finish);
            stylesheet.addEventListener('error', finish);
            signal.addEventListener('abort', finish);
            document.body.append(host);
            if (stylesheet.sheet) finish({ type: 'load' });
        });
    }

    function bindKeys({ closeProjectPicker, projectLibraryBusy, closeExpandedEditor, requestStudioClose }) {
        dialog.addEventListener('cancel', event => {
            if (event.target === dialog) { event.preventDefault(); void requestStudioClose(); }
        });
        dialog.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || event.isComposing || !dialog.open) return;
            if (event.composedPath()[0]?.matches?.('.staff-title-input, .bpm-label input')) return;
            if (event.target.closest('.humming-save-dialog, [data-melody-name-input], .score-tab-name')) return;
            event.preventDefault();
            event.stopPropagation();
            const filePicker = dialog.querySelector('.studio-file-picker[open]');
            if (filePicker) { filePicker.close(); return; }
            if (closeProjectPicker()) return;
            const libraryDialog = shadow.querySelector('.projects-dialog[open]');
            if (libraryDialog) { if (!projectLibraryBusy()) libraryDialog.close(); return; }
            if (closeExpandedEditor()) return;
            const popover = shadow.querySelector('[popover]:popover-open');
            if (popover) {
                popover.hidePopover();
                if (popover.classList.contains('humming-settings-popover')) {
                    shadow.querySelector(`[popovertarget="${popover.id}"]`)?.focus({ preventScroll: true });
                }
                return;
            }
            const tagToggle = shadow.querySelector('#text:not([hidden]) [data-toggle-tag][aria-expanded="true"]');
            if (tagToggle) {
                tagToggle.click();
                return;
            }
            if (resultOptions.open) {
                resultOptions.open = false;
                resultOptions.querySelector('summary').focus();
                return;
            }
            if (!event.repeat) void requestStudioClose();
        }, { capture: true });
        // ComfyUI checks document.activeElement during window capture. Across the
        // shadow boundary it sees the host, even when a prompt textarea has focus.
        const promptFields = '#text textarea, #text input[type="text"], #studio-expanded-editor textarea';
        Object.defineProperty(host, 'isContentEditable', {
            get: () => shadow.activeElement?.matches(promptFields) ?? false,
        });
        dialog.addEventListener('keydown', event => {
            const [target] = event.composedPath();
            if (!(target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)) return;
            const historyKey = (event.ctrlKey || event.metaKey) && !event.altKey && /^[zy]$/i.test(event.key);
            if (/^Arrow(Up|Down|Left|Right)$/.test(event.key) || (historyKey && target.matches(promptFields))) {
                event.stopPropagation();
            }
        });
    }

    return {
        shadow, dialog, tr, message, deleteMelodyDialog, player, resultOptions, pauseSong: () => player.pause(),
        language: () => english, translate, attach, bindKeys, remove: () => host.remove(),
    };
}
