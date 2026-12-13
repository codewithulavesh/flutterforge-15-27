// Independent acceptance suite for FlutterForgeBench.
//
// This file is written and maintained by the evaluators, not by FlutterForge.
// It is copied next to the produced application with two substitutions:
//   __APP_PACKAGE__  -> the Dart package name declared in the application pubspec
//   __TASK_ID__      -> the benchmark task identifier
//
// The suite implements requirement-level acceptance criteria as data: the
// descriptor `acceptance.json` (written from the task text by the evaluators)
// supplies the expected visible terms, the sample value to enter and the
// labels that may denote the primary action. Every assertion is a black-box
// interaction through the widget tree; no implementation file other than the
// application entry point is imported.
//
// Results are emitted as one JSON object per line between the markers
// FF_ACCEPTANCE_BEGIN / FF_ACCEPTANCE_END on stdout.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:__APP_PACKAGE__/main.dart' as target;

const String taskId = '__TASK_ID__';

Map<String, dynamic> _descriptor = const {};

List<String> _stringList(Object? value) =>
    value is List ? value.map((item) => '$item').toList() : <String>[];

/// All rendered text, used for requirement-term matching.
String _visibleText(WidgetTester tester) {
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

bool _hasText(WidgetTester tester, String needle) =>
    _visibleText(tester).toLowerCase().contains(needle.toLowerCase());

/// Widgets that can carry a tap gesture, including subclasses of the Material
/// button families (`find.byType` matches exact runtime types only).
final Finder _tappable = find.byWidgetPredicate(
  (widget) =>
      widget is ButtonStyleButton ||
      widget is IconButton ||
      widget is FloatingActionButton ||
      widget is ListTile ||
      widget is InkWell,
);

String _widgetLabel(Widget widget) {
  if (widget is IconButton) {
    final icon = widget.icon;
    if (icon is Icon) return icon.semanticLabel ?? '';
    return '';
  }
  if (widget is ListTile) {
    final title = widget.title;
    return title is Text ? (title.data ?? '') : '';
  }
  return '';
}

/// Labels that belong to the widget itself or to its descendants.
List<String> _labelsOf(WidgetTester tester, Finder widgetFinder) {
  final labels = <String>[];
  final own = _widgetLabel(tester.widget(widgetFinder));
  if (own.isNotEmpty) labels.add(own);
  final descendants = find.descendant(of: widgetFinder, matching: find.byType(Text));
  for (final element in descendants.evaluate()) {
    final widget = element.widget;
    if (widget is Text && widget.data != null) labels.add(widget.data!);
  }
  return labels;
}

/// Finds the control that submits the current form. The search prefers controls
/// that appear late in the tree, because a pushed route renders after the shell.
Finder? _findSubmit(WidgetTester tester, List<String> labels) {
  Finder? fallback;
  final candidates = _tappable.evaluate().toList();
  for (final element in candidates) {
    final finder = find.byElementPredicate((candidate) => identical(candidate, element));
    final own = _labelsOf(tester, finder);
    final matches = own.any((label) => labels.any((wanted) => label.toLowerCase().contains(wanted.toLowerCase())));
    if (matches) fallback = finder;
  }
  return fallback;
}

/// Satisfy required selection controls the way a user would: open each
/// drop-down and choose the first option, then accept the suggested value of
/// every required date field. Bounded so a malformed screen cannot loop.
Future<void> _fillRequiredSelections(WidgetTester tester) async {
  final dropdowns = find
      .byWidgetPredicate((widget) => widget.runtimeType.toString().contains('DropdownButtonFormField'))
      .evaluate()
      .length;
  for (var index = 0; index < dropdowns; index++) {
    final dropdown = find
        .byWidgetPredicate((widget) => widget.runtimeType.toString().contains('DropdownButtonFormField'))
        .at(index);
    if (dropdown.evaluate().isEmpty) continue;
    await tester.ensureVisible(dropdown);
    await tester.pump();
    await tester.tap(dropdown, warnIfMissed: false);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    final options = find.byWidgetPredicate((widget) => widget is DropdownMenuItem);
    if (options.evaluate().isEmpty) continue;
    await tester.tap(options.first, warnIfMissed: false);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
  }
  for (var round = 0; round < 5; round++) {
    final unset = find.text('Not set');
    if (unset.evaluate().isEmpty) break;
    final tile = find.ancestor(of: unset.first, matching: find.byType(ListTile));
    if (tile.evaluate().isEmpty) break;
    await tester.ensureVisible(tile.first);
    await tester.pump();
    await tester.tap(tile.first, warnIfMissed: false);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    final confirm = find.text('OK');
    if (confirm.evaluate().isNotEmpty) {
      await tester.tap(confirm.first, warnIfMissed: false);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
    }
  }
}

Future<void> _settle(WidgetTester tester) async {
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 300));
  await tester.pump(const Duration(seconds: 1));
}

String? _exception(WidgetTester tester) {
  final error = tester.takeException();
  if (error == null) return null;
  final text = error.toString();
  return text.length > 400 ? text.substring(0, 400) : text;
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

  testWidgets('FlutterForgeBench acceptance ($taskId)', (tester) async {
    final checks = <String, Map<String, Object?>>{};
    final visibleTerms = _stringList(_descriptor['visibleTerms']);
    final sampleValue = '${_descriptor['sampleValue'] ?? 'Sample entry'}';
    final primaryLabels = <String>[
      if (_descriptor['primaryAction'] != null) '${_descriptor['primaryAction']}',
      ..._stringList(_descriptor['primaryLabels']),
    ];

    var booted = false;
    String? bootError;
    try {
      target.main();
      await _settle(tester);
      booted = _exception(tester) == null;
      if (!booted) bootError = 'render exception during boot';
    } catch (error) {
      bootError = error.toString();
    }
    checks['boot'] = {'passed': booted, 'detail': bootError};
    if (!booted) {
      _emit({'taskId': taskId, 'passed': false, 'checks': checks});
      return;
    }

    // 1. Requirement terms are present in the rendered interface.
    final missing = visibleTerms.where((term) => !_hasText(tester, term)).toList();
    checks['required_terms'] = {
      'passed': missing.isEmpty,
      'detail': missing.isEmpty ? null : 'missing: ${missing.join(", ")}',
    };

    // 2. Reach an input control, preferring one that the primary action opened.
    final before = find.byType(TextField).evaluate().toSet();
    Finder? textField;
    if (before.isNotEmpty) {
      textField = find.byType(TextField).first;
    } else {
      final opener = _findSubmit(tester, [...primaryLabels, 'New', 'Add', 'Create', '+']);
      if (opener != null) {
        await tester.tap(opener, warnIfMissed: false);
        await _settle(tester);
        final after = find.byType(TextField).evaluate().toList();
        final fresh = after.where((element) => !before.contains(element)).toList();
        if (fresh.isNotEmpty) {
          final target = fresh.first;
          textField = find.byElementPredicate((candidate) => identical(candidate, target));
        } else if (after.isNotEmpty) {
          textField = find.byType(TextField).first;
        }
      }
    }
    checks['input_control'] = {
      'passed': textField != null,
      'detail': textField == null ? 'no text field reachable' : null,
    };

    // 3. Create-and-observe: the entered value must become visible.
    var created = false;
    String? createDetail;
    if (textField != null) {
      try {
        await tester.enterText(textField, sampleValue);
        await tester.pump();
        await _fillRequiredSelections(tester);
        final submit = _findSubmit(tester, primaryLabels);
        if (submit == null) {
          createDetail = 'no submit control for labels $primaryLabels';
        } else {
          await tester.ensureVisible(submit);
          await tester.pump();
          await tester.tap(submit, warnIfMissed: false);
          await _settle(tester);
          created = _hasText(tester, sampleValue);
          if (!created) createDetail = 'value "$sampleValue" not visible after submit';
        }
      } catch (error) {
        createDetail = error.toString();
      }
    } else {
      createDetail = 'skipped: no input control';
    }
    checks['create_and_observe'] = {'passed': created, 'detail': createDetail};

    // 4. Responsive rendering: no render exception at phone and desktop sizes.
    for (final size in <Size>[const Size(390, 844), const Size(1440, 900)]) {
      final key = 'layout_${size.width.toInt()}x${size.height.toInt()}';
      try {
        await tester.binding.setSurfaceSize(size);
        await _settle(tester);
        final error = _exception(tester);
        checks[key] = {'passed': error == null, 'detail': error};
      } catch (error) {
        checks[key] = {'passed': false, 'detail': error.toString()};
      }
    }
    await tester.binding.setSurfaceSize(null);

    final passed = checks.values.every((check) => check['passed'] == true);
    _emit({'taskId': taskId, 'passed': passed, 'checks': checks});
  });
}
