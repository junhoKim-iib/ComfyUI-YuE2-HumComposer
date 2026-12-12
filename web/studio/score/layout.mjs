import { studioIcon } from '../icons.mjs';
import { compositionSettings } from '../execution/layout.mjs';

export function scorePanel(tr, button) {
    return `<div class="action-bar score-source-actions">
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
            </div>`;
}

export function scoreCreationDialogs(tr) {
    return `<dialog class="compose-score-dialog score-name-dialog" aria-labelledby="score-name-heading">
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
                ${compositionSettings(tr)}
                <div class="actions">
                    <button type="button" class="secondary" data-compose-cancel>${tr('취소','Cancel')}</button>
                    <button type="submit" class="primary">${studioIcon('generate')}<span data-compose-label>${tr('악보 생성','Generate score')}</span></button>
                </div>
            </form>
        </dialog>`;
}

export function closeScoreDialog(tr) {
    return `<dialog class="compose-score-dialog close-score-dialog" aria-labelledby="close-score-title">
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
