/// Domain model for a Attendee record.
class Attendee {
  const Attendee({
    required this.id,
    required this.name,
    this.email,
    required this.ticketType,
    required this.checkedIn,
    this.checkedInAt,
    required this.eventId,
    required this.createdAt,
  });

  final String id;

  /// Name
  final String name;

  /// Email
  final String? email;

  /// Ticket
  final String ticketType;

  /// Checked in
  final bool checkedIn;

  /// Checked in at
  final DateTime? checkedInAt;

  /// Event
  final String eventId;

  /// Created
  final DateTime createdAt;

  /// Allowed values for [ticketType].
  static const List<String> ticketTypeValues = <String>['General', 'VIP', 'Speaker', 'Staff'];

  /// Returns a copy with the supplied fields replaced.
  Attendee copyWith({
    String? id,
    String? name,
    String? email,
    String? ticketType,
    bool? checkedIn,
    DateTime? checkedInAt,
    String? eventId,
    DateTime? createdAt,
  }) {
    return Attendee(
      id: id ?? this.id,
      name: name ?? this.name,
      email: email ?? this.email,
      ticketType: ticketType ?? this.ticketType,
      checkedIn: checkedIn ?? this.checkedIn,
      checkedInAt: checkedInAt ?? this.checkedInAt,
      eventId: eventId ?? this.eventId,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  /// Serializes this record for local persistence and tests.
  Map<String, Object?> toJson() {
    return <String, Object?>{
      'id': id,
      'name': name,
      'email': email,
      'ticketType': ticketType,
      'checkedIn': checkedIn,
      'checkedInAt': checkedInAt?.toIso8601String(),
      'eventId': eventId,
      'createdAt': createdAt.toIso8601String(),
    };
  }

  /// Decodes a record produced by [toJson].
  factory Attendee.fromJson(Map<String, Object?> json) {
    return Attendee(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? '',
      email: json['email'] as String?,
      ticketType: json['ticketType'] as String? ?? '',
      checkedIn: (json['checkedIn'] as bool?) ?? false,
      checkedInAt: DateTime.tryParse(json['checkedInAt'] as String? ?? ''),
      eventId: json['eventId'] as String? ?? '',
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0),
    );
  }

  @override
  bool operator ==(Object other) {
    if (identical(this, other)) return true;
    return other is Attendee && other.id == id;
  }

  @override
  int get hashCode => id.hashCode;
}
