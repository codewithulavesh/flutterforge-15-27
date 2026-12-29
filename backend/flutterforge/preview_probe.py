"""Bounded browser checks on a single published Flutter preview in an offline container."""

from __future__ import annotations

import asyncio
import base64
import json
import os
import re
from pathlib import Path
from uuid import uuid4

from pydantic import Field

from .contracts import Strict
from .diagnostics import redact
from .tools import DockerFlutter


class Interaction(Strict):
    action: str = Field(pattern="^(click|fill|expect)$")
    label: str = Field(min_length=1, max_length=120)
    value: str = Field(default="", max_length=300)


class Probe(Strict):
    width: int = Field(default=390, ge=280, le=1600)
    height: int = Field(default=844, ge=320, le=1400)
    steps: list[Interaction] = Field(default_factory=list, max_length=8)


# Only the generated static site is mounted. The model cannot supply a URL, script or selector.
_SCRIPT = r"""
import base64, http.server, json, sys, threading, time
from playwright.sync_api import sync_playwright
args = json.load(sys.stdin)
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), http.server.SimpleHTTPRequestHandler)
threading.Thread(target=server.serve_forever,daemon=True).start()
result = {"errors": [], "steps": [], "network_errors": []}
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={"width": args["width"], "height": args["height"]})
    page.set_default_timeout(5000)
    def log(kind, message):
        if len(result[kind]) < 10:
            result[kind].append(str(message)[:250])
    page.on("pageerror", lambda e: log("errors", e))
    page.on("console", lambda m: log("errors", m.text) if m.type == "error" else None)
    page.on("requestfailed", lambda r: log("network_errors", r.url.split("?")[0]))
    page.on("response", lambda r: log("network_errors", str(r.status)+" "+r.url.split("?")[0]) if r.status>=400 else None)
    page.goto(f"http://127.0.0.1:{server.server_port}/preview/{args['key']}/", timeout=20000)
    try:
        page.locator("flt-semantics-placeholder").dispatch_event("click", timeout=10000)
        page.locator("flt-semantics").first.wait_for(state="attached")
        for step in args["steps"]:
            label = step["label"]
            if step["action"] == "click":
                page.get_by_role("button", name=label, exact=True).click()
            elif step["action"] == "fill":
                page.get_by_role("textbox", name=label, exact=True).fill(step["value"])
            else:
                # Flutter can merge several Text widgets into one semantics node.
                # Match complete lines so that e.g. "2" cannot match "12".
                deadline = time.monotonic() + 5
                while True:
                    if page.get_by_text(label, exact=True).first.is_visible():
                        break
                    lines = page.locator("flt-semantics:visible").all_inner_texts()
                    if any(label == line.strip() for text in lines for line in text.splitlines()):
                        break
                    if time.monotonic() >= deadline:
                        raise ValueError("Expected visible text: " + label)
                    page.wait_for_timeout(100)
            result["steps"].append({"action":step["action"],"label":label})
    except Exception as error:
        result["error"] = str(error)[:450]
    result["tree"] = page.locator("body").aria_snapshot()[:4500]
    result["image"] = base64.b64encode(page.screenshot(type="jpeg",quality=70)).decode()
    browser.close()
print(json.dumps(result))
"""


async def inspect_preview(root: Path, key: str, probe: Probe, *, inline=False):
    if not re.fullmatch("[0-9a-f]{32}", key):
        raise ValueError("Invalid preview")
    directory = root / "previews" / key
    if directory.is_symlink() or not (directory / "index.html").is_file():
        raise ValueError("Verified preview is unavailable")
    name = "ff-browser-" + uuid4().hex
    image = os.environ.get("FF_BROWSER_IMAGE", "unclecode/crawl4ai:latest")
    process = await asyncio.create_subprocess_exec(
        "docker",
        "run",
        "--rm",
        "--init",
        "--name",
        name,
        "--pull",
        "never",
        "--network",
        "none",
        "--memory",
        "1g",
        "--cpus",
        "1",
        "--pids-limit",
        "160",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--user",
        f"{os.getuid()}:{os.getgid()}",
        "--env",
        "HOME=/tmp",
        "--env",
        "PLAYWRIGHT_BROWSERS_PATH=/home/appuser/.cache/ms-playwright",
        "--mount",
        f"type=bind,source={directory.resolve()},target=/site/preview/{key},readonly",
        "--workdir",
        "/site",
        "-i",
        "--entrypoint",
        "python",
        image,
        "-I",
        "-c",
        _SCRIPT,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        async with asyncio.timeout(75):
            data, errors = await process.communicate(json.dumps({"key": key, **probe.model_dump()}).encode())
    finally:
        if process.returncode is None:
            await DockerFlutter._stop(process, name)
    if process.returncode:
        raise ValueError("Browser check unavailable: " + redact(errors.decode(errors="replace"))[-480:])
    result = json.loads(data)
    image_bytes = base64.b64decode(result.pop("image"), validate=True)
    if len(image_bytes) > 3000000 or not image_bytes.startswith(b"\xff\xd8"):
        raise ValueError("Invalid browser capture")
    if inline:
        result["image"] = base64.b64encode(image_bytes).decode("ascii")
    else:
        captures = root / "captures" / key
        captures.mkdir(mode=0o700, parents=True, exist_ok=True)
        target = captures / (name + ".jpg")
        target.write_bytes(image_bytes)
        result["capture"] = str(target.relative_to(root))
    if result["errors"] or result["network_errors"]:
        result.setdefault("error", "Preview reported runtime or network errors.")
    for field in ("errors", "network_errors"):
        result[field] = [redact(line) for line in result[field]]
    for field in ("tree", "error"):
        if field in result:
            result[field] = redact(result[field])
    return result
