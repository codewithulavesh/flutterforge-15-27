from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

import httpx
from pydantic import ValidationError

from flutterforge.agent_tools import AgentTools, ToolCall, project_skills
from flutterforge.config import Provider, Settings
from flutterforge.contracts import JobInput, Patch, Product, ProjectInput, ReleaseNotes
from flutterforge.local_skills import PACKS, UI
from flutterforge.models import ModelFailure, ModelGateway
from flutterforge.skills import execute_skill
from flutterforge.store import LeaseLost, Missing, Store


class AgentToolTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Store(Path(self.temp.name))
        self.files = {'lib/main.dart': "const title = 'Old';\n", 'flutterforge.skills.json': json.dumps([
            {'id': 'check-entry', 'description': 'Require entry point', 'operation': 'required_paths',
             'roles': ['flutter'], 'paths': ['lib/main.dart', 'pubspec.yaml']}
        ])}
        self.project = self.store.create('owner', ProjectInput(name='Test', files=self.files))
        self.store.enqueue('owner', self.project['id'], 'generate', JobInput(
            prompt='Build', expected_revision=self.project['revision'], require_approval=False))
        self.job = self.store.claim(1)
        self.runtime = AgentTools(self.store, self.job, 'flutter', self.files, 'flutter.1')

    @unittest.skipUnless(UI in PACKS, "Install the local design pack")
    async def test_default_design_skill_via_agent_tool(self):
        before = self.files.copy()
        result = await self.runtime.execute(ToolCall(name="run_skill", arguments={"id": UI, "query": "fitness gym"}), 0)
        self.assertIn("Fitness", result["suggestion"]["type"])
        self.assertEqual(before, self.files)

    async def test_tools_persist_memory_messages_and_replay_without_duplicate_delivery(self):
        call = ToolCall(name='send_message', arguments={'recipient': 'qa', 'content': 'Test the title'})
        await self.runtime.execute(call, 0)
        await self.runtime.execute(call, 0)
        restarted = Store(Path(self.temp.name))
        self.assertEqual(len(restarted.inbox(self.job, 'qa')), 1)
        await self.runtime.execute(ToolCall(name='remember', arguments={'key': 'theme', 'value': 'teal'}), 1)
        self.assertEqual(restarted.memories('owner', self.project['id'])[0]['value'], 'teal')
        with self.assertRaises(Missing):
            restarted.memories('other-account', self.project['id'])
        with self.assertRaises(ValueError):
            await self.runtime.execute(ToolCall(name='read_memory'), 0)
        self.store.action('owner', self.job['id'], 'cancel')
        with self.assertRaises(LeaseLost):
            await self.runtime.execute(ToolCall(name='read_memory'), 2)

    async def test_tool_permissions_source_boundaries_and_executable_recipe(self):
        result = await self.runtime.execute(ToolCall(name='run_skill', arguments={'id': 'check-entry'}), 0)
        self.assertEqual(result, {'passed': False, 'missing': ['pubspec.yaml']})
        with self.assertRaises(ValidationError):
            await self.runtime.execute(ToolCall(name='read_file', arguments={'path': '../secret'}), 1)
        assistant = AgentTools(self.store, self.job, 'assistant', self.files, 'chat')
        with self.assertRaises(PermissionError):
            await assistant.execute(ToolCall(name='remember', arguments={'key': 'x', 'value': 'x'}), 0)
        self.assertIn('Old', (await self.runtime.execute(ToolCall(name='read_file', arguments={'path': 'lib/main.dart'}), 2))['content'])
        with self.assertRaises(ValueError):
            project_skills({'flutterforge.skills.json': '{"execute": "rm"}'})

    async def test_real_gateway_tool_decisions_and_recovery(self):
        count = 0
        async def provider(request):
            nonlocal count
            count += 1
            body = json.loads(request.content)
            context = json.loads(body['messages'][1]['content'])
            if not context['tool_results']:
                value = {'calls': [{'name': 'read_file', 'arguments': {'path': 'lib/main.dart'}}]}
            else:
                self.assertIn('Old', context['tool_results'][0]['results'][0]['output']['content'])
                value = {'result': {'setup': ['Run Flutter'], 'limitations': []}}
            return httpx.Response(200, json={'choices': [{'message': {'content': json.dumps(value)}}],
                                            'usage': {'prompt_tokens': 10, 'completion_tokens': 10}})
        settings = Settings(providers={'default': Provider(base_url='https://model.test/v1', api_key='test', model='test')})
        async with httpx.AsyncClient(transport=httpx.MockTransport(provider)) as http:
            gateway = ModelGateway(settings, http, use_sdk=False)
            first = await gateway.run_agent('flutter', 'Inspect entry', {}, ReleaseNotes, self.runtime)
            recovered = await gateway.run_agent('flutter', 'Inspect entry', {}, ReleaseNotes, self.runtime)
        self.assertEqual(count, 2)
        self.assertEqual(first, recovered)
        self.assertEqual(first.usage['input_tokens'], 20)

    async def test_product_agent_is_not_offered_repository_tools(self):
        contexts = []

        async def provider(request):
            body = json.loads(request.content)
            contexts.append(json.loads(body['messages'][1]['content']))
            value = {"result": {"title": "Shop", "objective": "Browse", "screens": ["Home"], "features": ["Cart"],
                                "roles": ["Shopper"], "journeys": ["Browse"], "acceptance": ["Home renders"]}}
            return httpx.Response(200, json={'choices': [{'message': {'content': json.dumps(value)}}],
                                            'usage': {'prompt_tokens': 10, 'completion_tokens': 10}})

        runtime = AgentTools(self.store, self.job, 'product', self.files, 'product.1')
        settings = Settings(providers={'default': Provider(base_url='https://model.test/v1', api_key='test', model='test')})
        async with httpx.AsyncClient(transport=httpx.MockTransport(provider)) as http:
            output = await ModelGateway(settings, http, use_sdk=False).run_agent(
                'product', 'Write a spec', {}, Product, runtime)
        self.assertEqual(output.output.title, 'Shop')
        self.assertEqual(contexts[0]['available_tools'], [])
        self.assertEqual(len(contexts), 1)

    async def test_tool_budget_asks_once_for_a_final_result(self):
        count = 0

        async def provider(request):
            nonlocal count
            count += 1
            body = json.loads(request.content)
            context = json.loads(body['messages'][1]['content'])
            if count <= 6:
                value = {'calls': [{'name': 'read_file', 'arguments': {'path': 'lib/main.dart'}}]}
            else:
                self.assertEqual(context['available_tools'], [])
                self.assertIn('tool budget is exhausted', body['messages'][0]['content'])
                value = {'result': {'setup': ['Run Flutter'], 'limitations': []}}
            return httpx.Response(200, json={'choices': [{'message': {'content': json.dumps(value)}}],
                                            'usage': {'prompt_tokens': 10, 'completion_tokens': 10}})

        settings = Settings(providers={'default': Provider(base_url='https://model.test/v1', api_key='test', model='test')})
        async with httpx.AsyncClient(transport=httpx.MockTransport(provider)) as http:
            notes = await ModelGateway(settings, http, use_sdk=False).run_agent(
                'flutter', 'Inspect entry', {}, ReleaseNotes, self.runtime)
        self.assertEqual(count, 7)
        self.assertEqual(notes.output.setup, ['Run Flutter'])

    async def test_specification_accepts_valid_result_without_running_stray_calls(self):
        self.store.checkpoint(self.job, f"decision:{self.runtime.task}:0", {
            "value": {"result": {"setup": ["Run Flutter"], "limitations": []},
                      "calls": [{"name": "remember", "arguments": {"key": "unexpected", "value": "yes"}}]},
            "usage": {},
        })
        async with httpx.AsyncClient() as http:
            response = await ModelGateway(Settings(), http).run_agent(
                "product", "Plan", {}, ReleaseNotes, self.runtime)
        self.assertEqual(response.output.setup, ["Run Flutter"])
        self.assertEqual(self.store.memories("owner", self.project["id"]), [])

    async def test_empty_agent_decision_is_nudged_once(self):
        replies = [
            {'calls': []},
            {'result': {'setup': ['Run Flutter'], 'limitations': []}},
        ]

        async def provider(request):
            body = json.loads(request.content)
            context = json.loads(body['messages'][1]['content'])
            if len(replies) == 1:
                self.assertIn('previous reply was empty', context['tool_results'][0]['results'][0]['output']['error'])
            value = replies.pop(0)
            return httpx.Response(200, json={'choices': [{'message': {'content': json.dumps(value)}}],
                                            'usage': {'prompt_tokens': 10, 'completion_tokens': 10}})

        settings = Settings(providers={'default': Provider(base_url='https://model.test/v1', api_key='test', model='test')})
        async with httpx.AsyncClient(transport=httpx.MockTransport(provider)) as http:
            notes = await ModelGateway(settings, http, use_sdk=False).run_agent(
                'flutter', 'Inspect entry', {}, ReleaseNotes, self.runtime)
        self.assertEqual(notes.output.setup, ['Run Flutter'])
        self.assertEqual(replies, [])

    async def test_budget_survives_restart(self):
        self.store.reserve_model_call(self.job, 1)
        with self.assertRaises(ValueError):
            Store(Path(self.temp.name)).reserve_model_call(self.job, 1)

    def test_devops_can_apply_its_assigned_output(self):
        patch = Patch.model_validate({'summary': 'Setup', 'changes': [
            {'path': 'README.md', 'operation': 'create', 'after': 'Run Flutter'}]})
        self.assertEqual(execute_skill('devops', 'apply-patch', {}, patch, {'README.md'}), {'README.md': 'Run Flutter'})

    def test_provider_requires_https_for_this_migration_phase(self):
        with self.assertRaises(ValidationError):
            Provider(base_url='http://127.0.0.1:11434/v1', api_key='test', model='test')

    async def test_gateway_rejects_truncated_json_even_when_valid_and_done_is_sent(self):
        config = Settings(providers={'default': Provider(base_url='https://model.test/v1', api_key='test', model='test')})
        raw = json.dumps({'setup': ['run'], 'limitations': []})
        replies = [httpx.Response(200, json={'choices': [{'message': {'content': raw}, 'finish_reason': 'length'}]}),
                   httpx.Response(200, headers={'content-type': 'text/event-stream'}, text=(
                       'data: ' + json.dumps({'choices': [{'delta': {'content': raw}, 'finish_reason': 'length'}]})
                       + '\n\ndata: [DONE]\n\n'))]
        for reply in replies:
            async with httpx.AsyncClient(transport=httpx.MockTransport(lambda _, reply=reply: reply)) as http:
                with self.assertRaises(ModelFailure):
                    await ModelGateway(config, http, use_sdk=False).generate('devops', 'notes', {}, ReleaseNotes)

    def test_preview_logs_are_scoped_bounded_and_persistent(self):
        from flutterforge.contracts import RuntimeLog
        key = 'a' * 32
        self.store.settle(self.job, 'completed', preview={'key': key, 'revision': self.project['revision']})
        entries = [RuntimeLog(level='error', text='Widget failed')] * 20
        for _ in range(11):
            self.store.runtime_logs('owner', self.project['id'], key, entries)
        restarted = Store(Path(self.temp.name))
        self.assertEqual(len(restarted.runtime_logs('owner', self.project['id'], key)), 200)
        with self.assertRaises(Missing):
            restarted.runtime_logs('other', self.project['id'], key)
        with self.assertRaises(Missing):
            restarted.runtime_logs('owner', self.project['id'], 'b' * 32)

    def test_worker_heartbeat_expires(self):
        self.store.heartbeat('worker', {'langgraph': True})
        self.assertEqual(len(self.store.readiness()['workers']), 1)
        with self.store.connect(write=True) as db:
            db('UPDATE ff_workers SET updated=0')
        self.assertEqual(self.store.readiness()['workers'], [])

    async def test_all_implementation_roles_exchange_contracts_and_preserve_source(self):
        from flutterforge.contracts import Architecture, Design, Product, SourceReview, revision
        from flutterforge.models import ModelResponse
        from flutterforge.tools import ToolRegistry
        from flutterforge.workflow import execute_job
        assignments = [
            ('database', 'supabase/migrations/001_tasks.sql', 'create table tasks(id bigint primary key);'),
            ('backend', 'backend/main.py', 'from fastapi import FastAPI\napp = FastAPI()\n'),
            ('flutter', 'lib/main.dart', "const title = 'Tasks';\n"),
            ('integration', 'lib/services/tasks.dart', 'const apiPath = "/tasks";\n'),
            ('qa', 'test/tasks_test.dart', '// fixture test source\n'),
            ('devops', 'README.md', 'Run Flutter and the service.\n'),
        ]
        observed = {}
        class Model:
            def route(inner, role):
                return 'fixture', Provider(base_url='https://model.test/v1', api_key='fixture', model='fixture')
            async def generate(inner, role, instruction, context, schema, *, on_reasoning=None, effort="balanced"):
                observed.setdefault(role, []).append(context)
                if schema is Product:
                    output = dict(title='Tasks', objective='Track tasks', screens=['Tasks'], features=['Add tasks'],
                                  roles=['User'], journeys=['Add task'], acceptance=['Tasks persist'], services=['python','supabase'])
                elif schema is Architecture:
                    output = dict(pattern='Layered', decisions=['Separate service'], navigation=['Tasks'], models=['Task'],
                                  endpoints=['GET /tasks'], dependencies=[], files=[
                                      dict(role=r, path=p, purpose='Implement contract') for r,p,_ in assignments])
                elif schema is Design:
                    output = dict(direction='Simple', palette={'primary':'#00897B'}, typography='System', spacing=[8], radii=[4],
                                  breakpoints=[600], navigation=['Tasks'], components=['Task row'], states=['Empty'], accessibility=['Labels'])
                elif schema is SourceReview:
                    output = dict(summary="Fixture review", findings=[], limitations=["Static only"])
                elif schema is ReleaseNotes:
                    output = dict(setup=['Run the service and Flutter'], limitations=['Fixture validation'])
                else:
                    path = context['assigned_files'][0]['path']
                    text = next(text for _,p,text in assignments if p == path)
                    output = dict(summary='Implement assigned contract', changes=[dict(path=path,
                                  operation='replace' if path in self.files else 'create',
                                  **({'before': self.files[path]} if path in self.files else {}), after=text)])
                return ModelResponse(schema.model_validate(output), {'model':'fixture','cost':None})
        async def validator(files):
            self.assertTrue(all(path in files for _,path,_ in assignments))
            return dict(passed=True, steps=[{'name':'fixture','exit_code':0}], logs='Mock validation only',
                        duration_ms=1, preview={'key':'c'*32,'revision':revision(files)})
        await execute_job(self.store, Model(), ToolRegistry(validator), self.job, 'python')
        result = self.store.job('owner', self.job['id'])
        self.assertEqual(result['status'], 'completed', result['error'])
        for role in ['product','architecture','design','database','backend','flutter','integration','qa','devops','security','performance']:
            self.assertIn(role, observed)
        self.assertTrue(any(message['sender']=='database' for message in observed['backend'][0]['inbox']))
        self.assertEqual(self.store.project('owner', self.project['id'])['files']['flutterforge.skills.json'],
                         self.files['flutterforge.skills.json'])

    async def test_design_and_project_inventory_skills_report_real_source_evidence(self):
        files = self.files | {
            "lib/screens/home.dart": "class Home extends StatelessWidget {}\nconst ink = Color(0xFF123456);",
            "supabase/migrations/001.sql": "CREATE TABLE public.tasks (id bigint primary key);",
        }
        tools = AgentTools(self.store, self.job, "design", files, "design")
        call = ToolCall(name="run_skill", arguments={"id": "project-inventory"})
        inventory = await tools.execute(call, 0)
        self.assertEqual(inventory["lib/screens/home.dart"]["widgets"], ["Home"])
        self.assertEqual(inventory["lib/screens/home.dart"]["color_tokens"], {"ink": "FF123456"})
        self.assertEqual(inventory["supabase/migrations/001.sql"]["tables"], ["public.tasks"])
        contrast = ToolCall(name="run_skill", arguments={"id": "palette-contrast", "palette": {
            "text": "#ffffff", "background": "#000000", "on_primary": "#aaaaaa", "primary": "#bbbbbb",
        }})
        checks = await tools.execute(contrast, 1)
        self.assertEqual(checks[0]["ratio"], 21.0)
        self.assertTrue(checks[0]["passes_normal_text"])
        self.assertFalse(checks[1]["passes_normal_text"])

    async def test_assistant_lists_edits_and_deletes_workspace_files_with_events(self):
        assistant = AgentTools(self.store, self.job, 'assistant', self.files, 'chat')
        listed = await assistant.execute(ToolCall(name='list_files', arguments={'path': 'lib'}), 0)
        self.assertEqual([item['path'] for item in listed['files']], ['lib/main.dart'])
        self.assertFalse(listed['truncated'])

        created = await assistant.execute(ToolCall(name='write_file', arguments={
            'path': 'lib/theme.dart', 'content': "const ink = '#0f7f7a';\n"}), 1)
        self.assertEqual(created['operation'], 'create')
        self.assertEqual(self.files['lib/theme.dart'], "const ink = '#0f7f7a';\n")
        self.assertEqual(self.store.working_source('owner', self.job['id']), self.files)
        updated = await assistant.execute(ToolCall(name='write_file', arguments={
            'path': 'lib/theme.dart', 'content': "const ink = '#0b6b67';\n"}), 2)
        self.assertEqual(updated['operation'], 'update')
        deleted = await assistant.execute(ToolCall(name='delete_file', arguments={'path': 'lib/theme.dart'}), 3)
        self.assertEqual(deleted['operation'], 'delete')
        self.assertNotIn('lib/theme.dart', self.files)

        with self.assertRaises(ValidationError):
            await assistant.execute(ToolCall(name='write_file', arguments={'path': '../evil.dart', 'content': 'x'}), 4)
        with self.assertRaises(PermissionError):
            await self.runtime.execute(ToolCall(name='write_file', arguments={'path': 'lib/x.dart', 'content': 'x'}), 4)
        with self.assertRaises(PermissionError):
            await self.runtime.execute(ToolCall(name='run_command', arguments={'command': 'ls'}), 5)
        unconfigured = await assistant.execute(ToolCall(name='run_command', arguments={'command': 'ls'}), 5)
        self.assertIn('not configured', unconfigured['error'])

        _, events = self.store.events('owner', self.job['id'])
        started = [event for event in events if event['type'] == 'tool_started']
        self.assertEqual(started[1]['arguments'], {'path': 'lib/theme.dart', 'characters': 23})
        completed = [event for event in events if event['type'] == 'tool_completed']
        self.assertEqual(completed[1]['outcome'], 'done')
        self.assertIn('Created lib/theme.dart', completed[1]['output'])
        self.assertEqual(completed[-1]['outcome'], 'error')
        files = [event for event in events if event['type'] == 'candidate_file_updated']
        self.assertEqual([(event['path'], event['operation']) for event in files],
                         [('lib/theme.dart', 'create'), ('lib/theme.dart', 'update'), ('lib/theme.dart', 'delete')])


class AssistantToolLoopTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Store(Path(self.temp.name))
        self.files = {'lib/main.dart': "void main() {}\n"}
        self.project = self.store.create('owner', ProjectInput(name='Chat', files=self.files))
        self.store.enqueue('owner', self.project['id'], 'chat', JobInput(
            prompt='Read the entry point', expected_revision=self.project['revision']))
        self.job = self.store.claim(1)
        self.runtime = AgentTools(self.store, self.job, 'assistant', self.files, 'assistant')

    async def replies(self, values):
        seen = []

        async def provider(request):
            body = json.loads(request.content)
            context = json.loads(body['messages'][1]['content'])
            seen.append(context)
            value = values.pop(0)
            if value is None:
                return httpx.Response(200, json={'choices': [{'finish_reason': 'length',
                    'message': {'content': '{"calls": ['}}]})
            return httpx.Response(200, json={'choices': [{'message':  {'content': json.dumps(value) if isinstance(value, dict) else value}}],
                                            'usage': {'prompt_tokens': 10, 'completion_tokens': 10}})

        settings = Settings(providers={'default': Provider(base_url='https://model.test/v1', api_key='test', model='test')})
        deltas = []

        async def collect(text):
            deltas.append(text)

        async with httpx.AsyncClient(transport=httpx.MockTransport(provider)) as http:
            reply, usage = await ModelGateway(settings, http, use_sdk=False).respond_agent(
                {'request': 'Read the entry point'}, self.runtime, collect)
        return reply, usage, deltas, seen

    async def test_output_limit_after_tool_summarizes_without_repeating_calls(self):
        reply, usage, deltas, seen = await self.replies([
            {'calls': [{'name': 'list_files', 'arguments': {}}]}, None, 'Found lib/main.dart.',
        ])
        self.assertEqual(reply, 'Found lib/main.dart.')
        self.assertEqual(seen[-1]['available_tools'], [])
        self.assertEqual(seen[-1]['tool_results'][0]['results'][0]['output']['total'], 1)
        self.assertIsNone(usage['cost'])

    async def test_tool_budget_returns_gathered_evidence_instead_of_failing(self):
        reply, usage, deltas, seen = await self.replies(
            [{'calls': [{'name': 'read_file', 'arguments': {'path': 'lib/main.dart'}}]}] * 7
        )
        self.assertIn('lib/main.dart', reply)
        self.assertIn('void main', reply)
        self.assertEqual(deltas, [reply])
        self.assertEqual(seen[-1]['available_tools'], [])

    async def test_tool_calls_run_before_a_streamed_plain_text_reply(self):
        reply, usage, deltas, seen = await self.replies([
            {'calls': [{'name': 'read_file', 'arguments': {'path': 'lib/main.dart'}}]},
            'The entry point is **lib/main.dart**.',
        ])
        self.assertEqual(reply, 'The entry point is **lib/main.dart**.')
        self.assertEqual(deltas, [reply])
        self.assertEqual(seen[0]['available_tools'][0]['name'], 'read_file')
        self.assertIn('void main', seen[1]['tool_results'][0]['results'][0]['output']['content'])
        self.assertEqual(usage['input_tokens'], 20)
        _, events = self.store.events('owner', self.job['id'])
        self.assertTrue(any(event['type'] == 'tool_completed' for event in events))

    async def test_malformed_tool_json_never_becomes_a_chat_answer(self):
        reply, _, deltas, seen = await self.replies([
            '{"calls":[{"name":"search_source","arguments":{"query":"flutter"}]}]}',
            "Try the project manifest.",
        ])
        self.assertEqual(deltas, ["Try the project manifest."])
        self.assertIn("No calls ran", seen[1]["tool_results"][0]["results"][0]["output"]["error"])
        self.assertEqual(reply, deltas[0])

    async def test_json_lookalike_text_is_replayed_as_the_reply(self):
        reply, _, deltas, _ = await self.replies(['{"example": "not a tool decision"}'])
        self.assertEqual(reply, '{"example": "not a tool decision"}')
        self.assertEqual(deltas, [reply])

    async def test_chat_finish_applies_assistant_workspace_edits(self):
        from flutterforge.workflow import Workflow

        async def provider(request):
            body = json.loads(request.content)
            context = json.loads(body['messages'][1]['content'])
            value = ({'calls': [{'name': 'write_file', 'arguments': {
                'path': 'lib/added.dart', 'content': 'const added = true;\n'}}]}
                if not context['tool_results'] else 'Added lib/added.dart.')
            return httpx.Response(200, json={
                'choices': [{'message': {'content': json.dumps(value) if isinstance(value, dict) else value}}],
                'usage': {'prompt_tokens': 5, 'completion_tokens': 5}})

        settings = Settings(data_dir=Path(self.temp.name), providers={
            'default': Provider(base_url='https://model.test/v1', api_key='test', model='test')})
        async with httpx.AsyncClient(transport=httpx.MockTransport(provider)) as http:
            workflow = Workflow(self.store, ModelGateway(settings, http, use_sdk=False), None, self.job)
            await workflow.answer()
            await workflow.finish()

        result = self.store.job('owner', self.job['id'])
        self.assertEqual(result['status'], 'completed', result['error'])
        self.assertEqual(result['result']['reply'], 'Added lib/added.dart.')
        self.assertIn('lib/added.dart', self.store.project('owner', self.project['id'])['files'])
