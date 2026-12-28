"""Worker-only smoke tests for the staged app, with one restart on startup failure."""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen


def probe(port, paths):
    for path in paths:
        with urlopen(f"http://127.0.0.1:{port}/{path}", timeout=2) as response:
            data = response.read(2_000_000 if path == "openapi.json" else 1)
            if response.status != 200 or not data:
                raise ValueError(f"{path} was empty or not healthy")
            if path == "openapi.json" and "openapi" not in json.loads(data):
                raise ValueError("Expected an OpenAPI schema")


def check(label, cmd, port, paths):
    for attempt in range(2):
        print(f"{'Restarting' if attempt else 'Starting'} {label}", flush=True)
        process = subprocess.Popen([sys.executable, "-I", "-m", *cmd], stdin=subprocess.DEVNULL)
        try:
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline and process.poll() is None:
                try:
                    probe(port, paths)
                    if process.poll() is None:
                        print(f"{label} HTTP checks passed", flush=True)
                        return
                except (OSError, URLError, ValueError):
                    time.sleep(.25)
            print(f"{label} did not become healthy. Exit code {process.poll()}", flush=True)
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
    raise SystemExit(f"{label} failed twice")


if __name__ == "__main__":
    check("Flutter web", ["http.server", "8180", "--bind", "127.0.0.1", "--directory", "build/web"],
          8180, ("index.html", "flutter_bootstrap.js", "main.dart.js"))
    if Path("backend/main.py").is_file() and "FastAPI" in Path("backend/main.py").read_text():
        check("backend/main.py", ["uvicorn", "main:app", "--app-dir", "backend",
                                  "--host", "127.0.0.1", "--port", "8181"], 8181, ("openapi.json",))
