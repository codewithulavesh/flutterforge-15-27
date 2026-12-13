import 'package:flutter_test/flutter_test.dart';

import 'package:slotbooking_bench/data/models/media_item.dart';
import 'package:slotbooking_bench/data/repositories/media_item_repository.dart';
import 'package:slotbooking_bench/data/seed/media_item_seed.dart';
import 'package:slotbooking_bench/state/media_item_controller.dart';

class _FailingMediaItemRepository implements MediaItemRepository {
  @override
  Future<List<MediaItem>> list() async => throw StateError('storage unavailable');

  @override
  Future<MediaItem> create(MediaItem draft) async => throw StateError('storage unavailable');

  @override
  Future<MediaItem> update(MediaItem item) async => throw StateError('storage unavailable');

  @override
  Future<void> delete(String id) async => throw StateError('storage unavailable');
}

MediaItem _draft() {
  return MediaItem.fromJson(<String, Object?>{
    'id': 'media_item_draft',
    'title': 'Album of the week',
    'kind': 'Book',
    'rating': 3,
    'notes': 'A tight edit that keeps the strongest moment and cuts the rest.',
    'status': 'Backlog',
    'createdAt': '2026-01-05T09:30:00.000Z',
  });
}

void main() {
  group('MediaItemController', () {
    test('load publishes seeded rows and clears the loading flag', () async {
      final MediaItemController controller = MediaItemController(
        InMemoryMediaItemRepository(seedMediaItems()),
      );
      addTearDown(controller.dispose);

      final Future<void> pending = controller.load();
      expect(controller.isLoading, isTrue);
      await pending;

      expect(controller.isLoading, isFalse);
      expect(controller.error, isNull);
      expect(controller.items.length, seedMediaItems().length);
      expect(() => controller.items.add(_draft()), throwsUnsupportedError);
    });

    test('create, update and remove keep the list in sync', () async {
      final MediaItemController controller = MediaItemController(
        InMemoryMediaItemRepository(seedMediaItems()),
      );
      addTearDown(controller.dispose);
      await controller.load();

      final int initialCount = controller.items.length;
      final MediaItem? maybeCreated = await controller.create(_draft().copyWith(id: ''));
      expect(maybeCreated, isNotNull);
      final MediaItem created = maybeCreated!;
      expect(created.id, isNotEmpty);
      expect(controller.error, isNull);
      expect(controller.items.length, initialCount + 1);
      expect(controller.items.first.id, created.id);

      final MediaItem updated = created.copyWith(title: 'Refined checkpoint');
      await controller.update(updated);
      expect(controller.error, isNull);
      expect(controller.items.first.title, 'Refined checkpoint');

      await controller.remove(created.id);
      expect(controller.error, isNull);
      expect(controller.items.length, initialCount);
      expect(controller.items.any((MediaItem item) => item.id == created.id), isFalse);
    });

    test('search matches text fields case-insensitively', () async {
      final MediaItemController controller = MediaItemController(
        InMemoryMediaItemRepository(seedMediaItems()),
      );
      addTearDown(controller.dispose);
      await controller.load();

      final MediaItem? maybeCreated = await controller.create(
        _draft().copyWith(
          id: 'media_item_search',
          title: 'Zephyr checkpoint',
        ),
      );
      expect(maybeCreated, isNotNull);
      final MediaItem created = maybeCreated!;

      final List<MediaItem> matches = controller.search('ZEPHYR CHECKPOINT');
      expect(matches.map((MediaItem item) => item.id), contains(created.id));
      expect(controller.search('   '), hasLength(controller.items.length));
    });

    test('repository failures become error state instead of thrown exceptions', () async {
      final MediaItemController controller = MediaItemController(_FailingMediaItemRepository());
      addTearDown(controller.dispose);

      await controller.load();
      expect(controller.isLoading, isFalse);
      expect(controller.error, isNotNull);

      controller.clearError();
      expect(controller.error, isNull);

      final MediaItem? created = await controller.create(_draft());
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
      final MediaItemController controller = MediaItemController(
        InMemoryMediaItemRepository(seedMediaItems()),
      );
      controller.dispose();

      await controller.load();
      expect(controller.isLoading, isFalse);
    });
  });
}
