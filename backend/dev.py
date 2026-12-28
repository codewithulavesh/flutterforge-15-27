"""Start API, worker, preview and Vite; terminate the group if any process exits."""
from __future__ import annotations

import argparse
import importlib.util
import os
import shlex
import signal
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--backend-only", action="store_true", help="Use an independently running Studio")
    args = parser.parse_args()
    env = dict(os.environ)
    config = ROOT / 'backend/.env'
    if not config.is_file():
        raise SystemExit('Create backend/.env from backend/.env.example and configure authentication and a provider.')
    for line in config.read_text().splitlines():
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        key, separator, value = line.partition('=')
        if not separator or not key.strip().replace('_', '').isalnum():
            raise SystemExit('Invalid backend/.env assignment')
        env[key.strip()] = ' '.join(shlex.split(value, comments=True))
    env['PYTHONPATH'] = str(ROOT / 'backend') + os.pathsep + env.get('PYTHONPATH', '')
    missing = [name for name in ['fastapi', 'uvicorn', 'httpx', 'pydantic', 'langgraph', 'openai']
               if importlib.util.find_spec(name) is None]
    if missing:
        raise SystemExit('Missing packages: ' + ', '.join(missing) + '. Install with: python -m pip install "./backend[test]"')
    commands = [
        [sys.executable, '-m', 'uvicorn', 'flutterforge.api:app', '--host', '127.0.0.1', '--port', '8787'],
        [sys.executable, '-m', 'flutterforge.worker'],
        [sys.executable, '-m', 'uvicorn', 'flutterforge.preview:app', '--host', '127.0.0.1', '--port', '8788'],
    ]
    if not args.backend_only:
        commands.append(['npm', 'run', 'dev', '--', '--host', '127.0.0.1', '--strictPort'])
    processes = []
    def stop(_signal, _frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, stop)
    try:
        for command in commands:
            # Vite only needs frontend settings. Keep backend credentials out of its environment.
            child_env = env if command[0] != 'npm' else {
                key: value for key, value in os.environ.items()
                if not key.startswith('FF_') and key != 'NVIDIA_API_KEY'
            }
            processes.append(subprocess.Popen(command, cwd=ROOT, env=child_env))
        print('Studio: http://127.0.0.1:5173 | API docs: http://127.0.0.1:8787/docs', flush=True)
        while all(process.poll() is None for process in processes):
            time.sleep(0.5)
        raise SystemExit('A service exited. See its error above; stopping the remaining services.')
    except KeyboardInterrupt:
        pass
    finally:
        for process in processes:
            if process.poll() is None:
                process.terminate()
        for process in processes:
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


if __name__ == '__main__':
    main()
