"""Compile explicit SDK-only file lists into a dependency plan for empty projects."""
import re

from .contracts import Architecture, FileAssignment

SDK_MANIFEST = """name: forge_app
publish_to: 'none'
environment:
  sdk: '>=3.4.0 <4.0.0'
dependencies:
  flutter:
    sdk: flutter
dev_dependencies:
  flutter_test:
    sdk: flutter
flutter:
  uses-material-design: true
"""


def sdk_plan(request: str) -> Architecture | None:
    if not re.search(r"\b(no external (packages|dependencies)|flutter sdk only)\b", request, re.I):
        return None
    match = re.search(r"(?:^|[.\n])\s*only\s+([^\n]+?)(?:\.(?=\s|$)|$)", request, re.I)
    if not match:
        return None
    paths = re.split(r"\s*,\s*(?:and\s+)?|\s+and\s+", match[1].strip())
    if len(set(paths)) != len(paths) or len(paths) > 20:
        return None
    if not {"pubspec.yaml", "lib/main.dart"} <= set(paths):
        return None
    libraries = [p for p in paths if re.fullmatch(r"lib/(?:\w+/)*\w+\.dart", p, re.ASCII)]
    tests = [p for p in paths if re.fullmatch(r"test/(?:\w+/)*\w+_test\.dart", p, re.ASCII)]
    if not tests or len(libraries) + len(tests) + 1 != len(paths):
        return None
    files = [FileAssignment(path="pubspec.yaml", role="flutter", purpose="SDK-only manifest")]
    for path in libraries:
        dependencies = ["pubspec.yaml"]
        if path == "lib/main.dart":
            dependencies.extend(p for p in libraries if p != path)
        files.append(FileAssignment(path=path, role="flutter", purpose="Implement requested app behavior",
                                    depends_on=dependencies))
    files.extend(FileAssignment(path=p, role="qa", purpose="Test requested interactions via app.main()",
                                depends_on=[*libraries, "pubspec.yaml"]) for p in tests)
    return Architecture(pattern="Flutter SDK", decisions=["Use the exact requested files and Flutter SDK packages."],
                        navigation=[], models=[], endpoints=[], dependencies=["flutter", "flutter_test"], files=files)


def sdk_test_entry(source: str) -> str:
    """Normalize only generated tests targeting the fixed forge_app SDK scaffold."""
    source = re.sub(r"""(?m)^import ['"](?:\.\/)?main\.dart['"] as app;""",
                    "import 'package:forge_app/main.dart' as app;", source)
    if re.search(r"""(?m)^import ['"]package:forge_app/main\.dart['"] as app;""", source):
        source = re.sub(r"(?m)^(\s*)await tester\.pumpWidget\(app\.main\(\)\);", r"\1app.main();", source)
    if (re.search(r"\btestWidgets\s*\(", source)
            and "package:flutter_test/flutter_test.dart" not in source):
        source = "import 'package:flutter_test/flutter_test.dart';\n" + source
    return source
