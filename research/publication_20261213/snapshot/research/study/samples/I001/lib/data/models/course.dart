/// Domain model for a Course record.
class Course {
  const Course({
    required this.id,
    required this.title,
    required this.instructor,
    this.description,
    required this.progress,
    required this.createdAt,
  });

  final String id;

  /// Course
  final String title;

  /// Instructor
  final String instructor;

  /// Description
  final String? description;

  /// Progress %
  final int progress;

  /// Created
  final DateTime createdAt;

  /// Returns a copy with the supplied fields replaced.
  Course copyWith({
    String? id,
    String? title,
    String? instructor,
    String? description,
    int? progress,
    DateTime? createdAt,
  }) {
    return Course(
      id: id ?? this.id,
      title: title ?? this.title,
      instructor: instructor ?? this.instructor,
      description: description ?? this.description,
      progress: progress ?? this.progress,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  /// Serializes this record for local persistence and tests.
  Map<String, Object?> toJson() {
    return <String, Object?>{
      'id': id,
      'title': title,
      'instructor': instructor,
      'description': description,
      'progress': progress,
      'createdAt': createdAt.toIso8601String(),
    };
  }

  /// Decodes a record produced by [toJson].
  factory Course.fromJson(Map<String, Object?> json) {
    return Course(
      id: json['id'] as String? ?? '',
      title: json['title'] as String? ?? '',
      instructor: json['instructor'] as String? ?? '',
      description: json['description'] as String?,
      progress: (json['progress'] as num?)?.toInt() ?? 0,
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0),
    );
  }

  @override
  bool operator ==(Object other) {
    if (identical(this, other)) return true;
    return other is Course && other.id == id;
  }

  @override
  int get hashCode => id.hashCode;
}
