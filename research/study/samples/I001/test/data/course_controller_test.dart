import 'package:flutter_test/flutter_test.dart';

import 'package:campuslogin_bench/data/models/course.dart';
import 'package:campuslogin_bench/data/repositories/course_repository.dart';
import 'package:campuslogin_bench/data/seed/course_seed.dart';
import 'package:campuslogin_bench/state/course_controller.dart';

class _FailingCourseRepository implements CourseRepository {
  @override
  Future<List<Course>> list() async => throw StateError('storage unavailable');

  @override
  Future<Course> create(Course draft) async => throw StateError('storage unavailable');

  @override
  Future<Course> update(Course item) async => throw StateError('storage unavailable');

  @override
  Future<void> delete(String id) async => throw StateError('storage unavailable');
}

Course _draft() {
  return Course.fromJson(<String, Object?>{
    'id': 'course_draft',
    'title': 'Foundations of Statistics',
    'instructor': 'Modern JavaScript',
    'description': 'Summarises the core idea, one worked example and three practice questions.',
    'progress': 1,
    'createdAt': '2026-01-05T09:30:00.000Z',
  });
}

void main() {
  group('CourseController', () {
    test('load publishes seeded rows and clears the loading flag', () async {
      final CourseController controller = CourseController(
        InMemoryCourseRepository(seedCourses()),
      );
      addTearDown(controller.dispose);

      final Future<void> pending = controller.load();
      expect(controller.isLoading, isTrue);
      await pending;

      expect(controller.isLoading, isFalse);
      expect(controller.error, isNull);
      expect(controller.items.length, seedCourses().length);
      expect(() => controller.items.add(_draft()), throwsUnsupportedError);
    });

    test('create, update and remove keep the list in sync', () async {
      final CourseController controller = CourseController(
        InMemoryCourseRepository(seedCourses()),
      );
      addTearDown(controller.dispose);
      await controller.load();

      final int initialCount = controller.items.length;
      final Course? maybeCreated = await controller.create(_draft().copyWith(id: ''));
      expect(maybeCreated, isNotNull);
      final Course created = maybeCreated!;
      expect(created.id, isNotEmpty);
      expect(controller.error, isNull);
      expect(controller.items.length, initialCount + 1);
      expect(controller.items.first.id, created.id);

      final Course updated = created.copyWith(title: 'Refined checkpoint');
      await controller.update(updated);
      expect(controller.error, isNull);
      expect(controller.items.first.title, 'Refined checkpoint');

      await controller.remove(created.id);
      expect(controller.error, isNull);
      expect(controller.items.length, initialCount);
      expect(controller.items.any((Course item) => item.id == created.id), isFalse);
    });

    test('search matches text fields case-insensitively', () async {
      final CourseController controller = CourseController(
        InMemoryCourseRepository(seedCourses()),
      );
      addTearDown(controller.dispose);
      await controller.load();

      final Course? maybeCreated = await controller.create(
        _draft().copyWith(
          id: 'course_search',
          title: 'Zephyr checkpoint',
        ),
      );
      expect(maybeCreated, isNotNull);
      final Course created = maybeCreated!;

      final List<Course> matches = controller.search('ZEPHYR CHECKPOINT');
      expect(matches.map((Course item) => item.id), contains(created.id));
      expect(controller.search('   '), hasLength(controller.items.length));
    });

    test('repository failures become error state instead of thrown exceptions', () async {
      final CourseController controller = CourseController(_FailingCourseRepository());
      addTearDown(controller.dispose);

      await controller.load();
      expect(controller.isLoading, isFalse);
      expect(controller.error, isNotNull);

      controller.clearError();
      expect(controller.error, isNull);

      final Course? created = await controller.create(_draft());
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
      final CourseController controller = CourseController(
        InMemoryCourseRepository(seedCourses()),
      );
      controller.dispose();

      await controller.load();
      expect(controller.isLoading, isFalse);
    });
  });
}
