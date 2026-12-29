from __future__ import annotations

import base64
import binascii
import hashlib
import json
import re
from pathlib import PurePosixPath
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, model_validator

MAX_SOURCE_BYTES = 2_000_000
MAX_FILES = 240
MAX_FILE_BYTES = 96_000


def safe_path(value: str) -> str:
    path = PurePosixPath(value)
    if (value == "." or len(value) > 240 or path.is_absolute() or path.as_posix() != value
            or not re.fullmatch(r"[a-zA-Z0-9_.-]+(?:/[a-zA-Z0-9_.-]+)*", value)):
        raise ValueError("Expected a normalized project-relative path")
    for part in path.parts:
        if part in {".", "..", "build", "node_modules", "__pycache__"}:
            raise ValueError("Path is reserved")
        if part.startswith(".") and part not in {".gitignore", ".metadata"}:
            raise ValueError("Hidden or confidential paths are reserved")
        if part.upper().split(".")[0] in {"CON", "PRN", "AUX", "NUL",
                                         *(f"COM{i}" for i in range(1, 10)),
                                         *(f"LPT{i}" for i in range(1, 10))} or part.endswith("."):
            raise ValueError("Path is not portable")
    if path.suffix.lower() in {".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"}:
        raise ValueError("Credential files are reserved")
    return value


def checked_source(files: dict[str, str]) -> dict[str, str]:
    if len(files) > MAX_FILES:
        raise ValueError(f"At most {MAX_FILES} text files can be processed")
    seen: set[str] = set()
    size = 0
    for name, content in files.items():
        safe_path(name)
        folded = name.casefold()
        if folded in seen:
            raise ValueError("Source paths must be unique on case-insensitive systems")
        seen.add(folded)
        length = len(content.encode("utf-8"))
        if "\x00" in content or length > MAX_FILE_BYTES:
            raise ValueError(f"Expected a text file under {MAX_FILE_BYTES} bytes at {name}")
        size += length
    if size > MAX_SOURCE_BYTES:
        raise ValueError("Project text exceeds the source size limit")
    if any("/".join(PurePosixPath(name).parts[:i]) in seen
           for name in seen for i in range(1, len(PurePosixPath(name).parts))):
        raise ValueError("A file cannot also be a directory")
    return files


def revision(files: dict[str, str]) -> str:
    return hashlib.sha256(json.dumps(files, sort_keys=True, ensure_ascii=True).encode()).hexdigest()


SafePath = Annotated[str, AfterValidator(safe_path)]
Source = Annotated[dict[str, str], AfterValidator(checked_source)]
Digest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
JobKind = Literal["chat", "plan", "generate", "modify", "validate", "repair"]
Role = Literal["assistant", "product", "architecture", "design", "database", "backend",
               "flutter", "integration", "qa", "repair", "devops", "security", "performance"]
OwnerRole = Literal["database", "backend", "flutter", "integration", "qa", "devops"]
JobStatus = Literal["queued", "running", "approval", "paused", "completed", "failed", "cancelled"]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1200)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ProjectInput(Strict):
    id: UUID | None = None
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    files: Source = Field(default_factory=dict)


class SourceInput(Strict):
    expected_revision: Digest
    files: Source


class ProjectContextInput(Strict):
    instructions: str = Field(max_length=8000)


class MemoryInput(Strict):
    key: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,80}$")
    value: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class RestoreInput(Strict):
    expected_revision: Digest


class VisualContext(Strict):
    screen: ShortText
    component: ShortText
    path: SafePath | None = None


class ImageReference(Strict):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
    media_type: Literal["image/png", "image/jpeg", "image/webp"]
    data: str = Field(min_length=16, max_length=1_398_104)

    @model_validator(mode="after")
    def validate_image(self):
        try:
            payload = base64.b64decode(self.data, validate=True)
        except (binascii.Error, ValueError):
            raise ValueError("Image must use valid base64") from None
        valid = {
            "image/png": payload.startswith(b"\x89PNG\r\n\x1a\n") and payload[12:16] == b"IHDR",
            "image/jpeg": payload.startswith(b"\xff\xd8\xff") and payload.endswith(b"\xff\xd9"),
            "image/webp": payload.startswith(b"RIFF") and payload[8:12] == b"WEBP",
        }
        if len(payload) > 1_048_576 or not valid[self.media_type]:
            raise ValueError("Expected a PNG, JPEG or WebP image of at most 1 MB")
        return self


class ConversationInput(Strict):
    project_id: UUID
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)] = "New conversation"


class JobInput(Strict):
    plan_id: UUID | None = None
    runtime_key: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")
    prompt: Annotated[str, StringConstraints(strip_whitespace=True, max_length=12_000)] = ""
    expected_revision: Digest
    require_approval: bool = True
    access_mode: Literal["read_only", "workspace_auto", "full_auto_sandbox"] = "workspace_auto"
    enhance_prompt: bool = True
    visual_qa: bool = False
    visual: VisualContext | None = None
    source: Source | None = None
    request_id: UUID | None = None
    conversation_id: UUID | None = None
    images: list[ImageReference] = Field(default_factory=list, max_length=2)
    effort: Literal["fast", "balanced", "deep"] = "balanced"
    search: bool = False

    @model_validator(mode="after")
    def validate_visual(self):
        if (self.visual or self.images) and not self.prompt:
            raise ValueError("A visual edit or image reference needs an instruction")
        if self.images and self.source is not None:
            wire_size = len(json.dumps(self.source, ensure_ascii=False).encode("utf-8"))
            if wire_size + sum(len(image.data) for image in self.images) > 7_500_000:
                raise ValueError("Combined source and images exceed the upload limit")
        return self


class ConversationMessageInput(JobInput):
    kind: JobKind = "chat"


class TerminalInput(Strict):
    session_id: UUID | None = None
    source: Source | None = None
    project_id: UUID
    command: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class Product(Strict):
    title: ShortText
    objective: ShortText
    screens: list[ShortText] = Field(min_length=1, max_length=40)
    features: list[ShortText] = Field(min_length=1, max_length=50)
    roles: list[ShortText] = Field(max_length=20)
    journeys: list[ShortText] = Field(max_length=40)
    acceptance: list[ShortText] = Field(min_length=1, max_length=40)
    assumptions: list[ShortText] = Field(default_factory=list, max_length=20)
    questions: list[ShortText] = Field(default_factory=list, max_length=10)
    services: list[Literal["supabase", "python"]] = Field(default_factory=list, max_length=2)


# Allow modest provider overages without discarding design tokens or retrying a whole plan.
DesignText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
ColorToken = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=96)]


class Design(Strict):
    direction: DesignText
    palette: dict[ColorToken, ColorToken] = Field(min_length=1, max_length=48)
    typography: DesignText
    spacing: list[int] = Field(min_length=1, max_length=16)
    radii: list[int] = Field(min_length=1, max_length=16)
    breakpoints: list[int] = Field(min_length=1, max_length=12)
    navigation: list[ShortText] = Field(max_length=40)
    components: list[ShortText] = Field(min_length=1, max_length=50)
    states: list[ShortText] = Field(min_length=1, max_length=20)
    accessibility: list[ShortText] = Field(min_length=1, max_length=20)
    dark_palette: dict[ColorToken, ColorToken] = Field(default_factory=dict, max_length=48)
    grids: list[ShortText] = Field(default_factory=list, max_length=16)
    motion: list[ShortText] = Field(default_factory=list, max_length=16)
    elevation: list[ShortText] = Field(default_factory=list, max_length=16)
    screen_compositions: list[ShortText] = Field(default_factory=list, max_length=40)


class FileAssignment(Strict):
    path: SafePath
    role: OwnerRole
    purpose: ShortText
    depends_on: list[SafePath] = Field(default_factory=list, max_length=40)


class Architecture(Strict):
    pattern: ShortText
    decisions: list[ShortText] = Field(min_length=1, max_length=40)
    navigation: list[ShortText] = Field(max_length=40)
    models: list[ShortText] = Field(max_length=60)
    endpoints: list[ShortText] = Field(max_length=60)
    dependencies: list[ShortText] = Field(max_length=40)
    files: list[FileAssignment] = Field(min_length=1, max_length=100)


class FileChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: SafePath
    operation: Literal["create", "replace", "delete"]
    before: str | None = Field(default=None, max_length=MAX_FILE_BYTES)
    after: str | None = Field(default=None, max_length=MAX_FILE_BYTES)

    @model_validator(mode="after")
    def validate_operation(self):
        if self.operation == "create" and (self.before is not None or self.after is None):
            raise ValueError("Creation needs new file content")
        if self.operation == "replace" and (self.after is None or (self.before is not None and self.after == self.before)):
            raise ValueError("Replacement needs replacement content different from before")
        if self.operation == "delete" and (self.before is None or self.after is not None):
            raise ValueError("Deletion needs exact old file content")
        return self


class Patch(Strict):
    summary: ShortText
    changes: list[FileChange] = Field(max_length=60)


class ReleaseNotes(Strict):
    setup: list[ShortText] = Field(min_length=1, max_length=20)
    limitations: list[ShortText] = Field(max_length=20)


class RuntimeLog(Strict):
    level: Literal["log", "warn", "error"]
    text: str = Field(min_length=1, max_length=1500)


class RuntimeLogs(Strict):
    entries: list[RuntimeLog] = Field(min_length=1, max_length=20)


class ReviewFinding(Strict):
    severity: Literal["high", "medium", "low"]
    path: SafePath
    issue: ShortText
    recommendation: ShortText


class SourceReview(Strict):
    summary: ShortText
    findings: list[ReviewFinding] = Field(max_length=12)
    limitations: list[ShortText] = Field(max_length=8)
