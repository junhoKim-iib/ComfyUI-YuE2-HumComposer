"""ComfyUI nodes for saving completed songs and transcribing saved takes."""
from ..humcomposer.studio_storage.songs import save_song_batch, save_transcription, song_file, transcription_file


class SaveStudioSong:
    CATEGORY = 'audio/YuE2/Hum Composer'
    FUNCTION = 'save'
    RETURN_TYPES = ()
    RETURN_NAMES = ()
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'audio': ('AUDIO',), 'abc': ('STRING', {'multiline': True}), 'run_id': ('STRING',)},
                'hidden': {'album_cover': ('STRING',), 'song_title': ('STRING',),
                           'project_id': ('STRING',), 'project_name': ('STRING',)}}

    def save(self, audio, abc, run_id, album_cover='', song_title='', project_id='', project_name=''):
        takes, subfolder = save_song_batch(audio, abc, run_id, album_cover, song_title, project_id, project_name)
        return {'ui': {'audio': [{'filename': take.name, 'subfolder': subfolder, 'type': 'output'} for take in takes],
                       'saved_file_paths': [str(take) for take in takes]}}


class TranscribeStudioSong:
    CATEGORY = SaveStudioSong.CATEGORY
    FUNCTION = 'transcribe'
    RETURN_TYPES = ('STRING',)
    RETURN_NAMES = ('abc',)

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'song_id': ('STRING',), 'audio_encoder': ('AUDIO_ENCODER',)}}

    def transcribe(self, song_id, audio_encoder):
        from comfy_extras.nodes_audio import load
        from .transcribe import HumTranscribe
        audio = song_file(song_id)
        score = transcription_file(audio)
        if not score.is_file():
            waveform, rate = load(str(audio))
            scores, _ = HumTranscribe().transcribe(audio_encoder, {'waveform': waveform.unsqueeze(0), 'sample_rate': rate}, mode='full')
            score = save_transcription(audio, scores[0])
        return (score.read_text('utf-8'),)
