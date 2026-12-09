"""Local English speech recognition with bounded in-memory decoding."""
import base64
from functools import lru_cache
from hashlib import file_digest
from io import BytesIO
from math import exp
from pathlib import Path

from .schemas import TranscribeResponse
from .services import Transcriber

FILES = {
    "config.json": "f3bc3821e9fc76a27bae538e11ae5b677dcdd352b4600429ce7951d398569aeb",
    "model.bin": "2a166925539a16005f14ff328359f9b9adb9dc4fb631bb3b227526862e93e2ef",
    "tokenizer.json": "929c5252409436dce1b38a75d1abbcb5e132d170d8e324e4e04ed915fa2d22df",
    "vocabulary.txt": "ff77588746d3a2595d32ab5b69ffd7b95ce2441ac57533cb66fc3eb575a115cf",
}
FORMATS = {
    "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav",
    "audio/webm": "matroska", "audio/ogg": "ogg", "audio/mpeg": "mp3",
    "audio/mp4": "mov", "audio/x-m4a": "mov",
}
MAX_BYTES = 1_048_576
SAMPLE_RATE = 16_000
MAX_SAMPLES = 30 * SAMPLE_RATE


def decode_audio(data, format):
    import av
    import numpy as np

    resampler = av.AudioResampler(format="fltp", layout="mono", rate=SAMPLE_RATE)
    waveform = np.empty(MAX_SAMPLES, dtype="float32")
    size = 0

    def append(frames):
        nonlocal size
        for frame in frames:
            end = size + frame.samples
            if end > MAX_SAMPLES:
                raise ValueError("Audio must be at most 30 seconds")
            waveform[size:end] = frame.to_ndarray()[0]
            size = end

    try:
        with av.open(BytesIO(data), mode="r", format=format) as container:
            if not container.streams.audio:
                raise ValueError("Audio stream is missing")
            for frame in container.decode(audio=0):
                append(resampler.resample(frame))
            append(resampler.resample(None))
    except av.FFmpegError:
        raise ValueError("Audio could not be decoded") from None
    if not size:
        raise ValueError("Audio is empty")
    return waveform[:size]


class WhisperTranscriber(Transcriber):
    def __init__(self, directory):
        self.directory = directory

    def transcribe(self, request):
        format = FORMATS.get(request.mime_type.split(";", 1)[0].strip().lower())
        if request.language.lower() != "en" or format is None:
            raise ValueError("Local transcription requires English and a supported audio format")
        if len(request.audio_base64) > 4 * ((MAX_BYTES + 2) // 3):
            raise ValueError("Audio must be at most 1 MiB")
        try:
            data = base64.b64decode(request.audio_base64, validate=True)
        except ValueError:
            raise ValueError("Audio must be valid base64") from None
        if not 0 < len(data) <= MAX_BYTES:
            raise ValueError("Audio must contain 1 to 1048576 bytes")
        model = whisper_model(self.directory)
        audio = decode_audio(data, format)
        try:
            segments, _ = model.transcribe(audio, language="en", beam_size=1,
                                           condition_on_previous_text=False)
            segments = list(segments)
        except RuntimeError:
            raise NotImplementedError("Local transcription failed") from None
        text = " ".join(segment.text.strip() for segment in segments).strip()
        # This is a routing score, derived from the weakest segment, not a WER estimate.
        confidence = exp(min(0.0, *(segment.avg_logprob for segment in segments))) if text else 0.0
        return TranscribeResponse(text=text, language="en", confidence=confidence)


@lru_cache(maxsize=1)
def whisper_model(directory):
    try:
        if not directory:
            raise ValueError("Missing model directory")
        from faster_whisper import WhisperModel

        for name, digest in FILES.items():
            with (Path(directory) / name).open("rb") as artifact:
                if file_digest(artifact, "sha256").hexdigest() != digest:
                    raise ValueError("Unexpected model revision")
        model = WhisperModel(directory, device="cpu", compute_type="int8", cpu_threads=4,
                             num_workers=1, local_files_only=True)
    except (ImportError, OSError, RuntimeError, ValueError):
        raise NotImplementedError("Local Whisper runtime or verified model files unavailable") from None
    return model
