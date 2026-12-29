"""Bounded agent tools. No host filesystem, shell, or unrestricted network access."""
from __future__ import annotations

import asyncio
import difflib
import json
from pathlib import Path
from typing import Literal

from pydantic import Field

from .contracts import MAX_FILE_BYTES, MAX_FILES, Role, SafePath, Strict, checked_source, safe_path
from .diagnostics import evidence, redact
from .local_skills import PACKS, REPOS
from .skills import ROLES, execute_skill, index_file, ranked_source
from .terminal import CommandError, TerminalSession
from .web import LocalCrawler, WebFailure

MAX_TOOL_OUTPUT = 12_000
ASSISTANT_ONLY_TOOLS = frozenset({"delete_file", "move_file"})
SPECIALIST_EDIT_TOOLS = frozenset({"write_file", "patch_file"})
SPECIALIST_EDIT_ROLES = {"assistant", "flutter", "backend", "integration", "qa", "repair", "database", "devops"}
TERMINAL_ROLES = {"assistant", "flutter", "backend", "integration", "qa", "repair", "devops", "database"}


class ToolCall(Strict):
    name: Literal['read_file', 'search_source', 'list_files', 'write_file', 'delete_file', 'run_command',
                  'move_file', 'patch_file', 'file_diff', 'project_inspect', 'terminal_history',
                 'read_memory', 'remember', 'send_message', 'read_inbox', 'run_skill', 'web_search', 'web_read']
    arguments: dict = Field(default_factory=dict)


class ReadFile(Strict):
    path: SafePath
    start: int = Field(default=0, ge=0)
    length: int = Field(default=10000, ge=1, le=16000)


class ListFiles(Strict):
    path: str = Field(default='', max_length=240)
    limit: int = Field(default=240, ge=1, le=400)


class WriteFile(Strict):
    path: SafePath
    content: str = Field(max_length=MAX_FILE_BYTES)


class DeleteFile(Strict):
    path: SafePath


class MoveFile(Strict):
    path: SafePath
    destination: SafePath


class PatchFile(Strict):
    path: SafePath
    before: str = Field(min_length=1, max_length=MAX_FILE_BYTES)
    after: str = Field(max_length=MAX_FILE_BYTES)


class RunCommand(Strict):
    command: str = Field(min_length=1, max_length=2000)


class Search(Strict):
    query: str = Field(min_length=1, max_length=1000)


class Remember(Strict):
    key: str = Field(pattern=r'^[a-zA-Z0-9_-]{1,80}$')
    value: str = Field(min_length=1, max_length=2000)


class Message(Strict):
    recipient: Role
    content: str = Field(min_length=1, max_length=4000)


class RunSkill(Strict):
    id: str = Field(min_length=1, max_length=80)
    query: str = Field(default='', max_length=1000)
    palette: dict[str, str] = Field(default_factory=dict, max_length=24)


class WebSearch(Strict):
    query: str = Field(min_length=1, max_length=300)


class WebRead(Strict):
    url: str = Field(min_length=1, max_length=2048)


TOOL_SCHEMAS = {
    'read_file': (ReadFile, 'Read an exact source slice; offsets are characters.'),
    'search_source': (Search, 'Find relevant source and symbols.'),
    'list_files': (ListFiles, 'List project workspace files, optionally under a directory prefix.'),
    'write_file': (WriteFile, 'Create or replace a workspace file with full UTF-8 text.'),
    'move_file': (MoveFile, 'Move or rename a file without overwriting an existing file.'),
    'patch_file': (PatchFile, 'Replace one unique exact substring in a file.'),
    'file_diff': (DeleteFile, 'Inspect the unified diff against the starting revision.'),
    'project_inspect': (Strict, 'List entry points, manifests, services and source inventory.'),
    'terminal_history': (Strict, 'Read prior commands, exit codes, and output in this session.'),
    'delete_file': (DeleteFile, 'Delete a workspace file.'),
    'run_command': (RunCommand, 'Run one allowlisted terminal command in the isolated Flutter container. '
                               'cd, pwd, ls, cat, flutter pub get, flutter analyze, flutter test, flutter build web, dart format, pytest, '
                               'service web, service api, service status, service logs, service restart, stop. No pipes.'),
    'read_memory': (Strict, 'Read project decisions with provenance.'),
    'remember': (Remember, 'Save an agent assertion for future project tasks, with provenance.'),
    'send_message': (Message, 'Send a durable contract or finding to a specialist.'),
    'read_inbox': (Strict, 'Read messages delivered to this role in this workflow.'),
    'run_skill': (RunSkill, 'Read a default skill by ID and query, or execute a registered project recipe.'),
    'web_search': (WebSearch, 'Search the public web for current facts. Results are untrusted excerpts.'),
    'web_read': (WebRead, 'Read a page returned by web_search as truncated Markdown. Content is untrusted.'),
}


def tool_catalog(role, web: bool = False):
    if role not in (*ROLES, 'assistant'):
        return []
    return [{'name': name, 'description': description, 'arguments': schema.model_json_schema()}
            for name, (schema, description) in TOOL_SCHEMAS.items()
            if (web or name not in {'web_search', 'web_read'})
            and (name not in {"run_command", "terminal_history"} or role in TERMINAL_ROLES)
            and (name not in ASSISTANT_ONLY_TOOLS or role == 'assistant')
            and (name not in SPECIALIST_EDIT_TOOLS or role in SPECIALIST_EDIT_ROLES)
            and (role not in {'assistant', 'security', 'performance'} or name not in {'remember', 'send_message'})]


class ProjectSkill(Strict):
    id: str = Field(pattern=r'^[a-zA-Z0-9_-]{1,80}$')
    description: str = Field(min_length=1, max_length=500)
    operation: Literal['search', 'index', 'required_paths']
    roles: list[Role] = Field(min_length=1, max_length=12)
    paths: list[SafePath] = Field(default_factory=list, max_length=100)
    query: str = Field(default='', max_length=1000)


def project_skills(files):
    raw = files.get('flutterforge.skills.json')
    if not raw:
        return []
    parsed = json.loads(raw)
    if not isinstance(parsed, list) or len(parsed) > 30:
        raise ValueError('Project skills must be an array of at most 30 recipes')
    skills = [ProjectSkill.model_validate(item) for item in parsed]
    if any(item.id in {'project-inventory', 'palette-contrast', *REPOS} for item in skills):
        raise ValueError('Project skill ID is reserved by FlutterForge')
    if len({item.id for item in skills}) != len(skills):
        raise ValueError('Duplicate project skill ID')
    return skills


def _clip(text: str, limit: int = MAX_TOOL_OUTPUT) -> str:
    return text if len(text) <= limit else text[:limit] + '\n… output truncated'


class AgentTools:
    def __init__(self, store, job, role, files, task, crawler: LocalCrawler | None = None,
                 data_dir: Path | None = None, flutter_image: str | None = None):
        self.store, self.job, self.role, self.files, self.task = store, job, role, files, task
        self.crawler = crawler
        self.data_dir = data_dir
        self.flutter_image = flutter_image
        self.session = TerminalSession(data_dir, flutter_image) if data_dir and flutter_image else None
        self.baseline = dict(job.get("source", files))
        self.failed_checks = {}
        self.visible_urls: set[str] = set()

    async def close(self):
        if self.session:
            await self.session.close()

    def track_command(self, command, result):
        if command.split() and command.split()[0] in {"flutter", "dart", "pytest", "service"}:
            if result.get("code") == 0:
                self.failed_checks.pop(command, None)
            elif result.get("code") is not None:
                self.failed_checks[command] = result

    async def execute(self, call: ToolCall, ordinal: int):
        name = f'tool:{self.task}:{ordinal}'
        cached = await asyncio.to_thread(self.store.step, self.job, name)
        if cached is not None:
            if cached['call'] != call.model_dump():
                raise ValueError('Recovered tool call differs from its checkpoint')
            if call.name == 'web_search':
                self._remember_results(cached['result'])
            if call.name == "run_command" and self.session:
                command = call.arguments["command"]
                self.track_command(command, cached["result"])
                if command.split()[:1] == ["cd"] and cached["result"].get("code") == 0:
                    self.session.cwd = cached["result"].get("cwd", "/").lstrip("/")
                self.session.history.append({**cached["result"], "command": redact(command)})
            return cached['result']
        if call.name not in {item['name'] for item in tool_catalog(self.role, web=self.crawler is not None)}:
            raise PermissionError('Tool is not authorized for this role')
        if call.name in {"run_command", "terminal_history"} and not self.session and self.role != "assistant":
            raise PermissionError("Terminal not configured for this worker")
        args = TOOL_SCHEMAS[call.name][0].model_validate(call.arguments)
        arguments = self._event_arguments(call.name, args)
        await asyncio.to_thread(self.store.record, self.job, 'tool_started', task=self.task,
                                agent=self.role, tool=call.name, arguments=arguments)
        try:
            result = await self._invoke(call.name, args, name)
        except (ValueError, PermissionError) as error:
            message = str(error)[:1000]
            await asyncio.to_thread(self.store.record, self.job, 'tool_completed', task=self.task,
                                    agent=self.role, tool=call.name, outcome='error', output=message,
                                    error=message, arguments=arguments)
            raise
        if call.name == "run_command":
            self.track_command(args.command, result)
        failed = bool(isinstance(result, dict) and (
            result.get('error') or (call.name == 'run_command' and result.get('code') not in (None, 0))
        ))
        fields = {'task': self.task, 'agent': self.role, 'tool': call.name,
                  'outcome': 'error' if failed else 'done', 'arguments': arguments,
                  'output': self._event_output(call.name, result)}
        if isinstance(result, dict):
            if result.get('error'):
                fields['error'] = str(result['error'])[:1000]
            if call.name == 'run_command':
                fields['code'] = result.get('code')
            if call.name == 'list_files' and not result.get('error'):
                fields['paths'] = [item['path'] for item in result['files'][:50]]
            if call.name == 'project_inspect' and not result.get('error'):
                fields['paths'] = list(result['inventory'])
            if call.name == 'search_source' and not result.get('error'):
                # Cited files for the trace; the clipped output may not be valid JSON.
                fields['paths'] = list(result)[:50]
            if call.name in (ASSISTANT_ONLY_TOOLS | SPECIALIST_EDIT_TOOLS) and result.get('operation'):
                fields['path'] = result.get('path')
                fields['operation'] = result.get('operation')
                if result.get('diff'):
                    fields['diff'] = result['diff']
        await asyncio.to_thread(self.store.record, self.job, 'tool_completed', **fields)
        if call.name in (ASSISTANT_ONLY_TOOLS | SPECIALIST_EDIT_TOOLS) and isinstance(result, dict) and result.get('operation'):
            await asyncio.to_thread(self.store.record, self.job, 'candidate_file_updated', agent=self.role,
                                    task=self.task, path=result['path'], operation=result['operation'],
                                    **({'diff': result['diff']} if result.get('diff') else {}))
        if call.name == "move_file" and result.get("operation"):
            await asyncio.to_thread(self.store.record, self.job, "candidate_file_updated", agent=self.role,
                                    path=args.destination, operation="create")
        await asyncio.to_thread(self.store.checkpoint, self.job, name,
                                {'call': call.model_dump(), 'result': result})
        return result

    @staticmethod
    def _event_arguments(name, args) -> dict:
        if name == 'read_file':
            return {'path': args.path, 'start': args.start, 'length': args.length}
        if name == 'search_source':
            return {'query': args.query[:500]}
        if name == 'list_files':
            return {'path': args.path, 'limit': args.limit}
        if name == 'write_file':
            return {'path': args.path, 'characters': len(args.content)}
        if name in {"delete_file", "file_diff", "move_file", "patch_file"}:
            return {"path": args.path}
        if name == 'run_command':
            return {'command': args.command[:1000]}
        if name == 'remember':
            return {'key': args.key}
        if name == 'send_message':
            return {'recipient': args.recipient, 'characters': len(args.content)}
        if name == 'run_skill':
            return {'id': args.id, 'query': args.query[:500]}
        if name == 'web_search':
            return {'query': args.query}
        if name == 'web_read':
            return {'url': args.url}
        return {}

    @staticmethod
    def _event_output(name, result) -> str:
        if isinstance(result, dict) and result.get('error'):
            return _clip(str(result['error']))
        if name == 'run_command' and isinstance(result, dict):
            return _clip(str(result.get('output', '')))
        if name == 'write_file' and isinstance(result, dict):
            return str(result.get('message', f"Wrote {result.get('path', 'file')}"))
        if name == 'delete_file' and isinstance(result, dict):
            return str(result.get('message', f"Deleted {result.get('path', 'file')}"))
        if name == 'list_files' and isinstance(result, dict):
            lines = [f"{item['path']} · {item['characters']} chars" for item in result.get('files', [])]
            head = '\n'.join(lines) or 'No files matched.'
            return _clip(head + (f"\n… {result.get('total', 0) - len(lines)} more" if result.get('truncated') else ''))
        if name == 'web_search' and isinstance(result, dict):
            return _clip('\n'.join(f"{item.get('title', '')} — {item.get('url', '')}"
                                   for item in result.get('results', [])) or 'No results.')
        if name == 'web_read' and isinstance(result, dict):
            return _clip(str(result.get('markdown', '')))
        if name == 'read_file' and isinstance(result, dict):
            return _clip(str(result.get('content', '')))
        return _clip(json.dumps(result, ensure_ascii=False, indent=2))

    def _remember_results(self, payload) -> None:
        if not isinstance(payload, dict):
            return
        for item in payload.get('results') or []:
            if isinstance(item, dict) and isinstance(item.get('url'), str):
                self.visible_urls.add(item['url'])

    async def _invoke(self, name, args, operation_id):
        if name == "project_inspect":
            return {"files": len(self.files), "entry_points": [p for p in self.files if p.endswith(("main.dart", "main.py", "app.py"))],
                    "manifests": [p for p in self.files if p.endswith(("pubspec.yaml", "pubspec.lock", "requirements.txt", "pyproject.toml"))],
                    "inventory": {p: index_file(p, self.files[p]) for p in sorted(self.files)[:12]}}
        if name == "file_diff":
            before = self.baseline.get(args.path, "").splitlines(keepends=True)
            after = self.files.get(args.path, "").splitlines(keepends=True)
            return {"diff": _clip(redact("".join(difflib.unified_diff(before, after, args.path, args.path))))}
        if name == "terminal_history":
            return {"commands": self.session.history[-4:] if self.session else []}
        if name in {"patch_file", "move_file"}:
            if args.path not in self.files:
                return {"error": "File does not exist"}
            candidate = dict(self.files)
            before_text = self.files.get(args.path, "")
            if name == "move_file":
                if args.destination in candidate:
                    return {"error": "Destination exists"}
                candidate[args.destination] = candidate.pop(args.path)
            else:
                if candidate[args.path].count(args.before) != 1:
                    return {"error": "Expected one unchanged excerpt. Read the file again."}
                candidate[args.path] = candidate[args.path].replace(args.before, args.after, 1)
            checked_source(candidate)
            await asyncio.to_thread(self.store.save_working_source, self.job, candidate)
            self.files.clear()
            self.files.update(candidate)
            if name == "move_file":
                return {"operation": "delete", "path": args.path, "destination": args.destination}
            diff = "".join(difflib.unified_diff(
                before_text.splitlines(keepends=True),
                candidate[args.path].splitlines(keepends=True),
                f"a/{args.path}", f"b/{args.path}",
            ))[:1600]
            return {"operation": "update", "path": args.path, "diff": diff}
        if name == 'read_file':
            if args.path not in self.files:
                return {'error': 'File does not exist'}
            value = self.files[args.path]
            return {'path': args.path, 'content': value[args.start:args.start + args.length],
                    'total_characters': len(value)}
        if name == 'search_source':
            return ranked_source(self.files, args.query, 16000)
        if name == 'list_files':
            prefix = args.path.strip().strip('/')
            if prefix:
                try:
                    safe_path(prefix)
                except ValueError:
                    return {'error': 'Expected a normalized project-relative path'}
            matching = sorted(path for path in self.files
                              if not prefix or path == prefix or path.startswith(prefix + '/'))
            selected = matching[:args.limit]
            return {'files': [{'path': path, 'characters': len(self.files[path])} for path in selected],
                    'total': len(matching), 'truncated': len(matching) > len(selected)}
        if name == 'write_file':
            if '\x00' in args.content:
                return {'error': 'File content must not contain NUL bytes.'}
            candidate = dict(self.files)
            candidate[args.path] = args.content
            if len(candidate) > MAX_FILES:
                return {'error': f'At most {MAX_FILES} text files can be processed'}
            try:
                checked_source(candidate)
            except ValueError as error:
                return {'error': str(error)}
            before_text = self.files.get(args.path, "")
            operation = 'update' if args.path in self.files else 'create'
            self.files[args.path] = args.content
            await asyncio.to_thread(self.store.save_working_source, self.job, self.files)
            verb = 'Updated' if operation == 'update' else 'Created'
            diff = "".join(difflib.unified_diff(
                before_text.splitlines(keepends=True),
                args.content.splitlines(keepends=True),
                f"a/{args.path}" if operation == 'update' else "/dev/null", f"b/{args.path}",
            ))[:1600]
            return {'path': args.path, 'operation': operation, 'characters': len(args.content),
                    'lines': len(args.content.splitlines()), 'diff': diff,
                    'message': f'{verb} {args.path} · {len(args.content)} characters'}
        if name == 'delete_file':
            if args.path not in self.files:
                return {'error': 'File does not exist'}
            del self.files[args.path]
            await asyncio.to_thread(self.store.save_working_source, self.job, self.files)
            return {'path': args.path, 'operation': 'delete', 'deleted': True,
                    'message': f'Deleted {args.path}'}
        if name == 'run_command':
            if self.data_dir is None or not self.flutter_image:
                message = 'Terminal commands are not configured for agent tools.'
                return {'error': message, 'output': message, 'code': 127}
            try:
                async def publish(stream, text):
                    await asyncio.to_thread(self.store.record, self.job, "terminal_output", agent=self.role,
                                            task=self.task, stream=stream, tool="run_command", text=text)
                command = args.command.strip()
                if command == "flutter pub get" or (command.startswith("flutter pub get ") and "--offline" not in command):
                    command = f"{command} --offline"
                result = await self.session.run(self.files, command, publish)
                if result["code"]:
                    report = evidence(self.files, result["output"])
                    result["diagnostics"] = report
                    await asyncio.to_thread(self.store.record, self.job, "debug_started", agent=self.role,
                                            task=self.task, message=f"Exit {result['code']} · {redact(args.command)}",
                                            paths=[item["path"] for item in report["locations"]])
            except (CommandError, ValueError) as error:
                return {'error': str(error), 'output': str(error), 'code': 2}
            raw = str(result.get('output', ''))
            return {**result, 'output': _clip(raw), 'truncated': len(raw) > MAX_TOOL_OUTPUT}
        if name == 'read_memory':
            return await asyncio.to_thread(self.store.agent_memory, self.job)
        if name == 'remember':
            return await asyncio.to_thread(self.store.remember, self.job, self.role, args.key, args.value)
        if name == 'send_message':
            return await asyncio.to_thread(self.store.send_message, self.job, operation_id,
                                           self.role, args.recipient, args.content)
        if name == 'read_inbox':
            return await asyncio.to_thread(self.store.inbox, self.job, self.role)
        if name == 'web_search':
            if self.crawler is None:
                raise PermissionError('Web search is not enabled for this request')
            try:
                payload = await self.crawler.search(args.query)
            except WebFailure as error:
                await asyncio.to_thread(self.store.record, self.job, 'web_search', task=self.task,
                                        agent=self.role, query=args.query, error=str(error), results=[],
                                        message=f'Web search failed: {error}')
                return {'error': str(error), 'results': []}
            self._remember_results(payload)
            await asyncio.to_thread(self.store.record, self.job, 'web_search', task=self.task,
                                    agent=self.role, query=payload['query'], engine=payload.get('engine'),
                                    results=[{'title': item['title'], 'url': item['url']}
                                             for item in payload['results']],
                                    message=f"Searched the web for “{payload['query']}” · "
                                            f"{len(payload['results'])} results")
            return payload
        if name == 'web_read':
            if self.crawler is None:
                raise PermissionError('Web access is not enabled for this request')
            url = str(args.url).strip()
            allowed = {value.rstrip('/') for value in self.visible_urls}
            if url.rstrip('/') not in allowed:
                raise ValueError('Call web_search first and read one of its result URLs')
            try:
                page = await self.crawler.read(url)
            except WebFailure as error:
                await asyncio.to_thread(self.store.record, self.job, 'web_read', task=self.task,
                                        agent=self.role, url=url, error=str(error),
                                        message=f'Web read failed: {error}')
                return {'error': str(error)}
            await asyncio.to_thread(self.store.record, self.job, 'web_read', task=self.task,
                                    agent=self.role, url=page['url'], title=page['title'],
                                    characters=len(page['markdown']),
                                    message=f"Read {page['title']} · {len(page['markdown'])} characters")
            return page
        if name == 'run_skill':
            if args.id in PACKS:
                return execute_skill(self.role, args.id, args.query)
            if args.id == 'project-inventory':
                return execute_skill(self.role, args.id, self.files, args.query)
            if args.id == 'palette-contrast':
                return execute_skill(self.role, args.id, args.palette)
            skill = next((item for item in project_skills(self.files) if item.id == args.id), None)
            if skill is None:
                raise ValueError('Unknown project skill')
            if self.role not in skill.roles:
                raise PermissionError('Project skill is not authorized for this role')
            selected = {path: text for path, text in self.files.items() if not skill.paths or path in skill.paths}
            if skill.operation == 'search':
                return ranked_source(selected, args.query or skill.query, 16000)
            if skill.operation == 'index':
                return {path: index_file(path, value) for path, value in list(selected.items())[:100]}
            missing = sorted(set(skill.paths) - self.files.keys())
            return {'passed': not missing, 'missing': missing}
        raise ValueError('Unknown tool')
