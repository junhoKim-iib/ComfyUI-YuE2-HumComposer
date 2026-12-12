import { mountSectionCanvas } from './section_canvas.mjs?v=transcript-framing';
import { sectionLabel } from '../../score/renderer.mjs?v=20261211-studio';

// Section commands address occurrences by position in the displayed ABC draft.
const sectionDrag = 'application/x-yue2-section';
const partDrag = 'application/x-yue2-section-part';
const parts = ['Vocal', 'Ins'];

function el(tag, cls, label) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (label !== undefined) node.textContent = label;
    return node;
}

function groupBars(preview) {
    const groups = [];
    for (const bar of preview?.voices[0]?.measures ?? []) {
        if (groups.at(-1)?.id !== bar.section) {
            groups.push({ id: bar.section, start: bar.index, count: 0 });
        }
        groups.at(-1).count++;
    }
    return groups;
}

function chordProgression(preview, section) {
    const voice = preview.voices.find(v => v.id === 'Vocal' || v.id === '1');
    const bars = (voice?.measures ?? []).filter(bar => section === undefined || bar.section === section);
    const value = ([n, d]) => n / d;
    return bars.flatMap((bar, i) => bar.events.filter(e => e.kind === 'chord').map(e => ({
        name: e.text, at: value(bar.onset) - value(bars[0].onset) + value(e.offset),
        bar: i + 1, beat: 1 + value(e.offset) * bar.meter[1],
    })));
}

export function createSectionView({ panel, tr, libraryType, libraryAbc, getState, apply, openPart, previewMelody, sectionNames }) {
    const toolbar = el('div', 'section-tools');
    const canvas = el('div', 'section-canvas');
    const world = el('div', 'section-world');
    const track = el('div', 'section-track');
    world.append(track); canvas.append(world);
    const navigation = el('div', 'section-navigation');
    const scrollbar = el('input', 'section-scrollbar');
    scrollbar.type = 'range';
    scrollbar.min = '0';
    scrollbar.step = '1';
    navigation.append(scrollbar);
    const status = el('p', 'section-status');
    status.setAttribute('role', 'status');
    panel.append(toolbar, canvas, navigation);
    const graph = mountSectionCanvas(canvas, world, track, scrollbar);
    let previous, pressedGrip, dragOrigin, highlighted, pending = false;
    canvas.addEventListener('pointerdown', () => { pressedGrip = undefined; }, true);
    canvas.addEventListener('pointerup', () => { pressedGrip = undefined; });
    const cards = new Map();
    const expandedByEditor = new WeakMap();
    let currentSection, canvasTab;
    function setPosition(position) {
        const section = cards.get(position?.id);
        if (section !== currentSection) {
            if (currentSection) {
                currentSection.card.removeAttribute('aria-current');
                currentSection.progress.removeAttribute('data-playing');
                currentSection.progress.textContent = currentSection.lengthLabel;
            }
            currentSection = section;
            if (!section) return;
            section.card.setAttribute('aria-current', 'time');
        }
        if (section) {
            if (position.playing && !section.progress.hasAttribute('data-playing')) graph.reveal(section.card);
            section.progress.toggleAttribute('data-playing', position.playing);
            const localBar = position.index - section.start + 1;
            const label = position.playing
                ? tr(`${section.count}마디 중 ${localBar}번째`, `Bar ${localBar} of ${section.count}`)
                : section.lengthLabel;
            if (section.progress.textContent !== label) section.progress.textContent = label;
        }
    }
    function button(parent, text, run, disabled = false) {
        const b = el('button', 'secondary', text);
        b.type = 'button'; b.disabled = disabled;
        b.addEventListener('click', run);
        parent.append(b);
        return b;
    }
    function choose(label, options, initial, mode = 'part') {
        const custom = mode !== 'part';
        return new Promise(resolve => {
            const dialog = el('dialog', 'section-choice');
            const form = el('form');
            form.method = 'dialog';
            const field = el('label', 'field', custom ? tr('가사 태그', 'Lyrics tag') : label);
            const select = el('select');
            for (const value of options) select.add(new Option(value, value));
            select.value = initial;
            field.append(select); form.append(field);
            let input;
            if (custom) {
                dialog.classList.add('section-name-dialog');
                dialog.setAttribute('aria-label', label);
                form.prepend(el('h2', '', label));
                input = el('input');
                input.type = 'text'; input.required = true; input.maxLength = 80;
                input.value = initial;
                const syncTag = () => {
                    const name = input.value.trim().toLowerCase();
                    select.selectedIndex = options.findIndex(tag => tag.toLowerCase() === name);
                    input.setCustomValidity(input.value.trim() ? '' : tr('섹션 이름을 입력하세요.', 'Enter a section name.'));
                };
                syncTag();
                input.addEventListener('input', syncTag);
                select.onchange = () => {
                    input.value = select.value;
                    input.setCustomValidity('');
                    input.focus(); input.select();
                };
                const nameField = el('label', 'field', tr('이름', 'Name'));
                nameField.append(input); form.append(nameField);
            }
            let bars;
            if (mode === 'blank') {
                bars = el('input'); bars.type = 'number'; bars.required = true;
                bars.min = '1'; bars.step = '1'; bars.value = '4';
                const lengthField = el('label', 'field', tr('마디 수', 'Number of bars'));
                lengthField.append(bars); form.append(lengthField);
            }
            const actions = el('div', 'actions');
            button(actions, tr('취소','Cancel'), () => dialog.close());
            const ok = el('button', 'primary', bars ? tr('추가','Add') : tr('적용','Apply'));
            ok.type = 'submit'; actions.append(ok); form.append(actions); dialog.append(form); panel.append(dialog);
            let answer;
            form.onsubmit = () => {
                answer = custom ? input.value.trim() : select.value;
                if (bars) answer = { name: answer, bars: bars.valueAsNumber };
            };
            dialog.addEventListener('close', () => { dialog.remove(); resolve(answer); }, { once: true });
            dialog.showModal();
        });
    }
    function chooseChords(existing, incoming) {
        if (!incoming.length) return 'keep';
        if (!existing.length) return 'melody';
        const sameNames = existing.length === incoming.length && existing.every((c, i) => c.name === incoming[i].name);
        if (sameNames && existing.every((c, i) => Math.abs(c.at - incoming[i].at) < 1e-9)) return 'keep';
        const describe = chords => chords.map(c => sameNames ? `${c.bar}:${Number(c.beat.toFixed(3))} ${c.name}` : c.name).join(' → ');
        return new Promise(resolve => {
            const dialog = el('dialog', 'section-choice chord-choice');
            const prompt = tr('어떤 코드 진행을 사용할까요?', 'Which chord progression should this section use?');
            dialog.setAttribute('aria-label', prompt);
            dialog.append(el('h2', '', prompt));
            for (const [value, label, chords] of [
                ['keep', tr('기존 코드 유지', 'Keep existing chords'), existing],
                ['melody', tr('멜로디의 코드 사용', 'Use melody chords'), incoming],
            ]) {
                const option = button(dialog, label, () => dialog.close(value));
                option.append(el('span', '', describe(chords)));
            }
            button(dialog, tr('취소','Cancel'), () => dialog.close());
            dialog.addEventListener('keydown', e => { if (e.key === 'Escape') e.stopPropagation(); });
            dialog.addEventListener('close', () => { dialog.remove(); resolve(dialog.returnValue); }, {once:true});
            panel.append(dialog);
            dialog.showModal();
        });
    }
    function activeTarget(node) {
        if (highlighted === node) return;
        highlighted?.removeAttribute('data-drop-active');
        highlighted = node;
        highlighted?.setAttribute('data-drop-active', '');
    }
    function handle(parent, type, label, snapshot, data, disabled = false) {
        const grip = el('button', 'section-handle');
        grip.type = 'button'; grip.disabled = disabled;
        grip.draggable = !disabled; grip.title = label; grip.setAttribute('aria-label', label);
        const origin = { ...data, snapshot, type };
        grip.addEventListener('pointerdown', event => {
            if (event.isPrimary && event.button === 0) pressedGrip = origin;
        });
        grip.addEventListener('dragstart', event => {
            // Scrolling between press and dragstart can put a different handle under the pointer.
            dragOrigin = pressedGrip ?? origin;
            pressedGrip = undefined;
            event.dataTransfer.setData(dragOrigin.type, String(dragOrigin.index));
            event.dataTransfer.effectAllowed = dragOrigin.type === sectionDrag ? 'move' : 'copy';
        });
        grip.addEventListener('dragend', () => { dragOrigin = undefined; activeTarget(null); });
        parent.append(grip);
        return grip;
    }
    function actionMenu(parent, grip, items) {
        const menu = el('div', 'section-menu');
        menu.popover = 'auto';
        grip.popoverTargetElement = menu;
        for (const [label, action] of items) {
            button(menu, label, () => { menu.hidePopover(); action(); });
        }
        parent.append(menu);
    }
    async function run(snapshot, operation) {
        if (pending || getState().busy) return;
        pending = true; status.textContent = '';
        try {
            const action = await operation();
            if (!action) return;
            const current = getState();
            if (current.tab !== snapshot.tab || current.abc !== snapshot.abc || current.busy || panel.hidden)
                throw Error(tr('악보가 바뀌었습니다. 다시 선택하세요.', 'The score changed. Select the section again.'));
            await apply(action, snapshot);
            if (action.operation === 'insert_blank' && getState().editor === snapshot.editor) {
                const section = groupBars(snapshot.editor.sectionPreview())[action.index];
                if (section) {
                    snapshot.editor.seekToBar(section.start);
                    render();
                    const entry = cards.get(section.id);
                    if (entry) graph.reveal(entry.card);
                }
            }
        } catch (error) {
            status.textContent = error.message;
        } finally { pending = false; render(); }
    }
    function drop(node, kind, snapshot, index, voice, allowLibrary = true) {
        node.dataset.sectionDrop = kind;
        node.dataset.index = index;
        if (voice) node.dataset.voice = voice;
        node.dataset.hint = { insert: tr('여기에 삽입','Insert here'), replace: tr('섹션 전체 교체','Replace section'),
            copy: tr(voice + '만 교체','Replace ' + voice + ' only') }[kind];
        const accept = event => {
            const types = event.dataTransfer.types;
            return !pending && !getState().busy && ((allowLibrary && types.includes(libraryType)) ||
                (kind === 'insert' && types.includes(sectionDrag)) || (kind === 'copy' && types.includes(partDrag)));
        };
        node.addEventListener('dragover', event => {
            if (!accept(event)) return;
            event.preventDefault(); event.stopPropagation(); activeTarget(node);
            event.dataTransfer.dropEffect = event.dataTransfer.types.includes(sectionDrag) ? 'move' : 'copy';
        });
        node.addEventListener('dragleave', event => {
            if (highlighted === node && !node.contains(event.relatedTarget)) activeTarget(null);
        });
        node.addEventListener('drop', event => {
            if (!accept(event)) return;
            event.preventDefault(); event.stopPropagation(); activeTarget(null);
            const id = event.dataTransfer.getData(libraryType);
            const origin = dragOrigin;
            void run(snapshot, async () => {
                if (!id) {
                    if (!origin || origin.snapshot.tab !== snapshot.tab || origin.snapshot.abc !== snapshot.abc)
                        throw Error(tr('같은 악보에서 다시 드래그하세요.', 'Drag again from this score.'));
                    if (kind === 'insert') return { operation: 'move', index, from: origin.index };
                    return { operation: 'copy', index, voice, from: origin.index, sourceVoice: origin.voice };
                }
                const melody = libraryAbc(id);
                if (!melody) throw Error(tr('라이브러리 멜로디를 찾을 수 없습니다.', 'Library melody unavailable.'));
                if (kind === 'insert') {
                    const name = await choose(tr('섹션 이름','Section name'), sectionNames(), 'Verse', 'name');
                    return name && { operation: kind, index, melody, name };
                }
                if (kind === 'replace') return { operation: kind, index, melody };
                const preview = await previewMelody(melody);
                const voices = preview.voices.filter(v => v.measures.some(b => b.tones.some(t => t.midi != null)));
                const choices = (voices.length ? voices : preview.voices).map(v => v.id === '1' ? 'Vocal' : v.id);
                const sourceVoice = choices.length > 1 ? await choose(tr('가져올 성부','Source part'), choices,
                    choices.includes(voice) ? voice : choices[0]) : choices[0];
                if (!sourceVoice) return;
                const group = groupBars(snapshot.preview)[index];
                const chordMode = await chooseChords(chordProgression(snapshot.preview, group.id), chordProgression(preview));
                return chordMode && { operation: kind, index, melody, voice, sourceVoice, chordMode };
            });
        });
    }
    function render() {
        if (panel.hidden) return;
        const state = getState();
        if (previous && ['tab','abc','preview','busy','undo','redo','language','error'].every(k => state[k] === previous[k])) {
            setPosition(state.editor?.sectionPosition());
            return;
        }
        if (!previous || state.tab !== previous.tab || state.abc !== previous.abc || state.preview !== previous.preview) status.textContent = '';
        previous = state;
        toolbar.replaceChildren(); track.replaceChildren(); cards.clear(); currentSection = undefined;
        for (const [key, label] of [['undo',tr('실행 취소','Undo')], ['redo',tr('다시 실행','Redo')]]) {
            button(toolbar, label, () => getState().editor?.restoreSection(key), !state[key] || state.busy);
        }
        toolbar.append(status);
        scrollbar.setAttribute('aria-label', tr('섹션 가로 스크롤', 'Scroll sections horizontally'));
        if (!state.preview && !state.empty) {
            status.textContent = state.error || tr('악보를 읽는 중…','Reading score…'); return;
        }
        const groups = groupBars(state.preview);
        if (groups.length && !expandedByEditor.has(state.editor)) expandedByEditor.set(state.editor, new Set());
        const boundary = i => {
            const label = tr('빈 섹션 추가', 'Add blank section');
            const slot = button(track, groups.length ? '+' : '+ ' + label, () => run(state, async () => {
                const values = await choose(label, sectionNames(), 'Verse', 'blank');
                return values && { operation: 'insert_blank', index: i, ...values };
            }), state.busy);
            slot.className = 'section-insert';
            slot.title = label;
            const start = i ? groups[i - 1].start + groups[i - 1].count : 0;
            slot.setAttribute('aria-label', tr(`${start + 1}마디에 빈 섹션 추가`, `Add blank section at bar ${start + 1}`));
            drop(slot, 'insert', state, i);
        };
        groups.forEach(({id, start, count}, index) => {
            boundary(index);
            const title = sectionLabel(id);
            const voices = state.preview.voices;
            const vocal = voices.find(v => v.id === 'Vocal' || v.id === '1');
            const card = el('article', 'section-card');
            const head = el('header');
            const grip = handle(head, sectionDrag, tr('섹션 메뉴 · 드래그하여 이동','Section menu · drag to move') + ' · ' + title, state, {index});
            const seek = () => {
                const current = getState();
                if (current.tab === state.tab && current.abc === state.abc) current.editor?.seekToBar(start);
            };
            const nameButton = button(head, title, seek);
            nameButton.className = 'section-title';
            card.addEventListener('click', event => {
                if (!event.target.closest('button, [draggable=true], [popover]')) seek();
            });
            const range = el('small', 'section-range', tr(`${start + 1}–${start + count}마디`, `Bars ${start + 1}–${start + count}`));
            const lengthLabel = tr(`${count}마디`, count === 1 ? '1 bar' : `${count} bars`);
            const progress = el('span', 'section-progress', lengthLabel);
            range.append(' · ', progress); head.append(range);
            cards.set(id, { card, start, count, progress, lengthLabel });
            actionMenu(head, grip, [
                [tr('이름 변경','Rename'), () => run(state, async () => {
                    const name = await choose(tr('섹션 이름','Section name'), sectionNames(), title, 'name');
                    return name && { operation: 'rename', index, name };
                })],
                [tr('복제','Duplicate'), () => run(state, () => ({ operation: 'duplicate', index }))],
                [tr('삭제','Delete'), () => run(state, () => ({ operation: 'delete', index }))],
            ]);
            const blankScore = groups.length === 1 && id === 'unsectioned#1' && !voices.some(v =>
                v.measures.some(bar => bar.events.some(e => e.kind === 'note' || e.kind === 'chord')));
            drop(blankScore ? card : head, 'replace', state, index); card.append(head);
            for (const voice of parts) {
                const v = voice === 'Vocal' ? vocal : voices.find(v => v.id === voice);
                const line = el('div', 'section-part');
                const partGrip = handle(line, partDrag, tr('성부 메뉴 · 드래그하여 복사', 'Part menu · drag to copy') + ' · ' + voice,
                    state, { index, voice }, !v || state.busy);
                line.append(el('strong','',voice + ' melody'));
                const notes = (v?.measures.slice(start, start + count) ?? []).reduce((sum,b,barIndex) =>
                    sum + b.events.filter(e => e.kind === 'note' && (!e.tieIn || (barIndex === 0 && e.offset[0] === 0))).length, 0);
                line.append(el('small','',notes ? tr(`음표 ${notes}개`, `${notes} notes`) : tr('쉼표만','Rests only')));
                actionMenu(line, partGrip, [
                    [tr('편집','Edit'), () => openPart(v.id, start)],
                    [tr('삭제','Delete'), () => run(state, () => ({ operation: 'clear', index, voice }))],
                ]);
                drop(line, 'copy', state, index, voice, !blankScore); card.append(line);
            }
            const chords = (vocal?.measures.slice(start,start + count) ?? []).flatMap(b => b.events.filter(e => e.kind === 'chord').map(e => e.text));
            const footer = el('div', 'section-chord-panel');
            const content = el('div', 'section-chords');
            for (const chord of chords) content.append(el('span', 'section-chord', chord));
            if (!chords.length) content.textContent = tr('코드 없음', 'No chords');
            content.id = 'section-chords-' + index;
            const expanded = expandedByEditor.get(state.editor);
            content.hidden = !expanded.has(id);
            const toggle = button(footer, tr('코드 진행', 'Chord progression'), () => {
                content.hidden = !content.hidden;
                if (content.hidden) expanded.delete(id);
                else expanded.add(id);
                toggle.setAttribute('aria-expanded', String(!content.hidden));
            });
            toggle.className = 'section-chords-toggle';
            toggle.setAttribute('aria-controls', content.id);
            toggle.setAttribute('aria-expanded', String(!content.hidden));
            footer.append(content); card.append(footer); track.append(card);
        });
        boundary(groups.length);
        graph.layout(canvasTab !== state.tab);
        canvasTab = state.tab;
        setPosition(state.editor?.sectionPosition());
    }
    return { render, setPosition, destroy: graph.destroy };
}
