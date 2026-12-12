export function settingsLayout(tr, icon) {
    const row = (title, control, hint = '') => `<div class="preference-row"><div><strong>${title}</strong>${hint ? `<small>${hint}</small>` : ''}</div>${control}</div>`;
    const toggle = (key, title, hint) => row(title, `<input type="checkbox" role="switch" class="preference-switch" data-pref="${key}" aria-label="${title}">`, hint);
    const select = (key, title, values, hint, button) => {
        const menu = `<select data-pref="${key}" aria-label="${title}">${values.map(([value,label]) => `<option value="${value}">${label}</option>`).join('')}</select>`;
        return row(title, button ? `<div class="preference-select-action">${menu}${button}</div>` : menu, hint);
    };
    const action = (name, label) => `<button type="button" class="secondary" data-preference-action="${name}">${label}</button>`;
    const directory = (key,ko,en,base) => {
        const label = tr(ko,en);
        const browse = tr(`${ko} 선택`, `Choose ${en.toLowerCase()}`);
        const hint = tr('오른쪽 폴더 버튼으로 경로를 선택하세요.', 'Choose the path with the folder button on the right.');
        return row(label, `<div class="directory-control"><input type="text" data-directory="${key}" aria-label="${label}" title="${hint}" readonly>
            <button type="button" class="secondary icon-control" data-pick-directory="${key}" title="${browse}" aria-label="${browse}">${icon('folder')}</button></div>`,base);
    };
    const group = (title, rows, tool = '') => `<section class="preference-group">${tool
        ? `<header class="preference-heading"><h2>${title}</h2>${tool}</header>` : `<h2>${title}</h2>`}<div>${rows.join('')}</div></section>`;
    const iconAction = (name, glyph, label) => `<button type="button" class="icon-control" data-preference-action="${name}" title="${label}" aria-label="${label}">${icon(glyph)}</button>`;
    const accent = tr('포인트 색상','Accent color');
    const addColor = tr('색상 추가','Add color'), removeColor = tr('선택한 색상 삭제','Delete selected color');
    return `<div class="preferences">${group(tr('일반','General'), [
        select('language',tr('언어','Language'),[['auto',tr('ComfyUI 언어 사용','Use ComfyUI language')],['ko','한국어'],['en','English']]),
        row(accent,`<div class="accent-choices" role="group" aria-label="${accent}">
            <div data-swatches></div>
            <button type="button" class="secondary icon-control" popovertarget="accent-editor" title="${addColor}" aria-label="${addColor}">${icon('plus')}</button>
            <button type="button" class="secondary icon-control" data-delete-accent title="${removeColor}" aria-label="${removeColor}">${icon('trash')}</button>
            <form id="accent-editor" popover aria-label="${addColor}">
                <div data-color-plane tabindex="0" role="group" aria-label="${tr('색상 팔레트 · 좌우로 채도, 위아래로 밝기 조절','Color palette · left and right for saturation, up and down for brightness')}"></div>
                <input type="range" data-color-hue min="0" max="360" step="any" aria-label="${tr('색조','Hue')}">
                <label class="field">${tr('HEX 색상 코드','Hex color code')}
                <input type="text" data-accent-hex pattern="#[0-9A-Fa-f]{6}" maxlength="7" placeholder="#000000" autocomplete="off" spellcheck="false" required autofocus></label>
                <button type="submit" class="primary">${addColor}</button></form></div>`),
        toggle('autosave',tr('프로젝트 자동 저장','Auto-save projects'),tr('편집 중인 프로젝트의 복구본을 최근 프로젝트에 저장합니다.','Save a recovery copy of your edits in Recent projects.')),
    ])}${group(tr('오디오','Audio'), [
        select('inputDevice',tr('입력 장치','Input device'),[['', tr('시스템 기본값','System default')]]),
        select('outputDevice',tr('출력 장치','Output device'),[['', tr('시스템 기본값','System default')]]),
        toggle('noise',tr('녹음 시 소음 억제','Recording noise suppression'),tr('다음 마이크 녹음부터 배경 소음을 줄입니다.','Reduce background noise from the next microphone recording.')),
    ], iconAction('devices','refresh',tr('장치 새로고침','Refresh devices')))}${group(tr('파일 및 저장 공간','Files & Storage'), [
        `<form data-directory-form>
            ${directory('projects','프로젝트 폴더','Project directory','ComfyUI · workflows/')}
            ${directory('melodies','허밍 원본 폴더','Humming melodies','ComfyUI · input/')}
            ${directory('output','Studio 출력 폴더','Studio output directory','ComfyUI · output/')}
            ${directory('scores','작업 악보','Working scores',tr('Studio 출력 폴더 기준','Relative to Studio output'))}
            ${directory('transcriptions','허밍 채보','Humming transcriptions')}
            ${directory('songs','완성 음원','Finished songs')}
            ${directory('inputScores','곡 생성에 사용한 악보','Song input scores')}
            ${directory('songTranscriptions','완성 음원 채보','Finished song transcriptions')}
            <button type="submit" class="secondary">${tr('폴더 적용','Apply folders')}</button></form>`,
        row(tr('악보 미리보기 캐시','Score preview cache'),action('cache',tr('캐시 비우기','Clear cache')),tr('브라우저 메모리의 임시 미리보기를 정리합니다.','Clear temporary previews from browser memory.')),
    ])}${group(tr('생성','Generation'), [
        toggle('remember',tr('마지막 생성 설정 기억','Remember last settings'),tr('기본값으로 시작하는 프로젝트에 마지막 곡 생성 설정을 사용합니다.','Reuse your last Generate settings in projects starting with defaults.')),
        row(tr('곡 생성 설정','Generation parameters'),action('reset',tr('기본값 복원','Reset defaults'))),
    ])}<footer>ComfyUI-YuE2-HumComposer <span>ComfyUI · YuE2 · SheetSage2</span></footer></div>`;
}
