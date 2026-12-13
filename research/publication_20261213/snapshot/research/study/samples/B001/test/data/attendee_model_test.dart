import 'package:flutter_test/flutter_test.dart';

import 'package:tapcounter_bench/data/models/attendee.dart';

void main() {
  group('Attendee', () {
    test('JSON roundtrip preserves every field', () {
      final Map<String, Object?> json = _sampleJson();
      final Attendee note = Attendee.fromJson(json);
      final Attendee restored = Attendee.fromJson(note.toJson());

      expect(restored.id, 'attendee_001', reason: 'id roundtrips through JSON');
      expect(restored.name, 'Avery Chen', reason: 'Name roundtrips through JSON');
      expect(restored.email, 'avery.chen@example.com', reason: 'Email roundtrips through JSON');
      expect(restored.ticketType, 'General', reason: 'Ticket roundtrips through JSON');
      expect(restored.checkedIn, true, reason: 'Checked in roundtrips through JSON');
      expect(restored.checkedInAt, DateTime.utc(2026, 4, 6, 14, 0), reason: 'Checked in at roundtrips through JSON');
      expect(restored.eventId, 'event_001', reason: 'Event roundtrips through JSON');
      expect(restored.createdAt, DateTime.utc(2026, 1, 5, 9, 30), reason: 'Created roundtrips through JSON');
      expect(restored.toJson(), json);
    });

    test('copyWith replaces id and preserves every field', () {
      final Attendee note = Attendee.fromJson(_sampleJson());
      final Attendee copy = note.copyWith(id: 'attendee_copy');

      expect(copy.id, 'attendee_copy');
      expect(copy.name, note.name, reason: 'copyWith preserves Name');
      expect(copy.email, note.email, reason: 'copyWith preserves Email');
      expect(copy.ticketType, note.ticketType, reason: 'copyWith preserves Ticket');
      expect(copy.checkedIn, note.checkedIn, reason: 'copyWith preserves Checked in');
      expect(copy.checkedInAt, note.checkedInAt, reason: 'copyWith preserves Checked in at');
      expect(copy.eventId, note.eventId, reason: 'copyWith preserves Event');
      expect(copy.createdAt, note.createdAt, reason: 'copyWith preserves Created');
    });

    test('equality and hashCode are keyed by id', () {
      final Attendee first = Attendee.fromJson(_sampleJson());
      final Attendee second = Attendee.fromJson(_sampleJson());
      final Attendee other = first.copyWith(id: 'attendee_other');

      expect(first, second);
      expect(first.hashCode, second.hashCode);
      expect(first == other, isFalse);
      expect(first == first, isTrue);
    });

    test('enum fields expose their allowed values', () {
      expect(Attendee.ticketTypeValues, <String>['General', 'VIP', 'Speaker', 'Staff']);
    });
  });
}

Map<String, Object?> _sampleJson() {
  return <String, Object?>{
    'id': 'attendee_001',
    'name': 'Avery Chen',
    'email': 'avery.chen@example.com',
    'ticketType': 'General',
    'checkedIn': true,
    'checkedInAt': '2026-04-06T14:00:00.000Z',
    'eventId': 'event_001',
    'createdAt': '2026-01-05T09:30:00.000Z',
  };
}
