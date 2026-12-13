import '../models/course.dart';

/// Deterministic sample data for [Course].
List<Course> seedCourses() {
  return <Course>[
    Course(
      id: 'course_001',
      title: 'Foundations of Statistics',
      instructor: 'Modern JavaScript',
      description: 'Summarises the core idea, one worked example and three practice questions.',
      progress: 1,
      createdAt: DateTime.utc(2026, 1, 5, 9, 30),
    ),
    Course(
      id: 'course_002',
      title: 'Modern JavaScript',
      instructor: 'Plant Biology',
      description: 'Links the reading to the previous week with a short concept map.',
      progress: 2,
      createdAt: DateTime.utc(2026, 1, 7, 9, 30),
    ),
    Course(
      id: 'course_003',
      title: 'Plant Biology',
      instructor: 'World History Since 1900',
      description: 'A study block with spaced repetition built in.',
      progress: 3,
      createdAt: DateTime.utc(2026, 1, 9, 9, 30),
    ),
    Course(
      id: 'course_004',
      title: 'World History Since 1900',
      instructor: 'Design Systems',
      description: 'Marks the tricky definitions and leaves room for a second pass.',
      progress: 4,
      createdAt: DateTime.utc(2026, 1, 11, 9, 30),
    ),
    Course(
      id: 'course_005',
      title: 'Design Systems',
      instructor: 'Foundations of Statistics',
      description: 'Summarises the core idea, one worked example and three practice questions.',
      progress: 5,
      createdAt: DateTime.utc(2026, 1, 13, 9, 30),
    ),
    Course(
      id: 'course_006',
      title: 'Foundations of Statistics',
      instructor: 'Modern JavaScript',
      description: 'Links the reading to the previous week with a short concept map.',
      progress: 6,
      createdAt: DateTime.utc(2026, 1, 15, 9, 30),
    ),
    Course(
      id: 'course_007',
      title: 'Modern JavaScript',
      instructor: 'Plant Biology',
      description: 'A study block with spaced repetition built in.',
      progress: 7,
      createdAt: DateTime.utc(2026, 1, 17, 9, 30),
    ),
    Course(
      id: 'course_008',
      title: 'Plant Biology',
      instructor: 'World History Since 1900',
      description: 'Marks the tricky definitions and leaves room for a second pass.',
      progress: 8,
      createdAt: DateTime.utc(2026, 1, 19, 9, 30),
    ),
    Course(
      id: 'course_009',
      title: 'World History Since 1900',
      instructor: 'Design Systems',
      description: 'Summarises the core idea, one worked example and three practice questions.',
      progress: 9,
      createdAt: DateTime.utc(2026, 1, 21, 9, 30),
    ),
    Course(
      id: 'course_010',
      title: 'Design Systems',
      instructor: 'Foundations of Statistics',
      description: 'Links the reading to the previous week with a short concept map.',
      progress: 10,
      createdAt: DateTime.utc(2026, 1, 23, 9, 30),
    ),
  ];
}
