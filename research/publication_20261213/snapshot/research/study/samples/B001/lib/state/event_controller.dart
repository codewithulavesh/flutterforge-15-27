import 'package:flutter/foundation.dart' show ChangeNotifier;

import '../data/models/event.dart';
import '../data/repositories/event_repository.dart';

/// State holder for [Event] records.
///
/// Widgets listen for changes and read [items], [isLoading] and [error].
/// Repository failures are captured in [error] instead of being rethrown.
class EventController extends ChangeNotifier {
  EventController(this._repository);

  final EventRepository _repository;
  final List<Event> _items = <Event>[];
  bool _isLoading = false;
  String? _error;
  bool _disposed = false;

  /// Current records, in display order.
  List<Event> get items => List<Event>.unmodifiable(_items);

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
      final List<Event> loaded = await _repository.list();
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
  Future<Event?> create(Event draft) async {
    if (_disposed) return null;
    _error = null;
    try {
      final Event created = await _repository.create(draft);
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
  Future<void> update(Event item) async {
    if (_disposed) return;
    _error = null;
    try {
      final Event stored = await _repository.update(item);
      if (_disposed) return;
      final int index = _items.indexWhere((Event existing) => existing.id == stored.id);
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
      _items.removeWhere((Event item) => item.id == id);
      _notify();
    } catch (error) {
      if (_disposed) return;
      _error = _describeError(error);
      _notify();
    }
  }

  /// Case-insensitive search across the primary, string, text and enum fields.
  List<Event> search(String query) {
    final String needle = query.trim().toLowerCase();
    if (needle.isEmpty) return items;
    return List<Event>.unmodifiable(
      _items.where((Event item) {
        final List<String?> haystack = <String?>[
          item.name,
          item.location,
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
