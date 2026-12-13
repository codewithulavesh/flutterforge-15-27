// Independent acceptance suite v2 for FlutterForgeBench.
//
// Evaluator-authored. It is copied into a produced project next to an
// evaluator-written descriptor (`acceptance.json`) and a bootstrap file that
// initialises test doubles required by the app's declared dependencies.
//
// Every check is a black-box interaction through the widget tree. The suite
// never imports an implementation file other than the app entry point, never
// reads the app's generated tests and never accepts the model's own claims.
//
// Results are emitted as one JSON object between FF_ACCEPTANCE_BEGIN and
// FF_ACCEPTANCE_END on stdout.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'app_bootstrap.dart' as app;

const String taskId = '__TASK_ID__';

Map<String, dynamic> _descriptor = const {};

List<String> _strings(Object? value) =>
    value is List ? value.map((item) => '$item').toList() : <String>[];

String _text(WidgetTester tester) {
  final buffer = StringBuffer();
  for (final widget in tester.allWidgets) {
    if (widget is Text) {
      if (widget.data != null) buffer.writeln(widget.data);
      final span = widget.textSpan;
      if (span != null) buffer.writeln(span.toPlainText());
    }
  }
  return buffer.toString();
}

bool _has(WidgetTester tester, String needle) =>
    needle.trim().isNotEmpty && _text(tester).toLowerCase().contains(needle.toLowerCase());

String? _exception(WidgetTester tester) {
  final error = tester.takeException();
  return error == null ? null : error.toString().split('\n').first;
}

Future<void> _settle(WidgetTester tester, {int rounds = 4}) async {
  for (var index = 0; index < rounds; index++) {
    await tester.pump(const Duration(milliseconds: 250));
  }
}

Finder? _firstText(WidgetTester tester, List<String> labels, {bool allowContains = true}) {
  for (final label in labels) {
    final exact = find.text(label);
    if (exact.evaluate().isNotEmpty) return exact.first;
    if (allowContains) {
      final loose = find.byWidgetPredicate((widget) => widget is Text &&
          (widget.data ?? widget.textSpan?.toPlainText() ?? '').toLowerCase().contains(label.toLowerCase()));
      if (loose.evaluate().isNotEmpty) return loose.first;
    }
  }
  return null;
}

Future<bool> _tapLabel(WidgetTester tester, List<String> labels) async {
  final finder = _firstText(tester, labels);
  if (finder == null) return false;
  try {
    await tester.ensureVisible(finder);
    await tester.tap(finder, warnIfMissed: false);
    await _settle(tester);
    return true;
  } catch (_) {
    return false;
  }
}

Finder? _entryField(WidgetTester tester) {
  final fields = find.byType(TextField).evaluate().toList();
  for (final element in fields) {
    final widget = element.widget as TextField;
    final hint = (widget.decoration?.hintText ?? widget.decoration?.labelText ?? '').toLowerCase();
    if (!hint.contains('search')) {
      return find.byElementPredicate((candidate) => identical(candidate, element));
    }
  }
  return fields.isEmpty ? null : find.byType(TextField).first;
}

Future<void> _fillSelections(WidgetTester tester) async {
  for (var round = 0; round < 4; round++) {
    final dropdowns = find.byWidgetPredicate(
      (widget) => widget.runtimeType.toString().contains('DropdownButtonFormField')).evaluate().length;
    for (var index = 0; index < dropdowns; index++) {
      final dropdown = find.byWidgetPredicate(
        (widget) => widget.runtimeType.toString().contains('DropdownButtonFormField')).at(index);
      if (dropdown.evaluate().isEmpty) continue;
      await tester.ensureVisible(dropdown);
      await tester.tap(dropdown, warnIfMissed: false);
      await _settle(tester, rounds: 2);
      final options = find.byWidgetPredicate((widget) => widget is DropdownMenuItem);
      if (options.evaluate().isNotEmpty) {
        await tester.tap(options.first, warnIfMissed: false);
        await _settle(tester, rounds: 2);
      }
    }
    final unset = find.text('Not set');
    if (unset.evaluate().isEmpty) break;
    final tile = find.ancestor(of: unset.first, matching: find.byType(ListTile));
    if (tile.evaluate().isEmpty) break;
    await tester.tap(tile.first, warnIfMissed: false);
    await _settle(tester, rounds: 2);
    final ok = find.text('OK');
    if (ok.evaluate().isNotEmpty) {
      await tester.tap(ok.first, warnIfMissed: false);
      await _settle(tester, rounds: 2);
    }
  }
}

Future<Map<String, Object?>> _createRecord(WidgetTester tester, String sample, List<String> actions) async {
  final detail = <String, Object?>{};
  var field = _entryField(tester);
  if (field == null) {
    final opened = await _tapLabel(tester, [...actions, 'New', 'Add', 'Create', '+']);
    detail['opened_form'] = opened;
    field = _entryField(tester);
  }
  if (field == null) {
    detail['passed'] = false;
    detail['reason'] = 'no entry field reachable';
    return detail;
  }
  await tester.enterText(field, sample);
  await tester.pump();
  detail['entered'] = _has(tester, sample);
  await _fillSelections(tester);
  detail['before_submit'] = _text(tester).split('\n').where((line) => line.trim().isNotEmpty).take(30).join(' | ');
  final submitted = await _tapLabel(tester, ['Save', 'Submit', 'Create', 'Done', 'OK', 'Confirm', 'Add', 'Start', ...actions]);
  detail['submitted'] = submitted;
  await _settle(tester, rounds: 6);
  detail['validation'] = _text(tester).toLowerCase().contains('required') ||
      _text(tester).toLowerCase().contains('invalid');
  if (!_has(tester, sample)) {
    // A newly created row can be below the lazily built part of a long list.
    // Use the app's own search box (when present) or scroll the primary list.
    for (final element in find.byType(TextField).evaluate()) {
      final widget = element.widget as TextField;
      final hint = (widget.decoration?.hintText ?? widget.decoration?.labelText ?? '').toLowerCase();
      if (!hint.contains('search')) continue;
      final field = find.byElementPredicate((candidate) => identical(candidate, element));
      await tester.enterText(field, sample.split(' ').first);
      await tester.pump();
      await _settle(tester, rounds: 3);
      break;
    }
  }
  if (!_has(tester, sample)) {
    final scrollable = find.byType(Scrollable);
    if (scrollable.evaluate().isNotEmpty) {
      for (var attempt = 0; attempt < 6; attempt++) {
        await tester.drag(scrollable.first, const Offset(0, -300));
        await _settle(tester, rounds: 2);
        if (_has(tester, sample)) break;
      }
    }
  }
  detail['passed'] = _has(tester, sample);
  if (detail['passed'] != true) {
    detail['reason'] = 'sample value not visible after submit';
    detail['text_after'] = _text(tester).split('\n').where((line) => line.trim().isNotEmpty).take(40).join(' | ');
  }
  return detail;
}

Future<Map<String, Object?>> _counter(WidgetTester tester) async {
  final before = _text(tester);
  final changed = await _tapLabel(tester, ['Increment', 'Increase', '+', 'Add one', 'Plus']);
  await _settle(tester, rounds: 2);
  final after = _text(tester);
  return {'passed': changed && before != after, 'detail': changed ? 'tapped increment' : 'no increment control'};
}

Future<Map<String, Object?>> _calculator(WidgetTester tester) async {
  final digits = ['7', '8'];
  final tapDigit = await _tapLabel(tester, digits);
  final tapMultiply = await _tapLabel(tester, ['×', '*', 'Multiply', 'x']);
  final tapEquals = await _tapLabel(tester, ['=', 'Equals', 'Calculate', 'Evaluate']);
  await _settle(tester, rounds: 2);
  final text = _text(tester);
  final passed = tapDigit && tapMultiply && tapEquals && (text.contains('56') || text.contains('15'));
  return {'passed': passed, 'detail': passed ? 'evaluated an expression' : 'calculator controls not reachable'};
}

Future<Map<String, Object?>> _search(WidgetTester tester, String sample) async {
  final fields = find.byType(TextField);
  if (fields.evaluate().isEmpty) return {'passed': false, 'detail': 'no search field'};
  await tester.enterText(fields.first, sample.split(' ').first);
  await tester.pump();
  await _settle(tester, rounds: 2);
  return {'passed': _exception(tester) == null, 'detail': null};
}

Future<Map<String, Object?>> _auth(WidgetTester tester, String sample) async {
  final fields = find.byType(TextField);
  if (fields.evaluate().isEmpty) return {'passed': false, 'detail': 'no credential field'};
  await tester.enterText(fields.first, sample);
  if (fields.evaluate().length > 1) await tester.enterText(fields.at(1), 'secret123');
  final tapped = await _tapLabel(tester, ['Sign in', 'Login', 'Log in', 'Register', 'Continue', 'Unlock', 'Save']);
  await _settle(tester, rounds: 6);
  return {'passed': tapped && _exception(tester) == null, 'detail': tapped ? null : 'no authentication control'};
}

Future<Map<String, Object?>> _timer(WidgetTester tester) async {
  final started = await _tapLabel(tester, ['Start', 'Begin', 'Play']);
  await tester.pump(const Duration(seconds: 2));
  await _settle(tester, rounds: 2);
  final stopped = await _tapLabel(tester, ['Stop', 'Pause', 'End', 'Reset']);
  return {'passed': started && _exception(tester) == null, 'detail': started ? (stopped ? 'started and stopped' : 'started') : 'no start control'};
}

Future<Map<String, Object?>> _navigation(WidgetTester tester, String sample, List<String> actions) async {
  final created = await _createRecord(tester, sample, actions);
  if (created['passed'] != true) return {'passed': false, 'detail': 'create failed before navigation'};
  final opened = await _tapLabel(tester, [sample]);
  await _settle(tester, rounds: 4);
  final passed = opened && _exception(tester) == null;
  return {'passed': passed, 'detail': passed ? 'opened detail' : 'record not tappable'};
}

Future<Map<String, Object?>> _settings(WidgetTester tester) async {
  final opened = await _tapLabel(tester, ['Settings', 'Preferences', 'Theme', 'Open settings', 'Language']);
  await _settle(tester, rounds: 3);
  return {'passed': opened && _exception(tester) == null, 'detail': opened ? null : 'settings not reachable'};
}

Future<Map<String, Object?>> _export(WidgetTester tester, String sample) async {
  final created = await _createRecord(tester, sample, ['Add', 'New', 'Create']);
  final exported = await _tapLabel(tester, ['Export', 'Share', 'Copy', 'Download', 'CSV', 'Build']);
  await _settle(tester, rounds: 4);
  final text = _text(tester);
  final passed = (created['passed'] == true || _has(tester, sample)) && exported &&
      (_exception(tester) == null) &&
      (text.toLowerCase().contains('csv') || text.toLowerCase().contains('export') || text.toLowerCase().contains('copied'));
  return {'passed': passed, 'detail': passed ? null : 'export evidence not observed'};
}

Future<Map<String, Object?>> _json(WidgetTester tester, String sample) async {
  final field = _entryField(tester);
  if (field == null) return {'passed': false, 'detail': 'no JSON input'};
  await tester.enterText(field, sample.startsWith('{') ? sample : '{"id":1,"name":"alpha"}');
  await tester.pump();
  final acted = await _tapLabel(tester, ['Parse', 'Import', 'Load', 'Add', 'Submit', 'Save', 'Validate']);
  await _settle(tester, rounds: 3);
  final passed = acted && _exception(tester) == null && (_has(tester, 'alpha') || _has(tester, 'name'));
  return {'passed': passed, 'detail': passed ? null : 'parsed values not visible'};
}

Future<Map<String, Object?>> _api(WidgetTester tester, String sample) async {
  final acted = await _tapLabel(tester, ['Load', 'Fetch', 'Search', 'Refresh', 'Retry', 'Convert', 'Add']);
  await _settle(tester, rounds: 4);
  return {'passed': acted && _exception(tester) == null, 'detail': acted ? null : 'no request control'};
}

Future<Map<String, Object?>> _form(WidgetTester tester, String sample) async {
  final submitOnly = await _tapLabel(tester, ['Submit', 'Save', 'Register', 'Pay', 'Apply', 'Continue']);
  if (submitOnly) {
    await _settle(tester, rounds: 3);
  }
  final created = await _createRecord(tester, sample, ['Submit', 'Save', 'Register', 'Pay', 'Apply', 'Continue']);
  final validationVisible = _text(tester).toLowerCase().contains('required') ||
      _text(tester).toLowerCase().contains('invalid') ||
      _text(tester).toLowerCase().contains('error');
  final passed = (submitOnly && validationVisible) || created['passed'] == true;
  return {'passed': passed, 'detail': passed ? null : 'no validation or successful submission'};
}

Future<Map<String, Object?>> _a11y(WidgetTester tester) async {
  var semantics = 0;
  for (final widget in tester.allWidgets) {
    if (widget is Semantics) semantics++;
  }
  return {'passed': semantics > 0 && _exception(tester) == null, 'detail': 'semantics nodes: $semantics'};
}

Future<Map<String, Object?>> _familyCheck(WidgetTester tester, String family, String sample, List<String> actions) async {
  switch (family) {
    case 'counter':
      return _counter(tester);
    case 'calculator':
      return _calculator(tester);
    case 'timer':
    case 'realtime':
    case 'async':
      return _timer(tester);
    case 'auth':
    case 'security':
      return _auth(tester, sample);
    case 'search':
      return _search(tester, sample);
    case 'settings':
    case 'i18n':
      return _settings(tester);
    case 'json':
      return _json(tester, sample);
    case 'export':
      return _export(tester, sample);
    case 'forms':
      return _form(tester, sample);
    case 'api':
      return _api(tester, sample);
    case 'a11y':
    case 'responsive':
      return _a11y(tester);
    case 'navigation':
    case 'multiscreen':
      return _navigation(tester, sample, actions);
    case 'repair':
    case 'performance':
      return {'passed': _exception(tester) == null, 'detail': 'source-level gate is evaluated separately'};
    case 'state':
    case 'workflow':
    case 'analytics':
    case 'crud':
    case 'notes':
    case 'todo':
    case 'storage':
    case 'expense':
    case 'database':
    case 'offline':
    default:
      return _createRecord(tester, sample, actions);
  }
}

void _emit(Map<String, Object?> payload) {
  stdout.writeln('FF_ACCEPTANCE_BEGIN');
  stdout.writeln(jsonEncode(payload));
  stdout.writeln('FF_ACCEPTANCE_END');
}

void main() {
  setUpAll(() {
    final file = File('acceptance.json');
    if (file.existsSync()) {
      _descriptor = jsonDecode(file.readAsStringSync()) as Map<String, dynamic>;
    }
  });

  testWidgets('FlutterForgeBench acceptance v2 ($taskId)', (tester) async {
    final checks = <String, Map<String, Object?>>{};
    final family = '${_descriptor['family'] ?? 'crud'}';
    final sample = '${_descriptor['sampleValue'] ?? 'Sample entry'}';
    final terms = _strings(_descriptor['visibleTerms']);
    final actions = <String>[
      if (_descriptor['primaryAction'] != null) '${_descriptor['primaryAction']}',
      'New', 'Add', 'Create', 'Submit', 'Save', 'Start', 'Book', 'Apply', 'Register',
      'Calculate', 'Evaluate', 'Convert', 'Import', 'Export', 'Run', 'Load', 'Search', 'Sign in',
    ];

    var booted = false;
    String? bootError;
    try {
      await app.boot();
      await _settle(tester, rounds: 6);
      booted = _exception(tester) == null;
      if (!booted) bootError = 'render exception during boot';
    } catch (error) {
      bootError = error.toString().split('\n').first;
    }
    checks['boot'] = {'passed': booted, 'detail': bootError};
    if (!booted) {
      _emit({'taskId': taskId, 'family': family, 'passed': false, 'checks': checks});
      return;
    }

    final missing = terms.where((term) => !_has(tester, term)).toList();
    checks['required_terms'] = {
      'passed': missing.isEmpty,
      'detail': missing.isEmpty ? null : 'missing: ${missing.join(", ")}',
    };

    try {
      checks['family_behavior'] = await _familyCheck(tester, family, sample, actions);
    } catch (error) {
      checks['family_behavior'] = {'passed': false, 'detail': 'interaction error: ${error.toString().split('\n').first}'};
    }

    for (final size in <Size>[const Size(390, 844), const Size(1440, 900)]) {
      final key = 'layout_${size.width.toInt()}x${size.height.toInt()}';
      try {
        await tester.binding.setSurfaceSize(size);
        await _settle(tester, rounds: 3);
        checks[key] = {'passed': _exception(tester) == null, 'detail': _exception(tester)};
      } catch (error) {
        checks[key] = {'passed': false, 'detail': error.toString().split('\n').first};
      }
    }
    await tester.binding.setSurfaceSize(null);

    final passed = checks.values.every((check) => check['passed'] == true);
    _emit({'taskId': taskId, 'family': family, 'passed': passed, 'checks': checks});
  });
}
