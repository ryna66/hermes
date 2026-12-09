import os


AI_MODE = os.getenv("AI_MODE", "mock").lower()
EMBEDDING_DIMENSIONS = int(os.getenv("EMBEDDING_DIMENSIONS", "3"))
CLASSIFICATION_PROVIDER = os.getenv("CLASSIFICATION_PROVIDER", "")
EMBEDDING_PROVIDER = os.getenv("EMBEDDING_PROVIDER", "")
QWEN_EMBEDDING_SOCKET = os.getenv("QWEN_EMBEDDING_SOCKET", "")
MINILM_MODEL_DIR = os.getenv("MINILM_MODEL_DIR", "")
DEBERTA_MODEL_DIR = os.getenv("DEBERTA_MODEL_DIR", "")
TRANSCRIPTION_PROVIDER = os.getenv("TRANSCRIPTION_PROVIDER", "")
WHISPER_MODEL_DIR = os.getenv("WHISPER_MODEL_DIR", "")
DRAFTING_PROVIDER = os.getenv("DRAFTING_PROVIDER", "")
LLAMA_COMPLETION = os.getenv("LLAMA_COMPLETION", "")
QWEN_MODEL_PATH = os.getenv("QWEN_MODEL_PATH", "")

if AI_MODE not in {"mock", "real"}:
    raise ValueError("AI_MODE must be 'mock' or 'real'")
if EMBEDDING_DIMENSIONS < 1:
    raise ValueError("EMBEDDING_DIMENSIONS must be positive")
