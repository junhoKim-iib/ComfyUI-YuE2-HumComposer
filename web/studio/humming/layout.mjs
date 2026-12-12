export function hummingWorkspace(tr, icon) {
    const button = (action, label, hidden = false) => `<button type="button" class="${['record', 'begin', 'stop', 'save'].includes(action) ? 'primary' : 'secondary'}" data-hum-action="${action}"${hidden ? ' hidden' : ''}>${label}</button>`;
    const settingsPopover = (kind, label, fields) => `
        <button type="button" class="humming-settings-button" popovertarget="humming-${kind}-settings"
            aria-haspopup="dialog" aria-label="${label}" title="${label}">${icon('tools')}</button>
        <div id="humming-${kind}-settings" class="humming-settings-popover" popover
            role="dialog" aria-labelledby="humming-${kind}-settings-title">
            <h3 id="humming-${kind}-settings-title">${label}</h3>
            <div class="settings-fields">${fields}</div>
        </div>`;
    const editButton = (action, label, symbol = action, title = label) => `<button type="button" class="humming-edit-button"
        data-hum-action="${action}" ${title === label ? '' : `title="${title}"`}>${icon(symbol)}<span>${label}</span></button>`;
    const number = (field, label) => `<label class="field"><span>${label}</span>
        <input data-hum-field="${field}" type="number" min="0" step="0.01" value="0"></label>`;
    return `<div class="humming-workspace">
        <section class="panel humming-editor">
            <div class="humming-recording-header">
                <div class="humming-name-row">
                    <h2 data-hum-title tabindex="-1"></h2>
                    <span data-hum-format></span>
                </div>
                <div class="actions humming-controls">
                    <div class="humming-control-slot">
                        ${button('record', tr('녹음', 'Record'))}${button('begin', tr('녹음 시작', 'Start recording'), true)}${button('stop', tr('녹음 정지', 'Stop recording'), true)}
                    </div>
                    ${button('import', tr('오디오 가져오기', 'Import audio'))}
                    <div class="humming-control-slot">
                        ${button('capture', tr('오디오 캡처', 'Capture audio'))}${button('cancel', tr('녹음 취소', 'Cancel recording'), true)}
                    </div>
                    ${button('save', tr('저장', 'Save'))}${button('discard', tr('버리기', 'Discard'))}
                </div>
                ${settingsPopover('recording', tr('녹음 설정', 'Recording settings'), `
                    <label class="field">${tr('마이크', 'Microphone')}<select data-hum-device><option value="">${tr('시스템 기본값', 'System default')}</option></select></label>
                    <label class="field">${tr('메트로놈 BPM', 'Metronome BPM')}<input type="number" min="40" max="240" value="100" data-hum-bpm></label>
                    <label class="check-field"><input type="checkbox" data-hum-click>${tr('메트로놈', 'Metronome')}</label>
                    <label class="check-field"><input type="checkbox" data-hum-count>${tr('4박 예비 카운트', 'Four-beat count-in')}</label>
                `)}
            </div>
            <p class="field-hint humming-status" data-hum-status role="status"></p>
            <div data-hum-audio>
                <div class="humming-wave-surface">
                    <p class="humming-wave humming-plot-message" data-hum-wave-message></p>
                    <canvas class="humming-wave" width="820" height="110" data-hum-wave role="img" hidden
                        aria-label="${tr('오디오 파형과 자르기 범위', 'Audio waveform and trim selection')}"></canvas>
                    <canvas class="humming-wave" width="820" height="110" data-hum-live-wave role="img" hidden
                        aria-label="${tr('실시간 녹음 파형', 'Live recording waveform')}"></canvas>
                    <p class="humming-capture-status" data-hum-capture-status role="status"></p>
                </div>
                <audio data-hum-player preload="metadata" hidden></audio>
                <div class="actions humming-transport">${button('play', tr('재생', 'Play'))}
                    <input type="range" min="0" max="1" step=".01" value="0" data-hum-seek aria-label="${tr('재생 위치', 'Playback position')}">
                    <output data-hum-time></output>
                    <label class="check-field"><input type="checkbox" data-hum-loop>${tr('구간 반복', 'Loop selection')}</label>
                </div>
                <div class="humming-edit-actions">
                    <div class="humming-edit-range">
                        ${number('start', tr('시작 (초)', 'Start (s)'))}
                        ${number('end', tr('끝 (초)', 'End (s)'))}
                    </div>
                    <div class="humming-edit-tools">
                        ${editButton('trim', tr('구간 자르기', 'Trim'), 'trim', tr('선택 구간 자르기', 'Trim to selection'))}
                        ${editButton('silence', tr('앞뒤 무음 제거', 'Trim silence'), 'trimSilence')}
                        ${editButton('normalize', tr('음량 정규화', 'Normalize'))}
                        ${editButton('noise', tr('잡음 줄이기', 'Reduce noise'), 'reduceNoise', tr('저레벨 잡음 줄이기', 'Reduce quiet noise'))}
                        ${editButton('undo', tr('실행 취소', 'Undo'))}
                        ${editButton('redo', tr('다시 실행', 'Redo'))}
                    </div>
                </div>
            </div>
            <section class="humming-analysis">
                <div class="humming-heading"><h2>${tr('멜로디 분석', 'Melody analysis')}</h2><span data-hum-estimate></span></div>
                <div class="humming-pitch-graph" data-hum-pitch-graph>
                    <div class="humming-pitch-legend">
                        <span class="humming-pitch-block" data-hum-score-legend hidden>${tr('채보 악보 음표', 'Transcribed score notes')}</span>
                        <div class="humming-pitch-tools">
                            <div class="humming-pitch-navigation" role="group"
                                aria-label="${tr('피아노롤 화면 조작', 'Piano roll view controls')}">
                                <button type="button" aria-pressed="true" data-hum-pitch-tool="zoom"
                                    title="${tr('오른쪽으로 드래그해 시간 구간 확대, 왼쪽으로 드래그해 축소. 음높이는 보이는 구간에 맞춤', 'Drag right to enlarge a time range or left to zoom out. Pitch fits the visible range.')}">${tr('확대·축소', 'Zoom')}</button>
                                <button type="button" aria-pressed="false" data-hum-pitch-tool="pan"
                                    title="${tr('드래그해 화면 이동. 우클릭 드래그로도 이동 가능', 'Drag to pan. Right-button drag also pans.')}">${tr('이동', 'Pan')}</button>
                                <button type="button" data-hum-pitch-reset disabled>${tr('전체 보기', 'Fit all')}</button>
                            </div>
                            ${settingsPopover('transcription', tr('채보 설정', 'Transcription settings'), `
                                <label class="field">${tr('범위', 'Scope')}<select data-hum-setting="mode"><option value="melody">${tr('멜로디만', 'Melody only')}</option><option value="full">${tr('성부와 코드까지', 'Voices and chords')}</option></select></label>
                                <label class="field">${tr('분석할 성부', 'Voice to analyze')}<select data-hum-setting="voice"><option value="auto">${tr('자동', 'Auto')}</option><option>Vocal</option><option>Ins</option></select></label>
                                <label class="check-field"><input type="checkbox" data-hum-setting="retry">${tr('박자 오류 시 재시도', 'Retry beat-grid errors')}</label>
                            `)}
                        </div>
                    </div>
                    <div class="humming-pitch-surface">
                        <p class="humming-pitch humming-plot-message" data-hum-pitch-message role="status"></p>
                        <canvas class="humming-pitch" data-hum-pitch tabindex="0" hidden
                            aria-label="${tr('멜로디 피아노롤. 좌우 화살표로 음표 이동', 'Melody piano roll. Use left and right arrows to move between notes.')}"></canvas>
                        <output class="humming-pitch-note" data-hum-pitch-note hidden></output>
                    </div>
                </div>
                <div class="actions">
                    ${button('transcribe', tr('멜로디 채보', 'Transcribe melody'))}
                    ${button('edit-score', tr('악보에서 열기', 'Open in Score'))}
                </div>
            </section>
        </section>
        <aside class="panel humming-library">
            <h2>${tr('멜로디', 'Melodies')}</h2>
            <p class="field-hint" data-hum-empty>${tr('저장된 멜로디가 없습니다.', 'No saved melodies.')}</p>
            <div data-hum-library></div>
            <template data-hum-row>
                <div class="humming-name-row">
                    <button type="button" data-hum-select></button>
                </div>
            </template>
        </aside>
        <dialog class="compose-score-dialog humming-save-dialog" aria-labelledby="humming-save-heading">
            <form>
                <h2 id="humming-save-heading">${tr('녹음 저장', 'Save recording')}</h2>
                <label class="field">${tr('멜로디 이름', 'Melody name')}
                    <input type="text" name="melodyName" required maxlength="70" autocomplete="off" dir="auto">
                </label>
                <div class="actions">
                    <button type="button" class="secondary" data-cancel-save>${tr('취소', 'Cancel')}</button>
                    <button type="submit" class="primary">${tr('저장', 'Save')}</button>
                </div>
            </form>
        </dialog>
    </div>`;
}
