"""Run one configured benchmark and save measured evidence as JSON."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import time
from pathlib import Path
from urllib.parse import urlsplit

import httpx

HERE = Path(__file__).resolve().parent
CASES = {case["id"]: case for case in json.loads((HERE / "cases.json").read_text())}
TERMINAL = {"completed", "failed", "cancelled"}


def execute(client, project_id, kind, prompt, revision, deadline, *, effort="balanced", auto=False):
    def read(response):
        response.raise_for_status()
        return response.json()

    job = read(client.post(f"/api/projects/{project_id}/{kind}", json={
        "prompt": prompt, "expected_revision": revision, "effort": effort, "require_approval": not auto,
    }))
    url = f"/api/jobs/{job['id']}"
    while job["status"] not in TERMINAL:
        if time.monotonic() >= deadline:
            client.post(f"{url}/cancel").raise_for_status()
            job = read(client.get(url))
            break
        if job["status"] == "approval":
            print(json.dumps(read(client.get(f"{url}/review")), indent=2))
            if input("Approve this candidate for Flutter validation? [y/N] ").lower().strip() == "y":
                job = read(client.post(f"{url}/approve"))
            else:
                job = read(client.post(f"{url}/cancel"))
                break
        time.sleep(2)
        job = read(client.get(url))
    usage = (job["result"] or {}).get("usage", [])
    cost = (sum(item["cost"] for item in usage)
            if usage and all(item["cost"] is not None for item in usage) else None)
    return {"job": job, "followup": kind == "modify", "reported_cost": cost}


def main():
    options = argparse.ArgumentParser()
    options.add_argument("--list", action="store_true")
    options.add_argument("--case", choices=CASES)
    options.add_argument("--api", default="http://127.0.0.1:8787")
    options.add_argument("--follow-up", action="store_true")
    options.add_argument("--effort", choices=["fast", "balanced", "deep"], default="balanced")
    options.add_argument("--auto-validate", action="store_true", help="Run isolated checks without a review prompt")
    options.add_argument("--browser", action="store_true", help="Require the Sprout Chrome acceptance suite")
    options.add_argument("--output", type=Path)
    args = options.parse_args()
    if args.list:
        for case in CASES.values():
            print(f"{case['id']}\t{case['name']}")
        return
    if not args.case or not args.output or not os.environ.get("FF_BENCHMARK_TOKEN"):
        options.error("Running a benchmark requires --case, --output and FF_BENCHMARK_TOKEN")
    if args.browser and (args.case != "sprout" or args.follow_up):
        options.error("--browser checks the original Sprout case only")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    target = urlsplit(args.api)
    if ((target.scheme != "https" and target.hostname not in {"localhost", "127.0.0.1", "::1"})
            or target.username or target.password or target.query or target.fragment or target.path not in {"", "/"}):
        options.error("Use a loopback engine URL or a secure HTTPS origin")
    case = CASES[args.case]
    headers = {"Authorization": "Bearer " + os.environ["FF_BENCHMARK_TOKEN"]}
    started = time.monotonic()
    with httpx.Client(base_url=args.api, headers=headers, timeout=30, follow_redirects=False) as client:
        response = client.post("/api/projects", json={"name": case["name"]})
        response.raise_for_status()
        project = response.json()
        prompt = case["brief"] + "\nAcceptance checks:\n- " + "\n- ".join(case["checks"])
        build = execute(client, project["id"], "generate", prompt, project["revision"], started + 1800,
                        effort=args.effort, auto=args.auto_validate)
        runs = [build]
        if args.follow_up and case.get("follow_up") and build["job"]["status"] == "completed":
            result = build["job"]["result"] or {}
            if (result.get("validation") or {}).get("passed"):
                runs.append(execute(client, project["id"], "modify", case["follow_up"], result["revision"],
                                    time.monotonic() + 1800, effort=args.effort, auto=args.auto_validate))
        verified = all(run["job"]["status"] == "completed"
                       and ((run["job"]["result"] or {}).get("validation") or {}).get("passed") for run in runs)
        preview_url = None
        if verified and args.browser:
            preview = client.get(f"/api/projects/{project['id']}/preview").raise_for_status().json()
            if preview["status"] == "ready" and preview["revision"] == build["job"]["result"]["revision"]:
                preview_url = preview["url"]
                archive = client.post(f"/api/jobs/{build['job']['id']}/export").raise_for_status()
                args.output.with_suffix(".zip").write_bytes(archive.content)
    evidence = {"case": case, "project": project, "runs": runs, "elapsed_seconds": time.monotonic() - started,
                "functional_review": "pending", "visual_review": "pending"}
    args.output.write_text(json.dumps(evidence, indent=2) + "\n")
    if not verified or (args.browser and not preview_url):
        raise SystemExit(1)
    if preview_url:
        directory = args.output.with_suffix(".screens")
        env = {k: v for k, v in os.environ.items() if k in {"PATH", "HOME", "TMPDIR", "LANG", "DISPLAY"}}
        subprocess.run(["node", str(HERE / "sprout.mjs"), preview_url, str(directory)], check=True, env=env)
        evidence["browser"] = json.loads((directory / "browser.json").read_text())
        evidence["functional_review"] = "Automated add and undo checks passed on desktop and mobile."
        evidence["visual_review"] = "Automated nonblank frame checks passed. See screenshots for visual review."
        args.output.write_text(json.dumps(evidence, indent=2) + "\n")


if __name__ == "__main__":
    main()
