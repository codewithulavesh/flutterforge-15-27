import 'package:flutter/foundation.dart' show ChangeNotifier;

import '../data/models/media_item.dart';
import '../data/repositories/media_item_repository.dart';

/// State holder for [MediaItem] records.
///
/// Widgets listen for changes and read [items], [isLoading] and [error].
/// Repository failures are captured in [error] instead of being rethrown.
class MediaItemController extends ChangeNotifier {
  MediaItemController(this._repository);

  final MediaItemRepository _repository;
  final List<MediaItem> _items = <MediaItem>[];
  bool _isLoading = false;
  String? _error;
  bool _disposed = false;

  /// Current records, in display order.
  List<MediaItem> get items => List<MediaItem>.unmodifiable(_items);

  /// True while a repository read is in flight.
  bool get isLoading => _isLoading;

  /// Last failure message, or null when the last operation succeeded.
  String? get error => _error;

  /// Loads every record from the repository.
  Future<void> load() async {
    if (_disposed) return;
    _isLoading = true;
    _error = null;
    _notify();
    try {
      final List<MediaItem> loaded = await _repository.list();
      if (_disposed) return;
      _items
        ..clear()
        ..addAll(loaded);
    } catch (error) {
      if (_disposed) return;
      _error = _describeError(error);
    } finally {
      if (!_disposed) {
        _isLoading = false;
        _notify();
      }
    }
  }

  /// Creates [draft] and prepends the stored record.
  ///
  /// Returns null and sets [error] when the repository fails.
  Future<MediaItem?> create(MediaItem draft) async {
    if (_disposed) return null;
    _error = null;
    try {
      final MediaItem created = await _repository.create(draft);
      if (_disposed) return null;
      _items.insert(0, created);
      _notify();
      return created;
    } catch (error) {
      if (_disposed) return null;
      _error = _describeError(error);
      _notify();
      return null;
    }
  }

  /// Replaces [item] in the list after the repository accepts it.
  Future<void> update(MediaItem item) async {
    if (_disposed) return;
    _error = null;
    try {
      final MediaItem stored = await _repository.update(item);
      if (_disposed) return;
      final int index = _items.indexWhere((MediaItem existing) => existing.id == stored.id);
      if (index == -1) {
        _items.insert(0, stored);
      } else {
        _items[index] = stored;
      }
      _notify();
    } catch (error) {
      if (_disposed) return;
      _error = _describeError(error);
      _notify();
    }
  }

  /// Deletes [id] from the repository and the local list.
  Future<void> remove(String id) async {
    if (_disposed) return;
    _error = null;
    try {
      await _repository.delete(id);
      if (_disposed) return;
      _items.removeWhere((MediaItem item) => item.id == id);
      _notify();
    } catch (error) {
      if (_disposed) return;
      _error = _describeError(error);
      _notify();
    }
  }

  /// Case-insensitive search across the primary, string, text and enum fields.
  List<MediaItem> search(String query) {
    final String needle = query.trim().toLowerCase();
    if (needle.isEmpty) return items;
    return List<MediaItem>.unmodifiable(
      _items.where((MediaItem item) {
        final List<String?> haystack = <String?>[
          item.title,
          item.kind,
          item.notes,
          item.status,
        ];
        return haystack.whereType<String>().any((String value) => value.toLowerCase().contains(needle));
      }),
    );
  }

  /// Clears the last error without touching the loaded items.
  void clearError() {
    if (_error == null) return;
    _error = null;
    _notify();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  String _describeError(Object error) {
    final String message = error.toString().trim();
    return message.isEmpty ? 'Unexpected error.' : message;
  }

  void _notify() {
    if (_disposed) return;
    notifyListeners();
  }
}
