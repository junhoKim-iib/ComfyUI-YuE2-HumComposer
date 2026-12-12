import { setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { expandEditorButton } from './expanded_editor.mjs';

const categories = [
    ['Genre', '장르', ['pop', 'rock', 'jazz', 'folk', 'electronic', 'hip-hop']],
    ['Mood', '분위기', ['warm', 'melancholic', 'upbeat', 'dreamy', 'dramatic']],
    ['Instruments', '악기', ['piano', 'acoustic guitar', 'electric bass', 'drums', 'synths', 'strings']],
    ['Vocals', '보컬', ['soft vocals', 'warm female vocals', 'expressive male vocals', 'backing harmonies']],
];

const lyricTags = [
    'Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Post-Chorus', 'Bridge', 'Rap', 'Instrumental', 'Interlude', 'Outro',
];
const lyricTagVariants = [['Verse 1', 'Verse 2', 'Verse 3'], ['Chorus 1', 'Chorus 2'], ['Final Chorus']];

export function lyricSectionNames(lyrics = '') {
    const names = [...lyricTags, ...lyricTagVariants.flat()];
    const seen = new Set(names.map(name => name.toLowerCase()));
    for (const line of lyrics.split(/\r\n?|\n/)) {
        const tag = /^\[([^\[\]]+)\]$/.exec(line.trim())?.[1].trim();
        if (tag && tag.length <= 80 && !seen.has(tag.toLowerCase())) {
            names.push(tag);
            seen.add(tag.toLowerCase());
        }
    }
    return names;
}

export function promptPanel(tr, icon) {
    return `<div class="panel text-panel" data-prompt>
        <label class="field prompt-song-title">${tr('곡 제목 (선택)', 'Song title (optional)')}
            <input type="text" maxlength="200" data-song-title></label>
        <fieldset data-style-fields>
            <div class="prompt-heading">
                <h2 id="prompt-style-heading"><label for="prompt-style">${tr('스타일 프롬프트', 'Style prompt')}</label></h2>
                ${expandEditorButton(tr, icon, 'prompt-style', tr('스타일 프롬프트', 'Style prompt'))}
            </div>
            <textarea id="prompt-style" rows="8" data-prompt-style></textarea>
            <h2 class="song-style-heading">${tr('곡 스타일', 'Song style')}</h2>
            <div data-style-options>${categories.map(([en, ko, choices], index) => `
                <fieldset class="prompt-category" data-category="${index}">
                    <legend>${tr(ko, en)}</legend>
                    <div class="prompt-tag-row">
                        <button type="button" class="quiet prompt-tag-arrow" data-tag-step="-1" hidden
                            aria-label="${tr(ko + ' 이전 태그', 'Previous ' + en.toLowerCase() + ' tags')}">${icon('chevron')}</button>
                        <div class="prompt-tag-view">
                            <div class="actions prompt-tags">
                                ${choices.map(tag => `<button type="button" class="secondary"
                                    data-style-tag="${tag}" aria-pressed="false">${tag}</button>`).join('')}
                                <button type="button" class="secondary prompt-tag-toggle" data-toggle-tag aria-expanded="false"
                                    aria-controls="prompt-custom-tag-${index}"
                                    aria-label="${tr(ko + ' 태그 추가', 'Add ' + en.toLowerCase() + ' tag')}">${icon('plus')}</button>
                            </div>
                        </div>
                        <button type="button" class="quiet prompt-tag-arrow" data-tag-step="1" hidden
                            aria-label="${tr(ko + ' 다음 태그', 'Next ' + en.toLowerCase() + ' tags')}">${icon('chevron')}</button>
                    </div>
                    <div class="actions prompt-custom-tag" id="prompt-custom-tag-${index}" data-tag-editor hidden>
                        <input type="text" data-custom-tag placeholder="${tr('직접 입력', 'Enter a tag')}"
                            aria-label="${tr(ko + ' 직접 입력', 'Custom ' + en.toLowerCase() + ' tag')}">
                        <button type="button" class="quiet" data-add-tag>${tr('추가', 'Add')}</button>
                    </div>
                </fieldset>`).join('')}
            </div>
        </fieldset>
        <fieldset data-lyrics-fields>
            <div class="prompt-heading">
                <div class="field-heading">
                    <h2 id="prompt-lyrics-heading">${tr('가사', 'Lyrics')}</h2>
                    <button class="field-help" type="button" popovertarget="prompt-lyrics-help"
                        aria-label="${tr('가사 태그 도움말', 'Lyrics tag help')}">${icon('help')}</button>
                </div>
                ${expandEditorButton(tr, icon, 'prompt-lyrics', tr('가사', 'Lyrics'))}
                <div id="prompt-lyrics-help" class="lyrics-tag-help" popover>
                    <p>${tr('변형 태그는 가사에 한 줄에 하나씩 직접 입력할 수 있습니다.',
                        'Type these tag variants directly into the lyrics, one per line.')}</p>
                    <ul>
                        ${lyricTagVariants.map(group => `<li>${group.map(tag => `<code>[${tag}]</code>`).join(', ')}</li>`).join('')}
                    </ul>
                </div>
            </div>
            <textarea id="prompt-lyrics" rows="12" data-lyrics-text aria-labelledby="prompt-lyrics-heading"></textarea>
            <div class="actions prompt-tags prompt-lyric-tags" role="group" aria-label="${tr('가사 태그 삽입', 'Insert lyrics tag')}">
                ${lyricTags.map(tag => `<button type="button" class="secondary" data-lyric-tag="[${tag}]">${tag}</button>`).join('')}
            </div>
        </fieldset>
    </div>`;
}

function buildStyle(tags) {
    const seen = new Set();
    return tags.flat().filter(tag => {
        const key = tag.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }).join(', ');
}

function editStyleTag(value, tag, selected) {
    const escaped = tag.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
    const match = new RegExp('(^|[,\\n])[ \\t]*' + escaped + '[ \\t]*(?=[,\\n]|$)', 'i').exec(value);
    if (selected) {
        if (match) return value;
        const text = value.trimEnd();
        if (!text) return value + tag;
        const trailing = value.slice(text.length);
        return text + (text.endsWith(',') ? '' : ',') + (trailing || ' ') + tag;
    }
    if (!match) return value;
    const end = match.index + match[0].length;
    if (match.index === 0) return value.slice(end + (/[,\n]/.test(value[end] ?? '') ? 1 : 0)).trimStart();
    if (match[1] === '\n' && value[end] === ',') return value.slice(0, match.index + 1) + value.slice(end + 1).trimStart();
    return value.slice(0, match.index) + value.slice(end);
}

export function mountPrompt(panel, tr, { read, readStyle, write }) {
    const songTitle = panel.querySelector('[data-song-title]');
    const styleFields = panel.querySelector('[data-style-fields]');
    const styleText = panel.querySelector('[data-prompt-style]');
    const styleOptions = panel.querySelector('[data-style-options]');
    const categoriesUI = [...panel.querySelectorAll('[data-category]')];
    const lyricsFields = panel.querySelector('[data-lyrics-fields]');
    const lyricsText = panel.querySelector('[data-lyrics-text]');
    let style;

    const updateTagRows = [];
    const tagSizes = new ResizeObserver(() => updateTagRows.forEach(update => update()));
    for (const group of categoriesUI) {
        const row = group.querySelector('.prompt-tag-row');
        const viewport = row.querySelector('.prompt-tag-view');
        const list = viewport.firstElementChild;
        const [previous, next] = row.querySelectorAll('[data-tag-step]');
        const update = () => {
            previous.hidden = next.hidden = list.offsetWidth <= row.clientWidth;
            setDisabled(previous, viewport.scrollLeft <= 1 && 'firstTags');
            setDisabled(next, viewport.scrollLeft + viewport.clientWidth >= viewport.scrollWidth - 1 && 'lastTags');
        };
        updateTagRows.push(update);
        tagSizes.observe(row);
        tagSizes.observe(list);
        viewport.addEventListener('scroll', update, { passive: true });
        for (const arrow of [previous, next]) {
            arrow.addEventListener('click', () => viewport.scrollBy({
                left: Number(arrow.dataset.tagStep) * Math.round(viewport.clientWidth * .8),
            }));
        }
    }

    function renderTags(index) {
        const group = categoriesUI[index];
        const list = group.querySelector('.prompt-tags');
        const toggle = list.querySelector('[data-toggle-tag]');
        const selected = style.tags[index];
        group.querySelectorAll('[data-user-tag]').forEach(button => button.remove());
        for (const button of list.querySelectorAll('[data-style-tag]')) {
            button.setAttribute('aria-pressed', String(selected.includes(button.dataset.styleTag)));
        }
        for (const tag of style.customTags[index]) {
            const chip = document.createElement('span');
            chip.className = 'prompt-user-tag';
            chip.dataset.userTag = '';
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'secondary';
            button.dataset.styleTag = tag;
            button.textContent = tag;
            button.title = tag;
            button.setAttribute('aria-pressed', String(selected.includes(tag)));
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'quiet';
            remove.dataset.removeTag = tag;
            remove.textContent = '×';
            remove.setAttribute('aria-label', tr(tag + ' 태그 삭제', 'Delete ' + tag + ' tag'));
            chip.append(button, remove);
            toggle.before(chip);
        }
    }

    function setTagEditor(toggle, open) {
        toggle.setAttribute('aria-expanded', String(open));
        toggle.closest('[data-category]').querySelector('[data-tag-editor]').hidden = !open;
    }

    function selectTag(index, tag, selected) {
        const tags = style.tags[index];
        const position = tags.indexOf(tag);
        if (selected !== (position >= 0)) {
            const generated = buildStyle(style.tags);
            if (selected) tags.push(tag);
            else tags.splice(position, 1);
            if (styleText.value === generated) {
                styleText.value = buildStyle(style.tags);
            } else {
                const key = tag.toLowerCase();
                const shared = style.tags.some((group, other) => other !== index && group.some(item => item.toLowerCase() === key));
                if (!shared) styleText.value = editStyleTag(styleText.value, tag, selected);
            }
        }
        write('style', styleText.value, style);
    }

    function addTag(group) {
        const input = group.querySelector('[data-custom-tag]');
        const tag = input.value.trim();
        if (!tag) {
            input.focus();
            return;
        }
        const index = Number(group.dataset.category);
        const custom = style.customTags[index];
        const existing = categories[index][2].concat(custom).find(item => item.toLowerCase() === tag.toLowerCase());
        if (!existing) custom.push(tag);
        selectTag(index, existing ?? tag, true);
        renderTags(index);
        input.value = '';
        const toggle = group.querySelector('[data-toggle-tag]');
        setTagEditor(toggle, false);
        toggle.focus();
    }

    function insertLyricTag(tag) {
        const { value, selectionStart: start } = lyricsText;
        const before = start > 0 && value[start - 1] !== '\n' ? '\n' : '';
        const after = value[start] === '\n' ? '' : '\n';
        lyricsText.setRangeText(before + tag + after, start, start, 'end');
        const caret = start + before.length + tag.length + 1;
        lyricsText.focus();
        lyricsText.setSelectionRange(caret, caret);
        write('lyrics', lyricsText.value);
    }

    panel.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        const { styleTag, removeTag, lyricTag } = button.dataset;
        if (styleTag !== undefined) {
            const group = button.closest('[data-category]');
            const index = Number(group.dataset.category);
            const selected = !style.tags[index].includes(styleTag);
            selectTag(index, styleTag, selected);
            button.setAttribute('aria-pressed', String(selected));
        } else if (removeTag !== undefined) {
            const group = button.closest('[data-category]');
            const index = Number(group.dataset.category);
            style.customTags[index] = style.customTags[index].filter(tag => tag !== removeTag);
            selectTag(index, removeTag, false);
            renderTags(index);
            group.querySelector('[data-toggle-tag]').focus();
        } else if (button.hasAttribute('data-toggle-tag')) {
            const expanded = styleOptions.querySelector('[data-toggle-tag][aria-expanded="true"]');
            if (expanded) setTagEditor(expanded, false);
            if (button === expanded) {
                button.focus();
            } else {
                setTagEditor(button, true);
                button.closest('[data-category]').querySelector('[data-custom-tag]').focus();
            }
        } else if (button.hasAttribute('data-add-tag')) {
            addTag(button.closest('[data-category]'));
        } else if (lyricTag) {
            insertLyricTag(lyricTag);
        }
    });
    panel.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.isComposing || !event.target.hasAttribute('data-custom-tag')) return;
        event.preventDefault();
        addTag(event.target.closest('[data-category]'));
    });
    panel.addEventListener('input', event => {
        const input = event.target;
        if (input === songTitle) {
            write('title', input.value);
        } else if (input === styleText) {
            write('style', input.value);
        } else if (input === lyricsText) {
            write('lyrics', input.value);
        }
    });

    function refresh() {
        const title = read('title') ?? '';
        if (songTitle.value !== title) songTitle.value = title;
        const currentStyle = read('style');
        const saved = readStyle();
        const readTags = group => Array.isArray(group) ? group.filter(tag => typeof tag === 'string' && tag.trim()) : [];
        const tags = categories.map((_, index) => readTags(saved?.tags?.[index]));
        style = {
            tags: saved?.mode === 'simple' ? categories.map(() => []) : tags,
            customTags: categories.map(([, , presets], index) => {
                const known = new Set(presets.map(tag => tag.toLowerCase()));
                return [...readTags(saved?.customTags?.[index]), ...tags[index]].filter(tag => {
                    const key = tag.toLowerCase();
                    if (known.has(key)) return false;
                    known.add(key);
                    return true;
                });
            }),
        };
        const textStyle = (currentStyle ?? '').replace(/\r\n?/g, '\n');
        if (styleText.value !== textStyle) styleText.value = textStyle;
        categoriesUI.forEach((_, index) => renderTags(index));
        setDisabled(styleFields, currentStyle === undefined && 'styleInput');
        const currentLyrics = read('lyrics');
        setDisabled(lyricsFields, currentLyrics === undefined && 'lyricsInput');
        const text = (currentLyrics ?? '').replace(/\r\n?/g, '\n');
        if (lyricsText.value !== text) lyricsText.value = text;
    }

    return { refresh, destroy: () => tagSizes.disconnect() };
}
