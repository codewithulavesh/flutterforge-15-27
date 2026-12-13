/// Domain model for a Event record.
class Event {
  const Event({
    required this.id,
    required this.name,
    required this.startsAt,
    required this.location,
    required this.capacity,
    required this.checkedInCount,
    required this.createdAt,
  });

  final String id;

  /// Event
  final String name;

  /// Starts
  final DateTime startsAt;

  /// Location
  final String location;

  /// Capacity
  final int capacity;

  /// Checked in
  final int checkedInCount;

  /// Created
  final DateTime createdAt;

  /// Returns a copy with the supplied fields replaced.
  Event copyWith({
    String? id,
    String? name,
    DateTime? startsAt,
    String? location,
    int? capacity,
    int? checkedInCount,
    DateTime? createdAt,
  }) {
    return Event(
      id: id ?? this.id,
      name: name ?? this.name,
      startsAt: startsAt ?? this.startsAt,
      location: location ?? this.location,
      capacity: capacity ?? this.capacity,
      checkedInCount: checkedInCount ?? this.checkedInCount,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  /// Serializes this record for local persistence and tests.
  Map<String, Object?> toJson() {
    return <String, Object?>{
      'id': id,
      'name': name,
      'startsAt': startsAt.toIso8601String(),
      'location': location,
      'capacity': capacity,
      'checkedInCount': checkedInCount,
      'createdAt': createdAt.toIso8601String(),
    };
  }

  /// Decodes a record produced by [toJson].
  factory Event.fromJson(Map<String, Object?> json) {
    return Event(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? '',
      startsAt: DateTime.tryParse(json['startsAt'] as String? ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0),
      location: json['location'] as String? ?? '',
      capacity: (json['capacity'] as num?)?.toInt() ?? 0,
      checkedInCount: (json['checkedInCount'] as num?)?.toInt() ?? 0,
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0),
    );
  }

  @override
  bool operator ==(Object other) {
    if (identical(this, other)) return true;
    return other is Event && other.id == id;
  }

  @override
  int get hashCode => id.hashCode;
}
