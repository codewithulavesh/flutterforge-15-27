import 'package:flutter_test/flutter_test.dart';

import 'package:slotbooking_bench/data/models/media_item.dart';

void main() {
  group('MediaItem', () {
    test('JSON roundtrip preserves every field', () {
      final Map<String, Object?> json = _sampleJson();
      final MediaItem note = MediaItem.fromJson(json);
      final MediaItem restored = MediaItem.fromJson(note.toJson());

      expect(restored.id, 'media_item_001', reason: 'id roundtrips through JSON');
      expect(restored.title, 'Album of the week', reason: 'Title roundtrips through JSON');
      expect(restored.kind, 'Book', reason: 'Kind roundtrips through JSON');
      expect(restored.rating, 3, reason: 'Rating roundtrips through JSON');
      expect(restored.notes, 'A tight edit that keeps the strongest moment and cuts the rest.', reason: 'Notes roundtrips through JSON');
      expect(restored.status, 'Backlog', reason: 'Status roundtrips through JSON');
      expect(restored.createdAt, DateTime.utc(2026, 1, 5, 9, 30), reason: 'Created roundtrips through JSON');
      expect(restored.toJson(), json);
    });

    test('copyWith replaces id and preserves every field', () {
      final MediaItem note = MediaItem.fromJson(_sampleJson());
      final MediaItem copy = note.copyWith(id: 'media_item_copy');

      expect(copy.id, 'media_item_copy');
      expect(copy.title, note.title, reason: 'copyWith preserves Title');
      expect(copy.kind, note.kind, reason: 'copyWith preserves Kind');
      expect(copy.rating, note.rating, reason: 'copyWith preserves Rating');
      expect(copy.notes, note.notes, reason: 'copyWith preserves Notes');
      expect(copy.status, note.status, reason: 'copyWith preserves Status');
      expect(copy.createdAt, note.createdAt, reason: 'copyWith preserves Created');
    });

    test('equality and hashCode are keyed by id', () {
      final MediaItem first = MediaItem.fromJson(_sampleJson());
      final MediaItem second = MediaItem.fromJson(_sampleJson());
      final MediaItem other = first.copyWith(id: 'media_item_other');

      expect(first, second);
      expect(first.hashCode, second.hashCode);
      expect(first == other, isFalse);
      expect(first == first, isTrue);
    });

    test('enum fields expose their allowed values', () {
      expect(MediaItem.kindValues, <String>['Book', 'Movie', 'Series', 'Album', 'Podcast', 'Article']);
      expect(MediaItem.statusValues, <String>['Backlog', 'In Progress', 'Finished']);
    });
  });
}

Map<String, Object?> _sampleJson() {
  return <String, Object?>{
    'id': 'media_item_001',
    'title': 'Album of the week',
    'kind': 'Book',
    'rating': 3,
    'notes': 'A tight edit that keeps the strongest moment and cuts the rest.',
    'status': 'Backlog',
    'createdAt': '2026-01-05T09:30:00.000Z',
  };
}
