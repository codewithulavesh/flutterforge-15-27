// Evaluator-authored contract for explicitly specified 0,+1,-1 behavior.
// Copy beside app_bootstrap.dart; bootstrap exports start() for the app entrypoint.
// This contract is supplied but was NOT executed in the restricted authoring environment.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'app_bootstrap.dart' as app;
void main() {
 testWidgets('counter numeric state follows increment and decrement', (tester) async {
  await app.start();
  await tester.pumpAndSettle();
  // A task-specific adapter must identify the actual display, not all page text.
  final display=find.byKey(const ValueKey('counter-value'));
  String value() => tester.widget<Text>(display).data!;
  expect(display, findsOneWidget);
  expect(value(), '0');
  await tester.tap(find.byTooltip('Increment').hitTestable());
  await tester.pumpAndSettle();
  expect(value(), '1');
  await tester.tap(find.byTooltip('Decrement').hitTestable());
  await tester.pumpAndSettle();
  expect(value(), '0');
 });
}
