import { disabledHint, setDisabledHint } from '../../i18n.mjs?v=20261211-studio';

export function expandEditorButton(tr, icon, field, title) {
    const label = tr(title + ' 편집기 확장', 'Expand ' + title.toLowerCase() + ' editor');
    return `<button type="button" class="quiet editor-size-button" data-expand-editor="${field}"
        data-editor-title="${title}" aria-haspopup="dialog" aria-controls="studio-expanded-editor"
        aria-label="${label}" title="${label}">${icon('maximize')}</button>`;
}

export function expandedEditorLayout(tr, icon) {
    const minimize = tr('편집기 축소', 'Minimize editor');
    return `<dialog id="studio-expanded-editor" class="expanded-editor" aria-labelledby="studio-expanded-editor-title">
        <div class="expanded-editor-content">
            <header>
                <h2 id="studio-expanded-editor-title"></h2>
                <button type="button" class="quiet editor-size-button" data-close-editor
                    aria-label="${minimize}" title="${minimize}">${icon('minimize')}</button>
            </header>
            <textarea autofocus aria-labelledby="studio-expanded-editor-title"></textarea>
            <footer><button type="button" class="secondary" data-close-editor>${tr('닫기', 'Close')}</button></footer>
        </div>
    </dialog>`;
}

function readPosition(field) {
    const { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = field;
    return { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft };
}

function restorePosition(field, position) {
    field.setSelectionRange(position.selectionStart, position.selectionEnd, position.selectionDirection);
    field.scrollTop = position.scrollTop;
    field.scrollLeft = position.scrollLeft;
}

export function mountExpandedEditor(root) {
    const dialog = root.getElementById('studio-expanded-editor');
    const editor = dialog.querySelector('textarea');
    const title = dialog.querySelector('h2');
    let source;

    function sync() {
        if (!source) return;
        editor.readOnly = source.readOnly || source.matches(':disabled');
        setDisabledHint(editor, editor.readOnly && (disabledHint(source) || 'readOnly'));
        if (editor.value === source.value) return;
        const position = readPosition(editor);
        editor.value = source.value;
        restorePosition(editor, position);
    }

    function close() {
        if (!dialog.open) return false;
        const field = source;
        const position = readPosition(editor);
        source = undefined;
        dialog.close();
        field.focus({ preventScroll: true });
        restorePosition(field, position);
        return true;
    }

    root.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (button?.hasAttribute('data-close-editor') && dialog.contains(button)) {
            close();
            return;
        }
        const field = button?.dataset.expandEditor && root.getElementById(button.dataset.expandEditor);
        if (!(field instanceof HTMLTextAreaElement) || field.matches(':disabled') || dialog.open) return;
        source = field;
        const position = readPosition(field);
        title.textContent = button.dataset.editorTitle;
        editor.value = field.value;
        sync();
        for (const attribute of ['placeholder', 'maxlength', 'spellcheck', 'wrap']) {
            if (field.hasAttribute(attribute)) editor.setAttribute(attribute, field.getAttribute(attribute));
            else editor.removeAttribute(attribute);
        }
        dialog.showModal();
        restorePosition(editor, position);
    });
    root.addEventListener('input', event => {
        if (event.target === source) sync();
    });
    editor.addEventListener('input', () => {
        if (!source || editor.readOnly || source.value === editor.value) return;
        source.value = editor.value;
        source.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    });
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        close();
    });
    return { close, sync };
}
