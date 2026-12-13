import 'package:flutter_test/flutter_test.dart';

import 'package:slotbooking_bench/data/models/book.dart';
import 'package:slotbooking_bench/data/repositories/book_repository.dart';
import 'package:slotbooking_bench/data/seed/book_seed.dart';
import 'package:slotbooking_bench/state/book_controller.dart';

class _FailingBookRepository implements BookRepository {
  @override
  Future<List<Book>> list() async => throw StateError('storage unavailable');

  @override
  Future<Book> create(Book draft) async => throw StateError('storage unavailable');

  @override
  Future<Book> update(Book item) async => throw StateError('storage unavailable');

  @override
  Future<void> delete(String id) async => throw StateError('storage unavailable');
}

Book _draft() {
  return Book.fromJson(<String, Object?>{
    'id': 'book_draft',
    'title': 'The Overstory',
    'author': 'Avery Chen',
    'status': 'Want to Read',
    'rating': 3,
    'finishedAt': '2026-03-02T12:30:00.000Z',
    'createdAt': '2026-01-05T09:30:00.000Z',
  });
}

void main() {
  group('BookController', () {
    test('load publishes seeded rows and clears the loading flag', () async {
      final BookController controller = BookController(
        InMemoryBookRepository(seedBooks()),
      );
      addTearDown(controller.dispose);

      final Future<void> pending = controller.load();
      expect(controller.isLoading, isTrue);
      await pending;

      expect(controller.isLoading, isFalse);
      expect(controller.error, isNull);
      expect(controller.items.length, seedBooks().length);
      expect(() => controller.items.add(_draft()), throwsUnsupportedError);
    });

    test('create, update and remove keep the list in sync', () async {
      final BookController controller = BookController(
        InMemoryBookRepository(seedBooks()),
      );
      addTearDown(controller.dispose);
      await controller.load();

      final int initialCount = controller.items.length;
      final Book? maybeCreated = await controller.create(_draft().copyWith(id: ''));
      expect(maybeCreated, isNotNull);
      final Book created = maybeCreated!;
      expect(created.id, isNotEmpty);
      expect(controller.error, isNull);
      expect(controller.items.length, initialCount + 1);
      expect(controller.items.first.id, created.id);

      final Book updated = created.copyWith(title: 'Refined checkpoint');
      await controller.update(updated);
      expect(controller.error, isNull);
      expect(controller.items.first.title, 'Refined checkpoint');

      await controller.remove(created.id);
      expect(controller.error, isNull);
      expect(controller.items.length, initialCount);
      expect(controller.items.any((Book item) => item.id == created.id), isFalse);
    });

    test('search matches text fields case-insensitively', () async {
      final BookController controller = BookController(
        InMemoryBookRepository(seedBooks()),
      );
      addTearDown(controller.dispose);
      await controller.load();

      final Book? maybeCreated = await controller.create(
        _draft().copyWith(
          id: 'book_search',
          title: 'Zephyr checkpoint',
        ),
      );
      expect(maybeCreated, isNotNull);
      final Book created = maybeCreated!;

      final List<Book> matches = controller.search('ZEPHYR CHECKPOINT');
      expect(matches.map((Book item) => item.id), contains(created.id));
      expect(controller.search('   '), hasLength(controller.items.length));
    });

    test('repository failures become error state instead of thrown exceptions', () async {
      final BookController controller = BookController(_FailingBookRepository());
      addTearDown(controller.dispose);

      await controller.load();
      expect(controller.isLoading, isFalse);
      expect(controller.error, isNotNull);

      controller.clearError();
      expect(controller.error, isNull);

      final Book? created = await controller.create(_draft());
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
      final BookController controller = BookController(
        InMemoryBookRepository(seedBooks()),
      );
      controller.dispose();

      await controller.load();
      expect(controller.isLoading, isFalse);
    });
  });
}
