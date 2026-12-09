# SIH AI service

Python 3.11 stateless FastAPI service. Mock mode is deterministic and requires no credentials.

Classification and proposal challenge inputs allow a title of up to 255 characters and description of up to 10,000, with a 10,000-character limit on title + one space + description. Proposal university names allow up to 255 characters; embedding text allows up to 10,000. Limits count UTF-16 units, matching Java and browser strings. Over-limit requests return the shared HTTP 422 validation response.

```sh
cd ai-service
python -m venv .venv
. .venv/bin/activate
pip install -c constraints.txt -e '.[test]'
uvicorn app.main:app --host 0.0.0.0 --port 8001
```

`constraints.txt` pins the tested packages. Install the project from this directory using the commands above.

Real mode supports opt-in local English classification, embeddings, transcription and constrained proposal drafting. An unavailable capability returns HTTP 503 and the backend keeps report intake available through manual moderation. `EMBEDDING_DIMENSIONS` sets the mock vector size (default 3).

```sh
curl http://localhost:8001/health
curl -X POST http://localhost:8001/classify -H 'Content-Type: application/json' -d '{"title":"Unsafe drinking water","description":"Village taps supply dirty water"}'
curl -X POST http://localhost:8001/embed -H 'Content-Type: application/json' -d '{"text":"Village taps supply dirty water"}'
curl -X POST http://localhost:8001/transcribe -H 'Content-Type: application/json' -d '{"audio_base64":"UklGRg==","mime_type":"audio/wav","language":"en"}'
curl -X POST http://localhost:8001/draft-proposal -H 'Content-Type: application/json' -d '{"challenge":{"title":"Unsafe drinking water","description":"Village taps supply dirty water","category":"WATER_SANITATION"},"university":{"name":"Example University","expertise":["water treatment"]}}'
```

Run tests with `pytest` from this directory.

## Evaluate classification and duplicate matching

Run from `ai-service/`. The fixture contains 28 synthetic English reports, four in each platform category. Each incident has two independently worded reports. All reports are treated as nearby, so geographic filtering cannot hide a poor semantic match. Across 378 pairs, 14 describe the same incident. Different incidents in the same setting are included, such as missing clinic staff and broken clinic equipment.

The evaluation uses local inference, no provider fees and no retention of report inputs. The minimum category accuracy is 85% across all reports. Duplicate candidates must reach 90% precision and 80% recall at the platform's inclusive cosine threshold of 0.85. The evaluator also counts classifications reaching the platform confidence cutoff of 0.70. Set `AI_CONFIDENCE_THRESHOLD` and `DUPLICATE_SIMILARITY_THRESHOLD` to reproduce a different deployment configuration.

The candidate uses the English all-MiniLM-L6-v2 encoder with mean pooling and normalized vectors. Classification selects the closest of seven category descriptions. Its confidence is a heuristic for routing uncertain suggestions to moderation. The evaluator caches the model and fixed category descriptions in memory. Report text and report vectors are transient inside the provider. [Model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2)

Install the optional CPU runtime and download the public model artifacts once. Inference and scoring then work offline. The loader verifies both files against the evaluated SHA-256 hashes.

```sh
.venv/bin/python -m pip install -c constraints.txt -e '.[local-models,test]'
export MINILM_MODEL_DIR="$PWD/.venv/models/minilm"
mkdir -p "$MINILM_MODEL_DIR"
model_url=https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/1110a243fdf4706b3f48f1d95db1a4f5529b4d41
curl -fL "$model_url/onnx/model.onnx" -o "$MINILM_MODEL_DIR/model.onnx"
curl -fL "$model_url/tokenizer.json" -o "$MINILM_MODEL_DIR/tokenizer.json"
.venv/bin/python evaluate.py classification mock
.venv/bin/python evaluate.py embeddings mock
.venv/bin/python evaluate.py classification minilm
.venv/bin/python evaluate.py embeddings minilm
.venv/bin/python evaluate.py classification minilm --fixture tests/fixtures/reports_holdout.csv
.venv/bin/python evaluate.py embeddings minilm --fixture tests/fixtures/reports_holdout.csv
```

The holdout report set was written separately from the original set. It has 28 new reports covering 14 incidents and the same seven categories. All 378 pairs are treated as nearby. Keep the fixture separate when judging whether a candidate generalizes.

To reproduce the second embedding candidate, download the pinned E5-small-v2 ONNX export and run the same pairs. E5 uses the same query prefix on both reports, mean pooling and normalized vectors. [Model card](https://huggingface.co/intfloat/e5-small-v2) · [ONNX export](https://huggingface.co/Xenova/e5-small-v2/tree/02af79985278377e65c724a76275707cb0333c70)

```sh
export E5_MODEL_DIR="$PWD/.venv/models/e5"
mkdir -p "$E5_MODEL_DIR"
e5_url=https://huggingface.co/Xenova/e5-small-v2/resolve/02af79985278377e65c724a76275707cb0333c70
curl -fL "$e5_url/onnx/model.onnx" -o "$E5_MODEL_DIR/model.onnx"
curl -fL "$e5_url/tokenizer.json" -o "$E5_MODEL_DIR/tokenizer.json"
.venv/bin/python evaluate.py embeddings e5
.venv/bin/python evaluate.py embeddings e5 --fixture tests/fixtures/reports_holdout.csv
.venv/bin/python evaluate.py transcription mock
.venv/bin/python evaluate.py drafting mock
```

On the original set MiniLM classified 27/28 correctly, but only 2/28 reached the moderation confidence cutoff. On the holdout set it classified 22/28 (78.6%) and none reached that cutoff, below the 85% accuracy target. At cosine 0.85 MiniLM returned no duplicate candidates on either set. E5 found all 14 duplicate pairs in each set but flagged 17 unrelated pairs in the original and 23 in the holdout, below the 90% precision target. Both encoders remain evaluator-only.

The three original English WAV clips were synthesized from separately written sentences at 16 kHz mono. The mock transcription stub made 19 word errors across 21 reference words (90.5% WER). The three mock proposal templates in `draft_cases.json` contained zero unsupported factual claims in the original review. These are fallback baselines.

### Additional local evaluations

The report, speech and draft fixtures are synthetic English examples. Each report fixture has 28 reports, 14 duplicate pairs and 378 nearby pairs. The eight audio clips use four macOS system voices at different speaking rates and contain 111 reference words. These fixtures measure local behavior and do not establish performance on real citizen reports.

Reuse the verified MiniLM files above and build its category examples from the two development fixtures. The program checks the exact example file hash on load.

```sh
{ cat tests/fixtures/reports.csv; tail -n +2 tests/fixtures/reports_holdout.csv; } > "$MINILM_MODEL_DIR/categories.csv"
.venv/bin/python evaluate.py classification minilm-prototypes --fixture tests/fixtures/reports_acceptance.csv
```

BGE small English v1.5 uses its first token vector normalized for cosine. Use the original 0.85 cutoff on all report fixtures.

```sh
export BGE_MODEL_DIR="$PWD/.venv/models/bge"
mkdir -p "$BGE_MODEL_DIR"
bge_url=https://huggingface.co/BAAI/bge-small-en-v1.5/resolve/5c38ec7c405ec4b44b94cc5a9bb96e735b38267a
curl -fL "$bge_url/onnx/model.onnx" -o "$BGE_MODEL_DIR/model.onnx"
curl -fL "$bge_url/tokenizer.json" -o "$BGE_MODEL_DIR/tokenizer.json"
.venv/bin/python evaluate.py embeddings bge --fixture tests/fixtures/reports_acceptance.csv
```

### Local English embeddings

The selected Qwen3-Embedding model encodes a civic report with an instruction to focus on the specific issue and affected service or object. The adapter combines independently normalized 1,024- and 512-dimensional views of the same model output. This makes its cosine the mean of the two view cosines. The platform uses its inclusive 0.85 cutoff and 10 km radius, and an admin reviews candidates before merging. [Model card](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF)

Use `llama-server` from [llama.cpp build b13077](https://github.com/ggml-org/llama.cpp/releases/tag/b13077) and the pinned Q8_0 model. The setup was verified on macOS ARM64. Run these commands from `ai-service/` to download the public model once, verify its hash, and start the offline runtime in a private Unix socket directory.

```sh
mkdir -p .venv/models/qwen-embed
qwen_embed_path="$PWD/.venv/models/qwen-embed/model.gguf"
qwen_embed_url=https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/370f27d7550e0def9b39c1f16d3fbaa13aa67728
curl -fL "$qwen_embed_url/Qwen3-Embedding-0.6B-Q8_0.gguf" -o "$qwen_embed_path"
printf '06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439  %s\n' "$qwen_embed_path" | shasum -a 256 -c
```

After the checksum passes, start the server. Copy the printed socket path to the shell that runs FastAPI or the evaluator.

```sh
qwen_socket_dir="$(mktemp -d /tmp/sih-qwen.XXXXXX)"
printf '%s\n' "$qwen_socket_dir/model.sock"
llama-server -m "$qwen_embed_path" --alias qwen3-embedding-0.6b-q8_0 \
  --embeddings --pooling last --host "$qwen_socket_dir/model.sock" \
  --ctx-size 4096 --batch-size 4096 --ubatch-size 4096 --parallel 1 --threads 4 \
  --offline --no-webui --cache-ram 0 --no-cache-prompt --log-disable
```

```sh
export QWEN_EMBEDDING_SOCKET=/tmp/sih-qwen.REPLACE/model.sock
export EMBEDDING_PROVIDER=qwen-civic
.venv/bin/python evaluate.py embeddings qwen-civic --fixture tests/fixtures/reports_duplicate_holdout.csv
```

The model processes the first 1,000 characters and returns a versioned 1,536-dimensional vector. FastAPI uses a 1.5-second socket timeout and sends the inputs only to the configured local socket. The runtime launches with prompt caching and logs disabled. Stored vectors are compared only within the same model version, so existing mock embeddings and reports without vectors do not enter the Qwen duplicate candidate set. The quality scores cover synthetic English reports and local execution.

### Local English classification

The opt-in classifier combines DeBERTa category scores with MiniLM category examples. Start with the MiniLM model directory and `categories.csv` built above, then download the pinned DeBERTa files. The loader verifies all artifacts. Export the provider selection in the shell that starts FastAPI in real mode. The classifier can still suggest a category while an unavailable embedding sends the report to moderation.

```sh
.venv/bin/python -m pip install -c constraints.txt -e '.[local-models,test]'
export DEBERTA_MODEL_DIR="$PWD/.venv/models/deberta-xsmall"
mkdir -p "$DEBERTA_MODEL_DIR"
deberta_url=https://huggingface.co/MoritzLaurer/deberta-v3-xsmall-zeroshot-v1.1-all-33/resolve/262ae02f29173eec1c250f90804dc7edc677dcff
curl -fL "$deberta_url/onnx/model_quantized.onnx" -o "$DEBERTA_MODEL_DIR/model.onnx"
curl -fL "$deberta_url/tokenizer.json" -o "$DEBERTA_MODEL_DIR/tokenizer.json"
.venv/bin/python evaluate.py classification deberta-minilm --fixture tests/fixtures/reports_classifier_check.csv
export CLASSIFICATION_PROVIDER=deberta-minilm
```

### Local English speech

Install the optional runtime and place the verified Whisper files in a local directory. Inference and decoding use CPU and in-memory audio. English clips are limited to 1 MiB and 30 seconds. Java's existing timeout and confidence checks can return manual entry for slow or uncertain results, and citizens still review the text before publication.

```sh
.venv/bin/python -m pip install -c constraints.txt -e '.[local-speech,test]'
export WHISPER_MODEL_DIR="$PWD/.venv/models/whisper-base-en"
mkdir -p "$WHISPER_MODEL_DIR"
whisper_url=https://huggingface.co/Systran/faster-whisper-base.en/resolve/3d3d5dee26484f91867d81cb899cfcf72b96be6c
for file in config.json model.bin tokenizer.json vocabulary.txt; do
  curl -fL "$whisper_url/$file" -o "$WHISPER_MODEL_DIR/$file" || break
done
.venv/bin/python evaluate.py transcription whisper --fixture tests/fixtures/audio_acceptance.csv
export TRANSCRIPTION_PROVIDER=whisper-base-en
```

### Local constrained proposal drafts

Qwen selects one assessment method from a category-specific list. Python renders it as a draft with proposed pilot and measurement steps. University teams still review the result. The runner uses a short offline process and reads report text from an unlinked file descriptor. It needs a POSIX system with `/dev/fd` and was verified on macOS ARM64. Get `llama-completion` from [llama.cpp build b13077](https://github.com/ggml-org/llama.cpp/releases/tag/b13077) and download the pinned Qwen file. The adapter verifies its SHA-256.

```sh
export LLAMA_COMPLETION=/absolute/path/to/llama-completion
export QWEN_MODEL_PATH="$PWD/.venv/models/qwen2.5-0.5b-instruct-q4_k_m.gguf"
mkdir -p .venv/models
qwen_url=https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67
curl -fL "$qwen_url/qwen2.5-0.5b-instruct-q4_k_m.gguf" -o "$QWEN_MODEL_PATH"
.venv/bin/python evaluate.py drafting qwen --fixture tests/fixtures/draft_acceptance.json
export DRAFTING_PROVIDER=qwen-constrained
```

After exporting the options you want in the same shell, start the real service.

```sh
AI_MODE=real .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
