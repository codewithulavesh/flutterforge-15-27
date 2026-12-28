import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:create_a_habit/providers/habit_provider.dart';
import 'package:create_a_habit/services/hive_service.dart';

void main() {
  test('Hive round trip preserves habit metadata, history and archive status',
      () async {
    final dir = await Directory.systemTemp.createTemp('journal');
    final store = HiveService.instance;
    addTearDown(() async {
      await store.close();
      await dir.delete(recursive: true);
    });
    await store.init(directory: dir.path);
    final provider = HabitProvider(store);
    await provider.loadHabits();
    final h = await provider.addHabit(
        name: 'Reading',
        description: 'One page',
        colorValue: 0xff00bb88,
        iconCodePoint: 42);
    await provider.toggleCheckIn(h.id, DateTime(2026, 1, 3));
    await provider.archiveHabit(h.id);
    await store.close();
    await store.init(directory: dir.path);
    final reopened = HabitProvider(store);
    await reopened.loadHabits();
    expect(reopened.activeHabits, isEmpty);
    expect(reopened.archivedHabits.single, h.copyWith(isArchived: true));
    expect(reopened.getCheckInsForHabit(h.id), ['2026-01-03']);
  });
}
