from types import SimpleNamespace

from flutterforge.skills import project_graph, ranked_source
from flutterforge.workflow import Workflow


def test_graph_resolves_relative_and_local_imports_only():
    files = {
        "pubspec.yaml": "name: sprout\n",
        "lib/ui/home.dart": "import '../state.dart';\nimport 'package:external/home.dart';",
        "lib/state.dart": "export 'package:sprout/ui/home.dart';",
        "lib/home.dart": "",
    }
    graph = project_graph(files)
    assert graph["lib/ui/home.dart"] == {"lib/state.dart"}
    assert graph["lib/state.dart"] == {"lib/ui/home.dart"}


def test_retrieval_finds_late_symbols_and_preserves_direct_dependency():
    files = {
        "lib/a.dart": "import 'z.dart';\n" + "padding\n" * 2000 + "class HydrationHistory {}",
        "lib/b.dart": "class Counter {}",
        "lib/z.dart": "class Store {}",
        "lib/main.dart": "void main() {}",
    }
    result = ranked_source(files, "hydration history", 720)
    assert list(result)[:2] == ["lib/a.dart", "lib/z.dart"]
    assert "class HydrationHistory" in result["lib/a.dart"]
    assert sum(len(k) + len(v) + 10 for k, v in result.items()) <= 720
    assert all(v in files[k] for k, v in result.items())


def test_density_trims_optional_context_without_losing_edit_source():
    profile = SimpleNamespace(context_tokens=8192, context_chars=100000, max_tokens=4096, model="target")
    runner = SimpleNamespace(gateway=SimpleNamespace(route=lambda _: ("provider", profile)), usage=[])
    data = {"exact_sources": {"lib/main.dart": "pinned"}, "source_excerpts": {"first": "a"*800, "last": "b"*2500}}
    assert Workflow.fit_context(runner, "flutter", data) == data
    runner.usage.append({"model": "target", "context_chars": 3000, "input_tokens": 3000})
    fitted = Workflow.fit_context(runner, "flutter", data)
    assert list(fitted["source_excerpts"]) == ["first"]
    assert fitted["exact_sources"] == data["exact_sources"]
    assert len(data["source_excerpts"]) == 2


def test_sdk_only_scaffold_obeys_paths_and_orders_tests_last():
    from flutterforge.scaffold import sdk_plan

    paths = "Only pubspec.yaml, lib/main.dart, lib/data.dart and test/add_test.dart."
    assert sdk_plan(paths) is None
    assert sdk_plan("Flutter SDK only. Only pubspec.yaml and test/a_test.dart.") is None
    plan = sdk_plan("Create a note app. No external dependencies. " + paths)
    assigned = {f.path: f for f in plan.files}
    assert set(assigned) == {"pubspec.yaml", "lib/main.dart", "lib/data.dart", "test/add_test.dart"}
    assert "lib/data.dart" in assigned["lib/main.dart"].depends_on
    assert "lib/main.dart" in assigned["test/add_test.dart"].depends_on


def test_wrapped_plan_does_not_bypass_schema():
    import json

    import pytest
    from pydantic import ValidationError

    from flutterforge.contracts import Architecture
    from flutterforge.models import parse_structured

    plan = {"pattern": "Local", "decisions": ["Test"], "models": [], "endpoints": [], "navigation": [],
            "dependencies": [], "files": [{"role": "flutter", "path": "lib/main.dart", "purpose": "Entry"}]}
    assert parse_structured(Architecture, json.dumps({"architecture": plan})).pattern == "Local"
    for invalid in [{"architecture": plan, "extra": True}, {"architecture": {**plan, "files": []}}]:
        with pytest.raises(ValidationError):
            parse_structured(Architecture, json.dumps(invalid))
