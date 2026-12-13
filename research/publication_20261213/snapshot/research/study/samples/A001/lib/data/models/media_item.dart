/// Domain model for a MediaItem record.
class MediaItem {
  const MediaItem({
    required this.id,
    required this.title,
    required this.kind,
    this.rating,
    this.notes,
    required this.status,
    required this.createdAt,
  });

  final String id;

  /// Title
  final String title;

  /// Kind
  final String kind;

  /// Rating
  final int? rating;

  /// Notes
  final String? notes;

  /// Status
  final String status;

  /// Created
  final DateTime createdAt;

  /// Allowed values for [kind].
  static const List<String> kindValues = <String>['Book', 'Movie', 'Series', 'Album', 'Podcast', 'Article'];

  /// Allowed values for [status].
  static const List<String> statusValues = <String>['Backlog', 'In Progress', 'Finished'];

  /// Returns a copy with the supplied fields replaced.
  MediaItem copyWith({
    String? id,
    String? title,
    String? kind,
    int? rating,
    String? notes,
    String? status,
    DateTime? createdAt,
  }) {
    return MediaItem(
      id: id ?? this.id,
      title: title ?? this.title,
      kind: kind ?? this.kind,
      rating: rating ?? this.rating,
      notes: notes ?? this.notes,
      status: status ?? this.status,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  /// Serializes this record for local persistence and tests.
  Map<String, Object?> toJson() {
    return <String, Object?>{
      'id': id,
      'title': title,
      'kind': kind,
      'rating': rating,
      'notes': notes,
      'status': status,
      'createdAt': createdAt.toIso8601String(),
    };
  }

  /// Decodes a record produced by [toJson].
  factory MediaItem.fromJson(Map<String, Object?> json) {
    return MediaItem(
      id: json['id'] as String? ?? '',
      title: json['title'] as String? ?? '',
      kind: json['kind'] as String? ?? '',
      rating: (json['rating'] as num?)?.toInt(),
      notes: json['notes'] as String?,
      status: json['status'] as String? ?? '',
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0),
    );
  }

  @override
  bool operator ==(Object other) {
    if (identical(this, other)) return true;
    return other is MediaItem && other.id == id;
  }

  @override
  int get hashCode => id.hashCode;
}
