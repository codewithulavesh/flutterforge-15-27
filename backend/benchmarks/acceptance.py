"""Live acceptance through the public API. Never substitutes model or Flutter execution.

Run after starting API, worker and preview. Creates a dedicated test project.
"""
from __future__ import annotations

import argparse
import io
import json
import os
import time
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

import httpx


def run(args, evidence):
    token = os.environ.get('FF_BENCHMARK_TOKEN') or os.environ.get('FF_LOCAL_TOKEN')
    if not token:
        raise ValueError('Set FF_BENCHMARK_TOKEN or FF_LOCAL_TOKEN')
    target = urlsplit(args.api)
    if (target.scheme not in {'http', 'https'} or not target.hostname or target.username or target.password
            or target.query or target.fragment or target.path not in {'', '/'}
            or (target.scheme == 'http' and target.hostname not in {'localhost', '127.0.0.1', '::1'})):
        raise ValueError('Use an HTTPS origin or a loopback API')
    with httpx.Client(base_url=args.api, headers={'Authorization': f'Bearer {token}'}, timeout=30,
                      follow_redirects=False) as api:
        def read(response):
            response.raise_for_status()
            return response.json()
        evidence['readiness'] = read(api.get('/api/readiness'))
        if not evidence['readiness']['ready']:
            raise RuntimeError('No configured, capable worker is reporting a heartbeat')
        project = read(api.post('/api/projects', json={'name': f'Live acceptance - {args.case or "task planner"}'}))
        evidence['project_id'] = project['id']
        url = f"/api/projects/{project['id']}"

        def execute(kind, prompt):
            current = read(api.get(f'{url}/files'))
            job = read(api.post(f'{url}/{kind}', json={
                'prompt': prompt, 'expected_revision': current['revision'], 'require_approval': False,
            }))
            deadline = time.monotonic() + args.timeout
            while job['status'] in {'running', 'queued'}:
                if time.monotonic() > deadline:
                    api.post(f"/api/jobs/{job['id']}/cancel").raise_for_status()
                    raise TimeoutError(f'{kind} exceeded {args.timeout} seconds')
                time.sleep(1)
                job = read(api.get(f"/api/jobs/{job['id']}"))
            evidence.setdefault('jobs', []).append(job)
            if job['status'] != 'completed':
                raise RuntimeError(f'{kind} failed: {job.get("error")}')
            if kind != 'chat' and not (job['result'].get('validation') or {}).get('passed'):
                raise RuntimeError(f'{kind} finished without passing Flutter validation')
            return job

        build = execute('generate', args.prompt)
        initial = read(api.get(f'{url}/files'))
        preview = read(api.get(f'{url}/preview'))
        evidence['preview'] = preview
        if preview['status'] != 'ready':
            raise RuntimeError('Verified preview was not published')
        # Never send the engine bearer token to a generated preview origin.
        preview_url = urlsplit(preview['url'])
        if f'{preview_url.scheme}://{preview_url.netloc}' != args.preview_origin.rstrip('/'):
            raise RuntimeError('Preview origin differs from the explicitly configured origin')
        with httpx.Client(timeout=30, follow_redirects=False) as public:
            page = public.get(preview['url'])
            page.raise_for_status()
            public.get(preview['url'] + 'main.dart.js').raise_for_status()
        execute('chat', 'Describe the implemented screens and explain how to run this app.')
        change = execute('modify', args.follow_up)
        updated = read(api.get(f'{url}/files'))
        changed = [p for p in initial['files'].keys() | updated['files'].keys()
                   if initial['files'].get(p) != updated['files'].get(p)]
        planned = {item['path'] for item in change['result']['architecture']['files']}
        if not changed or set(changed) - planned - {'pubspec.lock'}:
            raise RuntimeError('Follow-up changed unplanned files or made no source change')
        evidence['modified_paths'] = changed
        exported = api.post(f"/api/jobs/{change['id']}/export")
        exported.raise_for_status()
        archive_path = args.output.with_suffix('.zip')
        archive_path.write_bytes(exported.content)
        with zipfile.ZipFile(io.BytesIO(exported.content)) as archive:
            for path, content in updated['files'].items():
                if archive.read(path).decode() != content:
                    raise RuntimeError(f'Export mismatch: {path}')
            exported_files = {path: archive.read(path).decode() for path in archive.namelist()
                              if path != 'FLUTTERFORGE_EXPORT.txt'}
        # Re-import the exported app in a separate project and run every real Flutter gate again.
        imported = read(api.post('/api/projects', json={'name': 'Acceptance export rebuild', 'files': exported_files}))
        url = f"/api/projects/{imported['id']}"
        execute('validate', '')
        history = read(api.get(f"/api/projects/{project['id']}/jobs"))
        if not {build['id'], change['id']} <= {job['id'] for job in history}:
            raise RuntimeError('Conversation history did not persist')
        evidence['export'] = str(archive_path)
        evidence['passed'] = True
        evidence['scope'] = 'API, real provider, Flutter gates, preview HTTP assets, modification, persistent history, export rebuild. Browser behavior and visual quality require separate review.'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--api', default='http://127.0.0.1:8787')
    parser.add_argument('--preview-origin', default='http://127.0.0.1:8788')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--timeout', type=int, default=1800)
    parser.add_argument('--prompt', default='Build a Flutter task planner with a task list, task detail and settings screens. Allow adding, completing and deleting tasks. Include form validation, a reusable design system, navigation and widget tests of the interactions. Use local state without external services.')
    parser.add_argument('--follow-up', default='Change only the application primary color to teal #00897B. Preserve behavior, screens and tests.')
    cases = {case['id']: case for case in json.loads(Path(__file__).with_name('cases.json').read_text())}
    parser.add_argument('--case', choices=cases)
    args = parser.parse_args()
    if args.case:
        case = cases[args.case]
        args.prompt = case['brief'] + "\nAcceptance checks:\n- " + "\n- ".join(case['checks'])
        args.follow_up = case.get('follow_up') or args.follow_up
    args.output.parent.mkdir(parents=True, exist_ok=True)
    evidence = {'passed': False, 'started': time.time(), 'case': args.case or 'task-planner'}
    try:
        run(args, evidence)
    except httpx.HTTPStatusError as error:
        evidence['error'] = f'HTTP {error.response.status_code} from {error.request.url.path}'
    except (RuntimeError, ValueError, TimeoutError, httpx.RequestError) as error:
        evidence['error'] = str(error)
    finally:
        evidence['finished'] = time.time()
        args.output.write_text(json.dumps(evidence, indent=2) + '\n')
    print(json.dumps({'passed': evidence['passed'], 'error': evidence.get('error'), 'evidence': str(args.output)}))
    raise SystemExit(0 if evidence['passed'] else 1)


if __name__ == '__main__':
    main()
