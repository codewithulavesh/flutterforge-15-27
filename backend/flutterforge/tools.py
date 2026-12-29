from __future__ import annotations

import asyncio
import json
import os
import shutil
import stat
import tempfile
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from uuid import uuid4

from .contracts import MAX_FILE_BYTES, checked_source, revision
from .diagnostics import redact
from .skills import execute_skill

GATES = ("scaffold", "pub get", "format", "analyze", "test", "service checks", "build web", "runtime health")
ARTIFACT_LIMIT = 200 * 1024 * 1024


@dataclass
class Validation:
    passed: bool
    steps: list[dict]
    logs: str
    duration_ms: int
    preview: dict | None = None
    lockfile: str | None = None


class DockerFlutter:
    """Execute source only in a disposable, network-disabled build container."""

    def __init__(self, data_dir: Path, image: str):
        self.root = data_dir
        self.image = image

    async def format_candidate(self, files, paths):
        """Format changed Dart files with the worker SDK, without executing the app."""
        checked_source(files)
        selected = {p: files[p] for p in paths if p in files and p.endswith(".dart")
                    and p.startswith(("lib/", "test/"))}
        if not selected or "pubspec.yaml" not in files:
            return files
        payload = {p: files[p] for p in ("pubspec.yaml", "pubspec.lock", "analysis_options.yaml") if p in files}
        payload.update(selected)
        # Use stdin only. The disposable container has no network or host mounts.
        script = """
import json, pathlib, subprocess, sys
files = json.load(sys.stdin)
for name, body in files.items():
    path = pathlib.Path(name)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(body)
dart = [p for p in files if p.endswith('.dart')]
subprocess.run(['flutter', 'pub', 'get', '--offline'], stdout=subprocess.DEVNULL, check=True)
subprocess.run(['dart', 'format', *dart], stdout=subprocess.DEVNULL, check=True)
print(json.dumps({p: pathlib.Path(p).read_text() for p in dart}))
"""
        name = "ff-format-" + uuid4().hex
        try:
            process = await asyncio.create_subprocess_exec(
                "docker", "run", "--rm", "-i", "--pull", "never", "--name", name, "--network", "none",
                "--cpus", "2", "--memory", "2g", "--pids-limit", "128", "--cap-drop", "ALL",
                "--security-opt", "no-new-privileges", "--user", f"{os.getuid()}:{os.getgid()}",
                "--env", "HOME=/tmp/home", "--workdir", "/tmp", "--entrypoint", "/opt/ff-python/bin/python",
                self.image, "-I", "-c", script, stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
            try:
                async with asyncio.timeout(45):
                    out, _ = await process.communicate(json.dumps(payload).encode())
            finally:
                if process.returncode is None:
                    cleanup = await asyncio.create_subprocess_exec(
                        "docker", "rm", "-f", name, stdout=asyncio.subprocess.DEVNULL,
                        stderr=asyncio.subprocess.DEVNULL)
                    await cleanup.wait()
                    await process.wait()
            if process.returncode == 0:
                formatted = json.loads(out)
                if isinstance(formatted, dict) and formatted.keys() == selected.keys():
                    return checked_source(files | formatted)
        except (OSError, TimeoutError, ValueError):
            pass
        # A broken manifest or parse error belongs to the regular validation gates.
        return files

    async def __call__(self, files: dict[str, str], *, on_gate=None, on_output=None) -> dict:
        checked_source(files)
        missing = [path for path in ("pubspec.yaml", "lib/main.dart") if not files.get(path, "").strip()]
        issues = ["The project needs " + " and ".join(missing) + "."] if missing else []
        if not any(name.startswith("test/") and name.endswith("_test.dart") and files[name].strip() for name in files):
            issues.append("Add a Flutter test under test/ before verification.")
        if issues:
            return asdict(Validation(False, [], " ".join(issues), 0))
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        previews = self.root / "previews"
        previews.mkdir(mode=0o700, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="flutter-job-", dir=self.root) as temporary:
            root = Path(temporary)
            source, output = root / "source", root / "output"
            source.mkdir()
            output.mkdir()
            for name, content in execute_skill("qa", "flutter-web-source", files).items():
                path = source / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding="utf-8")
            key = uuid4().hex
            report = await self._validate_in_container(source, output, f"ff-flutter-{key}", on_gate=on_gate, on_output=on_output)
            if report.passed:
                try:
                    lock = output / ".ff-pubspec.lock"
                    metadata = lock.lstat()
                    if not stat.S_ISREG(metadata.st_mode) or metadata.st_nlink != 1 or metadata.st_size > MAX_FILE_BYTES:
                        raise ValueError("Invalid generated Flutter dependency lock.")
                    report.lockfile = lock.read_text(encoding="utf-8")
                    verified_source = checked_source(files | {"pubspec.lock": report.lockfile})
                    self._publish(output, previews, key)
                except (OSError, ValueError) as exc:
                    return asdict(Validation(False, report.steps, f"{report.logs}\nArtifact rejected: {exc}",
                                             report.duration_ms))
                report.preview = {"key": key, "revision": revision(verified_source)}
            return asdict(report)

    async def _validate_in_container(self, source: Path, output: Path, name: str, *, on_gate=None, on_output=None) -> Validation:
        started = time.monotonic()
        check_script = Path(__file__).resolve().parent.parent / "deploy" / "check-flutter.sh"
        args = [
            "docker", "run", "--rm", "--pull", "never", "--name", name, "--network", "none",
            "--init", "--cpus", "2", "--memory", "3g", "--memory-swap", "3g", "--pids-limit", "256",
            "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
            "--user", f"{os.getuid()}:{os.getgid()}",
            "--env", f"FF_PREVIEW_BASE=/preview/{name.removeprefix('ff-flutter-')}/",
            "--mount", f"type=bind,source={source},target=/source,readonly",
            "--mount", f"type=bind,source={output},target=/output",
            *(["--mount", f"type=bind,source={check_script},target=/opt/flutterforge/check-flutter,readonly"]
              if check_script.is_file() else []),
            "--entrypoint", "/opt/flutterforge/check-flutter",
            self.image,
        ]
        try:
            process = await asyncio.create_subprocess_exec(
                *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT,
            )
        except OSError:
            return Validation(False, [], "The Docker CLI is required on the worker.", 0)
        tail = bytearray()
        marker_tail = b""
        steps = []
        note = ""
        gate_started = started

        async def scan(line):
            nonlocal gate_started
            parts = line.rstrip(b"\r").split(b"\t")
            if len(parts) == 3 and parts[0] == b"FF_GATE":
                index, code = parts[1:]
                if index.isdigit() and code.isdigit() and int(index) == len(steps) < len(GATES):
                    now = time.monotonic()
                    step = {"name": GATES[int(index)], "exit_code": int(code),
                            "duration_ms": round((now - gate_started) * 1000)}
                    gate_started = now
                    steps.append(step)
                    if on_gate is not None:
                        await on_gate(step)

        try:
            async with asyncio.timeout(600):
                while chunk := await process.stdout.read(8192):
                    tail.extend(chunk)
                    del tail[:-30_000]
                    *lines, marker_tail = (marker_tail + chunk).split(b"\n")
                    for line in lines:
                        await scan(line)
                    if on_output and lines:
                        clean = redact(b"\n".join(lines).decode(errors="replace"))
                        if clean.strip():
                            await on_output(clean[:8192])
                    marker_tail = marker_tail[-4096:]
                await scan(marker_tail)
                await process.wait()
        except TimeoutError:
            note = "\nFlutter validation exceeded the 10-minute worker timeout."
            await self._stop(process, name)
        except BaseException:
            await self._stop(process, name)
            raise
        duration = round((time.monotonic() - started) * 1000)
        passed = process.returncode == 0 and len(steps) == len(GATES) and all(not gate["exit_code"] for gate in steps)
        return Validation(passed, steps, tail.decode("utf-8", errors="replace") + note, duration)

    @staticmethod
    async def _stop(process, name):
        if process.returncode is None:
            process.kill()
        try:
            cleanup = await asyncio.create_subprocess_exec("docker", "rm", "-f", name,
                                                          stdout=asyncio.subprocess.DEVNULL,
                                                          stderr=asyncio.subprocess.DEVNULL)
            async with asyncio.timeout(8):
                await cleanup.wait()
        except (OSError, TimeoutError):
            if "cleanup" in locals() and cleanup.returncode is None:
                cleanup.kill()
        await process.wait()

    @staticmethod
    def _publish(output: Path, previews: Path, key: str) -> None:
        target = previews / key
        staging = previews / f".{key}"
        staging.mkdir(mode=0o700)
        total = 0
        count = 0
        try:
            for entry in output.rglob("*"):
                mode = entry.lstat().st_mode
                relative = entry.relative_to(output)
                if relative.as_posix() in {".last_build_id", ".ff-pubspec.lock"} and stat.S_ISREG(mode):
                    continue
                if any(part.startswith(".") for part in relative.parts):
                    raise ValueError("Unexpected hidden artifact path")
                if stat.S_ISDIR(mode):
                    (staging / relative).mkdir(parents=True, exist_ok=True)
                elif stat.S_ISREG(mode):
                    metadata = entry.stat()
                    if metadata.st_nlink != 1:
                        raise ValueError("Artifact contains a hard link")
                    count += 1
                    total += metadata.st_size
                    if total > ARTIFACT_LIMIT or count > 10_000:
                        raise ValueError("Artifact exceeds the preview size limits")
                    destination = staging / relative
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(entry, destination)
                else:
                    raise ValueError("Artifact contains a link or special file")
            if not (staging / "index.html").is_file() or not (staging / "main.dart.js").is_file():
                raise ValueError("No Flutter Web artifact was produced")
            staging.rename(target)
        finally:
            if staging.exists():
                shutil.rmtree(staging)


    async def precheck_dart(self, files: dict[str, str], paths: set[str]) -> str | None:
        """Run a fast offline dart analyze across lib/ and test/ to catch ripple errors before full validation."""
        selected = sorted(p for p in paths if p in files and p.endswith(".dart") and p.startswith(("lib/", "test/")))
        if not selected or "pubspec.yaml" not in files:
            return None
        targets = [d for d in ("lib", "test") if any(p.startswith(f"{d}/") for p in files)] or selected
        script = (
            "import json, pathlib, subprocess, sys\n"
            "files, targets = json.load(sys.stdin)\n"
            "for name, body in files.items():\n"
            "    p = pathlib.Path(name); p.parent.mkdir(parents=True, exist_ok=True); p.write_text(body)\n"
            "pub = subprocess.run(['flutter', 'pub', 'get', '--offline'], capture_output=True, text=True)\n"
            "if pub.returncode != 0:\n"
            "    print(pub.stdout + pub.stderr); sys.exit(pub.returncode)\n"
            "res = subprocess.run(['dart', 'analyze', *targets], capture_output=True, text=True)\n"
            "print(res.stdout + res.stderr); sys.exit(res.returncode)\n"
        )
        name = "ff-precheck-" + uuid4().hex
        try:
            process = await asyncio.create_subprocess_exec(
                "docker", "run", "--rm", "-i", "--pull", "never", "--name", name, "--network", "none",
                "--cpus", "2", "--memory", "2g", "--pids-limit", "128", "--cap-drop", "ALL",
                "--security-opt", "no-new-privileges", "--user", f"{os.getuid()}:{os.getgid()}",
                "--env", "HOME=/tmp/home", "--workdir", "/tmp", "--entrypoint", "/opt/ff-python/bin/python",
                self.image, "-I", "-c", script, stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
            try:
                async with asyncio.timeout(30):
                    out, _ = await process.communicate(json.dumps([files, targets]).encode())
            finally:
                if process.returncode is None:
                    cleanup = await asyncio.create_subprocess_exec(
                        "docker", "rm", "-f", name, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
                    await cleanup.wait()
                    await process.wait()
            if process.returncode != 0:
                return redact(out.decode("utf-8", errors="replace"))[:4000]
        except (OSError, TimeoutError, ValueError):
            pass
        return None

    async def warm_worker(self) -> None:
        """Speculatively verify the Flutter worker image is warm in the local Docker daemon."""
        try:
            proc = await asyncio.create_subprocess_exec(
                "docker", "image", "inspect", self.image,
                stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
            async with asyncio.timeout(5):
                await proc.wait()
        except (OSError, TimeoutError):
            pass


class ToolRegistry:
    def __init__(self, validator):
        self.validator = validator

    async def format_candidate(self, files, paths):
        if isinstance(self.validator, DockerFlutter):
            return await self.validator.format_candidate(files, paths)
        return files

    async def precheck_dart(self, files, paths) -> str | None:
        if isinstance(self.validator, DockerFlutter):
            return await self.validator.precheck_dart(files, paths)
        return None

    async def warm_worker(self) -> None:
        if isinstance(self.validator, DockerFlutter):
            await self.validator.warm_worker()

    async def validate_flutter(self, actor: str, files: dict[str, str], *, on_gate=None, on_output=None) -> dict:
        if actor != "qa":
            raise PermissionError("Only the validation workflow may run Flutter")
        if isinstance(self.validator, DockerFlutter):
            return await self.validator(files, on_gate=on_gate, on_output=on_output)
        return await self.validator(files)
