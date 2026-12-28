import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'providers/habit_provider.dart';
import 'core/theme/app_theme.dart';
import 'features/home/ui/home_screen.dart';

class JournalApp extends StatelessWidget {
  final HabitProvider habits;
  const JournalApp({super.key, required this.habits});
  @override
  Widget build(BuildContext context) => ChangeNotifierProvider.value(
      value: habits,
      child: MaterialApp(
          debugShowCheckedModeBanner: false,
          title: 'Habit journal',
          theme: journalTheme(),
          home: const HomeScreen()));
}
