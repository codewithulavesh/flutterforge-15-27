#!/bin/bash
set -eu
cache="$(dirname "$(which flutter)")/cache"
cd "$1"
cat >probe.dart <<'DART'
import 'dart:io';
import 'package:flutter/material.dart';
import 'lib/main.dart' as target;
DART
if grep -q 'shared_preferences:' pubspec.yaml; then
echo "import 'package:shared_preferences/shared_preferences.dart';
Future<void> main() async { stdout.writeln('START'); WidgetsFlutterBinding.ensureInitialized(); SharedPreferences.setMockInitialValues({}); await target.main();" >>probe.dart
else
echo "Future<void> main() async { stdout.writeln('START'); WidgetsFlutterBinding.ensureInitialized(); target.main();" >>probe.dart
fi
cat >>probe.dart <<'DART'
for(int i=0;i<8;i++){
await Future<void>.delayed(Duration.zero);
WidgetsBinding.instance.scheduleFrame();
}
void walk(Element e){
final w=e.widget;
if(w is Text) stdout.writeln('TEXT ${w.data ?? w.textSpan?.toPlainText()}');
if(w is Icon) stdout.writeln('ICON ${w.icon}');
if(w is Tooltip) stdout.writeln('TIP ${w.message}');
e.visitChildren(walk);
}
walk(WidgetsBinding.instance.rootElement!);
stdout.writeln('END PROBE');
exit(0);
}
DART
"$cache/dart-sdk/bin/dartaotruntime" "$cache/dart-sdk/bin/snapshots/frontend_server_aot.dart.snapshot" --sdk-root "$cache/artifacts/engine/common/flutter_patched_sdk/" --target=flutter --packages=.dart_tool/package_config.json --output-dill=probe.dill --no-link-platform --enable-asserts probe.dart >compile.log
"$cache/artifacts/engine/darwin-x64/flutter_tester" --disable-vm-service --enable-checked-mode --use-test-fonts --packages=.dart_tool/package_config.json --enable-software-rendering --flutter-assets-dir=build/unit_test_assets probe.dill
