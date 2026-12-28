import json
from uuid import uuid4

from fastapi.testclient import TestClient

from flutterforge.api import create_app
from flutterforge.config import Settings


def test_terminal_tabs_have_independent_directories_and_use_current_source(tmp_path):
    token = "test-local-token-only-32-characters-long"
    with TestClient(create_app(Settings(data_dir=tmp_path, local_token=token))) as client:
        client.headers["Authorization"] = f"Bearer {token}"
        project = client.post("/api/projects", json={"name": "IDE", "files": {}}).json()["id"]
        first, second = str(uuid4()), str(uuid4())

        def run(tab, command):
            response = client.post("/api/terminal/stream", json={
                "project_id": project, "session_id": tab, "command": command,
                "source": {"lib/current.dart": "void main() {}"},
            })
            assert response.status_code == 200, response.text
            events = [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]
            assert events[-1]["code"] == 0, events
            return "".join(e.get("text", "") for e in events)

        assert run(first, "cd lib") == "/lib"
        assert run(second, "pwd") == "/"
        assert "void main()" in run(first, "cat current.dart")
        assert client.post(f"/api/terminal/{project}/{first}/close").is_success
        assert run(first, "pwd") == "/"
