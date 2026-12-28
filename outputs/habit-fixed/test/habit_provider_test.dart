import 'package:flutter_test/flutter_test.dart';
import 'package:uuid/uuid.dart';

import 'package:create_a_habit/models/habit.dart';
import 'package:create_a_habit/providers/habit_provider.dart';
import 'package:create_a_habit/services/hive_service.dart';

/// In-memory mock of [HiveService] for deterministic unit testing.
class MockHiveService extends Fake implements HiveService {
  final Map<String, Habit> _habits = {};
  final Map<String, List<String>> _checkIns = {};

  @override
  List<Habit> getAllHabits() => _habits.values.toList();

  @override
  Habit? getHabitById(String id) => _habits[id];

  @override
  Future<void> saveHabit(Habit habit) async {
    _habits[habit.id] = habit;
  }

  @override
  Future<void> deleteHabit(String id) async {
    _habits.remove(id);
    _checkIns.remove(id);
  }

  @override
  Future<void> setHabitArchived(String id, bool archived) async {
    final existing = _habits[id];
    if (existing != null) {
      _habits[id] = existing.copyWith(isArchived: archived);
    }
  }

  @override
  Future<void> updateSortOrders(List<String> orderedIds) async {
    for (int i = 0; i < orderedIds.length; i++) {
      final habit = _habits[orderedIds[i]];
      if (habit != null) {
        _habits[orderedIds[i]] = habit.copyWith(sortOrder: i);
      }
    }
  }

  @override
  Future<bool> toggleCheckIn(String habitId, String dateStr) async {
    final list = _checkIns.putIfAbsent(habitId, () => []);
    if (list.contains(dateStr)) {
      list.remove(dateStr);
      return false;
    } else {
      list.add(dateStr);
      list.sort();
      return true;
    }
  }

  @override
  List<String> getCheckInsForHabit(String habitId) {
    return List.unmodifiable(_checkIns[habitId] ?? []);
  }

  @override
  bool isCheckedIn(String habitId, String dateStr) {
    return _checkIns[habitId]?.contains(dateStr) ?? false;
  }

  @override
  int getCheckInCount(String habitId) {
    return _checkIns[habitId]?.length ?? 0;
  }

  /// Directly seed check-in dates for testing streak scenarios.
  void seedCheckIns(String habitId, List<String> dates) {
    _checkIns[habitId] = List.of(dates)..sort();
  }

  /// Directly seed a habit for testing.
  void seedHabit(Habit habit) {
    _habits[habit.id] = habit;
  }
}

void main() {
  late MockHiveService mockService;
  late HabitProvider provider;

  const testUuid = Uuid();

  setUp(() {
    mockService = MockHiveService();
    provider = HabitProvider(mockService);
  });

  group('HabitProvider CRUD', () {
    test('addHabit adds a habit with correct properties', () async {
      final habit = await provider.addHabit(
        name: 'Exercise',
        description: 'Daily workout',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532, // Icons.fitness_center
      );

      expect(habit.name, 'Exercise');
      expect(habit.description, 'Daily workout');
      expect(habit.colorValue, 0xFF7C3AED);
      expect(habit.sortOrder, 0);
      expect(habit.isArchived, false);
      expect(provider.habits.length, 1);
      expect(provider.activeHabits.length, 1);
    });

    test('addHabit increments sortOrder for subsequent habits', () async {
      await provider.addHabit(
        name: 'Read',
        colorValue: 0xFFEC4899,
        iconCodePoint: 0xe80c,
      );
      await provider.addHabit(
        name: 'Meditate',
        colorValue: 0xFF06B6D4,
        iconCodePoint: 0xe87b,
      );

      final habits = provider.habits;
      expect(habits[0].sortOrder, 0);
      expect(habits[1].sortOrder, 1);
    });

    test('updateHabit modifies name and description', () async {
      final habit = await provider.addHabit(
        name: 'Old Name',
        description: 'Old desc',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
      );

      await provider.updateHabit(
        id: habit.id,
        name: 'New Name',
        description: 'New desc',
      );

      final updated = provider.habits.firstWhere((h) => h.id == habit.id);
      expect(updated.name, 'New Name');
      expect(updated.description, 'New desc');
    });

    test('updateHabit with non-existent id does nothing', () async {
      await provider.updateHabit(id: 'nonexistent', name: 'Ghost');
      expect(provider.habits.isEmpty, true);
    });

    test('deleteHabit removes habit and check-ins', () async {
      final habit = await provider.addHabit(
        name: 'Delete Me',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
      );

      await provider.toggleCheckIn(habit.id, DateTime(2024, 1, 15));
      expect(provider.getCheckInCount(habit.id), 1);

      await provider.deleteHabit(habit.id);
      expect(provider.habits.isEmpty, true);
      expect(provider.getCheckInCount(habit.id), 0);
    });
  });

  group('HabitProvider Archive', () {
    test('archiveHabit sets isArchived to true', () async {
      final habit = await provider.addHabit(
        name: 'Archive Test',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
      );

      await provider.archiveHabit(habit.id);
      expect(provider.activeHabits.isEmpty, true);
      expect(provider.archivedHabits.length, 1);
      expect(provider.archivedCount, 1);
    });

    test('unarchiveHabit sets isArchived to false', () async {
      final habit = await provider.addHabit(
        name: 'Unarchive Test',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
      );

      await provider.archiveHabit(habit.id);
      await provider.unarchiveHabit(habit.id);
      expect(provider.activeHabits.length, 1);
      expect(provider.archivedHabits.isEmpty, true);
    });

    test('toggleShowArchived flips state', () {
      expect(provider.showArchived, false);
      provider.toggleShowArchived();
      expect(provider.showArchived, true);
      provider.toggleShowArchived();
      expect(provider.showArchived, false);
    });
  });

  group('HabitProvider Reorder', () {
    test('reorderHabits updates sortOrder correctly', () async {
      final h1 = await provider.addHabit(
        name: 'First',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
      );
      final h2 = await provider.addHabit(
        name: 'Second',
        colorValue: 0xFFEC4899,
        iconCodePoint: 0xe80c,
      );
      final h3 = await provider.addHabit(
        name: 'Third',
        colorValue: 0xFF06B6D4,
        iconCodePoint: 0xe87b,
      );

      // Reverse order
      await provider.reorderHabits([h3.id, h2.id, h1.id]);

      final habits = provider.activeHabits;
      expect(habits[0].id, h3.id);
      expect(habits[0].sortOrder, 0);
      expect(habits[1].id, h2.id);
      expect(habits[1].sortOrder, 1);
      expect(habits[2].id, h1.id);
      expect(habits[2].sortOrder, 2);
    });
  });

  group('HabitProvider Check-in', () {
    test('toggleCheckIn adds check-in for a date', () async {
      final habit = await provider.addHabit(
        name: 'Check-in Test',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
      );

      final date = DateTime(2024, 3, 15);
      final result = await provider.toggleCheckIn(habit.id, date);
      expect(result, true);
      expect(provider.isCheckedIn(habit.id, date), true);
      expect(provider.getCheckInCount(habit.id), 1);
    });

    test('toggleCheckIn removes existing check-in', () async {
      final habit = await provider.addHabit(
        name: 'Toggle Off',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
      );

      final date = DateTime(2024, 3, 15);
      await provider.toggleCheckIn(habit.id, date);
      final result = await provider.toggleCheckIn(habit.id, date);
      expect(result, false);
      expect(provider.isCheckedIn(habit.id, date), false);
    });
  });

  group('HabitProvider Streak', () {
    test('streak is zero with no check-ins', () async {
      final habit = await provider.addHabit(
        name: 'No Check-ins',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
      );

      final streak = provider.getStreakForDate(
        habit.id,
        DateTime(2024, 3, 15),
      );
      expect(streak.currentStreak, 0);
      expect(streak.longestStreak, 0);
      expect(streak.isCheckedInToday, false);
    });

    test('streak computes current consecutive days correctly', () {
      final habit = Habit(
        id: testUuid.v4(),
        name: 'Streak Test',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
        createdAt: DateTime(2024, 1, 1),
      );
      mockService.seedHabit(habit);

      // Seed 3 consecutive days ending on today (March 15)
      mockService.seedCheckIns(habit.id, [
        '2024-03-13',
        '2024-03-14',
        '2024-03-15',
      ]);

      final streak = provider.getStreakForDate(
        habit.id,
        DateTime(2024, 3, 15),
      );
      expect(streak.currentStreak, 3);
      expect(streak.isCheckedInToday, true);
    });

    test('streak resets to zero when today is missed and yesterday missed', () {
      final habit = Habit(
        id: testUuid.v4(),
        name: 'Broken Streak',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
        createdAt: DateTime(2024, 1, 1),
      );
      mockService.seedHabit(habit);

      // Check-ins on Mar 10-12, gap, today is Mar 15
      mockService.seedCheckIns(habit.id, [
        '2024-03-10',
        '2024-03-11',
        '2024-03-12',
      ]);

      final streak = provider.getStreakForDate(
        habit.id,
        DateTime(2024, 3, 15),
      );
      expect(streak.currentStreak, 0);
      expect(streak.longestStreak, 3);
    });

    test('streak continues if yesterday checked but not today', () {
      final habit = Habit(
        id: testUuid.v4(),
        name: 'Yesterday Streak',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
        createdAt: DateTime(2024, 1, 1),
      );
      mockService.seedHabit(habit);

      mockService.seedCheckIns(habit.id, [
        '2024-03-12',
        '2024-03-13',
        '2024-03-14',
      ]);

      final streak = provider.getStreakForDate(
        habit.id,
        DateTime(2024, 3, 15), // today
      );
      // Yesterday (Mar 14) is checked, so streak counts from yesterday
      expect(streak.currentStreak, 3);
      expect(streak.isCheckedInToday, false);
    });

    test('longest streak computed correctly with multiple gaps', () {
      final habit = Habit(
        id: testUuid.v4(),
        name: 'Multi-gap',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
        createdAt: DateTime(2024, 1, 1),
      );
      mockService.seedHabit(habit);

      mockService.seedCheckIns(habit.id, [
        '2024-03-01',
        '2024-03-02',
        '2024-03-03',
        '2024-03-04', // streak of 4
        '2024-03-07',
        '2024-03-08', // streak of 2
        '2024-03-10',
        '2024-03-11',
        '2024-03-12', // streak of 3
      ]);

      final streak = provider.getStreakForDate(
        habit.id,
        DateTime(2024, 3, 15),
      );
      expect(streak.longestStreak, 4);
    });
  });

  group('HabitProvider Weekly Data', () {
    test('getWeeklyData returns 7 days per active habit', () async {
      final habit = await provider.addHabit(
        name: 'Weekly Test',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
      );

      final monday = DateTime(2024, 3, 11); // A known Monday
      final weeklyData = provider.getWeeklyData(weekStart: monday);

      expect(weeklyData.length, 1);
      expect(weeklyData[0].habit.id, habit.id);
      expect(weeklyData[0].days.length, 7);
      // Verify dates are Monday through Sunday
      for (int i = 0; i < 7; i++) {
        expect(weeklyData[0].days[i].date.weekday, i + 1);
      }
    });

    test('getWeeklyData excludes archived habits', () async {
      final h1 = await provider.addHabit(
        name: 'Active',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
      );
      final h2 = await provider.addHabit(
        name: 'Archived',
        colorValue: 0xFFEC4899,
        iconCodePoint: 0xe80c,
      );

      await provider.archiveHabit(h2.id);

      final monday = DateTime(2024, 3, 11);
      final weeklyData = provider.getWeeklyData(weekStart: monday);

      expect(weeklyData.length, 1);
      expect(weeklyData[0].habit.id, h1.id);
    });

    test('getWeeklyData marks checked-in days correctly', () async {
      final habit = await provider.addHabit(
        name: 'Calendar Check',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
      );

      // Check in on Wednesday (March 13, 2024)
      mockService.seedCheckIns(habit.id, ['2024-03-13']);

      final monday = DateTime(2024, 3, 11);
      final weeklyData = provider.getWeeklyData(weekStart: monday);

      final wednesday = weeklyData[0].days[2]; // Index 2 = Wednesday
      expect(wednesday.isCheckedIn, true);
      expect(wednesday.dateString, '2024-03-13');

      final mondayDay = weeklyData[0].days[0];
      expect(mondayDay.isCheckedIn, false);
    });
  });

  group('HabitProvider loadHabits', () {
    test('loadHabits populates provider from service', () async {
      final habit = Habit(
        id: testUuid.v4(),
        name: 'Pre-loaded',
        colorValue: 0xFF7C3AED,
        iconCodePoint: 0xe532,
        createdAt: DateTime(2024, 1, 1),
      );
      mockService.seedHabit(habit);

      expect(provider.isLoaded, false);
      await provider.loadHabits();
      expect(provider.isLoaded, true);
      expect(provider.habits.length, 1);
      expect(provider.habits.first.name, 'Pre-loaded');
    });
  });

  group('HabitProvider parseDate', () {
    test('parseDate correctly parses valid date string', () {
      final result = HabitProvider.parseDate('2024-03-15');
      expect(result, DateTime(2024, 3, 15));
    });

    test('parseDate returns null for invalid string', () {
      expect(HabitProvider.parseDate('invalid'), null);
      expect(HabitProvider.parseDate('2024-13'), null);
      expect(HabitProvider.parseDate(''), null);
    });
  });
}
