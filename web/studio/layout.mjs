import { setControlTitle } from '../i18n.mjs?v=20261211-studio';
import { studioIcon } from './icons.mjs';
import { generationPanel } from './execution/layout.mjs';
import { scorePanel, scoreCreationDialogs, closeScoreDialog } from './score/layout.mjs';
import { mediaLibraryPanel, resultPlayer } from './media/layout.mjs';
import { settingsLayout } from './settings/layout.mjs';
import { projectToolbar, currentProjectPanel, projectsLayout } from './projects/layout.mjs';
import { promptPanel } from './prompt/panel.mjs?v=section-name-tags';
import { expandedEditorLayout } from './prompt/expanded_editor.mjs';
import { hummingWorkspace } from './humming/layout.mjs';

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

const button = (action, label, icon, primary = false) => `<button type="button" data-action="${action}" class="${primary ? 'primary' : 'secondary'}">${icon ? studioIcon(icon) : ''}${label}</button>`;

function pageCopy(tr) {
    return {
        home: { title: tr('홈','Home') },
        text: {
            title: tr('프롬프트', 'Prompt'),
            description: tr('원하는 음악의 스타일과 가사를 입력하면, AI가 곡을 만들어줘요.', 'Describe a style and enter lyrics to compose a song.'),
        },
        hum: {
            title: tr('허밍', 'Humming'),
            description: tr('직접 흥얼거린 멜로디로 곡을 만들어요.', 'Turn a hummed melody into a song.'),
        },
        abc: {
            title: tr('악보', 'Score'),
            description: tr('악보를 열고 재생하거나 편집하세요.', 'Open, play and edit your score.'),
        },
        generate: {
            title: 'Generate',
            description: tr('준비한 입력을 확인하고 곡을 생성하세요.', 'Review your inputs and generate a song.'),
        },
        projects: {
            title: tr('내 프로젝트', 'My projects'),
            description: tr('로컬에 저장한 HumComposer 프로젝트를 열어요.', 'Open a HumComposer project saved on this device.'),
        },
        library: {
            title: tr('라이브러리','Library'),
            description: tr('저장된 곡과 허밍 멜로디를 듣고 악보를 여세요.','Listen to saved songs and melodies and open their scores.'),
        },
        settings: { title: tr('설정','Settings') },
        help: {
            title: tr('도움말', 'Help'),
            description: tr('작업별 입력과 결과를 확인하는 방법을 알아보세요.', 'Learn how to provide inputs and work with results.'),
        },
    };
}

function homePage(tr, stages) {
    const homeHeading = (title, action) => `<div class="section-title"><h2>${title}</h2>
        <button type="button" class="home-link" data-action="${action}" aria-label="${title} · ${tr('전체 보기','View all')}">${tr('전체 보기','View all')}${studioIcon('arrow')}</button></div>`;
    return `<section class="page home" id="home" data-page>
            <header class="home-heading"><h1 tabindex="-1">${tr('작업실','Workspace')}</h1>
                <p>${tr('아이디어, 허밍, 프롬프트로 음악을 만드세요.','Compose music from ideas, humming, or prompts.')}</p>
            </header>
            <div class="home-project-grid">
                ${currentProjectPanel(tr, button, stages)}
                <section class="panel home-projects">${homeHeading(tr('최근 프로젝트','Recent projects'),'all-projects')}
                    <div class="project-list" data-projects="recent"></div></section>
            </div>
            <div class="home-media-grid">
                <section class="panel song-library">${homeHeading(tr('최근 곡','Recent songs'),'all-songs')}<div class="media-list" data-song-list></div></section>
                <section class="panel">${homeHeading(tr('최근 멜로디','Recent melodies'),'all-melodies')}<div class="media-list" data-home-melodies></div></section>
            </div>
        </section>`;
}

function helpPanel(tr, pages) {
    return `<dl class="panel help-list">
            <dt>${pages.text.title}</dt><dd>${tr('곡 스타일과 가사를 입력하세요. 악보는 악보 페이지에서 생성할 수 있습니다.','Enter the style and lyrics here. To generate a score, open Score.')}</dd>
            <dt>${pages.hum.title}</dt><dd>${tr('녹음하거나 오디오 파일을 선택하세요. 선택한 멜로디를 편집하고 채보할 수 있어요.','Record or choose an audio file. Edit and transcribe the selected melody.')}</dd>
            <dt>${pages.abc.title}</dt><dd>${tr('악보를 열거나 생성하고, 편집을 켜서 음표나 ABC를 수정하세요.', 'Open or generate a score. Turn on Edit to change notes or ABC.')}</dd>
            <dt>${pages.generate.title}</dt><dd>${tr('프롬프트만으로 곡을 만들려면 악보에서 없음을 선택하세요. 악보를 함께 사용하려면 목록에서 선택하세요.','Choose None under Score to generate from Prompt alone, or select a score to use with Prompt.')}</dd>
        </dl>
            <details class="panel diagnostics-help"><summary>${tr('문제 해결 · 생성 과정 확인','Troubleshooting · Review generation')}</summary>
                <p class="field-hint">${tr(
                    '악보를 사용하는 생성 방식에서 오디오와 함께 악보 검사 결과 및 생성 보고서를 만듭니다. 허밍 입력을 사용했다면 채보·조성 분석과 코드 추천도 확인할 수 있어요. 아래 재생 바의 메뉴에서 생성 보고서를 열어 보세요.',
                    'In a generation mode that uses a score, render audio with a score check and generation reports. Humming input can add transcription, key analysis and chord suggestions. Open Generation reports from the player menu.')}</p>
                ${button('diagnostics',tr('오디오와 생성 보고서 만들기','Render audio and generation reports'))}
            </details>`;
}

function confirmationDialogs(tr) {
    return `<dialog class="compose-score-dialog interrupt-task-dialog" aria-labelledby="interrupt-task-title" aria-describedby="interrupt-task-detail">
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
        </dialog>`;
}

export function studioLayout(tr) {
    const pages = pageCopy(tr);
    const tasks = ['text','hum','abc'];
    const stages = [...tasks.map(id => [id, id, pages[id].title]), ['generate', 'wave', tr('오디오','Audio')]];
    const nav = id => `<button type="button" data-route="${id}" data-nav>${studioIcon(id)}<span>${pages[id].title}</span></button>`;
    const heading = id => `<header class="page-heading">${studioIcon(id)}<div><h1 tabindex="-1">${pages[id].title}</h1><p>${pages[id].description}</p></div></header>`;
    const page = (id, panel) => `<section class="page" id="${id}" data-page hidden>${heading(id)}
            ${panel}
        </section>`;

    return `<link rel="stylesheet"><dialog class="studio-dialog" aria-label="HumComposer Studio">
        <div class="studio-layout">
        <aside class="sidebar">
        <div class="brand">${studioIcon('wave')}<strong>HumComposer</strong><span>ComfyUI · YuE2</span></div>
        <nav aria-label="${tr('작업 메뉴','Workspace navigation')}">
            ${['home',...tasks,'generate'].map(nav).join('')}<hr>${['projects','library','settings','help'].map(nav).join('')}
        </nav></aside>
        <div class="stage">
        ${projectToolbar(tr, button)}
        <main class="workspace">
        ${homePage(tr, stages)}
        ${page('text', promptPanel(tr, studioIcon))}
        ${page('hum', hummingWorkspace(tr, studioIcon))}
        ${page('abc', scorePanel(tr, button))}
        ${page('generate', generationPanel(tr, button))}
        ${page('projects', projectsLayout(tr, studioIcon))}
        ${page('library', mediaLibraryPanel(tr, pages.library.title))}
        <section class="page" id="settings" data-page hidden><header class="page-heading">${studioIcon('settings')}<h1 tabindex="-1">${pages.settings.title}</h1></header>${settingsLayout(tr, studioIcon)}</section>
        <section class="page" id="help" data-page hidden>${heading('help')}${helpPanel(tr, pages)}
        </section>
        </main>
        <div class="run-status"><span role="status"></span>${button('cancel',tr('취소','Cancel'))}</div>
        ${resultPlayer(tr, button)}
        </div></div>${expandedEditorLayout(tr, studioIcon)}</dialog>
        ${scoreCreationDialogs(tr)}
        ${confirmationDialogs(tr)}
        ${closeScoreDialog(tr)}`;
}
