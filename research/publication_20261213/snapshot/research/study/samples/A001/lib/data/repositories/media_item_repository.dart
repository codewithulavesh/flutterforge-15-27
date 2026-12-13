import '../models/media_item.dart';

/// Persistence contract for [MediaItem] records.
abstract class MediaItemRepository {
  /// Returns every record in display order.
  Future<List<MediaItem>> list();

  /// Stores [draft] and returns the stored copy.
  ///
  /// When [draft] has an empty id the repository assigns one.
  Future<MediaItem> create(MediaItem draft);

  /// Replaces the record with the same id and returns the stored copy.
  ///
  /// Throws a [StateError] when no record has that id.
  Future<MediaItem> update(MediaItem item);

  /// Removes the record with [id]; an absent id is not an error.
  Future<void> delete(String id);
}

/// Async in-memory implementation used by local builds and tests.
class InMemoryMediaItemRepository implements MediaItemRepository {
  InMemoryMediaItemRepository([List<MediaItem>? seed]) : _items = <MediaItem>[...?seed];

  final List<MediaItem> _items;

  @override
  Future<List<MediaItem>> list() async {
    await Future<void>.delayed(Duration.zero);
    return List<MediaItem>.unmodifiable(_items);
  }

  @override
  Future<MediaItem> create(MediaItem draft) async {
    await Future<void>.delayed(Duration.zero);
    final MediaItem stored = draft.id.isEmpty
        ? draft.copyWith(id: DateTime.now().microsecondsSinceEpoch.toString())
        : draft;
    _items.insert(0, stored);
    return stored;
  }

  @override
  Future<MediaItem> update(MediaItem item) async {
    await Future<void>.delayed(Duration.zero);
    final int index = _items.indexWhere((MediaItem existing) => existing.id == item.id);
    if (index == -1) {
      throw StateError('MediaItem not found: ${item.id}');
    }
    _items[index] = item;
    return item;
  }

  @override
  Future<void> delete(String id) async {
    await Future<void>.delayed(Duration.zero);
    _items.removeWhere((MediaItem existing) => existing.id == id);
  }
}
