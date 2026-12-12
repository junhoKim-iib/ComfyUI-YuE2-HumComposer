import { studioIcon } from '../icons.mjs';

export function mediaLibraryPanel(tr, title) {
    return `<div class="panel">
                <div class="media-library-toolbar">
                    <div role="tablist" class="generation-tabs" aria-label="${title}">
                        ${[['songs',tr('곡','Songs')],['melodies',tr('멜로디','Melodies')]].map(([key,label]) =>
                            `<button type="button" id="media-tab-${key}" role="tab" data-media-tab="${key}" aria-controls="media-panel-${key}" aria-selected="${key === 'songs'}" tabindex="${key === 'songs' ? 0 : -1}">${label}</button>`).join('')}
                    </div>
                    <select data-media-scope aria-label="${tr('프로젝트 필터','Filter by project')}"></select>
                </div>
                <div id="media-panel-songs" class="media-list" role="tabpanel" aria-labelledby="media-tab-songs"></div>
                <div id="media-panel-melodies" class="media-list" role="tabpanel" aria-labelledby="media-tab-melodies" hidden></div>
            </div>`;
}

export function resultPlayer(tr, button) {
    return `<footer class="result-dock" aria-label="${tr('생성 결과 플레이어','Generated song player')}">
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
        </footer>`;
}
