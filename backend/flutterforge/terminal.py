"""Allowlisted terminal commands executed in a disposable, network-disabled container."""
from __future__ import annotations

import asyncio
import json
import os
import posixpath
import shlex
import tempfile
import time
from pathlib import Path
from uuid import uuid4

from .contracts import checked_source, revision, safe_path
from .diagnostics import redact
from .skills import flutter_web_source

MAX_OUTPUT = 200_000
TIMEOUT_SECONDS = 180

# First token -> allowed second tokens; None allows any further arguments.
COMMANDS: dict[str, set[str] | None] = {
    "history": None, "cd": None, "service": None, "stop": None, "pytest": None,
    "flutter": {"build", "analyze", "test", "pub", "format", "create", "doctor", "clean", "devices", "--version", "-v"},
    "dart": {"analyze", "format", "fix", "test", "pub", "--version"},
    "git": {"status", "log", "diff", "show", "branch", "ls-files", "rev-parse", "blame"},
    "ls": None, "cat": None, "head": None, "tail": None, "grep": None, "rg": None,
    "find": None, "wc": None, "pwd": None, "echo": None, "mkdir": None, "touch": None,
    "rm": None, "cp": None, "mv": None, "sed": None, "tree": None, "du": None, "file": None,
}
MUTATING_COMMANDS = frozenset({"rm", "cp", "mv", "sed", "mkdir", "touch"})
SYNC_IGNORE_DIRS = frozenset({".dart_tool", ".git", "build", ".idea", ".vscode", "__pycache__", ".pytest_cache"})
SHELL_OPERATORS = frozenset("|&;<>`$")


def is_mutating_command(tokens: list[str]) -> bool:
    if not tokens:
        return False
    name = tokens[0]
    if name in MUTATING_COMMANDS:
        return True
    if name == "dart" and tokens[1:2] in (["format"], ["fix"]):
        return "--output=none" not in tokens and "--dry-run" not in tokens
    if name == "flutter" and tokens[1:2] == ["create"]:
        return True
    return False


def parse_synced_files(payload: dict[str, str]) -> dict[str, str]:
    """Validate and filter synced text files returned from the isolated container."""
    filtered: dict[str, str] = {}
    for rel, content in payload.items():
        if not isinstance(rel, str) or not isinstance(content, str):
            continue
        norm = posixpath.normpath(rel).lstrip("/")
        if not norm or norm == "." or norm.startswith("..") or any(part in SYNC_IGNORE_DIRS for part in norm.split("/")):
            continue
        safe_path(norm)
        filtered[norm] = content
    return checked_source(filtered)


class CommandError(ValueError):
    pass


def parse_command(command: str) -> list[str]:
    if any(char in command for char in ("\x00", "\n", "\r")):
        raise CommandError("Run one command at a time.")
    try:
        tokens = shlex.split(command)
    except ValueError:
        raise CommandError("The command has unbalanced quotes.") from None
    if not tokens:
        raise CommandError("Enter a command.")
    name, rest = tokens[0], tokens[1:]
    if name not in COMMANDS:
        raise CommandError(f"{name!r} is not an allowed command. Type 'help' for the list.")
    allowed = COMMANDS[name]
    if allowed is not None and (not rest or rest[0] not in allowed):
        raise CommandError(f"Allowed {name} subcommands: {', '.join(sorted(allowed))}")
    if any(operator in token for token in tokens for operator in SHELL_OPERATORS):
        raise CommandError("Shell operators and pipes are not supported.")
    if name in {"history", "stop", "pwd"} and rest:
        raise CommandError("This command takes no arguments.")
    if name == "flutter" and rest[0] == "build" and rest[1:2] != ["web"]:
        raise CommandError("Only Flutter web builds are supported.")
    if name in {"dart", "flutter"} and rest[0] == "pub" and rest[1:2] not in (["get"], ["deps"], ["upgrade"], ["outdated"]):
        raise CommandError("Only project dependency operations are supported.")
    return tokens


async def capture(argv, *, cwd=None, output=None, timeout=TIMEOUT_SECONDS):
    """Drain both pipes concurrently. Publish only complete, scrubbed lines."""
    start = time.monotonic()
    try:
        process = await asyncio.create_subprocess_exec(
            *argv, cwd=cwd, env={} if cwd else None, stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    except OSError:
        return {"code": 127, "timedOut": False, "output": "The required command is unavailable."}
    chunks = []
    size = 0
    timed_out = False

    async def drain(pipe, stream):
        nonlocal size
        pending = b""
        private = False
        while True:
            block = await pipe.read(8192)
            lines = (pending + block).split(b"\n")
            pending = lines.pop() if block else b""
            if len(pending) > MAX_OUTPUT:
                pending = b"[oversized line omitted]"
            clean = []
            for line in lines:
                if b"-----BEGIN " in line and b"PRIVATE KEY" in line:
                    private = True
                clean.append("[redacted]" if private else redact(line.decode(errors="replace")))
                if b"-----END " in line and b"PRIVATE KEY" in line:
                    private = False
            text = ("\n".join(clean) + ("\n" if block and clean else ""))[:MAX_OUTPUT-size]
            if text:
                size += len(text)
                chunks.append(text)
                if output:
                    await output(stream, text)
            if not block:
                break

    try:
        async with asyncio.timeout(timeout):
            async with asyncio.TaskGroup() as group:
                group.create_task(drain(process.stdout, "stdout"))
                group.create_task(drain(process.stderr, "stderr"))
                group.create_task(process.wait())
    except TimeoutError:
        timed_out = True
    finally:
        if process.returncode is None:
            process.kill()
            await process.communicate()
    return {"code": 124 if timed_out else process.returncode, "timedOut": timed_out,
            "output": "".join(chunks) + ("\n… output truncated" if size >= MAX_OUTPUT else ""),
            "duration_ms": round((time.monotonic() - start) * 1000)}


class TerminalSession:
    """One project snapshot, one working directory, one isolated service per session."""
    def __init__(self, data_dir, image):
        self.root = data_dir / "terminal"
        self.image = image
        self.name = ""
        self.cwd = ""
        self.digest = ""
        self.history = []
        self.lock = asyncio.Lock()
        self.service = None
        self.logs = []
        self.last_used = time.monotonic()
        self.expires = 0
        self.temporary = None

    async def close(self):
        if self.service:
            self.service.cancel()
            await asyncio.gather(self.service, return_exceptions=True)
            self.service = None
        if self.name:
            await capture(["docker", "rm", "-f", self.name], timeout=10)
            self.name = ""
        if self.temporary:
            self.temporary.cleanup()
            self.temporary = None
        self.digest = ""

    async def _start(self, files):
        if self.name:
            return
        self.name = f"ff-terminal-{uuid4().hex}"
        args = [
            "docker", "run", "-d", "--rm", "--pull", "never", "--name", self.name, "--network", "none",
            "--init", "--cpus", "2", "--memory", "3g", "--memory-swap", "3g", "--pids-limit", "256",
            "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", f"{os.getuid()}:{os.getgid()}",
            "--mount", f"type=bind,source={self.temporary.name},target=/source,readonly",
            "--env", "HOME=/tmp/ff-home", "--env", "XDG_CONFIG_HOME=/tmp/ff-config",
            "--env", "XDG_CACHE_HOME=/tmp/ff-cache", "--entrypoint", "/bin/sleep", self.image, "1800"]
        result = await capture(args, timeout=20)
        if not result["code"]:
            result = await capture(["docker", "exec", self.name, "/bin/sh", "-ec",
                                    "mkdir -p /tmp/app /tmp/ff-home; cp -R /source/. /tmp/app/"], timeout=20)
        if result["code"]:
            await self.close()
            raise CommandError("Could not start the isolated terminal. Check Docker permissions and the worker image.")
        self.expires = time.monotonic() + 1780

    async def run(self, files, command, output=None):
        async with self.lock:
            self.last_used = time.monotonic()
            try:
                result = await self._run(checked_source(files), command, output)
            except BaseException:
                await self.close()
                raise
            self.history = [*self.history[-19:], {**result, "output": result["output"][-5000:], "command": redact(command)}]
            return {**result, "cwd": "/" + self.cwd}

    async def _run(self, files, command, output):
        tokens = parse_command(command)
        digest = revision(files)
        if self.name and time.monotonic() >= self.expires:
            await self.close()
        if digest != self.digest:
            if self.cwd and not any(p.startswith(self.cwd + "/") for p in files):
                self.cwd = ""
            if self.temporary is None:
                self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
                self.temporary = tempfile.TemporaryDirectory(dir=self.root)
            root_path = Path(self.temporary.name)
            expected = flutter_web_source(files)
            # Remove deleted files from snapshot without tearing down the warm container.
            for existing in list(root_path.rglob("*")):
                if existing.is_file():
                    rel = existing.relative_to(root_path).as_posix()
                    if rel not in expected:
                        existing.unlink(missing_ok=True)
            for path, content in expected.items():
                target = root_path / path
                target.parent.mkdir(parents=True, exist_ok=True)
                if not target.is_file() or target.read_text(encoding="utf-8") != content:
                    target.write_text(content, encoding="utf-8")
            self.digest = digest
            if self.name:
                sync = await capture(
                    ["docker", "exec", self.name, "/bin/sh", "-ec", "cp -R /source/. /tmp/app/"],
                    timeout=20,
                )
                if sync["code"]:
                    await self.close()
        if tokens == ["history"]:
            text = "\n".join(f"$ {r['command']} (exit {r['code']})\n{r['output']}" for r in self.history)
            return {"code": 0, "output": text[-12000:], "timedOut": False}
        if tokens[0] == "cd":
            if len(tokens) > 2:
                raise CommandError("cd takes one project directory.")
            dest = posixpath.normpath(posixpath.join(self.cwd, tokens[1] if len(tokens) == 2 else "/"))
            if dest in {".", "/"}:
                dest = ""
            elif dest.startswith(("/", "../")) or dest == ".." or not any(p.startswith(dest + "/") for p in files):
                raise CommandError("Unknown project directory.")
            self.cwd = dest
            return {"code": 0, "output": "/" + dest, "timedOut": False}
        if tokens == ["pwd"]:
            return {"code": 0, "output": "/" + self.cwd, "timedOut": False}
        # Only fixed, read-only binaries against an immutable, symlink-free snapshot can run
        # without Docker. Never evaluate source or pass caller flags to these host processes.
        if not self.name and tokens[0] in {"ls", "cat", "wc"}:
            flags = {"ls": {"-l", "-a", "-la", "-al"}, "wc": {"-l", "-w", "-c"}, "cat": set()}
            args = tokens[1:]
            opts = [args.pop(0)] if args and args[0] in flags[tokens[0]] else []
            if len(args) > 1 or (not args and tokens[0] != "ls"):
                raise CommandError("Specify one relative project path.")
            path = posixpath.join(self.cwd, args[0]) if args else self.cwd
            if path:
                safe_path(path)
            binary = {"ls": "/bin/ls", "cat": "/bin/cat", "wc": "/usr/bin/wc"}[tokens[0]]
            return await capture([binary, *opts, "./" + path], cwd=self.temporary.name, output=output)
        if tokens == ["stop"]:
            await self.close()
            return {"code": 0, "output": "Session stopped.", "timedOut": False}
        if tokens[0] == "service":
            return await self._service(files, tokens[1:], output)
        await self._start(files)
        if tokens[0] == "pytest":
            tokens = ["/opt/ff-python/bin/python", "-m", *tokens]
        if tokens[:3] in (["flutter", "pub", "get"], ["dart", "pub", "get"]) and "--offline" not in tokens:
            tokens.append("--offline")
        result = await capture(["docker", "exec", "-w", "/tmp/app/" + self.cwd, self.name, *tokens], output=output)
        if result["timedOut"] or result["code"] == 125:
            await self.close()
        elif result["code"] == 0 and is_mutating_command(tokens):
            synced = await self.sync_from_container()
            if synced is not None:
                result["synced_files"] = synced
                self.digest = revision(synced)
        return result

    async def sync_from_container(self) -> dict[str, str] | None:
        """Read safe UTF-8 project files back from /tmp/app after a mutating container command."""
        if not self.name:
            return None
        script = (
            "import json, pathlib\n"
            "root = pathlib.Path('/tmp/app')\n"
            f"ignore = {sorted(SYNC_IGNORE_DIRS)!r}\n"
            "out = {}\n"
            "for p in sorted(root.rglob('*')):\n"
            "    if p.is_symlink() or not p.is_file(): continue\n"
            "    rel = p.relative_to(root).as_posix()\n"
            "    if any(part in ignore for part in rel.split('/')): continue\n"
            "    if p.stat().st_size > 200_000: continue\n"
            "    try: out[rel] = p.read_text(encoding='utf-8')\n"
            "    except UnicodeDecodeError: continue\n"
            "print(json.dumps(out))\n"
        )
        res = await capture(["docker", "exec", self.name, "python3", "-I", "-c", script], timeout=15)
        if res["code"] != 0 or not res["output"].strip():
            return None
        try:
            raw = json.loads(res["output"])
            return parse_synced_files(raw) if isinstance(raw, dict) else None
        except (ValueError, json.JSONDecodeError):
            return None

    async def _service(self, files, args, output):
        if args == ["logs"]:
            return {"code": 0, "output": "".join(self.logs)[-12000:], "timedOut": False}
        if args not in (["web"], ["api"], ["status"], ["restart"]):
            raise CommandError("Use service web, api, status, logs or restart.")
        if args in (["status"], ["restart"]) and not self.service:
            raise CommandError("No service in this session.")
        if args != ["status"]:
            if self.service:
                await self.close()
                return await self._run(files, "service " + (self.kind if args == ["restart"] else args[0]), output)
            await self._start(files)
            if args[0] == "web":
                deps = await capture(["docker", "exec", "-w", "/tmp/app", self.name, "flutter", "pub", "get",
                                      "--offline"], output=output)
                if deps["code"]:
                    return deps
            self.kind = args[0]
            self.logs.clear()
            self.port = 8080 if self.kind == "web" else 8000
            cmd = (["flutter", "run", "-d", "web-server", "--web-port=8080", "--web-hostname=127.0.0.1", "--no-pub"]
                   if self.kind == "web" else ["/opt/ff-python/bin/python", "-m", "uvicorn",
                                               "main:app", "--app-dir", "backend", "--port", "8000"])
            async def log(stream, text):
                self.logs = [*self.logs[-99:], text[-4096:]]
                if output:
                    await output(stream, text)
            self.service = asyncio.create_task(capture(["docker", "exec", "-w", "/tmp/app", self.name, *cmd],
                                                       output=log, timeout=1800))
        endpoint = "/" if self.kind == "web" else "/openapi.json"
        probe = f"import urllib.request as u; print(u.urlopen('http://127.0.0.1:{self.port}{endpoint}',timeout=2).status)"
        for _ in range(1 if args == ["status"] else 45):
            if self.service.done():
                result = self.service.result()
                return {**result, "code": result["code"] or 1, "output": "Service exited.\n" + result["output"][-6000:]}
            check = await capture(["docker", "exec", self.name, "python3", "-I", "-c", probe], timeout=4)
            if check["code"] == 0 and check["output"].strip() == "200" and not self.service.done():
                return {"code": 0, "output": f"{self.kind} {endpoint} HTTP 200", "timedOut": False}
            if args != ["status"]:
                await asyncio.sleep(1)
        return {"code": 1, "output": "Service health probe failed.\n" + "".join(self.logs)[-5000:], "timedOut": False}


async def run_command(data_dir: Path, image: str, files: dict[str, str], command: str) -> dict:
    session = TerminalSession(data_dir, image)
    try:
        return await session.run(files, command)
    finally:
        await session.close()
