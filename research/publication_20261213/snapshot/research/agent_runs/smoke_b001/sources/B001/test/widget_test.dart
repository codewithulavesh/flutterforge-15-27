import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:tasks_app/main.dart' as app;

void main() {
  testWidgets('Primary workflow on a phone', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    SharedPreferences.setMockInitialValues({});
    await app.main();
    await tester.pumpAndSettle();
    Future<void> tap(String label) async {
      final target = find.text(label).first;
      await tester.ensureVisible(target);
      await tester.pumpAndSettle();
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    Future<void> enter(String value) async {
      await tester.enterText(find.byType(TextField).first, value);
      await tester.pump();
    }

    await enter('1111');
    await tap('Sign in');
    // Empty state is visible here.
    await tester.enterText(find.byType(TextField).at(2), 'Review');
    await tap('Assign to Ravi');
    expect(find.text('Ravi · Open'), findsOneWidget);
    await tap('Done');
    expect(find.text('Ravi · Done'), findsOneWidget);
  });
}
