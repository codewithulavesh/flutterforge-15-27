import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/material.dart';
import 'package:tallymint/main.dart';

void main() {
  testWidgets('launch, count and reset on a narrow phone', (tester) async {
    await tester.binding.setSurfaceSize(const Size(320, 568));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const TallyMintApp());
    expect(find.text('0'), findsOneWidget);
    for (final value in ['1', '2']) {
      await tester.tap(find.text('Add one'));
      await tester.pumpAndSettle();
      expect(find.text(value), findsOneWidget);
    }
    await tester.tap(find.text('Reset'));
    await tester.pumpAndSettle();
    expect(find.text('0'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
