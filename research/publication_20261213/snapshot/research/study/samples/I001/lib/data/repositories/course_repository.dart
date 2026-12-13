import '../models/course.dart';

/// Persistence contract for [Course] records.
abstract class CourseRepository {
  /// Returns every record in display order.
  Future<List<Course>> list();

  /// Stores [draft] and returns the stored copy.
  ///
  /// When [draft] has an empty id the repository assigns one.
  Future<Course> create(Course draft);

  /// Replaces the record with the same id and returns the stored copy.
  ///
  /// Throws a [StateError] when no record has that id.
  Future<Course> update(Course item);

  /// Removes the record with [id]; an absent id is not an error.
  Future<void> delete(String id);
}

/// Async in-memory implementation used by local builds and tests.
class InMemoryCourseRepository implements CourseRepository {
  InMemoryCourseRepository([List<Course>? seed]) : _items = <Course>[...?seed];

  final List<Course> _items;

  @override
  Future<List<Course>> list() async {
    await Future<void>.delayed(Duration.zero);
    return List<Course>.unmodifiable(_items);
  }

  @override
  Future<Course> create(Course draft) async {
    await Future<void>.delayed(Duration.zero);
    final Course stored = draft.id.isEmpty
        ? draft.copyWith(id: DateTime.now().microsecondsSinceEpoch.toString())
        : draft;
    _items.insert(0, stored);
    return stored;
  }

  @override
  Future<Course> update(Course item) async {
    await Future<void>.delayed(Duration.zero);
    final int index = _items.indexWhere((Course existing) => existing.id == item.id);
    if (index == -1) {
      throw StateError('Course not found: ${item.id}');
    }
    _items[index] = item;
    return item;
  }

  @override
  Future<void> delete(String id) async {
    await Future<void>.delayed(Duration.zero);
    _items.removeWhere((Course existing) => existing.id == id);
  }
}
