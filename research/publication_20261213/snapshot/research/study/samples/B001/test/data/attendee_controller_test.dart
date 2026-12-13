import 'package:flutter_test/flutter_test.dart';

import 'package:tapcounter_bench/data/models/attendee.dart';
import 'package:tapcounter_bench/data/repositories/attendee_repository.dart';
import 'package:tapcounter_bench/data/seed/attendee_seed.dart';
import 'package:tapcounter_bench/state/attendee_controller.dart';

class _FailingAttendeeRepository implements AttendeeRepository {
  @override
  Future<List<Attendee>> list() async => throw StateError('storage unavailable');

  @override
  Future<Attendee> create(Attendee draft) async => throw StateError('storage unavailable');

  @override
  Future<Attendee> update(Attendee item) async => throw StateError('storage unavailable');

  @override
  Future<void> delete(String id) async => throw StateError('storage unavailable');
}

Attendee _draft() {
  return Attendee.fromJson(<String, Object?>{
    'id': 'attendee_draft',
    'name': 'Avery Chen',
    'email': 'avery.chen@example.com',
    'ticketType': 'General',
    'checkedIn': true,
    'checkedInAt': '2026-04-06T14:00:00.000Z',
    'eventId': 'event_001',
    'createdAt': '2026-01-05T09:30:00.000Z',
  });
}

void main() {
  group('AttendeeController', () {
    test('load publishes seeded rows and clears the loading flag', () async {
      final AttendeeController controller = AttendeeController(
        InMemoryAttendeeRepository(seedAttendees()),
      );
      addTearDown(controller.dispose);

      final Future<void> pending = controller.load();
      expect(controller.isLoading, isTrue);
      await pending;

      expect(controller.isLoading, isFalse);
      expect(controller.error, isNull);
      expect(controller.items.length, seedAttendees().length);
      expect(() => controller.items.add(_draft()), throwsUnsupportedError);
    });

    test('create, update and remove keep the list in sync', () async {
      final AttendeeController controller = AttendeeController(
        InMemoryAttendeeRepository(seedAttendees()),
      );
      addTearDown(controller.dispose);
      await controller.load();

      final int initialCount = controller.items.length;
      final Attendee? maybeCreated = await controller.create(_draft().copyWith(id: ''));
      expect(maybeCreated, isNotNull);
      final Attendee created = maybeCreated!;
      expect(created.id, isNotEmpty);
      expect(controller.error, isNull);
      expect(controller.items.length, initialCount + 1);
      expect(controller.items.first.id, created.id);

      final Attendee updated = created.copyWith(name: 'Refined checkpoint');
      await controller.update(updated);
      expect(controller.error, isNull);
      expect(controller.items.first.name, 'Refined checkpoint');

      await controller.remove(created.id);
      expect(controller.error, isNull);
      expect(controller.items.length, initialCount);
      expect(controller.items.any((Attendee item) => item.id == created.id), isFalse);
    });

    test('search matches text fields case-insensitively', () async {
      final AttendeeController controller = AttendeeController(
        InMemoryAttendeeRepository(seedAttendees()),
      );
      addTearDown(controller.dispose);
      await controller.load();

      final Attendee? maybeCreated = await controller.create(
        _draft().copyWith(
          id: 'attendee_search',
          name: 'Zephyr checkpoint',
        ),
      );
      expect(maybeCreated, isNotNull);
      final Attendee created = maybeCreated!;

      final List<Attendee> matches = controller.search('ZEPHYR CHECKPOINT');
      expect(matches.map((Attendee item) => item.id), contains(created.id));
      expect(controller.search('   '), hasLength(controller.items.length));
    });

    test('repository failures become error state instead of thrown exceptions', () async {
      final AttendeeController controller = AttendeeController(_FailingAttendeeRepository());
      addTearDown(controller.dispose);

      await controller.load();
      expect(controller.isLoading, isFalse);
      expect(controller.error, isNotNull);

      controller.clearError();
      expect(controller.error, isNull);

      final Attendee? created = await controller.create(_draft());
      expect(created, isNull);
      expect(controller.error, isNotNull);

      controller.clearError();
      await controller.update(_draft());
      expect(controller.error, isNotNull);

      controller.clearError();
      await controller.remove('missing');
      expect(controller.error, isNotNull);
    });

    test('a disposed controller ignores late work', () async {
      final AttendeeController controller = AttendeeController(
        InMemoryAttendeeRepository(seedAttendees()),
      );
      controller.dispose();

      await controller.load();
      expect(controller.isLoading, isFalse);
    });
  });
}
