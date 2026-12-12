# ComfyUI-YuE2-HumComposer

**English** | [한국어](docs/i18n/ko/README.md)

HumComposer is a ComfyUI custom-node extension for **melody-guided music composition**. Use a microphone recording, an audio file, or an ABC score as input. HumComposer analyzes the melody, applies it to selected sections of a song, and sends the resulting ABC score to **ComfyUI's native YuE2 music generation workflow**.

Choose a workflow based on how you want to work in ComfyUI.

- **App Mode (HumComposer Studio)** — Use [`yue2_studio_app.json`](examples/yue2_studio_app.json) to write a song and save your prompt, recordings, and scores together as a project.
- **Node graph** — Load [`sheetsage_composition_workflow.json`](examples/sheetsage_composition_workflow.json) to generate a song and fine-tune melody placement and sampling on the canvas.

<table border="1" cellspacing="0" cellpadding="6">
  <tr>
    <td width="50%" align="center" valign="middle">
      <a href="docs/screenshots/humComposer-main.png"><img src="docs/screenshots/humComposer-main.png" width="100%" alt="Studio home with recent projects, songs, and melodies"></a>
    </td>
    <td width="50%" align="center" valign="middle">
      <a href="docs/screenshots/humComposer-humming.png"><img src="docs/screenshots/humComposer-humming.png" width="100%" alt="Humming waveform and transcribed melody"></a>
    </td>
  </tr>
  <tr>
    <td align="center"><strong>Home</strong></td>
    <td align="center"><strong>Humming</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="middle">
      <a href="docs/screenshots/humComposer-score.png"><img src="docs/screenshots/humComposer-score.png" width="100%" alt="Score sections and the melody library"></a>
    </td>
    <td width="50%" align="center" valign="middle">
      <a href="docs/screenshots/humComposer-score-piano.png"><img src="docs/screenshots/humComposer-score-piano.png" width="100%" alt="Staff notation editor with an on-screen piano keyboard"></a>
    </td>
  </tr>
  <tr>
    <td align="center"><strong>Section view</strong></td>
    <td align="center"><strong>Staff score</strong></td>
  </tr>
</table>

## Requirements

- An up-to-date **ComfyUI** installation. Native YuE2 requires [ComfyUI v0.36.0 or later](https://docs.comfy.org/tutorials/audio/yue2/yue2).
- **Python 3.10 or later**, as specified in the HumComposer package metadata. Use the Python environment configured for your ComfyUI installation.
- **YuE2 checkpoint**. Place the example's default checkpoint, `yue2_3b_int8_convrot.safetensors`, in ComfyUI's `models/checkpoints/` folder and select it in **Load Checkpoint**.
- **SheetSage2 for audio transcription**. Place `sheetsage2_bf16.safetensors` in `models/audio_encoders/`.
- Allow microphone access in your browser to record directly.

Obtain the model files separately by following the [official ComfyUI YuE2 guide](https://docs.comfy.org/tutorials/audio/yue2/yue2). VRAM requirements depend on the checkpoint and generation settings. HumComposer uses ComfyUI's Python environment and declares no additional runtime dependencies in `pyproject.toml`.

## Installation

Run these commands from the **ComfyUI folder** that contains `custom_nodes`.

```bash
cd custom_nodes
git clone https://github.com/junhoKim-iib/ComfyUI-YuE2-HumComposer.git
```

Restart ComfyUI and refresh the browser. In **Add Node**, look for the custom nodes under this category.

```text
audio > YuE2 > Hum Composer
```

## Quick start

### App Mode (HumComposer Studio)

Drag [`yue2_studio_app.json`](examples/yue2_studio_app.json) onto the ComfyUI canvas and click **Open Studio**. Enter your style and lyrics in **Prompt**.

| Score task (optional) | Steps |
| --- | --- |
| Transcribe a melody | In **Humming**, record a take or import audio. Click **Transcribe melody**, then **Open in Score**. |
| Compose from a prompt | In **Score**, choose **New blank score** → **Create** → **Generate score**. You can also select a transcribed take as the **Source melody**. |
| Continue a score | Choose **Open existing ABC** or select a score tab with notes. **Extend score** composes the next part and opens the result in a new tab. |
| Arrange and edit | Add or reorder verses and choruses in **Section view**. Edit notes in **Staff score** or **Piano roll**. |

In **Generate**, set **Source score** to your score or choose **None · Prompt only** to use just your style and lyrics. Click **Generate Music**.

### Node graph

Drag [`sheetsage_composition_workflow.json`](examples/sheetsage_composition_workflow.json) onto the ComfyUI canvas.

1. Select your YuE2 checkpoint in **01 Models** and enter your style and lyrics in **02 Prompt**.
2. To use humming, select SheetSage2 in **01 Models**. In **Humming** at the bottom left, turn on **Use main-theme audio** and select `file` or `microphone` to import or record a take.
3. Click **Run**. Review the generated score in **03 Score** and listen to the track in **04 Preview**.

Edit notes in **03 Score** or paste a score into the **ABC** tab. Run again to use your edits. Section audio inputs and sampling settings are further down the canvas.

## Features

- **Microphone or audio file input** — Record directly in ComfyUI or select an existing audio file.
- **Audio-to-ABC transcription** — Transcribe input audio into an ABC score with SheetSage2.
- **Melody analysis** — Analyze a transcribed or handwritten ABC melody.
- **Key, mode, and harmony suggestions** — Rank key and mode candidates and suggest chord progressions.
- **Section melody placement** — Use a recording in a section of the song. For example, replace just the instrumental melody in the first intro.
- **Main-theme placement** — Place a user-supplied theme in compatible sections and repeat or vary it in later sections.
- **ABC score editing** — View staff notation and a piano roll, and edit notes, chords, and voices.

## How it works

SheetSage2 transcribes microphone recordings and audio files. You can use both transcribed and handwritten ABC to analyze melodies, get key and chord suggestions, and place a main theme or section melody.

```text
Base ABC + main theme or section melodies
  ↓
YuE2 Hum Song Composer
  ↓
YuE2 ABC Score Editor → YuE2 ABC Validate
  ↓
YuE2 Generate Music
  ↓
KSampler → VAE Decode Audio → Preview Audio
```

Sampling uses the `CONDITIONING` output from `YuE2 Generate Music`. The `seconds` output goes to **Empty YuE2 Latent Audio** to set the duration for sampling.

<details>
<summary>Node graph details · section audio, manual wiring, and existing ABC scores</summary>

If ComfyUI hides a long connection, look for matching labels on the two ports.

Editing the score switches **03 Score** to **Use draft**. Switch back to **Use input ABC** to use the automatically generated score again.

In **Section audio · Optional**, turn on **Override Intro · BOOL** or **Override Bridge · BOOL** and select the audio for that section.

#### Build a workflow by hand

1. Load the SheetSage2 audio encoder. Add **Load Audio Encoder** from the node search and select `sheetsage2_bf16.safetensors`.
2. Select a file or record a take in **YuE2 Hum Audio Input**. Connect the encoder's `AUDIO_ENCODER` output and the input node's `AUDIO` output to **YuE2 Hum Transcribe**. Choose `melody` for melody only or `full` for melody and chords.
3. Connect the transcriber's `abc` output to **YuE2 Hum Melody Analyze**. To read the analysis, connect `summary` to the `source` input on **Preview as Text**.
4. To use the melody as the main theme, connect `analysis` to `main_theme` on **YuE2 Hum Song Composer**. To apply a melody to a section, set the ABC and target section in **YuE2 Set Section Melody**. Connect that node to **YuE2 Collect Section Melodies** and send the collected list to `anchors` on the Composer.
5. Connect the `abc` output from **YuE2 Generate ABC** or **YuE2 Hum Generate Required ABC** to `base_abc` on the Composer. If you use **YuE2 Hum Generate Required ABC**, also connect the `main_theme` and `anchors` you want to apply so the generator can check their requirements.
6. Connect the Composer's `final_abc` to `source_abc` on **YuE2 ABC Score Editor**. For audio generation, reuse the model, style, and lyrics connections and the **Audio generation and sampling** group from the example workflow. Connect the Editor's `edited_abc` to `abc` on **YuE2 Generate Music**, run the workflow again, and listen in **Preview Audio**.

#### Start from an existing ABC score

- **Analyze a melody** — Paste the ABC into **YuE2 Hum Melody Analyze** and connect `summary` to the text preview as shown above.
- **Place a melody in a section** — Enter the melody ABC and target section in **YuE2 Set Section Melody**. Build a list with **YuE2 Collect Section Melodies** and connect it to `anchors` on the Composer. Connect the song's base score to `base_abc`.
- **Edit a score** — Paste the score into the **ABC** tab in **YuE2 ABC Score Editor**. In the viewer and editor, Pause keeps the playback position and Stop returns to the beginning of the score.
- **Generate audio** — Use an ABC score for the entire song. Reuse the model, style, lyrics, and audio generation connections from the example workflow. Enter the score directly into `abc` on **YuE2 Generate Music** or connect the Editor's `edited_abc`. Listen in **Preview Audio**. The native song check in **YuE2 ABC Validate** checks compatibility, including the `Vocal` and `Ins` voices and bar lengths.

</details>

## Section melody modes

| Mode | Behavior |
| --- | --- |
| `LOCK` | Replace the melody in the selected section. The score must meet the structural and validation requirements. |
| `VARIATION` | Use the seed and variation settings to generate a variation and apply it to the section. |
| `AI` | Keep the base ABC for the selected section. |

You can choose which occurrence of the section to change, whether to target the vocal or instrumental voice, and how to handle length, key, and harmony. Incompatible settings produce an error.

## Included nodes

Find all HumComposer nodes under `audio/YuE2/Hum Composer`.

| Node | Purpose |
| --- | --- |
| **YuE2 Hum Audio Input** | Select an audio file or record from a microphone |
| **YuE2 Hum Transcribe** | Transcribe audio into ABC with SheetSage2 |
| **YuE2 Hum Melody Analyze** | Analyze a melody in ABC |
| **YuE2 Key & Mode Candidates** | Suggest candidate keys and modes |
| **YuE2 Chord Progression Recommend** | Suggest chord progressions for the melody |
| **YuE2 Set Section Melody** | Choose the melody, target section, and how to apply it |
| **YuE2 Collect Section Melodies** | Collect the melodies to apply to the song's sections |
| **YuE2 Hum Generate Required ABC** | Generate a base YuE2 score and check section and melody requirements |
| **YuE2 Hum Song Composer** | Apply section melodies or a main theme to the base score |
| **YuE2 ABC Validate** | Check ABC syntax and structural constraints |
| **YuE2 ABC Score Editor** | Edit notes, chords, bars, and voices in the score and piano roll |

## Current limitations

- **Audio is regenerated from the score.** The recording supplies a melody through ABC transcription. Native YuE2 uses that score to generate new vocals and accompaniment.
- **Melody reproduction depends on the model.** The rendered audio can differ even when the final ABC preserves the notes.
- **Transcription can contain errors.** SheetSage2 can misidentify pitches, rhythms, chords, and instruments. Review the ABC before composing. The extension can retry a specific transcription-grid error.
- **ABC structure matters.** Section names, meter and bar lengths, ties, voice layout, and token budget can affect composition. The workflow reports an error when it cannot meet an enabled melody requirement.
- **Audio generation requires ComfyUI's native YuE2 pipeline.**

## License

HumComposer is licensed under the [GNU General Public License, version 3](LICENSE) (`GPL-3.0-only`).
