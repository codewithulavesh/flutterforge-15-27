import 'package:flutter_test/flutter_test.dart';

import 'package:tapcounter_bench/data/models/event.dart';
import 'package:tapcounter_bench/data/repositories/event_repository.dart';
import 'package:tapcounter_bench/data/seed/event_seed.dart';
import 'package:tapcounter_bench/state/event_controller.dart';

class _FailingEventRepository implements EventRepository {
  @override
  Future<List<Event>> list() async => throw StateError('storage unavailable');

  @override
  Future<Event> create(Event draft) async => throw StateError('storage unavailable');

  @override
  Future<Event> update(Event item) async => throw StateError('storage unavailable');

  @override
  Future<void> delete(String id) async => throw StateError('storage unavailable');
}

Event _draft() {
  return Event.fromJson(<String, Object?>{
    'id': 'event_draft',
    'name': 'Design systems meetup',
    'startsAt': '2026-03-02T10:00:00.000Z',
    'location': 'Portland, OR',
    'capacity': 1,
    'checkedInCount': 1,
    'createdAt': '2026-01-05T09:30:00.000Z',
  });
}

void main() {
  group('EventController', () {
    test('load publishes seeded rows and clears the loading flag', () async {
      final EventController controller = EventController(
        InMemoryEventRepository(seedEvents()),
      );
      addTearDown(controller.dispose);

      final Future<void> pending = controller.load();
      expect(controller.isLoading, isTrue);
      await pending;

      expect(controller.isLoading, isFalse);
      expect(controller.error, isNull);
      expect(controller.items.length, seedEvents().length);
      expect(() => controller.items.add(_draft()), throwsUnsupportedError);
    });

    test('create, update and remove keep the list in sync', () async {
      final EventController controller = EventController(
        InMemoryEventRepository(seedEvents()),
      );
      addTearDown(controller.dispose);
      await controller.load();

      final int initialCount = controller.items.length;
      final Event? maybeCreated = await controller.create(_draft().copyWith(id: ''));
      expect(maybeCreated, isNotNull);
      final Event created = maybeCreated!;
      expect(created.id, isNotEmpty);
      expect(controller.error, isNull);
      expect(controller.items.length, initialCount + 1);
      expect(controller.items.first.id, created.id);

      final Event updated = created.copyWith(name: 'Refined checkpoint');
      await controller.update(updated);
      expect(controller.error, isNull);
      expect(controller.items.first.name, 'Refined checkpoint');

      await controller.remove(created.id);
      expect(controller.error, isNull);
      expect(controller.items.length, initialCount);
      expect(controller.items.any((Event item) => item.id == created.id), isFalse);
    });

    test('search matches text fields case-insensitively', () async {
      final EventController controller = EventController(
        InMemoryEventRepository(seedEvents()),
      );
      addTearDown(controller.dispose);
      await controller.load();

      final Event? maybeCreated = await controller.create(
        _draft().copyWith(
          id: 'event_search',
          name: 'Zephyr checkpoint',
        ),
      );
      expect(maybeCreated, isNotNull);
      final Event created = maybeCreated!;

      final List<Event> matches = controller.search('ZEPHYR CHECKPOINT');
      expect(matches.map((Event item) => item.id), contains(created.id));
      expect(controller.search('   '), hasLength(controller.items.length));
    });

    test('repository failures become error state instead of thrown exceptions', () async {
      final EventController controller = EventController(_FailingEventRepository());
      addTearDown(controller.dispose);

      await controller.load();
      expect(controller.isLoading, isFalse);
      expect(controller.error, isNotNull);

      controller.clearError();
      expect(controller.error, isNull);

      final Event? created = await controller.create(_draft());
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
      final EventController controller = EventController(
        InMemoryEventRepository(seedEvents()),
      );
      controller.dispose();

      await controller.load();
      expect(controller.isLoading, isFalse);
    });
  });
}
