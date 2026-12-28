from __future__ import annotations

import asyncio
import importlib.util
import logging
import shutil
import time
from uuid import uuid4

import httpx

from .config import Settings
from .models import ModelGateway
from .store import Store
from .tools import DockerFlutter, ToolRegistry
from .web import LocalCrawler
from .workflow import execute_job

logger = logging.getLogger(__name__)
PRUNE_INTERVAL_SECONDS = 3600


async def flutter_image_ready(image: str) -> bool:
    try:
        process = await asyncio.create_subprocess_exec(
            "docker", "image", "inspect", image, stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
    except OSError:
        return False
    try:
        async with asyncio.timeout(5):
            return await process.wait() == 0
    except TimeoutError:
        if process.returncode is None:
            process.kill()
        await process.wait()
        return False


async def main():
    config = Settings.from_env()
    store = Store(config.data_dir, config.database_url)
    tools = ToolRegistry(DockerFlutter(config.data_dir, config.flutter_image))
    crawler = (LocalCrawler(config.crawler_url, config.crawler_token, config.crawler_max_results,
                            config.crawler_timeout)
               if config.crawler_url else None)
    async with httpx.AsyncClient(follow_redirects=False) as http:
        gateway = ModelGateway(config, http, use_sdk=config.model_transport == "sdk")

        async def work():
            while True:
                job = await asyncio.to_thread(store.claim, config.worker_concurrency)
                if job:
                    await execute_job(store, gateway, tools, job, crawler=crawler,
                                      data_dir=config.data_dir, flutter_image=config.flutter_image)
                else:
                    await asyncio.sleep(0.75)

        async def heartbeat():
            worker_id = uuid4().hex
            next_prune = 0.0
            image_ready = False
            next_image_check = 0.0
            while True:
                now = time.monotonic()
                if now >= next_image_check:
                    # Inspecting the image spawns a Docker CLI process; once a minute is plenty.
                    image_ready = await flutter_image_ready(config.flutter_image)
                    next_image_check = now + 60
                await asyncio.to_thread(store.heartbeat, worker_id, {
                    "docker_cli": bool(shutil.which("docker")),
                    "langgraph": importlib.util.find_spec("langgraph") is not None,
                    "model_transport": config.model_transport,
                    "flutter_image": config.flutter_image,
                    "flutter_image_ready": image_ready,
                    "web_search": "crawl4ai" if config.crawler_url else "none",
                })
                now = time.monotonic()
                if now >= next_prune:
                    next_prune = now + PRUNE_INTERVAL_SECONDS
                    try:
                        await asyncio.to_thread(store.prune, config.retention_days)
                    except Exception:
                        logger.exception("Retention cleanup failed; retrying in an hour")
                await asyncio.sleep(10)

        async with asyncio.TaskGroup() as group:
            group.create_task(heartbeat())
            for _ in range(config.worker_concurrency):
                group.create_task(work())


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    # Suppress httpx's URL logging. Model payloads and provider credentials stay on the worker.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    asyncio.run(main())
