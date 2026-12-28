"""Local web access through a self-hosted Crawl4AI service.

The engine never calls a hosted search or scraping API. A local Crawl4AI Docker container
(Playwright) performs the crawl; pages and search-result snippets are treated as untrusted data.
"""
from __future__ import annotations

import asyncio
import html
import ipaddress
import json
import re
import socket
import time
from urllib.parse import parse_qs, quote_plus, urlsplit, urlunsplit

import httpx

MAX_QUERY = 300
MAX_TITLE = 200
MAX_SNIPPET = 500
MAX_MARKDOWN = 10_000
MAX_RESPONSE_BYTES = 4_000_000
SEARCH_TTL = 300
PAGE_TTL = 900
CACHE_ENTRIES = 64
USER_AGENT = "FlutterForge/1.0"

# The local Crawl4AI service has no search endpoint (that is a cloud feature),
# so search crawls a public results page and extracts it with a local CSS schema.
SEARCH_SCHEMAS = {
    "duckduckgo": {
        "name": "duckduckgo_results",
        "baseSelector": "div.result, div.web-result",
        "fields": [
            {"name": "title", "selector": "a.result__a", "type": "html"},
            {"name": "url", "selector": "a.result__a", "type": "attribute", "attribute": "href"},
            {"name": "snippet", "selector": ".result__snippet", "type": "html"},
        ],
    },
    "bing": {
        "name": "bing_results",
        "baseSelector": "li.b_algo",
        "fields": [
            {"name": "title", "selector": "h2 a", "type": "html"},
            {"name": "url", "selector": "h2 a", "type": "attribute", "attribute": "href"},
            {"name": "snippet", "selector": ".b_caption p", "type": "html"},
        ],
    },
}
SEARCH_URLS = {
    "duckduckgo": "https://html.duckduckgo.com/html/?q={query}",
    "bing": "https://www.bing.com/search?q={query}",
}


class WebFailure(RuntimeError):
    """The local crawler could not answer; callers continue without web data."""


def _clean(text: object, limit: int) -> str:
    value = html.unescape(re.sub(r"<[^>]*>", " ", str(text or "")))
    value = "".join(char if char.isprintable() else " " for char in value)
    return re.sub(r"\s+", " ", value).strip()[:limit]


def _safe_url(value: object) -> str:
    url = str(value or "").strip()
    if not url or len(url) > 2_048:
        return ""
    try:
        parsed = urlsplit(url)
    except ValueError:
        return ""
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
        return ""
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, parsed.query, ""))


def _result_url(value: object) -> str:
    url = str(value or "").strip()
    if url.startswith("//"):
        url = "https:" + url
    try:
        parsed = urlsplit(url)
    except ValueError:
        return ""
    if parsed.hostname and parsed.hostname.lower().endswith("duckduckgo.com") and parsed.path.startswith("/l/"):
        target = parse_qs(parsed.query).get("uddg")
        if target:
            return _safe_url(target[0])
    return _safe_url(url)


def _markdown(value: object, limit: int) -> str:
    if isinstance(value, dict):
        value = (value.get("fit_markdown") or value.get("raw_markdown")
                 or value.get("markdown") or "")
    text = str(value or "")
    text = "".join(char if char in "\n\t" or char.isprintable() else " " for char in text)
    text = re.sub(r"\n{4,}", "\n\n\n", text)
    return text.strip()[:limit]


def _extracted(value: object) -> list:
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return []
    if isinstance(value, dict):
        value = value.get("results") or value.get("items") or []
    return value if isinstance(value, list) else []


def _public_host(url: str) -> None:
    parsed = urlsplit(url)
    host = (parsed.hostname or "").lower()
    if (not host or host in {"localhost", "host.docker.internal", "gateway.docker.internal"}
            or host.endswith((".local", ".internal", ".localhost"))):
        raise WebFailure("Only public web addresses can be crawled.")
    try:
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
    except ValueError:
        raise WebFailure("The web address is invalid.") from None
    try:
        addresses = {entry[4][0] for entry in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)}
    except OSError:
        raise WebFailure("The web address could not be resolved.") from None
    if not addresses:
        raise WebFailure("The web address could not be resolved.")
    for address in addresses:
        try:
            ip = ipaddress.ip_address(address.split("%")[0])
        except ValueError:
            raise WebFailure("The web address could not be resolved.") from None
        if (ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved
                or ip.is_multicast or ip.is_unspecified):
            raise WebFailure("Only public web addresses can be crawled.")


class LocalCrawler:
    """Search and read the public web using a local Crawl4AI Docker service."""

    def __init__(self, base_url: str, token: str, limit: int = 5, timeout: float = 60.0,
                 max_chars: int = MAX_MARKDOWN, http: httpx.AsyncClient | None = None):
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.limit = min(8, max(1, limit))
        self.timeout = timeout
        self.max_chars = min(100_000, max(2_000, max_chars))
        self.http = http
        self._search_cache: dict[str, tuple[float, dict]] = {}
        self._page_cache: dict[str, tuple[float, dict]] = {}

    @property
    def enabled(self) -> bool:
        return bool(self.base_url and self.token)

    async def search(self, query: str) -> dict:
        query = _clean(query, MAX_QUERY)
        if not query:
            raise WebFailure("The search query is empty.")
        if not self.enabled:
            raise WebFailure("Local web search is not configured.")
        cached = self._search_cache.get(query.casefold())
        if cached and time.monotonic() - cached[0] < SEARCH_TTL:
            return {"provider": "crawl4ai", "query": query, "untrusted": True,
                    "results": [dict(item) for item in cached[1]["results"]]}
        errors = []
        for engine in ("duckduckgo", "bing"):
            try:
                result = await self._crawl(
                    SEARCH_URLS[engine].format(query=quote_plus(query)), SEARCH_SCHEMAS[engine])
            except WebFailure as error:
                errors.append(str(error))
                continue
            results = self._results(_extracted(result.get("extracted_content")))
            if results:
                payload = {"provider": "crawl4ai", "engine": engine, "query": query,
                           "untrusted": True, "results": results}
                self._remember(self._search_cache, query.casefold(), payload)
                return payload
        raise WebFailure("Local web search returned no results"
                         + (f" ({errors[-1]})" if errors else "."))

    async def read(self, url: str) -> dict:
        url = _safe_url(html.unescape(url))
        if not url:
            raise WebFailure("A public HTTP(S) URL is required.")
        if not self.enabled:
            raise WebFailure("Local web access is not configured.")
        cached = self._page_cache.get(url)
        if cached and time.monotonic() - cached[0] < PAGE_TTL:
            return dict(cached[1])
        await asyncio.to_thread(_public_host, url)
        result = await self._crawl(url, None)
        markdown = _markdown(result.get("markdown"), self.max_chars)
        if not markdown:
            raise WebFailure("The page did not contain readable content.")
        metadata = result.get("metadata") if isinstance(result.get("metadata"), dict) else {}
        title = _clean(metadata.get("title"), MAX_TITLE) or _clean(markdown.splitlines()[0].lstrip("# "), MAX_TITLE)
        payload = {"provider": "crawl4ai", "url": url, "title": title, "markdown": markdown,
                   "untrusted": True}
        self._remember(self._page_cache, url, payload)
        return payload

    def _remember(self, cache: dict, key: str, payload: dict) -> None:
        if len(cache) >= CACHE_ENTRIES:
            cache.pop(next(iter(cache)))
        cache[key] = (time.monotonic(), payload)

    def _results(self, items: list) -> list[dict]:
        results, seen = [], set()
        for item in items:
            if not isinstance(item, dict):
                continue
            title = _clean(item.get("title"), MAX_TITLE)
            url = _result_url(item.get("url"))
            if not title or not url or url in seen:
                continue
            seen.add(url)
            results.append({"title": title, "url": url, "snippet": _clean(item.get("snippet"), MAX_SNIPPET)})
            if len(results) >= self.limit:
                break
        return results

    async def _crawl(self, url: str, schema: dict | None) -> dict:
        params: dict = {"cache_mode": "bypass", "page_timeout": int(min(self.timeout, 60) * 1000)}
        if schema is not None:
            params["extraction_strategy"] = {
                "type": "JsonCssExtractionStrategy",
                "params": {"schema": schema},
            }
        payload = {
            "urls": [url],
            "browser_config": {"type": "BrowserConfig", "params": {"headless": True}},
            "crawler_config": {"type": "CrawlerRunConfig", "params": params},
        }
        try:
            if self.http is not None:
                response = await self.http.post(f"{self.base_url}/crawl", json=payload,
                                                headers=self._headers(), timeout=self.timeout)
            else:
                async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=False,
                                             headers={"User-Agent": USER_AGENT}) as client:
                    response = await client.post(f"{self.base_url}/crawl", json=payload,
                                                 headers=self._headers(), timeout=self.timeout)
            response.raise_for_status()
        except httpx.HTTPError as error:
            raise WebFailure("The local crawler is unavailable.") from error
        if len(response.content) > MAX_RESPONSE_BYTES:
            raise WebFailure("The local crawler returned too much data.")
        try:
            data = response.json()
        except ValueError:
            raise WebFailure("The local crawler returned an invalid response.") from None
        if not isinstance(data, dict):
            raise WebFailure("The local crawler returned an invalid response.")
        results = data.get("results")
        if not isinstance(results, list) or not results or not isinstance(results[0], dict):
            raise WebFailure("The local crawler returned no page.")
        result = results[0]
        if not result.get("success"):
            message = _clean(result.get("error_message") or result.get("error"), 300)
            raise WebFailure(f"The page could not be crawled{': ' + message if message else '.'}")
        return result

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}", "Accept": "application/json"}
