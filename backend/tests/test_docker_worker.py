from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from flutterforge.config import Settings
from flutterforge.preview import create_preview
from flutterforge.tools import GATES, DockerFlutter

IMAGE = os.environ.get("FF_TEST_DOCKER_IMAGE")


@unittest.skipUnless(IMAGE, "Set FF_TEST_DOCKER_IMAGE to run the isolated Flutter checks")
class FlutterWorkerIntegration(unittest.IsolatedAsyncioTestCase):
    async def test_trusted_flutter_widget_builds_in_disposable_container(self):
        files = {
            "pubspec.yaml": """name: ff_fixture
publish_to: none
environment:
  sdk: '>=3.3.0 <4.0.0'
dependencies:
  flutter:
    sdk: flutter
dev_dependencies:
  flutter_test:
    sdk: flutter
""",
            "lib/main.dart": """import 'package:flutter/widgets.dart';

void main() {
  runApp(const Text('FlutterForge test', textDirection: TextDirection.ltr));
}
""",
            "test/app_test.dart": """import 'package:ff_fixture/main.dart' as app;
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('renders the Flutter app', (WidgetTester tester) async {
    app.main();
    await tester.pump();
    expect(find.text('FlutterForge test'), findsOneWidget);
  });
}
""",
        }
        # macOS container runtimes may share the checkout but exclude /var/folders.
        parent = Path.cwd() if sys.platform == "darwin" else None
        with tempfile.TemporaryDirectory(dir=parent) as temporary:
            path = Path(temporary)
            worker = DockerFlutter(path, IMAGE)
            files["lib/main.dart"] = files["lib/main.dart"].replace("main() {", "main(){")
            formatted = await worker.format_candidate(files, ["lib/main.dart"])
            self.assertIn("main() {", formatted["lib/main.dart"])
            self.assertEqual(formatted["test/app_test.dart"], files["test/app_test.dart"])
            result = await worker(formatted)
            self.assertTrue(result["passed"], result["logs"])
            self.assertEqual([step["name"] for step in result["steps"]], list(GATES))
            self.assertTrue((path / "previews" / result["preview"]["key"] / "main.dart.js").is_file())
            url = f"/preview/{result['preview']['key']}/"
            with TestClient(create_preview(Settings(data_dir=path))) as client:
                page = client.get(url)
                self.assertEqual(page.status_code, 200)
                self.assertIn("_flutterforge_runtime.js", page.text)
                self.assertEqual(client.get(url + "main.dart.js").status_code, 200)
