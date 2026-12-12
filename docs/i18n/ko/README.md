# ComfyUI-YuE2-HumComposer

[English](../../../README.md) | **한국어**

HumComposer는 **멜로디 기반 음악 작곡**을 위한 ComfyUI 커스텀 노드 확장입니다. 마이크 녹음, 오디오 파일 또는 ABC 악보를 입력해 음악적 특징을 분석하고, 곡의 특정 구간에 멜로디를 반영한 후, 완성된 ABC 악보를 **ComfyUI의 네이티브 YuE2 음악 생성 워크플로**로 전달합니다.

ComfyUI에서 작업 방식에 맞는 워크플로를 선택하세요.

- **앱 모드(HumComposer Studio)** — [`yue2_studio_app.json`](../../../examples/yue2_studio_app.json)을 열어 프롬프트, 허밍, 악보를 한 프로젝트에서 관리하며 곡을 만듭니다.
- **노드 그래프** — [`sheetsage_composition_workflow.json`](../../../examples/sheetsage_composition_workflow.json)을 열어 멜로디 배치와 샘플링을 노드별로 조정합니다.

<table border="1" cellspacing="0" cellpadding="6">
  <tr>
    <td width="50%" align="center" valign="middle">
      <a href="../../screenshots/humComposer-main.png"><img src="../../screenshots/humComposer-main.png" width="100%" alt="최근 프로젝트와 음원, 멜로디를 보여 주는 Studio 홈"></a>
    </td>
    <td width="50%" align="center" valign="middle">
      <a href="../../screenshots/humComposer-humming.png"><img src="../../screenshots/humComposer-humming.png" width="100%" alt="허밍 녹음 파형과 채보된 멜로디"></a>
    </td>
  </tr>
  <tr>
    <td align="center"><strong>홈</strong></td>
    <td align="center"><strong>허밍</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="middle">
      <a href="../../screenshots/humComposer-score.png"><img src="../../screenshots/humComposer-score.png" width="100%" alt="악보의 인트로, 벌스, 코러스 섹션과 멜로디 라이브러리"></a>
    </td>
    <td width="50%" align="center" valign="middle">
      <a href="../../screenshots/humComposer-score-piano.png"><img src="../../screenshots/humComposer-score-piano.png" width="100%" alt="오선보와 피아노 건반을 이용한 악보 편집"></a>
    </td>
  </tr>
  <tr>
    <td align="center"><strong>섹션 보기</strong></td>
    <td align="center"><strong>오선보 편집</strong></td>
  </tr>
</table>

## 요구 사항

- 최신 **ComfyUI**. 네이티브 YuE2는 [ComfyUI v0.36.0 이상](https://docs.comfy.org/tutorials/audio/yue2/yue2)이 필요합니다.
- **Python 3.10 이상** (HumComposer 패키지 메타데이터 기준). ComfyUI 설치 환경에서 사용하는 Python을 따릅니다.
- **YuE2 체크포인트**. 예제 기본값인 `yue2_3b_int8_convrot.safetensors`를 ComfyUI의 `models/checkpoints/`에 넣고 **Load Checkpoint**에서 선택합니다.
- **SheetSage2 (오디오 채보 시)**. `sheetsage2_bf16.safetensors`를 `models/audio_encoders/`에 넣습니다.
- 마이크로 바로 녹음하려면 브라우저에서 마이크 접근을 허용합니다.

모델 파일은 저장소에 포함되어 있지 않습니다. 다운로드와 설치는 [ComfyUI 공식 YuE2 가이드](https://docs.comfy.org/tutorials/audio/yue2/yue2)를 참고하세요. 필요한 VRAM은 체크포인트와 생성 설정에 따라 달라집니다. HumComposer는 ComfyUI의 Python 환경을 사용하며, `pyproject.toml`에 별도 런타임 의존성을 선언하지 않습니다.


## 설치

`custom_nodes`가 있는 **ComfyUI 폴더**에서 아래 명령을 실행합니다.

```bash
cd custom_nodes
git clone https://github.com/junhoKim-iib/ComfyUI-YuE2-HumComposer.git
```

ComfyUI를 재시작하고 브라우저를 새로 고침합니다. Add Node의 다음 카테고리에서 커스텀 노드를 찾을 수 있습니다.

```text
audio > YuE2 > Hum Composer
```

## 빠른 시작

### 앱 모드(HumComposer Studio)

[`yue2_studio_app.json`](../../../examples/yue2_studio_app.json)을 ComfyUI 캔버스에 끌어다 놓고 **스튜디오 열기**를 누릅니다. **프롬프트**에서 곡의 스타일과 가사를 입력합니다.

| 악보 작업 (선택) | 방법 |
| --- | --- |
| 허밍 채보 | **허밍**에서 녹음하거나 오디오를 가져온 뒤 **멜로디 채보** → **악보에서 열기**를 누릅니다. |
| 프롬프트로 작곡 | **악보**에서 **빈 악보 만들기** → **만들기** → **악보 생성**을 누릅니다. 채보한 허밍을 **소스 멜로디**로 선택할 수도 있습니다. |
| 악보 이어 쓰기 | **기존 ABC 열기**로 파일을 불러오거나 음표가 있는 악보를 선택합니다. **악보 이어 쓰기**를 누르면 뒷부분을 작곡해 새 탭에 엽니다. |
| 구성과 음표 편집 | **섹션 보기**에서 벌스와 코러스를 추가하거나 순서를 바꿉니다. **오선 악보**나 **피아노 롤**에서 음표를 편집합니다. |

**Generate** → **사용할 악보**에서 작업한 악보나 **없음 · 프롬프트만**을 선택한 뒤 **곡 생성**을 누릅니다.

### 노드 그래프

[`sheetsage_composition_workflow.json`](../../../examples/sheetsage_composition_workflow.json)을 ComfyUI 캔버스에 끌어다 놓습니다.

1. **01 모델**에서 YuE2 체크포인트를 선택하고 **02 프롬프트**에 곡 스타일과 가사를 입력합니다.
2. 허밍을 쓰려면 **01 모델**에서 SheetSage2를 선택합니다. 왼쪽 아래 **허밍**에서 **메인 주제 오디오 사용**을 켠 뒤 `file`로 파일을 불러오거나 `microphone`으로 녹음합니다.
3. **실행**을 누르면 **03 악보**에 생성된 악보가 표시됩니다. **04 완성곡**에서 결과를 듣습니다.

**03 악보**에서 음표를 수정하거나 **ABC** 탭에 악보를 붙여 넣고 다시 실행하면 편집본으로 곡을 만듭니다. 구간별 오디오 입력과 샘플링 설정은 캔버스 아래쪽에 있습니다.

## 주요 기능

- **마이크 / 오디오 파일 입력** — ComfyUI에서 직접 녹음하거나 기존 오디오 파일을 선택할 수 있습니다.
- **오디오 → ABC 채보** — SheetSage2가 입력 오디오를 ABC 악보로 옮깁니다.
- **멜로디 분석** — 채보하거나 직접 작성한 ABC 악보의 멜로디를 분석합니다.
- **조성·선법·화성 추천** — 조성 및 선법 후보를 순위화하고, 코드 진행을 추천합니다.
- **구간별 멜로디 지정** — 녹음한 멜로디를 곡의 원하는 구간에 넣을 수 있습니다. 예를 들어 첫 번째 인트로의 악기 멜로디만 바꿀 수 있습니다.
- **메인 테마 배치** — 사용자가 정한 주제 선율을 호환되는 구간에 삽입하고, 이후 등장하는 구간에 반복 또는 변형할 수 있습니다.
- **ABC 악보 편집** — 오선보와 피아노 롤을 확인하고 음표·코드·성부 등을 편집합니다.


## 작동 구조

마이크 녹음과 오디오 파일은 SheetSage2로 채보합니다. 채보한 ABC와 직접 작성한 ABC 모두 멜로디 분석, 조성·코드 진행 추천, 메인 테마나 구간별 멜로디 배치에 사용할 수 있습니다.

```text
기본 ABC + 메인 테마 또는 구간별 멜로디
  ↓
YuE2 Hum Song Composer
  ↓
YuE2 ABC Score Editor → YuE2 ABC Validate
  ↓
YuE2 Generate Music
  ↓
KSampler → VAE Decode Audio → Preview Audio
```

`YuE2 Generate Music`의 `CONDITIONING`은 샘플링에 사용됩니다. `seconds`는 **Empty YuE2 Latent Audio**로 전달되어 샘플링할 오디오 길이를 정합니다.

<details>
<summary>노드 그래프 상세 안내 · 구간별 오디오, 노드 연결, 기존 ABC 활용</summary>

ComfyUI에서 긴 연결선이 생략된 경우 양쪽 포트의 같은 라벨로 연결을 확인할 수 있습니다.

악보를 편집하면 **03 악보**가 **편집본 사용**으로 바뀝니다. 다시 자동으로 생성된 악보를 쓰려면 **입력 ABC 사용**으로 전환합니다.

예제의 **구간별 오디오 · 선택 사항**에서 **Intro 구간 덮어쓰기 · BOOL** 또는 **Bridge 구간 덮어쓰기 · BOOL**을 켜고 해당 구간에 사용할 오디오를 지정합니다.

#### 워크플로 직접 구성하기

1. SheetSage2 오디오 인코더를 불러옵니다. 노드 검색에서 **오디오 인코더 로더**(영문 UI의 **Load Audio Encoder**)를 추가한 뒤 `sheetsage2_bf16.safetensors`를 선택합니다.
2. **YuE2 Hum Audio Input**에서 파일을 선택하거나 녹음합니다. 오디오 인코더의 `AUDIO_ENCODER` 출력과 오디오 입력 노드의 `AUDIO` 출력을 **YuE2 Hum Transcribe**에 연결합니다. `melody`는 멜로디만, `full`은 멜로디와 코드까지 채보합니다.
3. 채보 노드의 `abc` 출력을 **YuE2 Hum Melody Analyze**에 연결합니다. 분석 결과를 화면에서 보려면 분석 노드의 `summary`를 텍스트 미리보기 노드 **미리보기 아무거나**(영문 **Preview as Text**)의 `source`에 연결합니다.
4. 메인 테마를 사용하려면 분석 노드의 `analysis` 출력을 **YuE2 Hum Song Composer**의 `main_theme`에 연결합니다. 특정 구간에 멜로디를 배치하려면 **YuE2 구간 멜로디 지정**에서 ABC와 적용 구간을 지정합니다. 이 노드의 출력을 **YuE2 구간 멜로디 모으기**에 연결하고, 모은 목록을 Composer의 `anchors`로 보냅니다.
5. **YuE2 Generate ABC** 또는 **YuE2 Hum Generate Required ABC**의 `abc`를 Composer의 `base_abc`에 연결합니다. **YuE2 Hum Generate Required ABC**를 쓸 때는 사용할 `main_theme`와 `anchors`를 그 노드에도 연결하면 생성 단계에서 요구사항을 검사합니다.
6. Composer의 `final_abc`를 **YuE2 ABC Score Editor**의 `source_abc`에 연결합니다. 음원 생성에는 예제 워크플로의 모델·스타일·가사 연결과 **음원 생성과 샘플링** 그룹을 활용합니다. Editor의 `edited_abc`를 **YuE2 Generate Music**의 `abc`에 연결한 뒤 다시 실행해 **Preview Audio**에서 듣습니다.

#### 기존 ABC 악보로 시작하기

- **멜로디 분석** — ABC를 **YuE2 Hum Melody Analyze**에 붙여 넣고, 위와 같이 `summary`를 텍스트 미리보기에 연결합니다.
- **구간 배치** — **YuE2 구간 멜로디 지정**에 멜로디 ABC와 적용할 구간을 입력합니다. **YuE2 구간 멜로디 모으기**에서 목록을 만들어 Composer의 `anchors`에 연결하고, 곡의 기본 악보는 `base_abc`에 연결합니다.
- **악보 편집** — **YuE2 ABC Score Editor**의 **ABC** 탭에 악보를 붙여 넣습니다. 뷰어와 편집기에서 일시정지는 재생 위치를 유지하고 정지는 악보 처음으로 돌아갑니다.
- **음원 생성** — 곡 전체가 담긴 ABC 악보를 사용합니다. 예제 워크플로의 모델·스타일·가사와 오디오 생성 연결을 활용하고, **YuE2 Generate Music**의 `abc`에 악보를 직접 입력하거나 Editor의 `edited_abc`를 연결합니다. 결과는 **Preview Audio**에서 듣습니다. **YuE2 ABC Validate**의 네이티브 곡 검사를 사용하면 `Vocal`·`Ins` 성부와 마디 길이 등의 호환성을 확인할 수 있습니다.

</details>

## 구간별 멜로디 적용 방식

| 모드 | 동작 |
| --- | --- |
| `LOCK` | 악보의 특정 구간을 입력 멜로디로 치환합니다. 악보 구조와 검증 조건이 일치해야 합니다. |
| `VARIATION` | 시드와 변형 파라미터를 사용해 멜로디의 변주를 생성한 뒤 구간에 반영합니다. |
| `AI` | 대상 구간의 기본 ABC를 유지합니다. |

몇 번째 구간에 적용할지, 보컬과 악기 중 어느 파트에 넣을지, 길이·조성·화성을 어떻게 맞출지도 선택할 수 있습니다. 악보 구조와 맞지 않는 설정은 오류로 표시됩니다.

## 포함된 노드

모든 노드는 `audio/YuE2/Hum Composer`에 등록됩니다.

| 노드 | 역할 |
| --- | --- |
| **YuE2 Hum Audio Input** | 오디오 파일 또는 마이크 녹음 선택 |
| **YuE2 Hum Transcribe** | SheetSage2로 오디오를 ABC 악보로 변환 |
| **YuE2 Hum Melody Analyze** | ABC 멜로디 분석 |
| **YuE2 Key & Mode Candidates** | 조성 및 선법 후보 추천 |
| **YuE2 Chord Progression Recommend** | 멜로디에 맞는 코드 진행 추천 |
| **YuE2 구간 멜로디 지정** (YuE2 Set Section Melody) | 사용할 멜로디와 적용할 구간, 적용 방식 지정 |
| **YuE2 구간 멜로디 모으기** (YuE2 Collect Section Melodies) | 곡에 적용할 구간별 멜로디를 한 목록으로 모으기 |
| **YuE2 Hum Generate Required ABC** | 구간과 멜로디 요구사항을 검증하며 기본 YuE2 ABC 악보 생성 |
| **YuE2 Hum Song Composer** | 기본 ABC 악보에 구간별 멜로디 또는 메인 테마 반영 |
| **YuE2 ABC Validate** | ABC 문법 및 구조적 제약 검증 |
| **YuE2 ABC Score Editor** | 악보·피아노 롤에서 음표, 코드, 마디, 성부 편집 |

## 현재 제한 사항

- **직접적인 오디오→오디오 커버 또는 음성 복제 기능이 아닙니다.** 입력 오디오를 ABC로 변환한 뒤 네이티브 YuE2에서 새 음원을 생성합니다.
- **최종 음원에서 멜로디가 완전히 동일하게 재현되는 것을 보장하지 않습니다.** 최종 ABC의 음표를 유지하더라도 오디오 생성 결과는 모델의 영향을 받습니다.
- **채보 오류가 발생할 수 있습니다.** SheetSage2가 음정·리듬·코드·악기를 잘못 분석할 수 있으므로 ABC를 검토해야 합니다. 특정 채보 그리드 오류에 대한 재시도는 있지만 모든 오류를 복구하지는 않습니다.
- **ABC 구조 호환성이 중요합니다.** 구간 이름, 박자·마디 길이, 붙임줄, 성부 구성, 토큰 예산 등에 따라 작곡이 실패할 수 있습니다. 활성화된 멜로디 요구사항을 충족할 수 없으면 오류가 표시됩니다.
- **독립적인 음악 생성 엔진이 아닙니다.** 실제 음원 생성에는 ComfyUI의 네이티브 YuE2가 필요합니다.

## 라이선스

HumComposer는 [GNU 일반 공중 사용 허가서 버전 3](../../../LICENSE)(`GPL-3.0-only`)에 따라 배포됩니다.
