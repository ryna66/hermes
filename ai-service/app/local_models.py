"""Local English sentence embeddings and category scoring."""
import csv
from functools import cached_property, lru_cache
from hashlib import file_digest
from pathlib import Path

from .schemas import ClassifyResponse, EmbedResponse
from .services import urgency

# General descriptions of the platform taxonomy, independent of benchmark reports.
DESCRIPTIONS = {
    "WATER_SANITATION": "Drinking water supply, sanitation, hygiene, toilets and sewer systems.",
    "HEALTH": "Public healthcare, access to doctors, clinics, medicines and medical treatment.",
    "EDUCATION": "Education, teaching, schools, learning resources and student services.",
    "AGRICULTURE": "Farming, crops, livestock, irrigation and agricultural production.",
    "ENVIRONMENT": "Environmental protection, pollution, forests, waste and conservation.",
    "INFRASTRUCTURE": "Public infrastructure, roads, bridges, transport, lighting and power supply.",
    "OTHER": "Other civic services, public administration, welfare benefits and community affairs.",
}


class LocalEncoder:
    cls_pool = False

    def __init__(self, directory):
        if not directory:
            raise ValueError("Missing model directory")
        directory = Path(directory)
        for name, digest in self.files.items():
            with (directory / name).open("rb") as artifact:
                if file_digest(artifact, "sha256").hexdigest() != digest:
                    raise ValueError("Unexpected model revision")

        import numpy as np
        import onnxruntime as ort
        from tokenizers import Tokenizer

        self.np = np
        self.tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
        self.tokenizer.no_padding()
        self.tokenizer.enable_truncation(max_length=self.max_tokens)
        ort.disable_telemetry_events()
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        self.model = ort.InferenceSession(str(directory / "model.onnx"), options,
                                          providers=["CPUExecutionProvider"])

    def vector(self, text):
        tokens = self.tokenizer.encode(self.prefix + text)
        inputs = {"input_ids": [tokens.ids], "attention_mask": [tokens.attention_mask],
                  "token_type_ids": [tokens.type_ids]}
        # One unpadded sentence per call, so every output token participates in mean pooling.
        hidden = self.model.run(None, {k: self.np.asarray(v, dtype="int64") for k, v in inputs.items()})
        pooled = hidden[0][0][0] if self.cls_pool else hidden[0][0].mean(axis=0)
        return pooled / self.np.linalg.norm(pooled)

    def embed(self, text):
        vector = self.vector(text)
        return EmbedResponse(embedding=vector.tolist(), dimensions=len(vector),
                             model=self.model_id, confidence=1.0)


class E5(LocalEncoder):
    model_id = "e5-small-v2-02af7998-query-mean512"
    prefix = "query: "
    max_tokens = 512
    files = {
        "model.onnx": "b2a43b66f7f9b6f29643a21340ad7c03d2d91e6bd5d43429a77799a9ee880eb0",
        "tokenizer.json": "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66",
    }


class MiniLM(LocalEncoder):
    model_id = "all-MiniLM-L6-v2-1110a243-mean256"
    prefix = ""
    max_tokens = 256
    files = {
        "model.onnx": "6fd5d72fe4589f189f8ebc006442dbb529bb7ce38f8082112682524616046452",
        "tokenizer.json": "be50c3628f2bf5bb5e3a7f17b1f74611b2561a3a27eeab05e5aa30f411572037",
    }

    @cached_property
    def category_vectors(self):
        return self.np.stack([self.vector(text) for text in DESCRIPTIONS.values()])

    def classify(self, request):
        text = f"{request.title} {request.description}"
        scores = self.category_vectors @ self.vector(text)
        best = int(scores.argmax())
        category = list(DESCRIPTIONS)[best]
        # Relative evidence among the seven choices. Weak absolute matches also go to review.
        weights = self.np.exp((scores - scores[best]) / 0.10)
        confidence = 1.0 / weights.sum() if scores[best] >= 0.25 else 0.0
        return ClassifyResponse(category=category, urgency=urgency(text.lower(), category),
                                confidence=float(confidence))


class PrototypeMiniLM(MiniLM):
    files = {**MiniLM.files,
             "categories.csv": "129c94d381bd4fb38380b588c3ddc7ff73ffca43e43e98b2e2508c433bda1f93"}

    def __init__(self, directory):
        super().__init__(directory)
        examples = {category: [] for category in DESCRIPTIONS}
        with (Path(directory) / "categories.csv").open(encoding="utf-8", newline="") as source:
            for row in csv.DictReader(source):
                examples[row["category"]].append(self.vector(f'{row["title"]} {row["description"]}'))
        centers = self.np.stack([self.np.mean(vectors, axis=0) for vectors in examples.values()])
        centers /= self.np.linalg.norm(centers, axis=1, keepdims=True)
        self.category_vectors = 0.75 * centers + 0.25 * self.category_vectors

    def classify(self, request):
        text = f"{request.title} {request.description}"
        scores = self.category_vectors @ self.vector(text)
        second, best = scores.argsort()[-2:]
        category = list(DESCRIPTIONS)[best]
        # A 0.075 margin matched the existing routing cutoff in development.
        confidence = min(1.0, float(scores[best] - scores[second]) * (0.70 / 0.075))
        return ClassifyResponse(category=category, urgency=urgency(text.lower(), category),
                                confidence=confidence)


class BGE(LocalEncoder):
    cls_pool = True
    model_id = "bge-small-en-v1.5-5c38ec7c-cls512"
    prefix = ""
    max_tokens = 512
    files = {
        "model.onnx": "828e1496d7fabb79cfa4dcd84fa38625c0d3d21da474a00f08db0f559940cf35",
        "tokenizer.json": "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66",
    }


class DeBERTa(LocalEncoder):
    prefix = ""
    max_tokens = 512
    files = {
        "model.onnx": "1fbf78872ceab4e8003eaa0696896008c019d5a239be734c5d6230f312ad480e",
        "tokenizer.json": "05402ffae6dd382a8491b1d29bfc139bec5d332662e86a026f433ce54c25c202",
    }
    labels = (
        "the supply of drinking water, toilets, sewage or dirty drainage water",
        "medical care, a health centre, medicine or patient services",
        "a school, lessons, exams or access to education",
        "crop production, farm equipment, livestock or agricultural produce",
        "pollution, natural habitats, waste or the protection of wildlife",
        "public roads, bridges, crossings, buildings, lighting or physical access",
        "an administrative service such as civic paperwork, benefits, licences or public records",
    )

    def __init__(self, directory):
        super().__init__(directory)
        self.tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
        self.inputs = {node.name for node in self.model.get_inputs()}

    def category_logits(self, text):
        batch = self.tokenizer.encode_batch([(text, f"This report concerns {label}.") for label in self.labels])
        fields = {"input_ids": "ids", "attention_mask": "attention_mask", "token_type_ids": "type_ids"}
        inputs = {name: self.np.asarray([getattr(item, fields[name]) for item in batch], dtype="int64")
                  for name in self.inputs}
        logits = self.model.run(None, inputs)[0]
        return logits[:, 0] - logits[:, 1]


class LocalCategoryClassifier:
    def __init__(self, deberta_dir, minilm_dir):
        self.deberta_dir = deberta_dir
        self.minilm_dir = minilm_dir

    def classify(self, request):
        deberta = local_model(DeBERTa, self.deberta_dir)
        minilm = local_model(PrototypeMiniLM, self.minilm_dir)
        text = f"{request.title} {request.description}"
        scores = deberta.category_logits(text) + 20 * (minilm.category_vectors @ minilm.vector(text))
        best = int(scores.argmax())
        category = list(DESCRIPTIONS)[best]
        confidence = float(1 / deberta.np.exp(scores - scores[best]).sum())
        return ClassifyResponse(category=category, urgency=urgency(text.lower(), category),
                                confidence=confidence)


@lru_cache(maxsize=2)
def local_model(encoder, directory):
    try:
        return encoder(directory)
    except (ImportError, OSError, ValueError) as exc:
        raise NotImplementedError("Local inference runtime or verified model files unavailable") from exc
