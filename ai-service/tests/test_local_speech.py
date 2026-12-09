import io
import wave

import pytest

from app.local_speech import MAX_SAMPLES, SAMPLE_RATE, decode_audio


def test_decoder_rejects_malformed_audio_and_clips_over_the_limit():
    pytest.importorskip("av")
    with pytest.raises(ValueError, match="could not be decoded"):
        decode_audio(b"invalid audio", "wav")

    def wav(samples):
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as audio:
            audio.setparams((1, 2, SAMPLE_RATE, 0, "NONE", "not compressed"))
            audio.writeframes(b"\0\0" * samples)
        return buffer.getvalue()

    assert len(decode_audio(wav(MAX_SAMPLES), "wav")) == MAX_SAMPLES
    with pytest.raises(ValueError, match="at most 30 seconds"):
        decode_audio(wav(MAX_SAMPLES + 1), "wav")
