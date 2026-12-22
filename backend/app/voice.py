"""Local offline speech-to-text using faster-whisper (lazy-loaded)."""
from __future__ import annotations

import logging
import tempfile
from pathlib import Path

from app.config import settings

logger = logging.getLogger(__name__)

_whisper_model = None


def _get_model():
    global _whisper_model
    if _whisper_model is not None:
        return _whisper_model
    from faster_whisper import WhisperModel

    logger.info(
        "Loading faster-whisper model '%s' (%s/%s)...",
        settings.whisper_model_size,
        settings.whisper_device,
        settings.whisper_compute_type,
    )
    _whisper_model = WhisperModel(
        settings.whisper_model_size,
        device=settings.whisper_device,
        compute_type=settings.whisper_compute_type,
    )
    return _whisper_model


def transcribe_audio_bytes(audio_bytes: bytes, suffix: str = ".webm", language: str | None = None) -> dict:
    """Transcribe pushed audio bytes locally with faster-whisper."""
    if not audio_bytes:
        raise ValueError("Empty audio recording.")
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp.write(audio_bytes)
            tmp_path = Path(tmp.name)

        model = _get_model()
        lang_hint = "hi" if (language and language.startswith("hi")) else ("en" if (language and language.startswith("en")) else None)
        segments, info = model.transcribe(str(tmp_path), language=lang_hint, beam_size=3, vad_filter=True)
        text = " ".join(seg.text.strip() for seg in segments).strip()
        return {
            "text": text,
            "language": info.language,
            "engine": "faster-whisper",
        }
    finally:
        if tmp_path and tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass
