from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    assert client.get("/health").json() == {"status": "ok", "mode": "mock", "confidence": 1.0}


def test_classify_keyword_and_urgency():
    result = client.post("/classify", json={"title": "Unsafe water", "description": "Dirty village taps"})
    assert result.status_code == 200
    assert result.json() == {"category": "WATER_SANITATION", "urgency": "HIGH", "confidence": 0.94}


def test_embed_deterministic():
    body = {"text": "Village taps supply dirty water"}
    first = client.post("/embed", json=body).json()
    assert client.post("/embed", json=body).json() == first
    assert first["dimensions"] == len(first["embedding"]) == 3


def test_transcribe_stub():
    result = client.post("/transcribe", json={"audio_base64": "UklGRg==", "mime_type": "audio/wav", "language": "en"})
    assert result.status_code == 200
    assert result.json()["text"] == "Village taps supply dirty water"


def test_draft_proposal():
    result = client.post("/draft-proposal", json={"challenge": {"title": "Unsafe drinking water", "description": "Dirty water", "category": "WATER_SANITATION"}, "university": {"name": "Example University", "expertise": ["water treatment"]}})
    assert result.status_code == 200
    assert result.json()["confidence"] == 0.86
    assert "water treatment" in result.json()["proposal"]


def test_validation_errors_use_shared_contract():
    result = client.post("/classify", json={"title": "", "description": ""})
    assert result.status_code == 422
    assert result.json() == {"error": {"code": "INVALID_INPUT", "message": "Request validation failed"}, "confidence": 0.0}


def test_report_and_proposal_input_boundaries():
    title = "W" * 255
    description = "d" * 9744
    report = {"title": title, "description": description}
    proposal = {"challenge": {**report, "category": "WATER_SANITATION"},
                "university": {"name": "U" * 255, "expertise": ["water"]}}
    assert client.post("/classify", json=report).status_code == 200
    assert client.post("/embed", json={"text": title + " " + description}).status_code == 200
    assert client.post("/draft-proposal", json=proposal).status_code == 200

    for invalid in ({**report, "title": title + "W"},
                    {**report, "description": description + "d"},
                    {"title": "W", "description": "d" * 10000},
                    {"title": "W", "description": "d" * 10001}):
        assert client.post("/classify", json=invalid).status_code == 422
        assert client.post("/draft-proposal", json={**proposal, "challenge": {**invalid, "category": "WATER_SANITATION"}}).status_code == 422
    assert client.post("/embed", json={"text": title + " " + description + "d"}).status_code == 422
    assert client.post("/draft-proposal", json={**proposal, "university": {**proposal["university"], "name": "U" * 256}}).status_code == 422
    assert client.post("/classify", json={"title": "😀" * 127 + "W", "description": description}).status_code == 200
    assert client.post("/classify", json={"title": "😀" * 128, "description": "d"}).status_code == 422
    assert client.post("/embed", json={"text": "😀" * 5000}).status_code == 200
    assert client.post("/embed", json={"text": "😀" * 5000 + "d"}).status_code == 422
    assert client.post("/draft-proposal", json={**proposal, "university": {**proposal["university"], "name": "😀" * 128}}).status_code == 422


def test_transcription_rejects_invalid_base64():
    result = client.post("/transcribe", json={"audio_base64": "not base64!", "mime_type": "audio/wav", "language": "en"})
    assert result.status_code == 422
    assert result.json()["error"]["code"] == "INVALID_INPUT"


def test_real_mode_only_exposes_evaluated_capabilities(monkeypatch, tmp_path):
    from app import settings

    monkeypatch.setattr(settings, "AI_MODE", "real")
    monkeypatch.setattr(settings, "CLASSIFICATION_PROVIDER", "minilm")
    monkeypatch.setattr(settings, "MINILM_MODEL_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "EMBEDDING_PROVIDER", "minilm")
    body = {"title": "Missing service", "description": "Synthetic input"}
    result = client.post("/classify", json=body)
    assert result.status_code == 503
    assert result.json()["error"]["code"] == "NOT_CONFIGURED"

    (tmp_path / "model.onnx").write_bytes(b"incorrect revision")
    assert client.post("/classify", json=body).status_code == 503
    for candidate in ("minilm", "e5", "bge"):
        monkeypatch.setattr(settings, "EMBEDDING_PROVIDER", candidate)
        assert client.post("/embed", json={"text": "Synthetic input"}).status_code == 503
    assert client.get("/health").json()["mode"] == "real"


def test_real_embedding_uses_the_local_qwen_contract(monkeypatch, tmp_path):
    import io
    import json
    import math
    from types import SimpleNamespace

    from app import local_embeddings, settings

    monkeypatch.setattr(settings, "AI_MODE", "real")
    monkeypatch.setattr(settings, "EMBEDDING_PROVIDER", "qwen-civic")
    monkeypatch.setattr(settings, "QWEN_EMBEDDING_SOCKET", "")
    body = {"text": "Synthetic input " * 100}
    assert client.post("/embed", json=body).status_code == 503
    socket_path = str(tmp_path / "model.sock")
    monkeypatch.setattr(settings, "QWEN_EMBEDDING_SOCKET", socket_path)
    assert client.post("/embed", json=body).status_code == 503

    vector = [3.0] + [0.0] * 1022 + [4.0]
    model = {"model": local_embeddings.MODEL, "data": [{"embedding": vector}]}

    class Connection:
        def __init__(self, path):
            assert path == socket_path

        def request(self, method, path, body_json, headers):
            assert (method, path) == ("POST", "/v1/embeddings")
            assert headers["Content-Type"] == "application/json"
            assert json.loads(body_json) == {
                "input": local_embeddings.INSTRUCTION + body["text"][:1000],
                "model": local_embeddings.MODEL, "encoding_format": "float", "cache_prompt": False,
            }

        def getresponse(self):
            return SimpleNamespace(status=200, read=io.BytesIO(json.dumps(model).encode()).read)

        def close(self):
            pass

    monkeypatch.setattr(local_embeddings, "LocalEmbeddingConnection", Connection)
    result = client.post("/embed", json=body)
    assert result.status_code == 200
    response = result.json()
    assert response["model"] == "qwen3-0.6b-q8_0-civic-mean1024-512-v1"
    assert response["confidence"] == 1.0
    assert response["dimensions"] == len(response["embedding"]) == 1536
    assert math.isclose(math.hypot(*response["embedding"][:1024]), 1.0)
    assert math.isclose(math.hypot(*response["embedding"][1024:]), 1.0)
    assert response["embedding"][0] == 0.6
    assert response["embedding"][1024] == 1.0

    for invalid in ([0.0] * 1024, [float("inf")] + vector[1:], vector[:-1]):
        model["data"][0]["embedding"] = invalid
        result = client.post("/embed", json=body)
        assert result.status_code == 503
        assert result.json()["error"]["code"] == "NOT_CONFIGURED"
        assert "Synthetic input" not in result.text


def test_failed_classifier_candidate_stays_disabled_even_if_configured(monkeypatch):
    from app import local_models, settings

    monkeypatch.setattr(settings, "AI_MODE", "real")
    monkeypatch.setattr(settings, "CLASSIFICATION_PROVIDER", "minilm")

    def should_not_load(*args):
        raise AssertionError("Failed candidate must not be loaded by the service")

    monkeypatch.setattr(local_models, "local_model", should_not_load)
    result = client.post("/classify", json={"title": "Synthetic", "description": "Fixture"})
    assert result.status_code == 503
    assert result.json()["error"]["code"] == "NOT_CONFIGURED"


def test_verified_classifier_is_selected_only_when_configured(monkeypatch):
    from app import local_models, settings
    from app.schemas import ClassifyResponse

    monkeypatch.setattr(settings, "AI_MODE", "real")
    monkeypatch.setattr(settings, "CLASSIFICATION_PROVIDER", "deberta-minilm")
    monkeypatch.setattr(settings, "DEBERTA_MODEL_DIR", "")
    body = {"title": "Synthetic water report", "description": "Fixture"}
    assert client.post("/classify", json=body).status_code == 503

    def classify(self, request):
        assert request.title == body["title"]
        return ClassifyResponse(category="WATER_SANITATION", urgency="MEDIUM", confidence=0.8)

    monkeypatch.setattr(local_models.LocalCategoryClassifier, "classify", classify)
    assert client.post("/classify", json=body).json()["category"] == "WATER_SANITATION"
    assert client.post("/embed", json={"text": "Synthetic input"}).status_code == 503


def test_real_speech_is_opt_in_and_uses_the_existing_contract(monkeypatch):
    from types import SimpleNamespace

    from app import local_speech, settings

    monkeypatch.setattr(settings, "AI_MODE", "real")
    monkeypatch.setattr(settings, "TRANSCRIPTION_PROVIDER", "")
    body = {"audio_base64": "YQ==", "mime_type": "audio/webm;codecs=opus", "language": "en"}
    assert client.post("/transcribe", json=body).status_code == 503

    monkeypatch.setattr(settings, "TRANSCRIPTION_PROVIDER", "whisper-base-en")
    monkeypatch.setattr(settings, "WHISPER_MODEL_DIR", "")
    assert client.post("/transcribe", json=body).status_code == 503
    assert client.post("/transcribe", json={**body, "audio_base64": "%%"}).status_code == 422
    assert client.post("/transcribe", json={**body, "language": "hi"}).status_code == 422

    def decode(data, format):
        assert (data, format) == (b"a", "matroska")
        return [0.0]

    class Model:
        def transcribe(self, audio, *, language, beam_size, condition_on_previous_text):
            assert audio == [0.0] and language == "en"
            return iter([SimpleNamespace(text=" Water needed ", avg_logprob=-0.1)]), None

    monkeypatch.setattr(local_speech, "decode_audio", decode)
    monkeypatch.setattr(local_speech, "whisper_model", lambda _: Model())
    result = client.post("/transcribe", json=body)
    assert result.status_code == 200
    assert result.json()["text"] == "Water needed"
    assert result.json()["language"] == "en"
    assert result.json()["confidence"] >= 0.70
    assert client.post("/embed", json={"text": "Synthetic input"}).status_code == 503


def test_real_draft_checks_the_selected_method_and_keeps_the_report_out_of_arguments(monkeypatch):
    from types import SimpleNamespace

    from app import local_draft, settings

    monkeypatch.setattr(settings, "AI_MODE", "real")
    monkeypatch.setattr(settings, "DRAFTING_PROVIDER", "qwen-constrained")
    monkeypatch.setattr(settings, "LLAMA_COMPLETION", "")
    body = {
        "challenge": {"title": "Dry standpost", "description": "The tap stopped running.",
                      "category": "WATER_SANITATION"},
        "university": {"name": "Sample College", "expertise": ["water sampling"]},
    }
    assert client.post("/draft-proposal", json=body).status_code == 503
    monkeypatch.setattr(settings, "LLAMA_COMPLETION", "test-runner")
    monkeypatch.setattr(settings, "QWEN_MODEL_PATH", "test-model")
    monkeypatch.setattr(local_draft, "verify_model", lambda _: None)
    output = ["measure", "sample [end of text]"]

    def run(argv, *, pass_fds, **kwargs):
        import os
        assert "The tap stopped running." not in " ".join(argv)
        assert b"The tap stopped running." in os.read(pass_fds[0], 4096)
        return SimpleNamespace(stdout=output.pop(0))

    monkeypatch.setattr(local_draft.subprocess, "run", run)
    assert client.post("/draft-proposal", json=body).status_code == 503
    result = client.post("/draft-proposal", json=body)
    assert result.status_code == 200
    assert "Reported issue: Dry standpost" in result.json()["proposal"]
    assert "Plan a small sampling exercise" in result.json()["proposal"]
