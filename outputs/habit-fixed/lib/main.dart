import 'package:flutter/material.dart';
import 'app.dart';
import 'services/hive_service.dart';
import 'providers/habit_provider.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final storage = HiveService.instance;
  try {
    await storage.init();
    final habits = HabitProvider(storage);
    await habits.loadHabits();
    runApp(JournalApp(habits: habits));
  } catch (e) {
    runApp(const MaterialApp(
        home: Scaffold(
            body: Center(
                child: Text(
                    'Unable to open your journal. Enable browser storage and reload.')))));
  }
}
