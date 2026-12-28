import 'package:hive_flutter/hive_flutter.dart';

import '../models/habit.dart';

/// Singleton service to initialize Hive, open boxes, register adapters,
/// and provide CRUD accessors for habits and check-ins.
class HiveService {
  HiveService._();

  static final HiveService instance = HiveService._();

  static const String habitsBoxName = 'habitsBox';
  static const String checkInsBoxName = 'checkInsBox';

  Box<Habit>? _habitsBox;
  Box<Map>? _checkInsBox;

  /// Get the habits box.
  Box<Habit> get habitsBox {
    assert(
        _habitsBox != null, 'HiveService not initialized. Call init() first.');
    return _habitsBox!;
  }

  /// Get the check-ins box.
  Box<Map> get checkInsBox {
    assert(_checkInsBox != null,
        'HiveService not initialized. Call init() first.');
    return _checkInsBox!;
  }

  /// Initialize Hive, register adapters, and open boxes.
  Future<void> init({String? directory}) async {
    if (directory == null) {
      await Hive.initFlutter();
    } else {
      Hive.init(directory);
    }

    // Register adapters
    if (!Hive.isAdapterRegistered(0)) {
      Hive.registerAdapter(HabitAdapter());
    }

    _habitsBox = await Hive.openBox<Habit>(habitsBoxName);
    _checkInsBox = await Hive.openBox<Map>(checkInsBoxName);
  }

  // ─── Habit CRUD ───────────────────────────────────────────────────────────

  /// Get all habits sorted by sortOrder.
  List<Habit> getAllHabits() {
    final habits = _habitsBox!.values.toList();
    habits.sort((a, b) => a.sortOrder.compareTo(b.sortOrder));
    return habits;
  }

  /// Get all active (non-archived) habits sorted by sortOrder.
  List<Habit> getActiveHabits() {
    final habits = _habitsBox!.values.where((h) => !h.isArchived).toList();
    habits.sort((a, b) => a.sortOrder.compareTo(b.sortOrder));
    return habits;
  }

  /// Get all archived habits sorted by sortOrder.
  List<Habit> getArchivedHabits() {
    final habits = _habitsBox!.values.where((h) => h.isArchived).toList();
    habits.sort((a, b) => a.sortOrder.compareTo(b.sortOrder));
    return habits;
  }

  /// Get a single habit by id.
  Habit? getHabitById(String id) {
    try {
      return _habitsBox!.values.firstWhere((h) => h.id == id);
    } catch (_) {
      return null;
    }
  }

  /// Add or update a habit.
  Future<void> saveHabit(Habit habit) async {
    await _habitsBox!.put(habit.id, habit);
  }

  /// Delete a habit and its associated check-ins.
  Future<void> deleteHabit(String id) async {
    await _habitsBox!.delete(id);
    await _checkInsBox!.delete(id);
  }

  /// Archive or unarchive a habit.
  Future<void> setHabitArchived(String id, bool archived) async {
    final habit = getHabitById(id);
    if (habit != null) {
      await _habitsBox!.put(id, habit.copyWith(isArchived: archived));
    }
  }

  /// Update sort orders for reordering.
  Future<void> updateSortOrders(List<String> orderedIds) async {
    for (int i = 0; i < orderedIds.length; i++) {
      final habit = getHabitById(orderedIds[i]);
      if (habit != null && habit.sortOrder != i) {
        await _habitsBox!.put(habit.id, habit.copyWith(sortOrder: i));
      }
    }
  }

  // ─── Check-in CRUD ────────────────────────────────────────────────────────

  /// Get check-in dates for a habit (list of yyyy-MM-dd strings).
  List<String> getCheckInsForHabit(String habitId) {
    final data = _checkInsBox!.get(habitId);
    if (data == null) return [];
    final dates = data['dates'];
    if (dates is List) {
      return dates.map((e) => e.toString()).toList();
    }
    return [];
  }

  /// Save check-in dates for a habit.
  Future<void> saveCheckIns(String habitId, List<String> dates) async {
    dates.sort();
    await _checkInsBox!.put(habitId, {'dates': dates});
  }

  /// Toggle a check-in for a specific date.
  Future<bool> toggleCheckIn(String habitId, String dateStr) async {
    final dates = getCheckInsForHabit(habitId).toList();
    final index = dates.indexOf(dateStr);
    bool isCheckedIn;

    if (index >= 0) {
      // Remove check-in
      dates.removeAt(index);
      isCheckedIn = false;
    } else {
      // Add check-in
      dates.add(dateStr);
      isCheckedIn = true;
    }

    dates.sort();
    await saveCheckIns(habitId, dates);
    return isCheckedIn;
  }

  /// Check if a specific date is checked in for a habit.
  bool isCheckedIn(String habitId, String dateStr) {
    final dates = getCheckInsForHabit(habitId);
    return dates.contains(dateStr);
  }

  /// Delete all check-ins for a habit (used when deleting habit).
  Future<void> deleteCheckIns(String habitId) async {
    await _checkInsBox!.delete(habitId);
  }

  /// Get count of check-ins for a habit.
  int getCheckInCount(String habitId) {
    return getCheckInsForHabit(habitId).length;
  }

  /// Close all boxes (for testing/cleanup).
  Future<void> close() async {
    await _habitsBox?.close();
    await _checkInsBox?.close();
  }
}
