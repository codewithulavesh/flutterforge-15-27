import 'package:hive/hive.dart';

/// Part file directive for Hive adapter generation.
part 'habit.g.dart';

/// Hive TypeAdapter index for [Habit].
@HiveType(typeId: 0)
class Habit {
  /// Unique identifier (UUID v4 string).
  @HiveField(0)
  final String id;

  /// Display name of the habit.
  @HiveField(1)
  final String name;

  /// Optional description.
  @HiveField(2)
  final String? description;

  /// Accent color encoded as ARGB int.
  @HiveField(3)
  final int colorValue;

  /// Material icon code point.
  @HiveField(4)
  final int iconCodePoint;

  /// Icon font family (always 'MaterialIcons' for built-in icons).
  @HiveField(5)
  final String iconFontFamily;

  /// Sort order for drag-and-drop reordering.
  @HiveField(6)
  final int sortOrder;

  /// Whether the habit has been archived.
  @HiveField(7)
  final bool isArchived;

  /// Timestamp when the habit was created.
  @HiveField(8)
  final DateTime createdAt;

  const Habit({
    required this.id,
    required this.name,
    this.description,
    required this.colorValue,
    required this.iconCodePoint,
    this.iconFontFamily = 'MaterialIcons',
    this.sortOrder = 0,
    this.isArchived = false,
    required this.createdAt,
  });

  /// Returns a copy with the given fields replaced.
  Habit copyWith({
    String? id,
    String? name,
    String? description,
    int? colorValue,
    int? iconCodePoint,
    String? iconFontFamily,
    int? sortOrder,
    bool? isArchived,
    DateTime? createdAt,
  }) {
    return Habit(
      id: id ?? this.id,
      name: name ?? this.name,
      description: description ?? this.description,
      colorValue: colorValue ?? this.colorValue,
      iconCodePoint: iconCodePoint ?? this.iconCodePoint,
      iconFontFamily: iconFontFamily ?? this.iconFontFamily,
      sortOrder: sortOrder ?? this.sortOrder,
      isArchived: isArchived ?? this.isArchived,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is Habit &&
          runtimeType == other.runtimeType &&
          id == other.id &&
          name == other.name &&
          description == other.description &&
          colorValue == other.colorValue &&
          iconCodePoint == other.iconCodePoint &&
          iconFontFamily == other.iconFontFamily &&
          sortOrder == other.sortOrder &&
          isArchived == other.isArchived &&
          createdAt == other.createdAt;

  @override
  int get hashCode =>
      id.hashCode ^
      name.hashCode ^
      description.hashCode ^
      colorValue.hashCode ^
      iconCodePoint.hashCode ^
      iconFontFamily.hashCode ^
      sortOrder.hashCode ^
      isArchived.hashCode ^
      createdAt.hashCode;

  @override
  String toString() => 'Habit(id: $id, name: $name, sortOrder: $sortOrder)';
}

/// Result of streak computation for a habit.
class StreakResult {
  /// Current consecutive-day streak ending today (or yesterday if not checked in today).
  final int currentStreak;

  /// Longest consecutive-day streak ever recorded.
  final int longestStreak;

  /// Whether the habit has been checked in today.
  final bool isCheckedInToday;

  const StreakResult({
    this.currentStreak = 0,
    this.longestStreak = 0,
    this.isCheckedInToday = false,
  });

  @override
  String toString() =>
      'StreakResult(current: $currentStreak, longest: $longestStreak, today: $isCheckedInToday)';
}

/// Utility to compute streaks from a sorted list of check-in date strings (yyyy-MM-dd).
class StreakCalculator {
  StreakCalculator._();

  /// Compute [StreakResult] from a sorted list of ISO date strings.
  ///
  /// [checkInDates] should be sorted chronologically.
  /// [today] defaults to the current date (for testing, pass a fixed date).
  static StreakResult compute(
    List<String> checkInDates, {
    DateTime? today,
  }) {
    if (checkInDates.isEmpty) {
      return const StreakResult();
    }

    final now = today ?? DateTime.now();
    final todayDate = DateTime(now.year, now.month, now.day);

    // Parse all dates into DateTime objects.
    final dates = checkInDates
        .map(_parseDate)
        .where((d) => d != null)
        .cast<DateTime>()
        .toList()
      ..sort((a, b) => a.compareTo(b));

    if (dates.isEmpty) {
      return const StreakResult();
    }

    // Check if today is in the set.
    final todayStr = _formatDate(todayDate);
    final isCheckedInToday = checkInDates.contains(todayStr);

    // Compute current streak: walk backwards from today (or yesterday if not checked in today).
    final dateSet = dates.map(_formatDate).toSet();
    int currentStreak = 0;

    // Start from today or yesterday.
    DateTime cursor;
    if (isCheckedInToday) {
      cursor = todayDate;
    } else {
      cursor = todayDate.subtract(const Duration(days: 1));
      if (!dateSet.contains(_formatDate(cursor))) {
        // No streak if yesterday is not checked in.
        currentStreak = 0;
      }
    }

    while (dateSet.contains(_formatDate(cursor))) {
      currentStreak++;
      cursor = cursor.subtract(const Duration(days: 1));
    }

    // Compute longest streak in a single pass.
    int longestStreak = 1;
    int tempStreak = 1;
    for (int i = 1; i < dates.length; i++) {
      final diff = dates[i].difference(dates[i - 1]).inDays;
      if (diff == 1) {
        tempStreak++;
      } else {
        tempStreak = 1;
      }
      if (tempStreak > longestStreak) {
        longestStreak = tempStreak;
      }
    }

    return StreakResult(
      currentStreak: currentStreak,
      longestStreak: longestStreak,
      isCheckedInToday: isCheckedInToday,
    );
  }

  static DateTime? _parseDate(String dateStr) {
    try {
      final parts = dateStr.split('-');
      if (parts.length != 3) return null;
      return DateTime(
          int.parse(parts[0]), int.parse(parts[1]), int.parse(parts[2]));
    } catch (_) {
      return null;
    }
  }

  static String _formatDate(DateTime date) {
    return '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
  }
}
