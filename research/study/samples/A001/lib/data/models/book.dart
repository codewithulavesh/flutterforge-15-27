/// Domain model for a Book record.
class Book {
  const Book({
    required this.id,
    required this.title,
    required this.author,
    required this.status,
    this.rating,
    this.finishedAt,
    required this.createdAt,
  });

  final String id;

  /// Title
  final String title;

  /// Author
  final String author;

  /// Status
  final String status;

  /// Rating
  final int? rating;

  /// Finished
  final DateTime? finishedAt;

  /// Created
  final DateTime createdAt;

  /// Allowed values for [status].
  static const List<String> statusValues = <String>['Want to Read', 'Reading', 'Finished', 'Paused'];

  /// Returns a copy with the supplied fields replaced.
  Book copyWith({
    String? id,
    String? title,
    String? author,
    String? status,
    int? rating,
    DateTime? finishedAt,
    DateTime? createdAt,
  }) {
    return Book(
      id: id ?? this.id,
      title: title ?? this.title,
      author: author ?? this.author,
      status: status ?? this.status,
      rating: rating ?? this.rating,
      finishedAt: finishedAt ?? this.finishedAt,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  /// Serializes this record for local persistence and tests.
  Map<String, Object?> toJson() {
    return <String, Object?>{
      'id': id,
      'title': title,
      'author': author,
      'status': status,
      'rating': rating,
      'finishedAt': finishedAt?.toIso8601String(),
      'createdAt': createdAt.toIso8601String(),
    };
  }

  /// Decodes a record produced by [toJson].
  factory Book.fromJson(Map<String, Object?> json) {
    return Book(
      id: json['id'] as String? ?? '',
      title: json['title'] as String? ?? '',
      author: json['author'] as String? ?? '',
      status: json['status'] as String? ?? '',
      rating: (json['rating'] as num?)?.toInt(),
      finishedAt: DateTime.tryParse(json['finishedAt'] as String? ?? ''),
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0),
    );
  }

  @override
  bool operator ==(Object other) {
    if (identical(this, other)) return true;
    return other is Book && other.id == id;
  }

  @override
  int get hashCode => id.hashCode;
}
