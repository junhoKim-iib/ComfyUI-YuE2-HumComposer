import { studioIcon } from '../icons.mjs';

export function projectToolbar(tr, button) {
    return `<header class="stage-top">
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
        </dialog>`;
}

export function currentProjectPanel(tr, button, stages) {
    return `<section class="panel home-current"><div class="section-title"><h2>${tr('이어서 작업','Continue working')}</h2></div>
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
                            ${stages.map(([route,icon,label]) =>
                                `<button type="button" data-route="${route}">${studioIcon(icon)}<span>${label}</span><span data-stage="${route}" aria-hidden="true"></span></button>`).join('')}
                        </div>${button('continue-project',tr('계속하기','Continue'),'play',true)}</div>
                        </div>
                    </div>
                </section>`;
}

export function projectsLayout(tr, icon) {
    return `<div class="projects-toolbar">
        <button type="button" class="primary" data-library-action="new">${icon('plus')}${tr('새 프로젝트','New project')}</button>
        <button type="button" class="secondary" data-library-action="import">${tr('가져오기','Import')}</button>
        <button type="button" class="secondary" data-library-action="save">${tr('프로젝트 저장','Save project')}</button>
        <input type="file" accept=".json,application/json" data-library-import hidden>
        <div class="project-filters">
            <select data-library-sort aria-label="${tr('정렬','Sort')}">
                <option value="modified">${tr('최근 수정순','Last modified')}</option>
                <option value="name">${tr('이름순','Name (A–Z)')}</option>
            </select>
            <input type="search" data-library-search placeholder="${tr('프로젝트 검색','Search projects')}" aria-label="${tr('프로젝트 검색','Search projects')}">
        </div></div>
        <p class="projects-count" data-library-count aria-live="polite"></p>
        <div class="projects-table-wrap"><table class="projects-table">
        <thead><tr><th>${tr('프로젝트 이름','Project name')}</th><th>${tr('콘텐츠','Contents')}</th>
        <th>${tr('수정일','Modified')}</th><th aria-label="${tr('작업','Actions')}"></th></tr></thead>
        <tbody data-projects="all"></tbody></table></div>
        <div class="projects-menu" popover="auto"></div>
        <dialog class="compose-score-dialog projects-dialog" aria-labelledby="project-dialog-heading">
        <form><div class="compose-heading"><h2 id="project-dialog-heading"></h2></div>
        <div data-project-fields></div><p role="alert" hidden></p>
        <div class="actions"><button type="button" class="secondary" data-library-action="cancel">${tr('취소','Cancel')}</button>
        <button class="primary" type="submit"></button></div></form></dialog>`;
}
