from __future__ import annotations

import ipaddress
import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, Field, SecretStr, model_validator


def local_endpoint(url: str) -> bool:
    """Accept only loopback, private-network, or local service-name endpoints."""
    try:
        parsed = urlsplit(url)
        host = (parsed.hostname or "").lower()
        _ = parsed.port
    except ValueError:
        return False
    if (parsed.scheme not in {"http", "https"} or not host or parsed.username or parsed.password
            or parsed.path or parsed.query or parsed.fragment):
        return False
    if host in {"localhost", "::1"} or host.endswith(
            (".local", ".internal", ".localhost", ".lan", ".home.arpa", ".docker")):
        return True
    if "." not in host:
        return True  # Docker service or single-label LAN hostname
    try:
        address = ipaddress.ip_address(host.split("%")[0])
    except ValueError:
        return False
    return address.is_private or address.is_loopback


class Provider(BaseModel):
    base_url: str
    api_key: SecretStr
    model: str = Field(min_length=1)
    nemotron_thinking: bool = False
    json_mode: bool = True
    streaming: bool = False
    stream_usage: bool = False
    tools: bool = False
    vision: bool = False
    agent_tools: bool = True
    context_tokens: int | None = Field(default=None, ge=4096)
    context_chars: int = Field(default=70_000, ge=8_000, le=1_000_000)
    token_field: Literal["max_tokens", "max_completion_tokens"] = "max_completion_tokens"
    max_tokens: int = Field(default=12_000, ge=512, le=64_000)
    timeout: float = Field(default=100, ge=5, le=240)
    input_per_million: float | None = Field(default=None, ge=0)
    output_per_million: float | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def verify_url(self) -> Provider:
        parsed = urlsplit(self.base_url)
        if (parsed.scheme != "https" or not parsed.hostname or parsed.username
                or parsed.password or parsed.query or parsed.fragment):
            raise ValueError("Provider URL must use HTTPS")
        if not self.api_key.get_secret_value():
            raise ValueError("A provider API key is required")
        return self


@dataclass(frozen=True)
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(".flutterforge/python").resolve())
    database_url: str = ""
    studio_origins: tuple[str, ...] = ("http://localhost:5173", "http://127.0.0.1:5173")
    preview_origin: str = "http://127.0.0.1:8788"
    supabase_url: str = ""
    supabase_key: str = field(default="", repr=False)
    local_token: str = field(default="", repr=False)
    providers: dict[str, Provider] = field(default_factory=dict)
    routes: dict[str, str] = field(default_factory=dict)
    model_transport: Literal["sdk", "httpx"] = "httpx"
    flutter_image: str = "flutterforge/flutter-worker:local"
    worker_concurrency: int = 1
    job_requests_per_minute: int = 30
    retention_days: int = 14
    crawler_url: str = ""
    crawler_token: str = field(default="", repr=False)
    crawler_max_results: int = 5
    crawler_timeout: float = 45.0

    @classmethod
    def from_env(cls) -> Settings:
        read = os.environ.get
        providers = {
            key: Provider.model_validate(values)
            for key, values in json.loads(read("FF_PROVIDERS_JSON", "{}")).items()
        }
        if not providers and read("NVIDIA_API_KEY"):
            nvidia_model = read("FF_NVIDIA_CODE_MODEL") or read("FF_NVIDIA_MODEL") or "nvidia/nemotron-3-ultra-550b-a55b"
            nvidia_tools = read("FF_NVIDIA_TOOLS", "false").lower() in {"1", "true", "yes"}
            providers["nvidia"] = Provider(
                base_url="https://integrate.api.nvidia.com/v1",
                api_key=read("NVIDIA_API_KEY"),
                model=nvidia_model,
                context_tokens=int(read("FF_NVIDIA_CONTEXT_TOKENS") or 131072),
                stream_usage=read("FF_NVIDIA_STREAM_USAGE", "false").lower() == "true",
                streaming=True, nemotron_thinking="nemotron" in nvidia_model.lower(), json_mode=True,
                tools=nvidia_tools,
                vision="vl" in nvidia_model.lower(),
                token_field="max_tokens", max_tokens=32_768, timeout=180, context_chars=600_000,
            )
            default_fallback = "nvidia/nemotron-3-ultra-550b-a55b" if "vl" in nvidia_model.lower() else ""
            fallback_model = (read("FF_NVIDIA_FALLBACK_MODEL", "").strip() or default_fallback)
            if fallback_model and fallback_model != nvidia_model:
                providers["fallback"] = Provider(
                    base_url="https://integrate.api.nvidia.com/v1",
                    api_key=read("NVIDIA_API_KEY"),
                    model=fallback_model,
                    context_tokens=int(read("FF_NVIDIA_CONTEXT_TOKENS") or 131072),
                    stream_usage=read("FF_NVIDIA_STREAM_USAGE", "false").lower() == "true",
                    streaming=True, nemotron_thinking="nemotron" in fallback_model.lower(), json_mode=True,
                    tools=nvidia_tools,
                    vision="vl" in fallback_model.lower(),
                    token_field="max_tokens", max_tokens=32_768, timeout=180, context_chars=600_000,
                )
        if not providers and read("FF_OPENAI_API_KEY") and read("FF_OPENAI_MODEL"):
            providers["default"] = Provider(
                base_url=read("FF_OPENAI_BASE_URL", "https://api.openai.com/v1"),
                api_key=read("FF_OPENAI_API_KEY"),
                model=read("FF_OPENAI_MODEL"),
                streaming=read("FF_OPENAI_STREAMING", "true").lower() == "true",
                vision=read("FF_OPENAI_VISION", "false").lower() == "true",
            )
        return cls(
            data_dir=Path(read("FF_DATA_DIR", ".flutterforge/python")).resolve(),
            database_url=read("FF_DATABASE_URL", ""),
            studio_origins=tuple(origin.strip().rstrip("/") for origin in
                                 read("FF_STUDIO_ORIGINS", ",".join(cls.studio_origins)).split(",")
                                 if origin.strip()),
            preview_origin=read("FF_PREVIEW_ORIGIN", cls.preview_origin).rstrip("/"),
            supabase_url=read("FF_SUPABASE_URL", "").rstrip("/"),
            supabase_key=read("FF_SUPABASE_PUBLISHABLE_KEY", ""),
            local_token=read("FF_LOCAL_TOKEN", ""),
            providers=providers,
            routes=json.loads(read("FF_MODEL_ROUTES_JSON", "{}")),
            model_transport=read("FF_MODEL_TRANSPORT", cls.model_transport),
            flutter_image=read("FF_FLUTTER_IMAGE", cls.flutter_image),
            job_requests_per_minute=int(read("FF_JOB_REQUESTS_PER_MINUTE", "30")),
            worker_concurrency=min(4, max(1, int(read("FF_WORKER_CONCURRENCY", "1")))),
            retention_days=int(read("FF_RETENTION_DAYS", "14")),
            crawler_url=read("FF_CRAWL4AI_URL", "").strip().rstrip("/"),
            crawler_token=read("FF_CRAWL4AI_TOKEN", "").strip(),
            crawler_max_results=int(read("FF_CRAWL4AI_MAX_RESULTS", "5")),
            crawler_timeout=float(read("FF_CRAWL4AI_TIMEOUT", "45")),
        )

    def provider_key(self, role: str) -> str:
        return self.routes.get(role) or ("default" if "default" in self.providers else next(iter(self.providers), ""))

    def __post_init__(self) -> None:
        if self.job_requests_per_minute < 1:
            raise ValueError("FF_JOB_REQUESTS_PER_MINUTE must be positive")
        if self.retention_days < 0:
            raise ValueError("FF_RETENTION_DAYS must not be negative")
        if self.crawler_url and not local_endpoint(self.crawler_url):
            raise ValueError("FF_CRAWL4AI_URL must be a local HTTP(S) endpoint")
        if self.crawler_url and not self.crawler_token:
            raise ValueError("FF_CRAWL4AI_TOKEN is required when Crawl4AI is enabled")
        if self.crawler_url and (len(self.crawler_token) < 16 or any(char.isspace() for char in self.crawler_token)):
            raise ValueError("FF_CRAWL4AI_TOKEN must be at least 16 characters without whitespace")
        if self.crawler_token and not self.crawler_url:
            raise ValueError("FF_CRAWL4AI_URL is required when FF_CRAWL4AI_TOKEN is set")
        if not 1 <= self.crawler_max_results <= 8:
            raise ValueError("FF_CRAWL4AI_MAX_RESULTS must be between 1 and 8")
        if not 5 <= self.crawler_timeout <= 120:
            raise ValueError("FF_CRAWL4AI_TIMEOUT must be between 5 and 120 seconds")
        if self.model_transport not in {"sdk", "httpx"}:
            raise ValueError("FF_MODEL_TRANSPORT must be httpx or sdk")
        if self.local_token and len(self.local_token) < 32:
            raise ValueError("FF_LOCAL_TOKEN must contain at least 32 characters")
        origins = [urlsplit(value) for value in (*self.studio_origins, self.preview_origin)]
        for origin in origins:
            if (any(char.isspace() for char in origin.geturl()) or origin.scheme not in {"http", "https"} or not origin.hostname or origin.username
                    or origin.password or origin.path or origin.query or origin.fragment):
                raise ValueError("Studio and preview values must be HTTP(S) origins")
        if self.preview_origin in self.studio_origins:
            raise ValueError("Preview requires a separate origin")
        if self.supabase_url:
            origin = urlsplit(self.supabase_url)
            if (origin.scheme != "https" or not origin.hostname or origin.username or origin.password
                    or origin.path or origin.query or origin.fragment or not self.supabase_key):
                raise ValueError("Set an HTTPS Supabase origin and publishable key together")
        if any(value not in self.providers for value in self.routes.values()):
            raise ValueError("A model route references an unknown provider")
