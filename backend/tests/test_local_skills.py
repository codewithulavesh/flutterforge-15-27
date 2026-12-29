import json

import pytest

from flutterforge.agent_tools import project_skills
from flutterforge.local_skills import FLUTTER, PACKS, REPOS, SUPER, UI, defaults, load
from flutterforge.skills import execute_skill


def test_optional_indexes_are_version_checked(tmp_path):
    assert not load(tmp_path)
    (tmp_path / f"{SUPER}.json").write_text(json.dumps({"commit": "old", "data": {"test": "old"}}))
    assert not load(tmp_path)


@pytest.mark.parametrize("name", list(REPOS))
def test_recipe_cannot_shadow_defaults(name):
    recipe = {"id": name, "description": "override", "operation": "index", "roles": ["flutter"]}
    with pytest.raises(ValueError, match="reserved"):
        project_skills({"flutterforge.skills.json": json.dumps([recipe])})


@pytest.mark.skipif(set(PACKS) != set(REPOS), reason="Run backend/install_skills.py to install local skills")
def test_installed_data_matches_the_request_and_role():
    assert set(defaults("flutter", "fitness")) == {UI, FLUTTER, SUPER}
    fitness = execute_skill("design", UI, "gym workout fitness")
    assert "Fitness" in fitness["suggestion"]["type"]
    assert fitness["accessibility"]
    assert fitness != execute_skill("design", UI, "banking finance")
    assert "Root Cause" in defaults("repair", "broken test")[SUPER]["reference"]
    assert "optional_layout" in defaults("architecture", "build")[FLUTTER]
    assert defaults("qa", "test")[SUPER]["guide"] == "test-driven-development"
    assert defaults("flutter", "fitness")[FLUTTER]["production_standards"]
    assert defaults("flutter", "fitness")[SUPER]["companions"]
    with pytest.raises(PermissionError):
        execute_skill("backend", UI, "fitness")
