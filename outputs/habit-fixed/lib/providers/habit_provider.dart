import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../models/habit.dart';
import '../services/hive_service.dart';

/// Data class representing a single day in the weekly calendar grid.
class WeeklyDayData {
  /// The date for this day.
  final DateTime date;

  /// ISO date string (yyyy-MM-dd) for storage lookups.
  final String dateString;

  /// Whether this day is checked in for the habit.
  final bool isCheckedIn;

  /// Whether this date is in the future.
  final bool isFuture;

  /// Whether this date is today.
  final bool isToday;

  const WeeklyDayData({
    required this.date,
    required this.dateString,
    required this.isCheckedIn,
    required this.isFuture,
    required this.isToday,
  });
}

/// Data class representing a habit row in the weekly calendar.
class WeeklyHabitData {
  /// The habit associated with this row.
  final Habit habit;

  /// Seven day entries for Monday through Sunday.
  final List<WeeklyDayData> days;

  const WeeklyHabitData({
    required this.habit,
    required this.days,
  });
}

/// [ChangeNotifier] that manages the habit list, check-in records, and
/// computed streaks. All persistence is delegated to [HiveService].
class HabitProvider extends ChangeNotifier {
  final HiveService _hiveService;
  static const Uuid _uuid = Uuid();

  List<Habit> _habits = [];
  bool _showArchived = false;

  /// Whether the provider has completed initial data loading.
  bool _loaded = false;

  HabitProvider(this._hiveService);

  // ─── Getters ──────────────────────────────────────────────────────────────

  /// All habits (including archived if [_showArchived] is true).
  List<Habit> get habits => List.unmodifiable(_habits);

  /// Whether the archive filter is active.
  bool get showArchived => _showArchived;

  /// Whether data has been loaded from Hive.
  bool get isLoaded => _loaded;

  /// Active (non-archived) habits sorted by [Habit.sortOrder].
  List<Habit> get activeHabits {
    final habits = _habits.where((h) => !h.isArchived).toList();
    habits.sort((a, b) => a.sortOrder.compareTo(b.sortOrder));
    return habits;
  }

  /// Archived habits sorted by [Habit.sortOrder].
  List<Habit> get archivedHabits {
    final habits = _habits.where((h) => h.isArchived).toList();
    habits.sort((a, b) => a.sortOrder.compareTo(b.sortOrder));
    return habits;
  }

  /// Number of archived habits.
  int get archivedCount => _habits.where((h) => h.isArchived).length;

  // ─── Initialization ───────────────────────────────────────────────────────

  /// Load all habits from Hive into memory.
  Future<void> loadHabits() async {
    _habits = _hiveService.getAllHabits();
    _loaded = true;
    notifyListeners();
  }

  // ─── Archive Filter ───────────────────────────────────────────────────────

  /// Toggle between showing active and archived habits.
  void toggleShowArchived() {
    _showArchived = !_showArchived;
    notifyListeners();
  }

  /// Set the archive filter explicitly.
  void setShowArchived(bool show) {
    if (_showArchived != show) {
      _showArchived = show;
      notifyListeners();
    }
  }

  // ─── Habit CRUD ───────────────────────────────────────────────────────────

  /// Create a new habit with the given properties.
  ///
  /// Returns the newly created [Habit].
  Future<Habit> addHabit({
    required String name,
    String? description,
    required int colorValue,
    required int iconCodePoint,
    String iconFontFamily = 'MaterialIcons',
  }) async {
    final currentOrder = _habits.isEmpty
        ? 0
        : _habits.map((h) => h.sortOrder).reduce((a, b) => a > b ? a : b) + 1;

    final habit = Habit(
      id: _uuid.v4(),
      name: name,
      description: description,
      colorValue: colorValue,
      iconCodePoint: iconCodePoint,
      iconFontFamily: iconFontFamily,
      sortOrder: currentOrder,
      createdAt: DateTime.fromMillisecondsSinceEpoch(
          DateTime.now().millisecondsSinceEpoch),
    );

    await _hiveService.saveHabit(habit);
    _habits.add(habit);
    notifyListeners();
    return habit;
  }

  /// Update an existing habit. Looks up by [id] and persists changes.
  Future<void> updateHabit({
    required String id,
    String? name,
    String? description,
    int? colorValue,
    int? iconCodePoint,
    String? iconFontFamily,
  }) async {
    final existing = _hiveService.getHabitById(id);
    if (existing == null) return;

    final updated = existing.copyWith(
      name: name,
      description: description,
      colorValue: colorValue,
      iconCodePoint: iconCodePoint,
      iconFontFamily: iconFontFamily,
    );

    await _hiveService.saveHabit(updated);
    final index = _habits.indexWhere((h) => h.id == id);
    if (index >= 0) {
      _habits[index] = updated;
    }
    notifyListeners();
  }

  /// Delete a habit and all its check-in records.
  Future<void> deleteHabit(String id) async {
    await _hiveService.deleteHabit(id);
    _habits.removeWhere((h) => h.id == id);
    notifyListeners();
  }

  /// Archive or unarchive a habit by [id].
  Future<void> setHabitArchived(String id, bool archived) async {
    await _hiveService.setHabitArchived(id, archived);
    final index = _habits.indexWhere((h) => h.id == id);
    if (index >= 0) {
      _habits[index] = _habits[index].copyWith(isArchived: archived);
    }
    notifyListeners();
  }

  /// Convenience alias for archiving.
  Future<void> archiveHabit(String id) => setHabitArchived(id, true);

  /// Convenience alias for unarchiving.
  Future<void> unarchiveHabit(String id) => setHabitArchived(id, false);

  /// Reorder habits based on a new ordering of habit IDs.
  ///
  /// The position in [orderedIds] becomes the new [Habit.sortOrder].
  Future<void> reorderHabits(List<String> orderedIds) async {
    await _hiveService.updateSortOrders(orderedIds);

    // Update in-memory models.
    final reorderedHabits = <Habit>[];
    for (int i = 0; i < orderedIds.length; i++) {
      final habit = _habits.firstWhere((h) => h.id == orderedIds[i]);
      reorderedHabits.add(habit.copyWith(sortOrder: i));
    }

    // Append any habits not in the orderedIds list (e.g. archived ones).
    for (final habit in _habits) {
      if (!orderedIds.contains(habit.id)) {
        reorderedHabits.add(habit);
      }
    }

    _habits = reorderedHabits;
    notifyListeners();
  }

  // ─── Check-in Operations ──────────────────────────────────────────────────

  /// Toggle the check-in for [habitId] on [date].
  ///
  /// Returns `true` if the check-in was added, `false` if it was removed.
  Future<bool> toggleCheckIn(String habitId, DateTime date) async {
    final dateStr = _formatDate(date);
    final isCheckedIn = await _hiveService.toggleCheckIn(habitId, dateStr);
    notifyListeners();
    return isCheckedIn;
  }

  /// Convenience method to toggle check-in for today.
  Future<bool> toggleTodayCheckIn(String habitId) async {
    return toggleCheckIn(habitId, DateTime.now());
  }

  /// Get the sorted list of check-in date strings for a habit.
  List<String> getCheckInsForHabit(String habitId) {
    return _hiveService.getCheckInsForHabit(habitId);
  }

  /// Check if a specific date has a check-in for a habit.
  bool isCheckedIn(String habitId, DateTime date) {
    return _hiveService.isCheckedIn(habitId, _formatDate(date));
  }

  /// Get the total number of check-ins for a habit.
  int getCheckInCount(String habitId) {
    return _hiveService.getCheckInCount(habitId);
  }

  // ─── Streak Computation ───────────────────────────────────────────────────

  /// Compute the [StreakResult] for a habit.
  StreakResult getStreak(String habitId) {
    final checkIns = getCheckInsForHabit(habitId);
    return StreakCalculator.compute(checkIns);
  }

  /// Get the streak for a habit on a specific date (useful for testing).
  StreakResult getStreakForDate(String habitId, DateTime date) {
    final checkIns = getCheckInsForHabit(habitId);
    return StreakCalculator.compute(checkIns, today: date);
  }

  // ─── Weekly Calendar Data ─────────────────────────────────────────────────

  /// Build weekly calendar data for all active habits for the week starting
  /// on [weekStart] (assumed to be a Monday).
  ///
  /// Returns a list of [WeeklyHabitData], one per active habit, each
  /// containing 7 [WeeklyDayData] entries (Mon–Sun).
  List<WeeklyHabitData> getWeeklyData({DateTime? weekStart}) {
    final monday = weekStart ?? _getMondayOfWeek(DateTime.now());
    final today = DateTime.now();
    final todayDate = DateTime(today.year, today.month, today.day);

    final result = <WeeklyHabitData>[];

    for (final habit in activeHabits) {
      final checkIns = getCheckInsForHabit(habit.id).toSet();
      final days = <WeeklyDayData>[];

      for (int i = 0; i < 7; i++) {
        final date = monday.add(Duration(days: i));
        final dateStr = _formatDate(date);
        final dayDate = DateTime(date.year, date.month, date.day);

        days.add(WeeklyDayData(
          date: date,
          dateString: dateStr,
          isCheckedIn: checkIns.contains(dateStr),
          isFuture: dayDate.isAfter(todayDate),
          isToday: dayDate == todayDate,
        ));
      }

      result.add(WeeklyHabitData(habit: habit, days: days));
    }

    return result;
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────

  /// Format a [DateTime] as an ISO date string (yyyy-MM-dd).
  static String _formatDate(DateTime date) {
    return '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
  }

  /// Get the Monday of the week containing [date].
  static DateTime _getMondayOfWeek(DateTime date) {
    final d = DateTime(date.year, date.month, date.day);
    final weekday = d.weekday; // Monday = 1, Sunday = 7
    return d.subtract(Duration(days: weekday - 1));
  }

  /// Parse an ISO date string back to a [DateTime].
  static DateTime? parseDate(String dateStr) {
    try {
      final parts = dateStr.split('-');
      if (parts.length != 3) return null;
      return DateTime(
        int.parse(parts[0]),
        int.parse(parts[1]),
        int.parse(parts[2]),
      );
    } catch (_) {
      return null;
    }
  }
}
