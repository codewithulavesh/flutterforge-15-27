import 'package:flutter_test/flutter_test.dart';

import 'package:tapcounter_bench/data/models/event.dart';

void main() {
  group('Event', () {
    test('JSON roundtrip preserves every field', () {
      final Map<String, Object?> json = _sampleJson();
      final Event note = Event.fromJson(json);
      final Event restored = Event.fromJson(note.toJson());

      expect(restored.id, 'event_001', reason: 'id roundtrips through JSON');
      expect(restored.name, 'Design systems meetup', reason: 'Event roundtrips through JSON');
      expect(restored.startsAt, DateTime.utc(2026, 3, 2, 10, 0), reason: 'Starts roundtrips through JSON');
      expect(restored.location, 'Portland, OR', reason: 'Location roundtrips through JSON');
      expect(restored.capacity, 1, reason: 'Capacity roundtrips through JSON');
      expect(restored.checkedInCount, 1, reason: 'Checked in roundtrips through JSON');
      expect(restored.createdAt, DateTime.utc(2026, 1, 5, 9, 30), reason: 'Created roundtrips through JSON');
      expect(restored.toJson(), json);
    });

    test('copyWith replaces id and preserves every field', () {
      final Event note = Event.fromJson(_sampleJson());
      final Event copy = note.copyWith(id: 'event_copy');

      expect(copy.id, 'event_copy');
      expect(copy.name, note.name, reason: 'copyWith preserves Event');
      expect(copy.startsAt, note.startsAt, reason: 'copyWith preserves Starts');
      expect(copy.location, note.location, reason: 'copyWith preserves Location');
      expect(copy.capacity, note.capacity, reason: 'copyWith preserves Capacity');
      expect(copy.checkedInCount, note.checkedInCount, reason: 'copyWith preserves Checked in');
      expect(copy.createdAt, note.createdAt, reason: 'copyWith preserves Created');
    });

    test('equality and hashCode are keyed by id', () {
      final Event first = Event.fromJson(_sampleJson());
      final Event second = Event.fromJson(_sampleJson());
      final Event other = first.copyWith(id: 'event_other');

      expect(first, second);
      expect(first.hashCode, second.hashCode);
      expect(first == other, isFalse);
      expect(first == first, isTrue);
    });
  });
}

Map<String, Object?> _sampleJson() {
  return <String, Object?>{
    'id': 'event_001',
    'name': 'Design systems meetup',
    'startsAt': '2026-03-02T10:00:00.000Z',
    'location': 'Portland, OR',
    'capacity': 1,
    'checkedInCount': 1,
    'createdAt': '2026-01-05T09:30:00.000Z',
  };
}
