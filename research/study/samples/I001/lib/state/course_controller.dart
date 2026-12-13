import 'package:flutter/foundation.dart' show ChangeNotifier;

import '../data/models/course.dart';
import '../data/repositories/course_repository.dart';

/// State holder for [Course] records.
///
/// Widgets listen for changes and read [items], [isLoading] and [error].
/// Repository failures are captured in [error] instead of being rethrown.
class CourseController extends ChangeNotifier {
  CourseController(this._repository);

  final CourseRepository _repository;
  final List<Course> _items = <Course>[];
  bool _isLoading = false;
  String? _error;
  bool _disposed = false;

  /// Current records, in display order.
  List<Course> get items => List<Course>.unmodifiable(_items);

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
      final List<Course> loaded = await _repository.list();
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
  Future<Course?> create(Course draft) async {
    if (_disposed) return null;
    _error = null;
    try {
      final Course created = await _repository.create(draft);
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
  Future<void> update(Course item) async {
    if (_disposed) return;
    _error = null;
    try {
      final Course stored = await _repository.update(item);
      if (_disposed) return;
      final int index = _items.indexWhere((Course existing) => existing.id == stored.id);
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
      _items.removeWhere((Course item) => item.id == id);
      _notify();
    } catch (error) {
      if (_disposed) return;
      _error = _describeError(error);
      _notify();
    }
  }

  /// Case-insensitive search across the primary, string, text and enum fields.
  List<Course> search(String query) {
    final String needle = query.trim().toLowerCase();
    if (needle.isEmpty) return items;
    return List<Course>.unmodifiable(
      _items.where((Course item) {
        final List<String?> haystack = <String?>[
          item.title,
          item.instructor,
          item.description,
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
