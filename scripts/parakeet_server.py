#!/usr/bin/env python3
"""
Local STT server for JARVIS — one of two MLX engines, same HTTP contract:

  GET  /            → {"status":"ok","engine":"parakeet"|"whisper-mlx","model":...}
  POST /inference   → multipart WAV upload, returns {"text": "..."}

Engines (JARVIS_STT_ENGINE env, set by the app from Settings):
  parakeet (default) — mlx-community/parakeet-tdt-0.6b-v3. Fastest; English
                       + 24 European languages. NO Hindi.
  whisper            — mlx-community/whisper-large-v3-turbo via mlx-whisper.
                       Multilingual (~99 languages incl. Hindi), a bit slower.
                       Install once: ~/.jarvis-venv/bin/pip install -U mlx-whisper

First run of either engine downloads its model from Hugging Face.
"""
import json
import os
import re
import sys
import tempfile
import wave
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8090
ENGINE = os.environ.get("JARVIS_STT_ENGINE", "parakeet")

# launchd / Dock-launched apps get a minimal PATH without Homebrew — make
# sure ffmpeg (needed by parakeet-mlx for audio decoding) is findable.
os.environ["PATH"] = os.environ.get("PATH", "") + ":/opt/homebrew/bin:/usr/local/bin"

transcribe = None
ENGINE_NAME = ""
MODEL = ""

if ENGINE == "whisper":
    MODEL = os.environ.get("JARVIS_STT_MODEL", "mlx-community/whisper-large-v3-turbo")
    try:
        import mlx_whisper  # noqa: E402

        def transcribe(path):  # type: ignore[no-redef]
            return mlx_whisper.transcribe(path, path_or_hf_repo=MODEL)["text"]

        ENGINE_NAME = "whisper-mlx"
        print(f"[stt] multilingual engine: {MODEL}", flush=True)
    except ImportError:
        print(
            "[stt] mlx-whisper not installed — falling back to Parakeet. "
            "Install with: ~/.jarvis-venv/bin/pip install -U mlx-whisper",
            flush=True,
        )
        ENGINE = "parakeet"

if ENGINE == "parakeet":
    MODEL = os.environ.get("PARAKEET_MODEL", "mlx-community/parakeet-tdt-0.6b-v3")
    from parakeet_mlx import from_pretrained  # noqa: E402

    print(f"[stt] loading {MODEL} …", flush=True)
    _model = from_pretrained(MODEL)

    def transcribe(path):  # type: ignore[no-redef]
        return _model.transcribe(path).text

    ENGINE_NAME = "parakeet"

# Warm up: MLX compiles the compute graph lazily, so the first transcription
# after load is several seconds slower. Run one on silence now so the first
# real utterance is fast.
with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as _f:
    with wave.open(_f, "wb") as _w:
        _w.setnchannels(1)
        _w.setsampwidth(2)
        _w.setframerate(16000)
        _w.writeframes(b"\x00\x00" * 8000)  # 0.5 s of silence
    _warm = _f.name
try:
    transcribe(_warm)
except Exception as e:  # noqa: BLE001
    # a failed warmup must never kill the server — first real request pays it
    print(f"[stt] warmup skipped: {e}", flush=True)
finally:
    os.unlink(_warm)

print(f"[stt] {ENGINE_NAME} ready on 127.0.0.1:{PORT}", flush=True)


def extract_wav(body: bytes, content_type: str) -> bytes:
    """Pull the file part out of a multipart body (or accept a raw body)."""
    m = re.search(r"boundary=([^;]+)", content_type or "")
    if not m:
        return body
    boundary = m.group(1).strip('"').encode()
    for part in body.split(b"--" + boundary):
        if b"filename=" in part and b"\r\n\r\n" in part:
            return part.split(b"\r\n\r\n", 1)[1].rsplit(b"\r\n", 1)[0]
    return body


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # silence request logging
        pass

    def _send(self, code: int, payload: dict):
        data = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self._send(200, {})

    def do_GET(self):
        self._send(200, {"status": "ok", "engine": ENGINE_NAME, "model": MODEL})

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(length)
            wav = extract_wav(body, self.headers.get("Content-Type", ""))
            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as f:
                f.write(wav)
                path = f.name
            try:
                text = transcribe(path)
            finally:
                os.unlink(path)
            self._send(200, {"text": text})
        except Exception as e:  # noqa: BLE001
            self._send(500, {"error": str(e)})


if __name__ == "__main__":
    HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
