#!/usr/bin/env python3
"""Measure and verify synthetic multipart intake on a disposable staging fixture."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
import time
from urllib.parse import urlparse

import httpx


def exercise(client, fixture, media, bursts, concurrency):
    report = fixture["report"]
    tokens = fixture["citizen_tokens"]
    admin = {"Authorization": "Bearer " + fixture["admin_token"]}
    reference = "/api/admin/challenges/" + fixture["reference_id"]

    def submit(index):
        citizen = {"Authorization": "Bearer " + tokens[index % len(tokens)]}
        started = time.monotonic()
        try:
            response = client.post("/api/challenges", headers=citizen, files={
                "challenge": (None, json.dumps(report), "application/json"), **media})
        except httpx.TransportError:
            return time.monotonic() - started, "transport", None, citizen
        return (time.monotonic() - started, response.status_code,
                response.json() if response.status_code == 201 else None, citizen)

    def read(path, headers=None, params=None):
        started = time.monotonic()
        try:
            response = client.get(path, headers=headers, params=params)
        except httpx.TransportError:
            return time.monotonic() - started, "transport"
        return time.monotonic() - started, response.status_code

    results, reads = [], []
    started = time.monotonic()
    with ThreadPoolExecutor(concurrency + 3) as executor:
        for burst in range(bursts):
            batch = [executor.submit(submit, index + burst * concurrency) for index in range(concurrency)]
            background = [
                executor.submit(read, "/api/challenges", params={"district": report["district"]}),
                executor.submit(read, reference + "/duplicates", admin),
                executor.submit(read, reference + "/university-matches", admin),
            ]
            results.extend(job.result() for job in batch)
            reads.extend(job.result() for job in background)
    burst_seconds = time.monotonic() - started

    persisted = 0
    ids = set()
    manual = 0
    for _, _, item, citizen in results:
        if item is None:
            continue
        path = "/api/challenges/" + item["id"]
        ids.add(item["id"])
        manual += item["aiStatus"] == "MANUAL_REVIEW"
        try:
            detail = client.get(path, headers=citizen)
            if detail.status_code != 200 or detail.json()["title"] != report["title"]:
                continue
            if all((response := client.get(path + "/" + kind, headers=citizen)).status_code == 200
                   and response.content == contents for kind, (_, contents, _) in media.items()):
                persisted += 1
        except httpx.TransportError:
            continue

    latencies = sorted(elapsed for elapsed, *_ in results)
    accepted = sum(code == 201 for _, code, *_ in results)
    summary = {
        "attempted": len(results), "accepted": accepted, "distinct": len(ids), "owner_verified": persisted,
        "intake_errors": len(results) - accepted, "reads_failed": sum(code != 200 for _, code in reads),
        "manual_review": manual, "burst_seconds": round(burst_seconds, 3),
        "intake_p95_seconds": round(latencies[math.ceil(.95 * len(latencies)) - 1], 3),
        "longest_read_seconds": round(max(elapsed for elapsed, _ in reads), 3),
    }
    return summary, ids


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True)
    parser.add_argument("--fixture", type=Path, required=True)
    parser.add_argument("--photo", type=Path, required=True, help="Synthetic PNG")
    parser.add_argument("--audio", type=Path, required=True, help="Synthetic WAV")
    parser.add_argument("--bursts", type=int, default=2)
    parser.add_argument("--concurrency", type=int, default=12)
    parser.add_argument("--intake-p95", type=float, required=True)
    parser.add_argument("--expect-manual", action="store_true", help="Require fallback for all submissions")
    args = parser.parse_args()
    if args.bursts < 1 or args.concurrency < 1 or not math.isfinite(args.intake_p95) or args.intake_p95 <= 0:
        parser.error("Burst count, concurrency and latency target must be positive")
    origin = urlparse(args.url)
    if origin.scheme != "https" and not (origin.scheme == "http" and origin.hostname in {"127.0.0.1", "::1", "localhost"}):
        parser.error("Use HTTPS for non-loopback staging")
    if args.fixture.stat().st_mode & 0o077:
        parser.error("Use a private fixture file (chmod 600)")
    fixture = json.loads(args.fixture.read_text())
    if not fixture["citizen_tokens"]:
        parser.error("Supply at least one synthetic citizen token")
    media = {"photo": ("load.png", args.photo.read_bytes(), "image/png"),
             "audio": ("load.wav", args.audio.read_bytes(), "audio/wav")}
    with httpx.Client(base_url=args.url, timeout=30, trust_env=False) as client:
        summary, _ = exercise(client, fixture, media, args.bursts, args.concurrency)
    print(json.dumps(summary, indent=2))
    return int(not (summary["attempted"] == summary["distinct"] == summary["owner_verified"]
                    and summary["reads_failed"] == 0 and summary["intake_p95_seconds"] <= args.intake_p95
                    and (not args.expect_manual or summary["manual_review"] == summary["attempted"])))


if __name__ == "__main__":
    raise SystemExit(main())
