import '../models/event.dart';

/// Persistence contract for [Event] records.
abstract class EventRepository {
  /// Returns every record in display order.
  Future<List<Event>> list();

  /// Stores [draft] and returns the stored copy.
  ///
  /// When [draft] has an empty id the repository assigns one.
  Future<Event> create(Event draft);

  /// Replaces the record with the same id and returns the stored copy.
  ///
  /// Throws a [StateError] when no record has that id.
  Future<Event> update(Event item);

  /// Removes the record with [id]; an absent id is not an error.
  Future<void> delete(String id);
}

/// Async in-memory implementation used by local builds and tests.
class InMemoryEventRepository implements EventRepository {
  InMemoryEventRepository([List<Event>? seed]) : _items = <Event>[...?seed];

  final List<Event> _items;

  @override
  Future<List<Event>> list() async {
    await Future<void>.delayed(Duration.zero);
    return List<Event>.unmodifiable(_items);
  }

  @override
  Future<Event> create(Event draft) async {
    await Future<void>.delayed(Duration.zero);
    final Event stored = draft.id.isEmpty
        ? draft.copyWith(id: DateTime.now().microsecondsSinceEpoch.toString())
        : draft;
    _items.insert(0, stored);
    return stored;
  }

  @override
  Future<Event> update(Event item) async {
    await Future<void>.delayed(Duration.zero);
    final int index = _items.indexWhere((Event existing) => existing.id == item.id);
    if (index == -1) {
      throw StateError('Event not found: ${item.id}');
    }
    _items[index] = item;
    return item;
  }

  @override
  Future<void> delete(String id) async {
    await Future<void>.delayed(Duration.zero);
    _items.removeWhere((Event existing) => existing.id == id);
  }
}
