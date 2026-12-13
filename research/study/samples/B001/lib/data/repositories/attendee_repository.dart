import '../models/attendee.dart';

/// Persistence contract for [Attendee] records.
abstract class AttendeeRepository {
  /// Returns every record in display order.
  Future<List<Attendee>> list();

  /// Stores [draft] and returns the stored copy.
  ///
  /// When [draft] has an empty id the repository assigns one.
  Future<Attendee> create(Attendee draft);

  /// Replaces the record with the same id and returns the stored copy.
  ///
  /// Throws a [StateError] when no record has that id.
  Future<Attendee> update(Attendee item);

  /// Removes the record with [id]; an absent id is not an error.
  Future<void> delete(String id);
}

/// Async in-memory implementation used by local builds and tests.
class InMemoryAttendeeRepository implements AttendeeRepository {
  InMemoryAttendeeRepository([List<Attendee>? seed]) : _items = <Attendee>[...?seed];

  final List<Attendee> _items;

  @override
  Future<List<Attendee>> list() async {
    await Future<void>.delayed(Duration.zero);
    return List<Attendee>.unmodifiable(_items);
  }

  @override
  Future<Attendee> create(Attendee draft) async {
    await Future<void>.delayed(Duration.zero);
    final Attendee stored = draft.id.isEmpty
        ? draft.copyWith(id: DateTime.now().microsecondsSinceEpoch.toString())
        : draft;
    _items.insert(0, stored);
    return stored;
  }

  @override
  Future<Attendee> update(Attendee item) async {
    await Future<void>.delayed(Duration.zero);
    final int index = _items.indexWhere((Attendee existing) => existing.id == item.id);
    if (index == -1) {
      throw StateError('Attendee not found: ${item.id}');
    }
    _items[index] = item;
    return item;
  }

  @override
  Future<void> delete(String id) async {
    await Future<void>.delayed(Duration.zero);
    _items.removeWhere((Attendee existing) => existing.id == id);
  }
}
