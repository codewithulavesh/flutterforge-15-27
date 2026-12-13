import 'package:flutter_test/flutter_test.dart';

import 'package:campuslogin_bench/data/models/course.dart';

void main() {
  group('Course', () {
    test('JSON roundtrip preserves every field', () {
      final Map<String, Object?> json = _sampleJson();
      final Course note = Course.fromJson(json);
      final Course restored = Course.fromJson(note.toJson());

      expect(restored.id, 'course_001', reason: 'id roundtrips through JSON');
      expect(restored.title, 'Foundations of Statistics', reason: 'Course roundtrips through JSON');
      expect(restored.instructor, 'Modern JavaScript', reason: 'Instructor roundtrips through JSON');
      expect(restored.description, 'Summarises the core idea, one worked example and three practice questions.', reason: 'Description roundtrips through JSON');
      expect(restored.progress, 1, reason: 'Progress % roundtrips through JSON');
      expect(restored.createdAt, DateTime.utc(2026, 1, 5, 9, 30), reason: 'Created roundtrips through JSON');
      expect(restored.toJson(), json);
    });

    test('copyWith replaces id and preserves every field', () {
      final Course note = Course.fromJson(_sampleJson());
      final Course copy = note.copyWith(id: 'course_copy');

      expect(copy.id, 'course_copy');
      expect(copy.title, note.title, reason: 'copyWith preserves Course');
      expect(copy.instructor, note.instructor, reason: 'copyWith preserves Instructor');
      expect(copy.description, note.description, reason: 'copyWith preserves Description');
      expect(copy.progress, note.progress, reason: 'copyWith preserves Progress %');
      expect(copy.createdAt, note.createdAt, reason: 'copyWith preserves Created');
    });

    test('equality and hashCode are keyed by id', () {
      final Course first = Course.fromJson(_sampleJson());
      final Course second = Course.fromJson(_sampleJson());
      final Course other = first.copyWith(id: 'course_other');

      expect(first, second);
      expect(first.hashCode, second.hashCode);
      expect(first == other, isFalse);
      expect(first == first, isTrue);
    });
  });
}

Map<String, Object?> _sampleJson() {
  return <String, Object?>{
    'id': 'course_001',
    'title': 'Foundations of Statistics',
    'instructor': 'Modern JavaScript',
    'description': 'Summarises the core idea, one worked example and three practice questions.',
    'progress': 1,
    'createdAt': '2026-01-05T09:30:00.000Z',
  };
}
