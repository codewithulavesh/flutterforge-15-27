from __future__ import annotations

import asyncio
import json
import os
import socket
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi.testclient import TestClient

from flutterforge.agent_tools import AgentTools, ToolCall, tool_catalog
from flutterforge.api import create_app
from flutterforge.config import Provider, Settings
from flutterforge.contracts import JobInput, ProjectInput
from flutterforge.store import Store
from flutterforge.web import LocalCrawler, WebFailure
from flutterforge.workflow import Workflow

PROVIDER = Provider(base_url="https://model.example/v1", api_key="test-key", model="test-model")
TOKEN = "test-token-" + "a" * 32
LOCAL = "http://127.0.0.1:11235"


def crawl_response(*, extracted=None, markdown=None, success=True, error=None):
    result = {"success": success, "error_message": error}
    if extracted is not None:
        result["extracted_content"] = json.dumps(extracted)
    if markdown is not None:
        result["markdown"] = {"fit_markdown": markdown, "raw_markdown": markdown}
        result["metadata"] = {"title": "Page title"}
    return httpx.Response(200, json={"success": success, "results": [result]})


class CrawlerClientTests(unittest.IsolatedAsyncioTestCase):
    def crawler(self, handler, **kwargs):
        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        self.addAsyncCleanup(http.aclose)
        return LocalCrawler(LOCAL, TOKEN, http=http, timeout=30, **kwargs)

    async def test_search_crawls_the_local_service_and_sanitizes_results(self):
        def handler(request):
            self.assertEqual(request.url.path, "/crawl")
            self.assertEqual(request.headers["Authorization"], f"Bearer {TOKEN}")
            body = json.loads(request.content)
            params = body["crawler_config"]["params"]
            self.assertEqual(params["cache_mode"], "bypass")
            self.assertEqual(params["page_timeout"], 30_000)
            strategy = params["extraction_strategy"]
            self.assertEqual(strategy["type"], "JsonCssExtractionStrategy")
            self.assertEqual(strategy["params"]["schema"]["baseSelector"], "div.result, div.web-result")
            self.assertEqual(body["urls"], ["https://html.duckduckgo.com/html/?q=flutter+release"])
            return crawl_response(extracted=[
                {"title": "<b>Flutter</b> 3.47", "url": "//duckduckgo.com/l/?uddg=https%3A%2F%2Fflutter.dev%2Freleases",
                 "snippet": "Release notes &amp; migration guide."},
                {"title": "Duplicate", "url": "https://flutter.dev/releases", "snippet": "duplicate"},
                {"title": "Unsafe", "url": "javascript:alert(1)", "snippet": "ignore"},
                {"title": "Docs", "url": "https://docs.flutter.dev/", "snippet": "API " + "x" * 900},
                {"title": "Third", "url": "https://example.com/third", "snippet": "third"},
            ])

        payload = await self.crawler(handler, limit=2).search("flutter release")

        self.assertEqual(payload["provider"], "crawl4ai")
        self.assertEqual(payload["engine"], "duckduckgo")
        self.assertTrue(payload["untrusted"])
        self.assertEqual([item["url"] for item in payload["results"]],
                         ["https://flutter.dev/releases", "https://docs.flutter.dev/"])
        self.assertEqual(payload["results"][0]["title"], "Flutter 3.47")
        self.assertEqual(payload["results"][0]["snippet"], "Release notes & migration guide.")
        self.assertEqual(len(payload["results"][1]["snippet"]), 500)

    async def test_search_falls_back_to_bing(self):
        def handler(request):
            target = json.loads(request.content)["urls"][0]
            if "duckduckgo.com" in target:
                return crawl_response(extracted=[])
            self.assertIn("bing.com", target)
            return crawl_response(extracted=[
                {"title": "Bing result", "url": "https://example.com/bing", "snippet": "found"},
            ])

        payload = await self.crawler(handler).search("flutter")
        self.assertEqual(payload["engine"], "bing")
        self.assertEqual(payload["results"][0]["url"], "https://example.com/bing")

    async def test_search_caches_repeated_queries(self):
        calls = 0

        def handler(_request):
            nonlocal calls
            calls += 1
            return crawl_response(extracted=[
                {"title": "Flutter", "url": "https://flutter.dev/", "snippet": "Build apps"},
            ])

        crawler = self.crawler(handler)
        first = await crawler.search("Flutter")
        second = await crawler.search("  flutter  ")
        self.assertEqual(calls, 1)
        self.assertEqual(first["results"], second["results"])

    async def test_search_reports_provider_and_payload_failures(self):
        with self.assertRaises(WebFailure):
            await self.crawler(lambda _request: httpx.Response(500)).search("flutter")
        with self.assertRaises(WebFailure):
            await self.crawler(lambda _request: httpx.Response(200, text="not json")).search("flutter")
        with self.assertRaises(WebFailure):
            await self.crawler(lambda _request: httpx.Response(200, json={"results": "wrong"})).search("flutter")
        with self.assertRaises(WebFailure):
            await self.crawler(lambda _request: crawl_response(extracted=[])).search("flutter")
        with self.assertRaises(WebFailure):
            await self.crawler(lambda _request: crawl_response(success=False, error="Blocked")).search("flutter")
        with self.assertRaises(WebFailure):
            await self.crawler(lambda _request: httpx.Response(200, content=b"x" * 4_000_001)).search("flutter")
        with self.assertRaises(WebFailure):
            await LocalCrawler("", TOKEN).search("flutter")
        with self.assertRaises(WebFailure):
            await self.crawler(lambda _request: crawl_response(extracted=[])).search("   ")

    async def test_read_extracts_markdown_and_caches_pages(self):
        calls = 0

        def handler(request):
            nonlocal calls
            calls += 1
            self.assertEqual(request.url.path, "/crawl")
            return crawl_response(markdown="# Heading\n\nReadable body.")

        crawler = self.crawler(handler, max_chars=2_000)
        with mock.patch("flutterforge.web.socket.getaddrinfo",
                        return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))]):
            first = await crawler.read("https://example.com/docs")
            second = await crawler.read("https://example.com/docs")

        self.assertEqual(first["title"], "Page title")
        self.assertEqual(first["markdown"], "# Heading\n\nReadable body.")
        self.assertTrue(first["untrusted"])
        self.assertEqual(second, first)
        self.assertEqual(calls, 1)

    async def test_read_blocks_private_and_malformed_addresses(self):
        calls = 0

        def handler(_request):
            nonlocal calls
            calls += 1
            return crawl_response(markdown="body")

        crawler = self.crawler(handler)
        for url in ("http://localhost:8080/", "http://127.0.0.1/", "http://[::1]/",
                    "http://169.254.169.254/latest/meta-data/", "file:///etc/passwd",
                    "https://user:pass@example.com/", "https://example.com:99999/"):
            with self.subTest(url=url), self.assertRaises(WebFailure):
                await crawler.read(url)

        with (mock.patch("flutterforge.web.socket.getaddrinfo",
                         return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 443))]),
              self.assertRaises(WebFailure)):
            await crawler.read("https://private.example/")
        self.assertEqual(calls, 0)

    async def test_read_rejects_unreadable_pages(self):
        with mock.patch("flutterforge.web.socket.getaddrinfo",
                        return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))]):
            for handler in (lambda _request: crawl_response(markdown="   "),
                            lambda _request: crawl_response(success=False, error="No page"),
                            lambda _request: httpx.Response(200, json={"results": []})):
                with self.subTest(), self.assertRaises(WebFailure):
                    await self.crawler(handler).read("https://example.com/")

    def test_tool_catalog_hides_web_tools_unless_enabled(self):
        names = {tool["name"] for tool in tool_catalog("flutter")}
        self.assertNotIn("web_search", names)
        self.assertNotIn("web_read", names)
        web = {tool["name"] for tool in tool_catalog("flutter", web=True)}
        self.assertIn("web_search", web)
        self.assertIn("web_read", web)
        self.assertEqual(tool_catalog("unknown", web=True), [])


class CrawlerSettingsTests(unittest.TestCase):
    def settings(self, **values):
        with mock.patch.dict(os.environ, values, clear=True):
            return Settings.from_env()

    def test_defaults_to_disabled(self):
        settings = self.settings()
        self.assertEqual(settings.crawler_url, "")
        self.assertEqual(settings.crawler_token, "")
        self.assertEqual(settings.crawler_max_results, 5)
        self.assertEqual(settings.crawler_timeout, 45)

    def test_accepts_local_and_private_endpoints(self):
        for url in (LOCAL, "http://localhost:11235", "http://crawler:11235",
                    "http://192.168.1.5:11235", "https://crawler.local:11235", "http://host.docker.internal:11235"):
            with self.subTest(url=url):
                settings = self.settings(FF_CRAWL4AI_URL=url + "/", FF_CRAWL4AI_TOKEN=TOKEN)
                self.assertEqual(settings.crawler_url, url)

    def test_rejects_public_or_incomplete_configuration(self):
        cases = (
            {"FF_CRAWL4AI_URL": "https://crawl.example.com", "FF_CRAWL4AI_TOKEN": TOKEN},
            {"FF_CRAWL4AI_URL": "http://8.8.8.8:11235", "FF_CRAWL4AI_TOKEN": TOKEN},
            {"FF_CRAWL4AI_URL": "http://user:pass@localhost:11235", "FF_CRAWL4AI_TOKEN": TOKEN},
            {"FF_CRAWL4AI_URL": "http://localhost:11235/path", "FF_CRAWL4AI_TOKEN": TOKEN},
            {"FF_CRAWL4AI_URL": "http://localhost:11235?x=1", "FF_CRAWL4AI_TOKEN": TOKEN},
            {"FF_CRAWL4AI_URL": LOCAL},
            {"FF_CRAWL4AI_URL": LOCAL, "FF_CRAWL4AI_TOKEN": "short"},
            {"FF_CRAWL4AI_URL": LOCAL, "FF_CRAWL4AI_TOKEN": "has space in the token"},
            {"FF_CRAWL4AI_TOKEN": TOKEN},
            {"FF_CRAWL4AI_MAX_RESULTS": "0", "FF_CRAWL4AI_URL": LOCAL, "FF_CRAWL4AI_TOKEN": TOKEN},
            {"FF_CRAWL4AI_MAX_RESULTS": "9", "FF_CRAWL4AI_URL": LOCAL, "FF_CRAWL4AI_TOKEN": TOKEN},
            {"FF_CRAWL4AI_TIMEOUT": "4", "FF_CRAWL4AI_URL": LOCAL, "FF_CRAWL4AI_TOKEN": TOKEN},
            {"FF_CRAWL4AI_TIMEOUT": "121", "FF_CRAWL4AI_URL": LOCAL, "FF_CRAWL4AI_TOKEN": TOKEN},
        )
        for values in cases:
            with self.subTest(values=values), self.assertRaises(ValueError):
                self.settings(**values)


class ApiWebSettingsTests(unittest.TestCase):
    def test_health_and_tools_advertise_only_configured_web_access(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            headers = {"Authorization": f"Bearer {'local-' + 'a' * 32}"}
            enabled = Settings(data_dir=root, local_token=headers["Authorization"][7:],
                               providers={"default": PROVIDER}, crawler_url=LOCAL, crawler_token=TOKEN)
            with TestClient(create_app(enabled, store=Store(root))) as api:
                self.assertEqual(api.get("/api/health").json()["web_search"], "crawl4ai")
                tools = api.get("/api/tools", headers=headers).json()
                self.assertIn("web_search", {tool["name"] for tool in tools["flutter"]})
                self.assertIn("web_read", {tool["name"] for tool in tools["assistant"]})
            disabled = Settings(data_dir=root, local_token=headers["Authorization"][7:],
                                providers={"default": PROVIDER})
            with TestClient(create_app(disabled, store=Store(root))) as api:
                self.assertEqual(api.get("/api/health").json()["web_search"], "none")
                tools = api.get("/api/tools", headers=headers).json()
                self.assertNotIn("web_search", {tool["name"] for tool in tools["flutter"]})


class FakeCrawler:
    def __init__(self, error=None, delay=0.0):
        self.queries = []
        self.reads = []
        self.error = error
        self.delay = delay
        self.timeout = 30

    async def search(self, query):
        self.queries.append(query)
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.error:
            raise WebFailure(self.error)
        return {"provider": "crawl4ai", "engine": "duckduckgo", "query": query, "untrusted": True, "results": [
            {"title": "Flutter release notes", "url": "https://flutter.dev/releases", "snippet": "Stable channel."},
        ]}

    async def read(self, url):
        self.reads.append(url)
        return {"provider": "crawl4ai", "url": url, "title": "Flutter release notes",
                "markdown": "# Flutter\n\nLatest stable release.", "untrusted": True}


class WebToolTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Store(Path(self.temp.name))
        self.files = {"lib/main.dart": "void main() {}\n"}
        project = self.store.create("owner", ProjectInput(name="Shop", files=self.files))
        self.store.enqueue("owner", project["id"], "generate", JobInput(
            prompt="Build", expected_revision=project["revision"], require_approval=False))
        self.job = self.store.claim(1)

    async def test_agent_tools_require_a_crawler_and_record_search_and_read(self):
        disabled = AgentTools(self.store, self.job, "flutter", self.files, "disabled")
        with self.assertRaises(PermissionError):
            await disabled.execute(ToolCall(name="web_search", arguments={"query": "flutter"}), 0)

        crawler = FakeCrawler()
        runtime = AgentTools(self.store, self.job, "flutter", self.files, "enabled", crawler=crawler)
        with self.assertRaises(ValueError):
            await runtime.execute(ToolCall(name="web_read", arguments={"url": "https://evil.example"}), 0)
        result = await runtime.execute(ToolCall(name="web_search", arguments={"query": "flutter releases"}), 0)
        self.assertEqual(result["results"][0]["url"], "https://flutter.dev/releases")
        self.assertEqual(crawler.queries, ["flutter releases"])
        page = await runtime.execute(ToolCall(name="web_read", arguments={"url": "https://flutter.dev/releases"}), 1)
        self.assertIn("Latest stable release", page["markdown"])
        self.assertEqual(crawler.reads, ["https://flutter.dev/releases"])
        hits = await runtime.execute(ToolCall(name="search_source", arguments={"query": "main"}), 2)
        self.assertIn("lib/main.dart", hits)
        _, events = self.store.events("owner", self.job["id"])
        self.assertTrue(any(event["type"] == "web_search" for event in events))
        self.assertTrue(any(event["type"] == "web_read" for event in events))
        local = next(event for event in events
                     if event["type"] == "tool_completed" and event.get("tool") == "search_source")
        self.assertEqual(local["paths"], ["lib/main.dart"])

    async def test_replayed_search_restores_the_readable_url_set(self):
        crawler = FakeCrawler()
        first = AgentTools(self.store, self.job, "flutter", self.files, "replay", crawler=crawler)
        call = ToolCall(name="web_search", arguments={"query": "flutter"})
        await first.execute(call, 0)

        second = AgentTools(self.store, self.job, "flutter", self.files, "replay", crawler=crawler)
        await second.execute(call, 0)
        page = await second.execute(ToolCall(name="web_read", arguments={"url": "https://flutter.dev/releases"}), 1)
        self.assertEqual(page["title"], "Flutter release notes")

    async def test_search_failure_is_reported_without_raising(self):
        runtime = AgentTools(self.store, self.job, "flutter", self.files, "failed",
                             crawler=FakeCrawler("The local crawler is unavailable."))
        result = await runtime.execute(ToolCall(name="web_search", arguments={"query": "flutter"}), 0)
        self.assertEqual(result["results"], [])
        self.assertIn("unavailable", result["error"])
        _, events = self.store.events("owner", self.job["id"])
        failure = next(event for event in events if event["type"] == "web_search")
        self.assertIn("unavailable", failure["error"])


class FakeGateway:
    def __init__(self):
        self.context = None

    def route(self, _role):
        return "test", PROVIDER

    async def respond(self, context, publish, on_reasoning=None, effort="balanced"):
        self.context = context
        await publish("Flutter 3.50.3 is the latest stable release [1].")
        return "Flutter 3.50.3 is the latest stable release [1].", {
            "input_tokens": 7, "output_tokens": 5, "cost": None}


class ChatSearchTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Store(Path(self.temp.name))
        self.project = self.store.create("owner", ProjectInput(name="Shop", files={"README.md": "Shop\n"}))

    async def answer(self, crawler, *, search=True):
        job = self.store.enqueue("owner", self.project["id"], "chat", JobInput(
            prompt="What is the latest Flutter release?", expected_revision=self.project["revision"],
            search=search))
        claimed = self.store.claim(1)
        gateway = FakeGateway()
        workflow = Workflow(self.store, gateway, None, claimed, crawler=crawler)
        await workflow.answer()
        return job, gateway, workflow

    async def test_chat_injects_web_results_and_appends_sources(self):
        crawler = FakeCrawler()
        job, gateway, workflow = await self.answer(crawler)

        self.assertEqual(crawler.queries, ["What is the latest Flutter release?"])
        self.assertEqual(gateway.context["web_results"][0]["url"], "https://flutter.dev/releases")
        self.assertTrue(workflow.reply.endswith(
            "Sources:\n1. Flutter release notes — https://flutter.dev/releases"))
        _, events = self.store.events("owner", job["id"])
        self.assertTrue(any(event["type"] == "web_search" for event in events))

    async def test_chat_does_not_search_without_the_request_flag(self):
        crawler = FakeCrawler()
        job, gateway, workflow = await self.answer(crawler, search=False)

        self.assertEqual(crawler.queries, [])
        self.assertNotIn("web_results", gateway.context)
        self.assertEqual(workflow.reply, "Flutter 3.50.3 is the latest stable release [1].")
        _, events = self.store.events("owner", job["id"])
        self.assertFalse(any(event["type"] == "web_search" for event in events))

    async def test_chat_records_search_failures_and_still_answers(self):
        job, gateway, workflow = await self.answer(FakeCrawler("Crawl4AI is offline"))

        self.assertNotIn("web_results", gateway.context)
        self.assertEqual(workflow.reply, "Flutter 3.50.3 is the latest stable release [1].")
        _, events = self.store.events("owner", job["id"])
        failure = next(event for event in events if event["type"] == "web_search")
        self.assertEqual(failure["error"], "Crawl4AI is offline")

    async def test_chat_reports_an_unconfigured_crawler(self):
        job, gateway, workflow = await self.answer(None)

        self.assertNotIn("web_results", gateway.context)
        _, events = self.store.events("owner", job["id"])
        failure = next(event for event in events if event["type"] == "web_search")
        self.assertEqual(failure["error"], "Web search is not configured.")
        self.assertEqual(workflow.reply, "Flutter 3.50.3 is the latest stable release [1].")

    async def test_chat_bounds_a_slow_search(self):
        crawler = FakeCrawler(delay=0.2)
        crawler.timeout = 0.05
        job, gateway, _ = await self.answer(crawler)

        self.assertNotIn("web_results", gateway.context)
        _, events = self.store.events("owner", job["id"])
        failure = next(event for event in events if event["type"] == "web_search")
        self.assertEqual(failure["error"], "Web search timed out.")


class BuildSearchTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Store(Path(self.temp.name))
        self.project = self.store.create("owner", ProjectInput(name="Shop", files={"README.md": "Shop\n"}))

    def build(self, crawler, *, kind="plan", search=True, prompt="Build a shop"):
        self.store.enqueue("owner", self.project["id"], kind, JobInput(
            prompt=prompt, expected_revision=self.project["revision"], search=search))
        return Workflow(self.store, FakeGateway(), None, self.store.claim(1), crawler=crawler)

    async def test_plan_searches_before_the_product_agent(self):
        crawler = FakeCrawler()
        workflow = self.build(crawler)
        workflow.model = mock.AsyncMock(side_effect=RuntimeError("stop after search"))

        with self.assertRaises(RuntimeError):
            await workflow.plan()

        self.assertEqual(crawler.queries, ["Build a shop"])
        _, events = self.store.events("owner", workflow.job["id"])
        self.assertTrue(any(event["type"] == "web_search" for event in events))

    async def test_plan_without_the_request_flag_never_searches(self):
        crawler = FakeCrawler()
        workflow = self.build(crawler, search=False)
        workflow.model = mock.AsyncMock(side_effect=RuntimeError("stop after search"))

        with self.assertRaises(RuntimeError):
            await workflow.plan()

        self.assertEqual(crawler.queries, [])
        _, events = self.store.events("owner", workflow.job["id"])
        self.assertFalse(any(event["type"] == "web_search" for event in events))

    async def test_research_results_reach_every_agent_context(self):
        workflow = self.build(FakeCrawler())
        await workflow.research()

        context = workflow.context("design")
        self.assertEqual(context["web_results"][0]["url"], "https://flutter.dev/releases")
        self.assertEqual(context["web_results"][0]["title"], "Flutter release notes")
