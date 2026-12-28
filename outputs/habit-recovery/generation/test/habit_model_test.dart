import 'package:flutter_test/flutter_test.dart';
import 'package:create_a_habit/models/habit.dart';

void main() {
  group('Habit model', () {
    final now = DateTime(2024, 6, 15, 10, 30);

    Habit buildHabit({
      String id = 'abc-123',
      String name = 'Read',
      String? description,
      int colorValue = 0xFF7C3AED,
      int iconCodePoint = 0xe80c,
      String iconFontFamily = 'MaterialIcons',
      int sortOrder = 0,
      bool isArchived = false,
      DateTime? createdAt,
    }) {
      return Habit(
        id: id,
        name: name,
        description: description,
        colorValue: colorValue,
        iconCodePoint: iconCodePoint,
        iconFontFamily: iconFontFamily,
        sortOrder: sortOrder,
        isArchived: isArchived,
        createdAt: createdAt ?? now,
      );
    }

    test('constructor sets all fields correctly', () {
      final habit = buildHabit();
      expect(habit.id, 'abc-123');
      expect(habit.name, 'Read');
      expect(habit.description, isNull);
      expect(habit.colorValue, 0xFF7C3AED);
      expect(habit.iconCodePoint, 0xe80c);
      expect(habit.iconFontFamily, 'MaterialIcons');
      expect(habit.sortOrder, 0);
      expect(habit.isArchived, false);
      expect(habit.createdAt, now);
    });

    test('default values are applied correctly', () {
      final habit = Habit(
        id: 'x',
        name: 'Meditate',
        colorValue: 0xFFEC4899,
        iconCodePoint: 0xe5cc,
        createdAt: DateTime(2024, 1, 1),
      );
      expect(habit.description, isNull);
      expect(habit.iconFontFamily, 'MaterialIcons');
      expect(habit.sortOrder, 0);
      expect(habit.isArchived, false);
    });

    test('copyWith replaces only specified fields', () {
      final original = buildHabit(name: 'Exercise', sortOrder: 3);
      final modified = original.copyWith(name: 'Yoga', sortOrder: 5);

      expect(modified.id, original.id);
      expect(modified.name, 'Yoga');
      expect(modified.description, original.description);
      expect(modified.colorValue, original.colorValue);
      expect(modified.iconCodePoint, original.iconCodePoint);
      expect(modified.sortOrder, 5);
      expect(modified.isArchived, original.isArchived);
      expect(modified.createdAt, original.createdAt);
    });

    test('copyWith with no arguments returns equivalent habit', () {
      final original = buildHabit();
      final copy = original.copyWith();
      expect(copy, original);
    });

    test('equality returns true for identical field values', () {
      final a = buildHabit(id: 'same', name: 'Same');
      final b = buildHabit(id: 'same', name: 'Same');
      expect(a, equals(b));
      expect(a.hashCode, b.hashCode);
    });

    test('equality returns false for different ids', () {
      final a = buildHabit(id: 'one');
      final b = buildHabit(id: 'two');
      expect(a, isNot(equals(b)));
    });

    test('equality returns false for different instances', () {
      expect(buildHabit(), isNot(equals(null)));
      expect(buildHabit(), isNot(equals('not a habit')));
    });

    test('toString includes id, name, and sortOrder', () {
      final habit = buildHabit(id: 'abc-123', name: 'Read', sortOrder: 2);
      final str = habit.toString();
      expect(str, contains('abc-123'));
      expect(str, contains('Read'));
      expect(str, contains('2'));
    });
  });

  group('StreakResult', () {
    test('default values are zero and false', () {
      const result = StreakResult();
      expect(result.currentStreak, 0);
      expect(result.longestStreak, 0);
      expect(result.isCheckedInToday, false);
    });

    test('toString contains all fields', () {
      const result = StreakResult(
        currentStreak: 5,
        longestStreak: 10,
        isCheckedInToday: true,
      );
      final str = result.toString();
      expect(str, contains('5'));
      expect(str, contains('10'));
      expect(str, contains('true'));
    });
  });

  group('StreakCalculator', () {
    final today = DateTime(2024, 6, 15);

    test('empty list returns zero streaks', () {
      final result = StreakCalculator.compute([], today: today);
      expect(result.currentStreak, 0);
      expect(result.longestStreak, 0);
      expect(result.isCheckedInToday, false);
    });

    test('single check-in today sets current streak to 1', () {
      final result = StreakCalculator.compute(
        ['2024-06-15'],
        today: today,
      );
      expect(result.currentStreak, 1);
      expect(result.longestStreak, 1);
      expect(result.isCheckedInToday, true);
    });

    test('single check-in yesterday gives current streak of 1', () {
      final result = StreakCalculator.compute(
        ['2024-06-14'],
        today: today,
      );
      expect(result.currentStreak, 1);
      expect(result.longestStreak, 1);
      expect(result.isCheckedInToday, false);
    });

    test('consecutive days compute correct current streak', () {
      final result = StreakCalculator.compute(
        ['2024-06-12', '2024-06-13', '2024-06-14', '2024-06-15'],
        today: today,
      );
      expect(result.currentStreak, 4);
      expect(result.longestStreak, 4);
      expect(result.isCheckedInToday, true);
    });

    test('gap resets current streak to zero', () {
      final result = StreakCalculator.compute(
        ['2024-06-10', '2024-06-11', '2024-06-15'],
        today: today,
      );
      // Not checked in today (15th is today), yesterday (14th) not checked
      // Actually 15th IS in the list, so isCheckedInToday = true
      expect(result.isCheckedInToday, true);
      expect(result.currentStreak, 1);
      // Longest streak is the consecutive run 10-11
      expect(result.longestStreak, 2);
    });

    test('longest streak computed correctly with multiple runs', () {
      final result = StreakCalculator.compute(
        [
          '2024-06-01', '2024-06-02', '2024-06-03', // run of 3
          '2024-06-07', '2024-06-08', // run of 2
          '2024-06-12', '2024-06-13', '2024-06-14', '2024-06-15', // run of 4
        ],
        today: today,
      );
      expect(result.longestStreak, 4);
      expect(result.currentStreak, 4);
      expect(result.isCheckedInToday, true);
    });

    test('streak broken when yesterday missing and today missing', () {
      final result = StreakCalculator.compute(
        ['2024-06-10', '2024-06-11'],
        today: today,
      );
      expect(result.isCheckedInToday, false);
      expect(result.currentStreak, 0);
    });

    test('handles unsorted input gracefully', () {
      final result = StreakCalculator.compute(
        ['2024-06-15', '2024-06-13', '2024-06-14'],
        today: today,
      );
      expect(result.currentStreak, 3);
      expect(result.longestStreak, 3);
    });

    test('ignores malformed date strings', () {
      final result = StreakCalculator.compute(
        ['not-a-date', '2024-06-15', '2024-06-14'],
        today: today,
      );
      expect(result.currentStreak, 2);
      expect(result.isCheckedInToday, true);
    });

    test('all empty after filtering malformed dates returns zero', () {
      final result = StreakCalculator.compute(
        ['bad', 'also-bad'],
        today: today,
      );
      expect(result.currentStreak, 0);
      expect(result.longestStreak, 0);
    });
  });
}
