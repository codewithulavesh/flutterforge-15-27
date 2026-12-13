import 'package:flutter/material.dart';

import '../data/repositories/course_repository.dart';
import '../data/seed/course_seed.dart';
import '../state/app_settings_controller.dart';
import '../state/course_controller.dart';
import 'app_scope.dart';
import 'navigation.dart';
import 'router.dart';
import 'theme.dart';

/// Root widget: owns controller lifetime, theme mode and the route table.
class CampusLoginApp extends StatefulWidget {
  const CampusLoginApp({super.key});

  @override
  State<CampusLoginApp> createState() => _CampusLoginAppState();
}

class _CampusLoginAppState extends State<CampusLoginApp> {
  late final AppSettingsController _settings;
  late final CourseController _courses;

  @override
  void initState() {
    super.initState();
    _settings = AppSettingsController();
    _courses = CourseController(
      InMemoryCourseRepository(seedCourses()),
    );
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) {
        return;
      }
      Future<void>.microtask(_loadControllers);
    });
  }

  Future<void> _loadControllers() async {
    if (!mounted) {
      return;
    }
    await Future.wait(<Future<void>>[
      _courses.load(),
    ]);
  }

  @override
  void dispose() {
    _courses.dispose();
    _settings.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _settings,
      builder: (BuildContext context, Widget? _) {
        return MaterialApp(
          title: 'Campus Login',
          debugShowCheckedModeBanner: false,
          theme: buildLightTheme(),
          darkTheme: buildDarkTheme(),
          themeMode: _settings.themeMode,
          home: const HomeShell(),
          onGenerateRoute: onGenerateRoute,
          builder: (BuildContext context, Widget? child) {
            return AppScope(
              settings: _settings,
              courses: _courses,
              child: child ?? const SizedBox.shrink(),
            );
          },
        );
      },
    );
  }
}
