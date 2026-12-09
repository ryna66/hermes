"""Run verified Qwen embeddings through a private local llama.cpp socket."""
import json
import math
import socket
from contextlib import closing
from http.client import HTTPConnection, HTTPException

from .schemas import EmbedResponse
from .services import Embedder

MODEL = "qwen3-embedding-0.6b-q8_0"
INSTRUCTION = (
    "Instruct: Identify the specific civic problem described, paying attention to what "
    "happened and to the affected service or object.\nQuery: "
)


class LocalEmbeddingConnection(HTTPConnection):
    def __init__(self, socket_path):
        super().__init__("localhost", timeout=1.5)
        self.socket_path = socket_path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.socket_path)


class QwenEmbedder(Embedder):
    def __init__(self, socket_path):
        self.socket_path = socket_path

    def embed(self, text):
        if not self.socket_path:
            raise NotImplementedError("Qwen embedding socket is not configured")

        # shortcut: use the first 1,000 characters to bound CPU work, revisit with long-report evaluation
        payload = json.dumps({"input": INSTRUCTION + text[:1000], "model": MODEL,
                              "encoding_format": "float", "cache_prompt": False})
        try:
            with closing(LocalEmbeddingConnection(self.socket_path)) as connection:
                connection.request("POST", "/v1/embeddings", payload, {"Content-Type": "application/json"})
                response = connection.getresponse()
                if response.status != 200:
                    raise ValueError("Unexpected embedding runtime status")
                document = json.loads(response.read(65536))
            vector = document["data"][0]["embedding"]
            if (document["model"] != MODEL or not isinstance(vector, list) or len(vector) != 1024
                    or not all(type(value) in (int, float) and math.isfinite(value) for value in vector)):
                raise ValueError("Invalid Qwen vector")
            short = vector[:512]
            full_norm, short_norm = math.hypot(*vector), math.hypot(*short)
            if not full_norm or not short_norm or not math.isfinite(full_norm):
                raise ValueError("Invalid Qwen vector norm")
        except (OSError, HTTPException, ValueError, TypeError, KeyError, IndexError, OverflowError) as exc:
            raise NotImplementedError("Local Qwen embedding runtime unavailable or invalid") from exc

        # Cosine on the concatenation averages the full and shortened Qwen vector cosines.
        embedding = [value / full_norm for value in vector] + [value / short_norm for value in short]
        return EmbedResponse(embedding=embedding, dimensions=len(embedding),
                             model="qwen3-0.6b-q8_0-civic-mean1024-512-v1", confidence=1.0)
