from __future__ import annotations

import json
import re
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, HTMLResponse, Response

from .config import Settings

DIAGNOSTICS_PATH = "_flutterforge_runtime.js"


def diagnostics(origins):
    return f"""(() => {{
      const origins = {json.dumps(origins)};
      if (window.parent === window) return;
      window.addEventListener("message", {Path(__file__).with_name("preview_selection.js").read_text(encoding="utf8")});
      let emitted = 0;
      const publish = (level, values) => {{
        if (emitted++ >= 100) return;
        const text = values.map(value => {{
          try {{ return String(value); }} catch {{ return "[unavailable]"; }}
        }}).join(" ").slice(0, 1500);
        for (const origin of origins)
          window.parent.postMessage({{ type: "flutterforge:runtime", level, text }}, origin);
      }};
      for (const level of ["log", "warn", "error"]) {{
        const original = console[level].bind(console);
        console[level] = (...values) => {{ original(...values); publish(level, values); }};
      }}
      window.addEventListener("error", event => publish("error", [event.message || "A preview resource failed to load."]));
      window.addEventListener("unhandledrejection", event => publish("error", [event.reason]));
    }})();"""


def create_preview(config: Settings | None = None):
    config = config or Settings.from_env()
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    storage = (config.data_dir / "previews").resolve()

    @app.get("/preview/{key}/{path:path}", response_class=FileResponse)
    def preview(key: str, path: str):
        if not re.fullmatch(r"[a-f0-9]{32}", key):
            raise HTTPException(404)
        if any(part.startswith(".") for part in path.split("/")):
            raise HTTPException(404)
        root = storage / key
        if root.is_symlink():
            raise HTTPException(404)
        entry = path or "index.html"
        artifact = (root / entry).resolve()
        headers = {
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": ("frame-ancestors " + (" ".join(config.studio_origins) or "'none'")
                                        + "; object-src 'none'; form-action 'none'; worker-src 'self' blob:"
                                        + "; sandbox allow-scripts allow-same-origin"),
        }
        if entry == DIAGNOSTICS_PATH and (root / "index.html").is_file():
            return Response(diagnostics(config.studio_origins), media_type="text/javascript", headers=headers)
        if root not in artifact.parents or not artifact.is_file():
            raise HTTPException(404)
        if entry == "index.html":
            html = artifact.read_text(encoding="utf-8")
            script = f'<script src="/preview/{key}/{DIAGNOSTICS_PATH}"></script>'
            match = re.search(r"<head(?:\s[^>]*)?>", html, re.IGNORECASE)
            if match:
                html = html[:match.end()] + script + html[match.end():]
            else:
                html = script + html
            return HTMLResponse(html, headers=headers)
        return FileResponse(artifact, headers=headers)


    return app


app = create_preview()
