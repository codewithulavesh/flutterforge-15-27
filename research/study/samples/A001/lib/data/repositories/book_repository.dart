import '../models/book.dart';

/// Persistence contract for [Book] records.
abstract class BookRepository {
  /// Returns every record in display order.
  Future<List<Book>> list();

  /// Stores [draft] and returns the stored copy.
  ///
  /// When [draft] has an empty id the repository assigns one.
  Future<Book> create(Book draft);

  /// Replaces the record with the same id and returns the stored copy.
  ///
  /// Throws a [StateError] when no record has that id.
  Future<Book> update(Book item);

  /// Removes the record with [id]; an absent id is not an error.
  Future<void> delete(String id);
}

/// Async in-memory implementation used by local builds and tests.
class InMemoryBookRepository implements BookRepository {
  InMemoryBookRepository([List<Book>? seed]) : _items = <Book>[...?seed];

  final List<Book> _items;

  @override
  Future<List<Book>> list() async {
    await Future<void>.delayed(Duration.zero);
    return List<Book>.unmodifiable(_items);
  }

  @override
  Future<Book> create(Book draft) async {
    await Future<void>.delayed(Duration.zero);
    final Book stored = draft.id.isEmpty
        ? draft.copyWith(id: DateTime.now().microsecondsSinceEpoch.toString())
        : draft;
    _items.insert(0, stored);
    return stored;
  }

  @override
  Future<Book> update(Book item) async {
    await Future<void>.delayed(Duration.zero);
    final int index = _items.indexWhere((Book existing) => existing.id == item.id);
    if (index == -1) {
      throw StateError('Book not found: ${item.id}');
    }
    _items[index] = item;
    return item;
  }

  @override
  Future<void> delete(String id) async {
    await Future<void>.delayed(Duration.zero);
    _items.removeWhere((Book existing) => existing.id == id);
  }
}
