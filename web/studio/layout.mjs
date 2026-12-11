const icons = {
    refresh: '<path d="M20 5v5h-5M4 19v-5h5"/><path d="M5 9a7.5 7.5 0 0 1 12.7-3L20 9M4 15l2.3 3A7.5 7.5 0 0 0 19 15"/>',
    tools: '<path d="M14.4 6.6 18 3a5 5 0 0 0-6.1 6.1l-8 8a2.1 2.1 0 0 0 3 3l8-8A5 5 0 0 0 21 6l-3.6 3.6-3-3Z"/>',
    trim: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8.1 8.1 12 12m-12-4.2L20 4"/>',
    trimSilence: '<path d="M4 5v14m16-14v14M9 9v6m3-9v12m3-8v4"/>',
    normalize: '<path d="M3 12h2m3-4v8m4-11v14m4-11v8m3-4h2"/>',
    reduceNoise: '<path d="m5 19 14-14M4 12h2m3-4v3m3 2v6m4-10v7m3-4h2"/>',
    undo: '<path d="M9 5 4 10l5 5M4 10h10a5 5 0 0 1 5 5v2"/>',
    redo: '<path d="m15 5 5 5-5 5m5-5H10a5 5 0 0 0-5 5v2"/>',
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    text: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
    hum: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-3 0h6"/>',
    abc: '<path d="M11.65 22H18a2 2 0 0 0 2-2V8a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 14 2H6a2 2 0 0 0-2 2v10.35"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M8 20v-7l3 1.474"/><circle cx="6" cy="20" r="2"/>',
    editor: '<path d="M12 5H5v14h14v-7M8 16l1-4L17 4l3 3-8 8z"/>',
    generate: '<circle cx="12" cy="12" r="10"/><path d="M6 12c0-1.7.7-3.2 1.8-4.2"/><circle cx="12" cy="12" r="2"/><path d="M18 12c0 1.7-.7 3.2-1.8 4.2"/>',
    minus: '<path d="M5 12h14"/>',
    trash: '<path d="M4 6h16m-13 0 1 14h8l1-14M9 6V3h6v3m-5 4v6m4-6v6"/>',
    library: '<path d="M3 4h4v16H3zM9 4h4v16H9zm6 1 4-1 4 15-4 1z"/>',
    projects: '<path d="M13 13.74a2 2 0 0 1-2 0L2.5 8.87a1 1 0 0 1 0-1.74L11 2.26a2 2 0 0 1 2 0l8.5 4.87a1 1 0 0 1 0 1.74z"/><path d="m20 14.285 1.5.845a1 1 0 0 1 0 1.74L13 21.74a2 2 0 0 1-2 0l-8.5-4.87a1 1 0 0 1 0-1.74l1.5-.845"/>',
    folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
    settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-1.1.8-1.5 1.2-1.5 2.5m0 3.5h.01"/>',
    arrow: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
    newProject: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8m-4-4v8"/>',
    save: '<path d="M4 3h13l4 4v14H3V3zM7 3v6h9V3M7 21v-8h10v8"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    external: '<path d="M13 4h7v7m0-7-10 10m-1-9H4v15h15v-5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    maximize: '<path d="M15 3h6v6m0-6-7 7M9 21H3v-6m0 6 7-7"/>',
    minimize: '<path d="M4 14h6v6m0-6-7 7M20 10h-6V4m0 6 7-7"/>',
    wave: '<path d="M3 12h2m2-4v8m4-12v16m4-14v12m4-9v6m2-3h1"/>',
    play: '<path d="m8 5 12 7-12 7z"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
    pause: '<path d="M9 5v14m6-14v14"/>',
    volume: '<path d="M11 5 6 9H3v6h3l5 4zM15 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
    muted: '<path d="M11 5 6 9H3v6h3l5 4zM16 9l5 6m0-6-5 6"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
};

export const studioIcon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;

import { setControlTitle } from '../i18n.mjs?v=20261211-studio';
import { settingsLayout } from './preferences.mjs?v=20261211-studio';
import { projectsLayout } from './projects.mjs?v=shared-menus';
import { promptPanel } from './prompt.mjs?v=section-name-tags';
import { expandedEditorLayout } from './text_editor.mjs';
import { hummingWorkspace } from './humming.mjs?v=shared-menus';

export function mountStudioLayout(shadow, english) {
    shadow.innerHTML = studioLayout((ko, en) => english ? en : ko);
    const alternate = document.createElement('template');
    alternate.innerHTML = studioLayout((ko, en) => english ? ko : en);
    // Bind template copy to the existing nodes, preserving editor state and event listeners.
    const copy = [];
    const walk = root => document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    const live = walk(shadow), other = walk(alternate.content);
    for (let source = live.nextNode(), alt = other.nextNode(); source && alt; source = live.nextNode(), alt = other.nextNode()) {
        const bind = (name, a, b) => {
            if (a !== b && b !== null) copy.push({ source, name, en: english ? a : b, ko: english ? b : a });
        };
        if (source.nodeName !== alt.nodeName) throw Error('Studio translation templates differ');
        if (source.nodeType === Node.TEXT_NODE) bind(null, source.data, alt.data);
        else for (const key of ['title','aria-label','placeholder','alt']) {
            if (source.hasAttribute(key)) bind(key, source.getAttribute(key), alt.getAttribute(key));
        }
    }
    return function updateLayoutLanguage(useEnglish) {
        for (const { source, name, en, ko } of copy) {
            const value = useEnglish ? en : ko;
            if (name === 'title') setControlTitle(source, value);
            else if (name) source.setAttribute(name, value);
            else source.data = value;
        }
    };
}

export function studioLayout(tr) {
    const descriptions = {
        text: [tr('프롬프트', 'Prompt'), tr('원하는 음악의 스타일과 가사를 입력하면, AI가 곡을 만들어줘요.', 'Describe a style and enter lyrics to compose a song.'),
            tr('원하는 분위기와 가사로 음악을 만들어요.', 'Start with a style and lyrics.')],
        hum: [tr('허밍', 'Humming'), tr('직접 흥얼거린 멜로디로 곡을 만들어요.', 'Turn a hummed melody into a song.'),
            tr('흥얼거린 멜로디로 곡을 만들어요.', 'Start with a recording or audio file.')],
        abc: [tr('악보', 'Score'), tr('악보를 열고 재생하거나 편집하세요.', 'Open, play and edit your score.'),
            tr('기존 악보를 오디오로 만들어요.', 'Start with an existing ABC score.')],
        generate: ['Generate', tr('준비한 입력을 확인하고 곡을 생성하세요.', 'Review your inputs and generate a song.')],
        projects: [tr('내 프로젝트', 'My projects'), tr('로컬에 저장한 HumComposer 프로젝트를 열어요.', 'Open a HumComposer project saved on this device.')],
        library: [tr('라이브러리','Library'), tr('저장된 곡과 허밍 멜로디를 듣고 악보를 여세요.','Listen to saved songs and melodies and open their scores.')],
        settings: [tr('설정','Settings')],
        help: [tr('도움말', 'Help'), tr('작업별 입력과 결과를 확인하는 방법을 알아보세요.', 'Learn how to provide inputs and work with results.')],
    };
    const home = tr('홈','Home');
    const tasks = ['text','hum','abc'];
    const heading = (id, navigation = '') => `<header class="page-heading">${studioIcon(id)}<div><h1 tabindex="-1">${descriptions[id][0]}</h1><p>${descriptions[id][1]}</p></div>${navigation}</header>`;
    const nav = id => `<button type="button" data-route="${id}" data-nav>${studioIcon(id)}<span>${id === 'home' ? home : descriptions[id][0]}</span></button>`;
    const button = (action, label, icon, primary = false) => `<button type="button" data-action="${action}" class="${primary ? 'primary' : 'secondary'}">${icon ? studioIcon(icon) : ''}${label}</button>`;
    const fieldWithHelp = (key, label, description, renderControl) => {
        const id = 'studio-' + key.replace(':', '-');
        return `<div class="field">
        <div class="field-heading"><label for="${id}">${label}</label>
        <button class="field-help" type="button" aria-label="${tr('설명','About')} · ${label}"
            aria-describedby="${id}-help">${studioIcon('help')}</button>
        <span class="field-tooltip" id="${id}-help" role="tooltip">${description}</span></div>
        ${renderControl(`id="${id}" data-bind="${key}" aria-describedby="${id}-help"`)}</div>`;
    };
    const describedNumber = (key, label, description, decimals) => fieldWithHelp(key, label, description,
        attrs => `<input ${attrs} type="number" data-node-range${decimals ? ` data-decimals="${decimals}"` : ''}>`);
    const describedChoice = (key, label, description) => fieldWithHelp(key, label, description,
        attrs => `<select ${attrs} data-widget-options></select>`);
    const generationMode = `<div class="field"><label for="studio-cot">${tr('생성 방식','Generation mode')}</label>
        <select id="studio-cot" data-bind="studio:cot">
            <option value="full">${tr('멜로디와 코드','Melody and chords')} (full)</option>
            <option value="melody">${tr('멜로디만','Melody only')} (melody)</option>
        </select>
        <small id="cot-unavailable" class="field-hint" hidden>${tr(
            '현재 ComfyUI에 생성 방식이 등록되어 있지 않습니다. 작업을 저장한 뒤 ComfyUI 서버를 재시작해 주세요.',
            'Generation mode is unavailable in the current ComfyUI session. Save your work, then restart the ComfyUI server.')}</small></div>`;
    const basicFields = [
        describedNumber('music-generation:max_duration', tr('최대 길이(초)','Max duration (s)'), tr(
            '생성할 음악의 최대 길이를 초 단위로 정합니다. 곡은 이보다 일찍 끝날 수 있습니다.',
            'Sets the maximum length in seconds. The song can end earlier.'), 2),
        describedNumber('audio-latent:batch_size', tr('음향 변형 수','Acoustic variations'), tr(
            '한 번에 저장할 오디오 버전 수입니다. 예를 들어 3으로 설정하면 같은 음악을 세 번 합성해 각각 WAV 파일로 저장합니다.',
            'Sets how many audio versions to save per run. A value of 3 renders the same musical plan three times and saves each version as a separate WAV.')),
        describedNumber('sampler:steps', tr('음향 스텝','Acoustic steps'), tr(
            '오디오를 합성할 때 노이즈를 몇 단계에 걸쳐 제거할지 정합니다. 단계를 늘리면 보통 합성 시간이 길어집니다.',
            'Sets the number of denoising steps used to synthesize the audio. More steps usually take longer.')),
        describedNumber('music-generation:seed', tr('음악 시드','Seed'), tr(
            'YuE2가 가사와 스타일, 악보를 바탕으로 음악을 생성할 때 쓰는 난수값입니다. 완성곡의 표현이 달라질 수 있어요.',
            'Random seed YuE2 uses to generate music from the lyrics, style and score. It can change the performance.')),
        describedChoice('music-generation:control_after_generate', tr('음악 시드 모드','Seed mode'), tr(
            '다음 생성에 쓸 음악 시드를 정합니다. fixed는 현재 값을 유지하고, increment와 decrement는 1씩 올리거나 내리며, randomize는 새 값을 무작위로 고릅니다.',
            'Controls the music seed for the next run. Fixed keeps the current value, increment adds 1, decrement subtracts 1, and randomize picks a new value.')),
    ];
    const composeFields = [
        describedNumber('score-generation:seed', tr('악보 시드','Score seed'), tr(
            '스타일과 가사로 새 악보를 만들 때 쓰는 난수값입니다. 값을 바꾸면 같은 입력에서도 다른 악보가 나올 수 있어요.',
            'Random seed for writing a new score. Changing it can produce a different score from the same inputs.')),
        describedNumber('score-generation:temperature', tr('온도','Temperature'), tr(
            '0.0~5.0 사이에서 조절합니다. 낮추면 가능성이 높은 음표와 기호를 선호하고, 높이면 선택이 다양해집니다.',
            'Ranges from 0.0 to 5.0. Lower values favor the most likely notes and symbols. Higher values allow more variety.'), 1),
        describedNumber('score-generation:top_p', 'Top P', tr(
            '가능성이 높은 후보부터 확률의 합이 이 값에 이를 때까지 포함합니다. 낮출수록 후보가 줄어듭니다.',
            'Keeps the most likely candidates until their combined probability reaches this threshold. Lower values narrow the selection.'), 2),
        describedNumber('score-generation:top_k', 'Top K', tr(
            '다음 악보 기호를 고를 때 고려할 후보 수입니다. 낮추면 가장 가능성 높은 몇 개로 선택을 좁힙니다.',
            'Limits how many candidates can be chosen for the next score token. Lower values keep only the most likely choices.')),
        describedNumber('score-generation:repetition_penalty', tr('반복 패널티','Repetition penalty'), tr(
            '1이면 반복에 영향을 주지 않습니다. 1보다 높이면 최근에 사용한 악보 기호가 다시 나올 가능성이 줄어듭니다.',
            'At 1, repetition is unaffected. Values above 1 discourage reusing recent score tokens.'), 3),
        describedNumber('score-generation:penalty_window', tr('반복 검사 범위','Penalty window'), tr(
            '반복 패널티를 적용할 때 되돌아볼 최근 ABC 토큰 수입니다. 높일수록 더 앞부분까지 확인합니다.',
            'Sets how many recent ABC tokens the repetition penalty checks. Larger values look further back in the score.')),
        describedNumber('score-generation:max_abc_tokens', tr('최대 ABC 토큰','Max ABC tokens'), tr(
            '악보에 사용할 수 있는 ABC 토큰 수의 상한입니다. 이어 쓰기에서는 시작 멜로디도 이 한도에 포함됩니다.',
            'Caps the number of ABC tokens available for the score. When continuing a melody, its tokens count toward this limit.')),
    ];
    const advancedGroups = [
        ['semantic', tr('음악 토큰 생성','Semantic generation'), [
            describedNumber('music-generation:temperature', tr('온도','Temperature'), tr(
                '다음 음악 토큰을 얼마나 다양하게 고를지 조절합니다. 낮추면 가능성이 높은 후보에 집중합니다.',
                'Controls variety when choosing the next music token. Lower values favor the most likely choices.'), 1),
            describedNumber('music-generation:top_p', 'Top P', tr(
                '가능성이 높은 음악 토큰부터 확률의 합이 이 값에 이를 때까지 후보에 포함합니다. 낮출수록 선택 폭이 좁아집니다.',
                'Keeps the most likely music tokens until their combined probability reaches this threshold. Lower values narrow the selection.'), 2),
            describedNumber('music-generation:top_k', 'Top K', tr(
                '다음 음악 토큰을 고를 때 고려할 후보 수의 상한입니다. 예를 들어 10이면 가능성이 가장 높은 10개까지 고려합니다.',
                'Limits the number of candidates for the next music token. For example, 10 allows up to the ten most likely choices.')),
            describedNumber('music-generation:repetition_penalty', tr('반복 패널티','Repetition penalty'), tr(
                '1이면 반복 확률을 조정하지 않습니다. 1보다 높이면 최근 사용한 음악 토큰을 다시 고를 확률이 낮아집니다.',
                'At 1, repetition is unaffected. Values above 1 discourage reusing recent music tokens.'), 2),
            describedNumber('music-generation:cfg_scale', tr('CFG 스케일','CFG scale'), tr(
                '음악 토큰을 생성할 때 스타일과 가사의 영향을 조절합니다. 1보다 높이면 그 영향을 강화합니다.',
                'Controls how strongly style and lyrics guide music token generation. Values above 1 strengthen their influence.'), 2),
        ]],
        ['acoustic', tr('음향 생성','Acoustic generation'), [
            describedNumber('sampler:seed', tr('음향 시드','Acoustic seed'), tr(
                '생성된 음악을 실제 오디오로 합성할 때 ComfyUI가 쓰는 난수값입니다. 같은 악보와 음악 시드에서도 소리가 달라질 수 있어요.',
                'Random seed ComfyUI uses to synthesize the final audio. Sound can vary with the same score and music seed.')),
            describedChoice('sampler:sampler_name', tr('샘플러','Sampler'), tr(
                '오디오 합성의 각 단계에서 노이즈를 제거하는 계산 방법을 선택합니다.',
                'Selects the method used to remove noise at each step of audio synthesis.')),
            describedChoice('sampler:scheduler', tr('스케줄러','Scheduler'), tr(
                '오디오 합성 단계에 사용할 노이즈 수준의 순서를 정합니다.',
                'Sets the sequence of noise levels used across the audio synthesis steps.')),
            describedNumber('sampler:cfg', 'CFG', tr(
                '오디오를 합성할 때 생성된 음악 토큰의 영향을 조절합니다. 1보다 높이면 해당 조건을 더 강하게 반영합니다.',
                'Controls how strongly the generated music tokens guide audio synthesis. Values above 1 emphasize that conditioning.'), 1),
            describedNumber('sampler:denoise', tr('디노이즈','Denoise'), tr(
                '오디오 합성의 시작 노이즈 수준을 조절합니다. 1에서는 전체 노이즈 제거 과정을 사용하고, 낮추면 더 낮은 노이즈 수준에서 시작합니다.',
                'Controls the starting noise level for audio synthesis. At 1 the full denoising schedule is used. Lower values start at a lower noise level.'), 2),
        ]],
    ];
    const advancedLabel = tr('고급 설정','Advanced settings');
    const advancedSettings = `<details class="generation-advanced"><summary>${advancedLabel}</summary>
        <div class="generation-tabs" role="tablist" aria-label="${advancedLabel}">
            ${advancedGroups.map(([id, label]) => `<button type="button" role="tab" id="generation-tab-${id}" aria-controls="generation-panel-${id}"
                data-generation-tab="${id}" aria-selected="${id === 'semantic'}" tabindex="${id === 'semantic' ? 0 : -1}">${label}</button>`).join('')}
        </div>${advancedGroups.map(([id,,fields]) => `<div class="generation-fields" role="tabpanel" id="generation-panel-${id}"
            aria-labelledby="generation-tab-${id}" ${id === 'semantic' ? '' : 'hidden'}>${fields.join('')}</div>`).join('')}
        </details>`;
    const homeHeading = (title, action) => `<div class="section-title"><h2>${title}</h2>
        <button type="button" class="home-link" data-action="${action}" aria-label="${title} · ${tr('전체 보기','View all')}">${tr('전체 보기','View all')}${studioIcon('arrow')}</button></div>`;
    return `<link rel="stylesheet"><dialog class="studio-dialog" aria-label="HumComposer Studio">
        <div class="studio-layout">
        <aside class="sidebar">
        <div class="brand">${studioIcon('wave')}<strong>HumComposer</strong><span>ComfyUI · YuE2</span></div>
        <nav aria-label="${tr('작업 메뉴','Workspace navigation')}">
            ${['home',...tasks,'generate'].map(nav).join('')}<hr>${['projects','library','settings','help'].map(nav).join('')}
        </nav></aside>
        <div class="stage">
        <header class="stage-top">
            <button type="button" class="top-project" popovertarget="studio-project-switch" title="${tr('프로젝트 전환','Switch project')}">
                ${studioIcon('projects')}<strong data-top-project></strong>${studioIcon('down')}</button>
            <div id="studio-project-switch" class="top-menu" popover="auto" data-projects="switch"></div>
            <span class="project-save-status" role="status" data-project-status></span>
            <div class="top-actions">
                ${button('new-project',tr('새로 만들기','New'),'plus',true)}
                ${button('open-project',tr('열기','Open'),'projects')}
                <button type="button" class="top-save" popovertarget="studio-save-menu">
                    ${studioIcon('save')}<span>${tr('저장','Save')}</span>${studioIcon('down')}</button>
                <div id="studio-save-menu" class="top-menu" popover="auto">
                    <button type="button" data-action="top-save">${tr('저장','Save')}</button>
                    <button type="button" data-action="top-save-as">${tr('다른 이름으로 저장','Save as')}</button></div>
                <button type="button" class="quiet" data-action="close" aria-label="${tr('ComfyUI로 돌아가기','Back to ComfyUI')}"><span>${tr('ComfyUI로 돌아가기','Back to ComfyUI')}</span>${studioIcon('external')}</button></div>
        </header>
        <dialog class="project-picker" aria-labelledby="project-picker-title">
            <div class="compose-heading"><h2 id="project-picker-title">${tr('프로젝트 열기','Open project')}</h2>
                <button class="compose-close" type="button" data-action="close-project-picker" aria-label="${tr('닫기','Close')}">×</button></div>
            <p class="field-hint" data-project-folder></p>
            <div class="project-list" data-projects="picker"></div>
            ${button('browse-project',tr('다른 위치에서 가져오기','Browse another location'),'folder')}
            <input type="file" accept=".json,application/json" data-project-file hidden>
        </dialog>
        <main class="workspace">
        <section class="page home" id="home" data-page>
            <header class="home-heading"><h1 tabindex="-1">${tr('작업실','Workspace')}</h1>
                <p>${tr('아이디어, 허밍, 프롬프트로 음악을 만드세요.','Compose music from ideas, humming, or prompts.')}</p>
            </header>
            <div class="home-project-grid">
                <section class="panel home-current"><div class="section-title"><h2>${tr('이어서 작업','Continue working')}</h2></div>
                    <p data-home-empty hidden>${tr('이어서 작업할 프로젝트가 없습니다.', 'No project to continue.')}</p>
                    <div class="current-project-body">
                        <div class="project-cover">
                            <button type="button" class="cover-picker" data-pick-cover>
                                <img hidden alt="">
                                <span>${studioIcon('plus')}${tr('표지 추가','Add cover')}</span>
                            </button>
                            <button type="button" class="cover-remove" data-remove-cover hidden
                                title="${tr('앨범 커버 삭제','Remove album cover')}" aria-label="${tr('앨범 커버 삭제','Remove album cover')}">×</button>
                            <input type="file" data-cover-file accept="image/jpeg,image/png,image/webp" hidden>
                        </div>
                        <div class="current-project-details"><h3 data-home-title></h3><p data-home-edited></p>
                        <div class="home-current-actions"><div class="home-stages">
                            ${[['text','text',descriptions.text[0]],['hum','hum',descriptions.hum[0]],['abc','abc',descriptions.abc[0]],['generate','wave',tr('오디오','Audio')]].map(([route,icon,label]) =>
                                `<button type="button" data-route="${route}">${studioIcon(icon)}<span>${label}</span><span data-stage="${route}" aria-hidden="true"></span></button>`).join('')}
                        </div>${button('continue-project',tr('계속하기','Continue'),'play',true)}</div>
                        </div>
                    </div>
                </section>
                <section class="panel home-projects">${homeHeading(tr('최근 프로젝트','Recent projects'),'all-projects')}
                    <div class="project-list" data-projects="recent"></div></section>
            </div>
            <div class="home-media-grid">
                <section class="panel song-library">${homeHeading(tr('최근 곡','Recent songs'),'all-songs')}<div class="media-list" data-song-list></div></section>
                <section class="panel">${homeHeading(tr('최근 멜로디','Recent melodies'),'all-melodies')}<div class="media-list" data-home-melodies></div></section>
            </div>
        </section>
        <section class="page" id="text" data-page hidden>${heading('text')}
            ${promptPanel(tr, studioIcon)}
        </section>
        <section class="page" id="hum" data-page hidden>${heading('hum')}
            ${hummingWorkspace(tr, studioIcon)}
        </section>
        <section class="page" id="abc" data-page hidden>${heading('abc')}
            <div class="action-bar score-source-actions">
                <button type="button" class="primary" data-action="open-compose-score">${studioIcon('generate')}<span data-score-action-label>${tr('악보 생성','Generate score')}</span></button>
                <button type="button" class="secondary" data-action="use-generated" data-score-result hidden>${tr('작곡에 사용한 악보 열기','Open composition score')}</button>
            </div>
            <div class="score-tabs" role="tablist" aria-label="${tr('열린 악보','Open scores')}" data-score-tabs></div>
            <div class="score-workspace">
                <div class="score-documents"><div class="score-wrap" data-score-host></div>
                    <div data-empty-score-actions hidden>
                        <p class="field-hint" data-score-start-hint>${tr('빈 악보를 만들거나 기존 ABC 파일을 여세요. 라이브러리 멜로디를 여기에 놓아도 됩니다.', 'Create a blank score, open an ABC file, or drop a melody here from the library.')}</p>
                        <p class="field-hint" data-score-opening hidden>${tr('악보를 여는 중…', 'Opening score…')}</p>
                        <div class="actions">
                            ${button('new-blank-score',tr('빈 악보 만들기','New blank score'),'plus')}
                            ${button('open-empty-score',tr('기존 ABC 열기','Open existing ABC'),'folder')}
                        </div>
                    </div>
                </div>
                <aside class="panel score-library" aria-labelledby="score-library-title">
                    <h2 id="score-library-title">${tr('멜로디 라이브러리','Melody library')}</h2>
                    <p class="field-hint">${tr('편집을 켜고 멜로디를 바꿀 마디에 놓으세요.', 'Turn on Edit and drop a melody on the bar to replace.')}</p>
                    <div class="library-items" data-library-items></div>
                    <form data-library-form>
                        <label class="field library-part">${tr('대상 성부','Target part')}<select name="voice"></select></label>
                        <label class="field">${tr('시작 마디','Starting bar')}<input name="bar" type="number" min="1" step="1" value="1" required></label>
                        <button type="submit" class="primary">${tr('삽입','Insert')}</button>
                    </form>
                </aside>
            </div>
        </section>
        <section class="page" id="generate" data-page hidden>${heading('generate')}
            <section class="panel generate-settings" aria-labelledby="generate-settings-title">
                <div class="generate-source">
                    <label class="field">${tr('사용할 악보','Source score')}
                        <select data-score-source aria-describedby="generate-source-hint"></select>
                    </label>
                    ${generationMode}
                </div>
                <p class="field-hint generate-source-hint" id="generate-source-hint" data-source-hint></p>
                <h2 id="generate-settings-title">${tr('생성 설정','Generation settings')}</h2>
                <div class="generation-fields">${basicFields.join('')}</div>
                ${advancedSettings}
                <div class="action-bar generate-action"><span class="field-hint" data-generation-summary></span>${button('generate-audio',tr('곡 생성','Generate Music'),'generate',true)}</div>
            </section>
            <section class="panel song-library" data-latest-result hidden><h2>${tr('방금 생성한 곡','Latest generation')}</h2><div class="media-list" data-song-list="latest"></div></section>
        </section>
        <section class="page" id="projects" data-page hidden>${heading('projects')}
            ${projectsLayout(tr, studioIcon)}
        </section>
        <section class="page" id="library" data-page hidden>${heading('library')}
            <div class="panel">
                <div class="media-library-toolbar">
                    <div role="tablist" class="generation-tabs" aria-label="${descriptions.library[0]}">
                        ${[['songs',tr('곡','Songs')],['melodies',tr('멜로디','Melodies')]].map(([key,label]) =>
                            `<button type="button" id="media-tab-${key}" role="tab" data-media-tab="${key}" aria-controls="media-panel-${key}" aria-selected="${key === 'songs'}" tabindex="${key === 'songs' ? 0 : -1}">${label}</button>`).join('')}
                    </div>
                    <select data-media-scope aria-label="${tr('프로젝트 필터','Filter by project')}"></select>
                </div>
                <div id="media-panel-songs" class="media-list" role="tabpanel" aria-labelledby="media-tab-songs"></div>
                <div id="media-panel-melodies" class="media-list" role="tabpanel" aria-labelledby="media-tab-melodies" hidden></div>
            </div>
        </section>
        <section class="page" id="settings" data-page hidden><header class="page-heading">${studioIcon('settings')}<h1 tabindex="-1">${descriptions.settings[0]}</h1></header>${settingsLayout(tr, studioIcon)}</section>
        <section class="page" id="help" data-page hidden>${heading('help')}<dl class="panel help-list">
            <dt>${descriptions.text[0]}</dt><dd>${tr('곡 스타일과 가사를 입력하세요. 악보는 악보 페이지에서 생성할 수 있습니다.','Enter the style and lyrics here. To generate a score, open Score.')}</dd>
            <dt>${descriptions.hum[0]}</dt><dd>${tr('녹음하거나 오디오 파일을 선택하세요. 선택한 멜로디를 편집하고 채보할 수 있어요.','Record or choose an audio file. Edit and transcribe the selected melody.')}</dd>
            <dt>${descriptions.abc[0]}</dt><dd>${tr('악보를 열거나 생성하고, 편집을 켜서 음표나 ABC를 수정하세요.', 'Open or generate a score. Turn on Edit to change notes or ABC.')}</dd>
            <dt>Generate</dt><dd>${tr('프롬프트만으로 곡을 만들려면 악보에서 없음을 선택하세요. 악보를 함께 사용하려면 목록에서 선택하세요.','Choose None under Score to generate from Prompt alone, or select a score to use with Prompt.')}</dd>
        </dl>
            <details class="panel diagnostics-help"><summary>${tr('문제 해결 · 생성 과정 확인','Troubleshooting · Review generation')}</summary>
                <p class="field-hint">${tr(
                    '악보를 사용하는 생성 방식에서 오디오와 함께 악보 검사 결과 및 생성 보고서를 만듭니다. 허밍 입력을 사용했다면 채보·조성 분석과 코드 추천도 확인할 수 있어요. 아래 재생 바의 메뉴에서 생성 보고서를 열어 보세요.',
                    'In a generation mode that uses a score, render audio with a score check and generation reports. Humming input can add transcription, key analysis and chord suggestions. Open Generation reports from the player menu.')}</p>
                ${button('diagnostics',tr('오디오와 생성 보고서 만들기','Render audio and generation reports'))}
            </details>
        </section>
        </main>
        <div class="run-status"><span role="status"></span>${button('cancel',tr('취소','Cancel'))}</div>
        <footer class="result-dock" aria-label="${tr('생성 결과 플레이어','Generated song player')}">
            <div class="result-bar">
                <button class="result-control" type="button" data-action="play-audio" disabled></button>
                <span class="result-art">${studioIcon('wave')}</span>
                <div class="result-track">
                    <div class="result-info">
                        <strong>${tr('완성곡','Generated song')}</strong>
                        <span data-result-caption></span>
                    </div>
                    <div class="result-progress">
                        <input type="range" min="0" max="1000" value="0" aria-label="${tr('재생 위치','Playback position')}" data-seek disabled>
                        <span data-time></span>
                    </div>
                </div>
                <details class="result-options" hidden>
                    <summary class="result-control" aria-label="${tr('결과 메뉴','Result options')}" title="${tr('결과 메뉴','Result options')}">${studioIcon('more')}</summary>
                    <div class="result-options-panel">
                        ${button('result-folder',tr('폴더에서 열기','Open in folder'),'folder')}
                        ${button('use-generated',tr('생성 악보 편집','Edit generated score'),'editor')}
                        <details data-diagnostics hidden><summary>${tr('생성 보고서','Generation reports')}</summary><div class="report" data-reports></div></details>
                    </div>
                </details>
                <button class="result-control" type="button" data-action="toggle-mute"
                    aria-label="${tr('음소거','Mute')}" aria-pressed="false" disabled>${studioIcon('volume')}</button>
                <audio class="result-player" preload="metadata" hidden></audio>
            </div>
        </footer>
        </div></div>${expandedEditorLayout(tr, studioIcon)}</dialog>
        <dialog class="compose-score-dialog score-name-dialog" aria-labelledby="score-name-heading">
            <form><h2 id="score-name-heading">${tr('빈 악보 만들기','New blank score')}</h2>
                <label class="field">${tr('악보 이름','Score name')}
                    <input name="title" type="text" required maxlength="100" autocomplete="off" dir="auto">
                </label>
                <div class="actions"><button type="button" class="secondary" data-name-cancel>${tr('취소','Cancel')}</button>
                    <button type="submit" class="primary">${tr('만들기','Create')}</button></div>
            </form>
        </dialog>
        <dialog class="compose-score-dialog prompt-score-dialog" aria-labelledby="prompt-score-heading">
            <form><h2 id="prompt-score-heading">${tr('악보 만들기','Create score')}</h2>
                <label class="field">${tr('악보 파일 이름','Score filename')}
                    <input type="text" name="scoreName" required maxlength="100" autocomplete="off" dir="auto">
                    <small class="field-hint">${tr('설정한 악보 폴더에 .abc로 저장합니다.','Saved as an .abc file in your score folder.')}</small>
                </label>
                <div class="actions"><button type="button" class="secondary" data-cancel-prompt-score>${tr('취소','Cancel')}</button>
                    <button type="submit" class="primary">${tr('악보 만들기','Create score')}</button></div>
            </form>
        </dialog>
        <dialog class="compose-score-dialog" aria-labelledby="compose-score-title">
            <form data-compose-form>
                <header class="compose-heading">
                    <h2 id="compose-score-title">${tr('악보 생성','Generate score')}</h2>
                    <button type="button" class="compose-close" data-compose-cancel aria-label="${tr('닫기','Close')}">×</button>
                </header>
                <label class="field" data-compose-name>${tr('악보 이름 (선택)','Score name (optional)')}
                    <input type="text" name="scoreTitle" maxlength="100" autocomplete="off" dir="auto">
                </label>
                <div class="field">
                    <label for="compose-source">${tr('소스 멜로디','Source melody')}</label>
                    <select id="compose-source" data-compose-melody aria-describedby="compose-source-hint"></select>
                    <p id="compose-source-hint"></p>
                </div>
                <fieldset class="compose-planning">
                    <legend>${tr('작곡 계획','Planning mode')}</legend>
                    <label><input type="radio" name="planningMode" value="full" checked aria-describedby="compose-full-hint">
                        <strong>${tr('멜로디와 코드','Melody &amp; Chords')}</strong>
                        <small id="compose-full-hint">${tr('멜로디와 코드 진행을 함께 생성합니다.','Generate melody and chord progression.')}</small>
                    </label>
                    <label><input type="radio" name="planningMode" value="melody" aria-describedby="compose-melody-hint">
                        <strong>${tr('멜로디만','Melody Only')}</strong>
                        <small id="compose-melody-hint">${tr('화성과 반주를 더 자유롭게 구성할 수 있습니다.','Allow more freedom in harmony and accompaniment.')}</small>
                    </label>
                </fieldset>
                <details class="compose-advanced"><summary>${advancedLabel}</summary>
                    <div class="generation-fields">${composeFields.join('')}</div>
                </details>
                <div class="actions">
                    <button type="button" class="secondary" data-compose-cancel>${tr('취소','Cancel')}</button>
                    <button type="submit" class="primary">${studioIcon('generate')}<span data-compose-label>${tr('악보 생성','Generate score')}</span></button>
                </div>
            </form>
        </dialog>
        <dialog class="compose-score-dialog interrupt-task-dialog" aria-labelledby="interrupt-task-title" aria-describedby="interrupt-task-detail">
            <form method="dialog">
                <h2 id="interrupt-task-title">${tr('현재 작업을 취소할까요?', 'Cancel the current task?')}</h2>
                <p id="interrupt-task-detail"></p>
                <div class="actions">
                    <button type="submit" value="stay" class="secondary" autofocus>${tr('작업 계속', 'Keep working')}</button>
                    <button type="submit" value="interrupt" class="primary">${tr('작업 취소 후 계속', 'Cancel task and continue')}</button>
                </div>
            </form>
        </dialog>
        <dialog class="compose-score-dialog delete-melody-dialog" aria-labelledby="delete-melody-title">
            <form method="dialog">
                <h2 id="delete-melody-title">${tr('연결된 ABC 채보도 삭제할까요?', 'Also delete the linked ABC transcription?')}</h2>
                <p data-delete-melody-name></p>
                <ul data-delete-transcriptions></ul>
                <div class="actions">
                    <button value="cancel" class="secondary" autofocus>${tr('취소', 'Cancel')}</button>
                    <button value="audio" class="secondary">${tr('멜로디만 삭제', 'Delete melody only')}</button>
                    <button value="both" class="primary">${tr('멜로디와 채보 삭제', 'Delete melody and transcription')}</button>
                </div>
            </form>
        </dialog>
        <dialog class="compose-score-dialog close-score-dialog" aria-labelledby="close-score-title">
            <form method="dialog">
                <h2 id="close-score-title">${tr('변경사항을 저장할까요?', 'Save changes before closing?')}</h2>
                <p data-close-score-name></p>
                <p role="alert" hidden></p>
                <div class="actions">
                    <button type="submit" value="cancel" class="secondary" autofocus>${tr('취소', 'Cancel')}</button>
                    <button type="submit" value="discard" class="secondary">${tr('저장하지 않고 닫기', 'Discard and close')}</button>
                    <button type="submit" value="save" class="primary">${tr('저장 후 닫기', 'Save and close')}</button>
                </div>
            </form>
        </dialog>`;
}
