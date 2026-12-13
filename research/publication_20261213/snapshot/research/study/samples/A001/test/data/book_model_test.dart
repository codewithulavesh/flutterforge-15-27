import 'package:flutter_test/flutter_test.dart';

import 'package:slotbooking_bench/data/models/book.dart';

void main() {
  group('Book', () {
    test('JSON roundtrip preserves every field', () {
      final Map<String, Object?> json = _sampleJson();
      final Book note = Book.fromJson(json);
      final Book restored = Book.fromJson(note.toJson());

      expect(restored.id, 'book_001', reason: 'id roundtrips through JSON');
      expect(restored.title, 'The Overstory', reason: 'Title roundtrips through JSON');
      expect(restored.author, 'Avery Chen', reason: 'Author roundtrips through JSON');
      expect(restored.status, 'Want to Read', reason: 'Status roundtrips through JSON');
      expect(restored.rating, 3, reason: 'Rating roundtrips through JSON');
      expect(restored.finishedAt, DateTime.utc(2026, 3, 2, 12, 30), reason: 'Finished roundtrips through JSON');
      expect(restored.createdAt, DateTime.utc(2026, 1, 5, 9, 30), reason: 'Created roundtrips through JSON');
      expect(restored.toJson(), json);
    });

    test('copyWith replaces id and preserves every field', () {
      final Book note = Book.fromJson(_sampleJson());
      final Book copy = note.copyWith(id: 'book_copy');

      expect(copy.id, 'book_copy');
      expect(copy.title, note.title, reason: 'copyWith preserves Title');
      expect(copy.author, note.author, reason: 'copyWith preserves Author');
      expect(copy.status, note.status, reason: 'copyWith preserves Status');
      expect(copy.rating, note.rating, reason: 'copyWith preserves Rating');
      expect(copy.finishedAt, note.finishedAt, reason: 'copyWith preserves Finished');
      expect(copy.createdAt, note.createdAt, reason: 'copyWith preserves Created');
    });

    test('equality and hashCode are keyed by id', () {
      final Book first = Book.fromJson(_sampleJson());
      final Book second = Book.fromJson(_sampleJson());
      final Book other = first.copyWith(id: 'book_other');

      expect(first, second);
      expect(first.hashCode, second.hashCode);
      expect(first == other, isFalse);
      expect(first == first, isTrue);
    });

    test('enum fields expose their allowed values', () {
      expect(Book.statusValues, <String>['Want to Read', 'Reading', 'Finished', 'Paused']);
    });
  });
}

Map<String, Object?> _sampleJson() {
  return <String, Object?>{
    'id': 'book_001',
    'title': 'The Overstory',
    'author': 'Avery Chen',
    'status': 'Want to Read',
    'rating': 3,
    'finishedAt': '2026-03-02T12:30:00.000Z',
    'createdAt': '2026-01-05T09:30:00.000Z',
  };
}
