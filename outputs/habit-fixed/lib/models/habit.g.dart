part of 'habit.dart';

class HabitAdapter extends TypeAdapter<Habit> {
  @override
  int get typeId => 0;
  @override
  Habit read(BinaryReader reader) {
    final fields = <int, dynamic>{};
    final count = reader.readByte();
    for (var i = 0; i < count; i++) {
      final index = reader.readByte();
      fields[index] = reader.read();
    }
    return Habit(
        id: fields[0],
        name: fields[1],
        description: fields[2],
        colorValue: fields[3],
        iconCodePoint: fields[4],
        iconFontFamily: fields[5],
        sortOrder: fields[6],
        isArchived: fields[7],
        createdAt: fields[8]);
  }

  @override
  void write(BinaryWriter writer, Habit habit) {
    final values = [
      habit.id,
      habit.name,
      habit.description,
      habit.colorValue,
      habit.iconCodePoint,
      habit.iconFontFamily,
      habit.sortOrder,
      habit.isArchived,
      habit.createdAt
    ];
    writer.writeByte(values.length);
    for (var i = 0; i < values.length; i++) {
      writer.writeByte(i);
      writer.write(values[i]);
    }
  }
}
