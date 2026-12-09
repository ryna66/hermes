"""Score local candidates against synthetic report and audio fixtures."""
import argparse
import base64
import csv
import json
import math
import os
import re
from itertools import combinations
from pathlib import Path

from app import settings
from app.schemas import ClassifyRequest, DraftProposalRequest, TranscribeRequest
from app.services import MockClassifier, MockEmbedder, MockProposalDrafter, MockTranscriber


def word_errors(reference, transcript):
    expected = re.findall(r"\w+", reference.lower())
    actual = re.findall(r"\w+", transcript.lower())
    previous = list(range(len(actual) + 1))
    for index, word in enumerate(expected, 1):
        current = [index]
        for column, candidate in enumerate(actual, 1):
            current.append(min(current[-1] + 1, previous[column] + 1,
                               previous[column - 1] + (word != candidate)))
        previous = current
    return previous[-1], len(expected)


def evaluate_transcription(provider, samples, directory):
    errors = words = 0
    for sample in samples:
        audio = base64.b64encode((directory / sample["file"]).read_bytes()).decode("ascii")
        response = provider.transcribe(TranscribeRequest(audio_base64=audio, mime_type="audio/wav", language=sample["language"]))
        count, length = word_errors(sample["reference"], response.text)
        errors += count
        words += length
    if not words:
        raise ValueError("Transcription fixture has no reference words")
    return {"samples": len(samples), "reference_words": words, "word_errors": errors,
            "word_error_rate": errors / words}


def evaluate(provider, reports, capability, confidence, similarity):
    if capability == "classification":
        correct = accepted = accepted_correct = 0
        for row in reports:
            prediction = provider.classify(ClassifyRequest(title=row["title"], description=row["description"]))
            match = prediction.category == row["category"]
            correct += match
            if prediction.confidence >= confidence:
                accepted += 1
                accepted_correct += match
        return {"reports": len(reports), "correct": correct, "accuracy": correct / len(reports),
                "above_confidence_cutoff": accepted, "correct_above_cutoff": accepted_correct}

    vectors = []
    for row in reports:
        vector = provider.embed(row["title"] + " " + row["description"])
        if (not vector.model.strip() or vector.dimensions != len(vector.embedding)
                or not all(map(math.isfinite, vector.embedding))):
            raise ValueError("Invalid embedding response")
        vectors.append(vector)
    tp = fp = fn = tn = 0
    for i, j in combinations(range(len(reports)), 2):
        a, b = vectors[i], vectors[j]
        actual = reports[i]["incident"] == reports[j]["incident"]
        predicted = False
        if (min(a.confidence, b.confidence) >= confidence and a.model == b.model
                and a.dimensions == b.dimensions):
            x, y = a.embedding, b.embedding
            norm = math.hypot(*x) * math.hypot(*y)
            cosine = sum(p * q for p, q in zip(x, y, strict=True)) / norm if norm else 0.0
            predicted = cosine >= similarity
        if actual:
            tp += predicted
            fn += not predicted
        else:
            fp += predicted
            tn += not predicted
    return {"true_positive": tp, "false_positive": fp, "false_negative": fn, "true_negative": tn,
            "precision": tp / (tp + fp) if tp + fp else None, "recall": tp / (tp + fn)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capability", choices=["classification", "embeddings", "transcription", "drafting"])
    parser.add_argument("candidate", choices=["mock", "minilm", "minilm-prototypes", "deberta-minilm",
                                              "e5", "bge", "qwen-civic", "whisper", "qwen"])
    parser.add_argument("--fixture", type=Path)
    args = parser.parse_args()
    if args.fixture is None:
        name = {"transcription": "audio.csv", "drafting": "draft_cases.json"}.get(args.capability, "reports.csv")
        args.fixture = Path(__file__).parent / "tests/fixtures" / name
    with args.fixture.open(encoding="utf-8", newline="") as fixture:
        reports = json.load(fixture) if args.capability == "drafting" else list(csv.DictReader(fixture))
    confidence = float(os.getenv("AI_CONFIDENCE_THRESHOLD", "0.70"))
    similarity = float(os.getenv("DUPLICATE_SIMILARITY_THRESHOLD", "0.85"))
    if not (0 <= confidence <= 1 and -1 <= similarity <= 1):
        parser.error("invalid confidence or cosine threshold")
    candidates = {
        "classification": {"mock", "minilm", "minilm-prototypes", "deberta-minilm"},
        "embeddings": {"mock", "minilm", "e5", "bge", "qwen-civic"},
        "transcription": {"mock", "whisper"},
        "drafting": {"mock", "qwen"},
    }
    if args.candidate not in candidates[args.capability]:
        parser.error("Candidate does not support this capability")
    if args.capability == "transcription":
        if args.candidate == "whisper":
            from app.local_speech import WhisperTranscriber
            provider = WhisperTranscriber(settings.WHISPER_MODEL_DIR)
        else:
            provider = MockTranscriber()
    elif args.capability == "drafting":
        if args.candidate == "qwen":
            from app.local_draft import LocalProposalDrafter
            provider = LocalProposalDrafter(settings.LLAMA_COMPLETION, settings.QWEN_MODEL_PATH)
        else:
            provider = MockProposalDrafter()
    elif args.candidate == "deberta-minilm":
        from app.local_models import LocalCategoryClassifier
        provider = LocalCategoryClassifier(settings.DEBERTA_MODEL_DIR, settings.MINILM_MODEL_DIR)
    elif args.candidate == "qwen-civic":
        from app.local_embeddings import QwenEmbedder
        provider = QwenEmbedder(settings.QWEN_EMBEDDING_SOCKET)
    elif args.candidate != "mock":
        from app.local_models import BGE, E5, MiniLM, PrototypeMiniLM, local_model
        encoder, directory = {
            "minilm": (MiniLM, settings.MINILM_MODEL_DIR),
            "minilm-prototypes": (PrototypeMiniLM, settings.MINILM_MODEL_DIR),
            "e5": (E5, os.getenv("E5_MODEL_DIR", "")),
            "bge": (BGE, os.getenv("BGE_MODEL_DIR", "")),
        }[args.candidate]
        provider = local_model(encoder, directory)
    else:
        provider = MockClassifier() if args.capability == "classification" else MockEmbedder()
    if args.capability == "transcription":
        scores = evaluate_transcription(provider, reports, args.fixture.parent)
    elif args.capability == "drafting":
        scores = {"drafts": [provider.draft(DraftProposalRequest.model_validate(case)).model_dump() for case in reports]}
    else:
        scores = evaluate(provider, reports, args.capability, confidence, similarity)
    print(json.dumps({"candidate": args.candidate, "capability": args.capability, "fixture": str(args.fixture), "confidence_cutoff": confidence,
                      "cosine_cutoff": similarity, **scores}, indent=2))
