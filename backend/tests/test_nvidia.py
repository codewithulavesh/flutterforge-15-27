import asyncio
import json
import unittest
from unittest.mock import patch

import httpx

from flutterforge.config import Settings
from flutterforge.contracts import Design, Patch
from flutterforge.models import ModelGateway


class NvidiaTests(unittest.IsolatedAsyncioTestCase):
    async def test_fast_stream_heartbeats_do_not_extend_generation_deadline(self):
        from flutterforge.models import ModelFailure

        class Idle(httpx.AsyncByteStream):
            async def __aiter__(self):
                while True:
                    yield b": heartbeat\n\n"
                    await asyncio.sleep(.005)

        with patch.dict("os.environ", {"NVIDIA_API_KEY": "test"}, clear=True):
            settings = Settings.from_env()
        attempts = []
        def send(request):
            attempts.append(request)
            return httpx.Response(200, headers={"Content-Type": "text/event-stream"}, stream=Idle())
        async with httpx.AsyncClient(transport=httpx.MockTransport(send)) as client:
            gateway = ModelGateway(settings, client, use_sdk=False)
            with patch("flutterforge.models.FAST_IDLE_SECONDS", .04), self.assertRaisesRegex(ModelFailure, "timed out"):
                await asyncio.wait_for(gateway.generate("flutter", "Create", {}, Patch, effort="fast"), 4)
        self.assertEqual(len(attempts), 2)

    def test_model_override_keeps_provider_origin_and_reports_usage(self):
        with patch.dict("os.environ", {"NVIDIA_API_KEY": "test", "FF_NVIDIA_MODEL": "qwen/example",
                                       "FF_NVIDIA_STREAM_USAGE": "true"}, clear=True):
            provider = Settings.from_env().providers["nvidia"]
            self.assertEqual(provider.base_url, "https://integrate.api.nvidia.com/v1")
            self.assertEqual(provider.model, "qwen/example")
            self.assertFalse(provider.nemotron_thinking)
            self.assertTrue(provider.stream_usage)

    def test_default_nemotron_model_enables_nemotron_thinking(self):
        with patch.dict("os.environ", {"NVIDIA_API_KEY": "test"}, clear=True):
            provider = Settings.from_env().providers["nvidia"]
            self.assertEqual(provider.model, "nvidia/nemotron-3-ultra-550b-a55b")
            self.assertTrue(provider.nemotron_thinking)

    async def test_non_nemotron_model_omits_nemotron_template_options(self):
        with patch.dict("os.environ", {"NVIDIA_API_KEY": "test", "FF_NVIDIA_MODEL": "qwen/example"}, clear=True):
            settings = Settings.from_env()
        seen = []

        def completion(request):
            seen.append(json.loads(request.content))
            frames = [{"choices": [{"delta": {"content": '{"summary":"Ready","changes":[]}'},
                                    "finish_reason": "stop"}]}]
            return httpx.Response(200, headers={"content-type": "text/event-stream"},
                                  text="".join(f"data: {json.dumps(frame)}\n\n" for frame in frames) + "data: [DONE]\n\n")

        async with httpx.AsyncClient(transport=httpx.MockTransport(completion)) as client:
            gateway = ModelGateway(settings, client, use_sdk=False)
            result = await gateway.generate("flutter", "Edit", {}, Patch)
        self.assertEqual(result.output.summary, "Ready")
        self.assertEqual(seen[0]["model"], "qwen/example")
        self.assertNotIn("chat_template_kwargs", seen[0])
        self.assertNotIn("temperature", seen[0])
        self.assertNotIn("top_p", seen[0])

    async def test_httpx(self):
        await self.check_streams(False)

    async def test_sdk(self):
        await self.check_streams(True)

    def test_trailing_prose_after_json_is_tolerated_but_truncation_is_not(self):
        from pydantic import ValidationError

        from flutterforge.contracts import Patch
        from flutterforge.models import parse_structured
        payload = '{"summary":"Ready","changes":[]}'
        self.assertEqual(parse_structured(Patch, payload + '\n\nDone!').summary, 'Ready')
        with self.assertRaises(ValidationError):
            parse_structured(Patch, '{"summary":"Ready","changes":')

    async def test_design_preserves_25_tokens_and_long_direction_in_one_fast_call(self):
        with patch.dict("os.environ", {"NVIDIA_API_KEY": "test"}, clear=True):
            settings = Settings.from_env()
        requests = []
        colors = {f"color{i}": "#123456" for i in range(25)}
        spec = {"direction": "Festival style " * 50, "palette": colors, "dark_palette": colors,
                "typography": "System", "spacing": [8], "radii": [8], "breakpoints": [600],
                "navigation": ["Login"], "components": ["Form"], "states": ["Error"],
                "accessibility": ["Keyboard"]}

        def completion(request):
            requests.append(json.loads(request.content))
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(spec)}}]})

        async with httpx.AsyncClient(transport=httpx.MockTransport(completion)) as client:
            gateway = ModelGateway(settings, client, use_sdk=False)
            result = await gateway.generate("design", "Design", {}, Design, effort="fast")
        self.assertEqual(len(requests), 1)
        self.assertFalse(requests[0]["chat_template_kwargs"]["enable_thinking"])
        self.assertEqual(requests[0]["max_tokens"], 8000)
        self.assertEqual(result.output.direction, spec["direction"].strip())
        self.assertEqual(result.output.palette, colors)
        self.assertEqual(result.output.dark_palette, colors)

    async def test_fast_effort_disables_thinking_and_caps_reply(self):
        with patch.dict("os.environ", {"NVIDIA_API_KEY": "test", "FF_OPENAI_MODEL": "other",
                                       "FF_OPENAI_API_KEY": "other-key"}, clear=True):
            settings = Settings.from_env()
        seen = {}

        def completion(request):
            seen.update(json.loads(request.content))
            frames = [{"choices": [{"delta": {"content": "Hi"}, "finish_reason": "stop"}]}]
            return httpx.Response(200, headers={"content-type": "text/event-stream"},
                                  text="".join(f"data: {json.dumps(event)}\n\n" for event in frames) + "data: [DONE]\n\n")

        async def emit(text):
            pass

        async with httpx.AsyncClient(transport=httpx.MockTransport(completion)) as client:
            gateway = ModelGateway(settings, client, use_sdk=False)
            await gateway.respond({"prompt": "hi"}, emit, effort="fast")
        self.assertFalse(seen["chat_template_kwargs"]["enable_thinking"])
        self.assertEqual(seen["max_tokens"], 4_096)

    async def check_streams(self, use_sdk):
        with patch.dict("os.environ", {"NVIDIA_API_KEY": "test", "FF_OPENAI_MODEL": "other",
                                       "FF_OPENAI_API_KEY": "other-key"}, clear=True):
            settings = Settings.from_env()
        replies = iter(["Hello", '{"summary":"Ready","changes":[]}'])
        requests = []

        def completion(request):
            body = json.loads(request.content)
            requests.append(body)
            self.assertEqual(str(request.url), "https://integrate.api.nvidia.com/v1/chat/completions")
            self.assertEqual(request.headers["Authorization"], "Bearer test")
            self.assertEqual(body["model"], "nvidia/nemotron-3-ultra-550b-a55b")
            # The assistant reply uses the balanced budget; structured generation uses the full one.
            self.assertEqual(body["max_tokens"], 16_384 if len(requests) == 1 else 32_768)
            self.assertEqual(body["temperature"], 1)
            self.assertEqual(body["top_p"], .95)
            self.assertTrue(body["stream"])
            self.assertTrue(body["chat_template_kwargs"]["enable_thinking"])
            self.assertNotIn("extra_body", body)
            frames = [{"choices": []}, {"choices": [{"delta": {"reasoning_content": "private"}}]},
                      {"choices": [{"delta": {"content": next(replies)}, "finish_reason": "stop"}]}]
            return httpx.Response(200, headers={"content-type": "text/event-stream"},
                                  text="".join(f"data: {json.dumps(event)}\n\n" for event in frames) + "data: [DONE]\n\n")

        chunks = []
        thoughts = []

        async def emit(text):
            chunks.append(text)

        async def think(text):
            thoughts.append(text)

        async with httpx.AsyncClient(transport=httpx.MockTransport(completion)) as client:
            gateway = ModelGateway(settings, client, use_sdk=use_sdk)
            output, usage = await gateway.respond({"prompt": "hi"}, emit, think)
            self.assertEqual(usage["provider"], "nvidia")
            self.assertEqual(output, "Hello")
            self.assertEqual(chunks, ["Hello"])
            self.assertEqual(thoughts, ["private"])
            result = await gateway.generate("flutter", "Edit", {}, Patch)
            self.assertEqual(result.output.summary, "Ready")
