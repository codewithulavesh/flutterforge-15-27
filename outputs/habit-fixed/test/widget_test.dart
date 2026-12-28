import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:create_a_habit/app.dart';
import 'package:create_a_habit/providers/habit_provider.dart';
import 'habit_provider_test.dart' show MockHiveService;

void main() {
  for (final width in [360.0, 1000.0]) {
    testWidgets(
        'journal at $width supports creating, checking, browsing, editing and deleting',
        (t) async {
      t.view.physicalSize = Size(width, 760);
      t.view.devicePixelRatio = 1;
      addTearDown(t.view.resetPhysicalSize);
      addTearDown(t.view.resetDevicePixelRatio);
      final p = HabitProvider(MockHiveService());
      await p.loadHabits();
      await t.pumpWidget(JournalApp(habits: p));
      Future<void> tap(Finder f) async {
        await t.tap(f);
        await t.pumpAndSettle();
      }

      await tap(find.text('Create Habit'));
      await t.enterText(find.byType(TextFormField).first, 'Walk');
      await tap(find.text('Save'));
      expect(p.activeHabits.single.name, 'Walk');
      await tap(find.byIcon(Icons.add_rounded).first);
      expect(p.getStreak(p.habits.single.id).currentStreak, 1);
      await tap(find.byTooltip('Weekly calendar'));
      await tap(find.byTooltip('Previous week'));
      await tap(find.byTooltip('Next week'));
      await t.pageBack();
      await t.pumpAndSettle();
      await tap(find.text('Walk'));
      await tap(find.byTooltip('Edit habit'));
      await t.enterText(find.byType(TextFormField).first, 'Read');
      await tap(find.text('Save'));
      await tap(find.byTooltip('Archive'));
      expect(p.archivedCount, 1);
      await tap(find.text('Archive'));
      await tap(find.text('Read'));
      await tap(find.byTooltip('Delete habit'));
      await tap(find.text('Cancel'));
      expect(p.habits.length, 1);
      await tap(find.byTooltip('Delete habit'));
      await tap(find.text('Delete'));
      expect(p.habits, isEmpty);
    });
  }
}
