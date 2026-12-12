import { studioIcon } from '../icons.mjs';

function generationFields(tr) {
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
    const advancedLabel = tr('고급 설정','Advanced settings');
    return { describedNumber, describedChoice, advancedLabel };
}

export function compositionSettings(tr) {
    const { describedNumber, advancedLabel } = generationFields(tr);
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
    return `<details class="compose-advanced"><summary>${advancedLabel}</summary>
                    <div class="generation-fields">${composeFields.join('')}</div>
                </details>`;
}

export function generationPanel(tr, button) {
    const { describedNumber, describedChoice, advancedLabel } = generationFields(tr);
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
    const advancedSettings = `<details class="generation-advanced"><summary>${advancedLabel}</summary>
        <div class="generation-tabs" role="tablist" aria-label="${advancedLabel}">
            ${advancedGroups.map(([id, label]) => `<button type="button" role="tab" id="generation-tab-${id}" aria-controls="generation-panel-${id}"
                data-generation-tab="${id}" aria-selected="${id === 'semantic'}" tabindex="${id === 'semantic' ? 0 : -1}">${label}</button>`).join('')}
        </div>${advancedGroups.map(([id,,fields]) => `<div class="generation-fields" role="tabpanel" id="generation-panel-${id}"
            aria-labelledby="generation-tab-${id}" ${id === 'semantic' ? '' : 'hidden'}>${fields.join('')}</div>`).join('')}
        </details>`;
    return `<section class="panel generate-settings" aria-labelledby="generate-settings-title">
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
            <section class="panel song-library" data-latest-result hidden><h2>${tr('방금 생성한 곡','Latest generation')}</h2><div class="media-list" data-song-list="latest"></div></section>`;
}
