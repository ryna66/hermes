import csv
from collections import Counter
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.schemas import ClassifyResponse, EmbedResponse
from evaluate import evaluate, word_errors


def test_duplicate_counts_use_model_and_confidence_before_cosine():
    # All vectors are identical. Only a, b and c share a model and reach the confidence cutoff.
    reports = [dict(incident=incident, title=title, description="fixture")
               for incident, title in zip("11223", "abcde")]

    def embed(text):
        title = text[0]
        return EmbedResponse(embedding=[1, 0], dimensions=2, model="other" if title == "e" else "v1",
                             confidence=0.69 if title == "d" else 0.70)

    scores = evaluate(SimpleNamespace(embed=embed), reports, "embeddings", 0.70, 1.0)
    assert scores == dict(true_positive=1, false_positive=2, false_negative=1, true_negative=6,
                          precision=pytest.approx(1 / 3), recall=0.5)


def test_accuracy_counts_all_reports_including_low_confidence():
    reports = [dict(title="Sample", description="Synthetic", category=category)
               for category in ("OTHER", "HEALTH")]
    provider = SimpleNamespace(classify=lambda _: ClassifyResponse(category="OTHER", urgency="LOW", confidence=0.5))
    assert evaluate(provider, reports, "classification", 0.70, 0.85) == dict(
        reports=2, correct=1, accuracy=0.5, above_confidence_cutoff=0, correct_above_cutoff=0)


def test_word_errors_count_edits_after_case_and_punctuation_normalization():
    assert word_errors("The tap is broken.", "the tap broke") == (2, 4)
    assert word_errors("Clean water today", "clean water is here today") == (2, 3)


def test_holdout_fixture_keeps_fourteen_distinct_incidents():
    fixture = Path(__file__).parent / "fixtures/reports_holdout.csv"
    with fixture.open(encoding="utf-8", newline="") as file:
        reports = list(csv.DictReader(file))
    assert len(reports) == 28
    assert set(reports[0]) == {"incident", "category", "title", "description"}
    assert set(Counter(row["incident"] for row in reports).values()) == {2}
    assert len({row["incident"] for row in reports}) == 14
