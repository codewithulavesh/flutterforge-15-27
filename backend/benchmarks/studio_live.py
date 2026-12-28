"""Run an opt-in real Studio generation, using local Docker and the configured model provider."""
import argparse
import json
import os
from zipfile import ZipFile
from pathlib import Path
import secrets
import shlex
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[2]


def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return str(sock.getsockname()[1])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixture", type=Path, help="Revalidate an exported counter ZIP without calling the model")
    args_cli = parser.parse_args()
    env = dict(os.environ)
    for line in (ROOT / "backend/.env").read_text().splitlines():
        if line.strip() and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            env[key.strip()] = " ".join(shlex.split(value, comments=True))
    token = secrets.token_hex(32)
    api, preview = port(), port()
    origin = "http://127.0.0.1:"
    directory = ROOT / ".flutterforge"
    directory.mkdir(exist_ok=True)
    children = []
    with tempfile.TemporaryDirectory(dir=directory, prefix="studio-live-") as data:
        env.update(FF_DATA_DIR=data, FF_DATABASE_URL="", FF_LOCAL_TOKEN=token, FF_SUPABASE_URL="",
                   FF_PREVIEW_ORIGIN=origin + preview, PYTHONPATH=str(ROOT / "backend"))
        try:
            for args in (["uvicorn", "flutterforge.api:app", "--port", api, "--no-access-log"],
                         ["uvicorn", "flutterforge.preview:app", "--port", preview, "--no-access-log"],
                         ["flutterforge.worker"]):
                children.append(subprocess.Popen([sys.executable, "-m", *args], cwd=ROOT, env=env))
            for _ in range(100):
                if any(child.poll() is not None for child in children):
                    raise RuntimeError("Studio service stopped")
                try:
                    with urllib.request.urlopen(origin + api + "/api/health", timeout=1):
                        break
                except OSError:
                    time.sleep(.2)
            else:
                raise RuntimeError("API did not start")
            client = {k: v for k, v in os.environ.items() if not k.startswith(("FF_", "NVIDIA_", "SUPABASE_"))}
            client.update(FF_STUDIO_LIVE_TOKEN=token, VITE_APP_ENGINE_URL=origin + api,
                          VITE_APP_PREVIEW_ORIGIN=origin + preview, VITE_SUPABASE_URL="", VITE_SUPABASE_ANON_KEY="")
            if args_cli.fixture:
                paths = ("pubspec.yaml", "lib/main.dart", "test/widget_test.dart", "CLAUDE.md", "WATERMARK.md")
                with ZipFile(args_cli.fixture) as archive:
                    if any(archive.getinfo(path).file_size > 1_000_000 for path in paths):
                        raise ValueError("Oversized example")
                    fixture = Path(data) / "example.json"
                    fixture.write_text(json.dumps({path: archive.read(path).decode() for path in paths}))
                    client["FF_STUDIO_FIXTURE"] = str(fixture)
            subprocess.run(["npm", "test", "--", "src/features/workspace/StudioLive.test.tsx"],
                           env=client, cwd=ROOT, check=True)
        finally:
            for child in children:
                child.terminate()
            for child in children:
                try:
                    child.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()


if __name__ == "__main__":
    main()
