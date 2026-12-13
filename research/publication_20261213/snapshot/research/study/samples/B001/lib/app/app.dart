import 'package:flutter/material.dart';

import '../data/repositories/event_repository.dart';
import '../data/repositories/attendee_repository.dart';
import '../data/seed/event_seed.dart';
import '../data/seed/attendee_seed.dart';
import '../state/app_settings_controller.dart';
import '../state/event_controller.dart';
import '../state/attendee_controller.dart';
import 'app_scope.dart';
import 'navigation.dart';
import 'router.dart';
import 'theme.dart';

/// Root widget: owns controller lifetime, theme mode and the route table.
class TapCounterApp extends StatefulWidget {
  const TapCounterApp({super.key});

  @override
  State<TapCounterApp> createState() => _TapCounterAppState();
}

class _TapCounterAppState extends State<TapCounterApp> {
  late final AppSettingsController _settings;
  late final EventController _events;
  late final AttendeeController _attendees;

  @override
  void initState() {
    super.initState();
    _settings = AppSettingsController();
    _events = EventController(
      InMemoryEventRepository(seedEvents()),
    );
    _attendees = AttendeeController(
      InMemoryAttendeeRepository(seedAttendees()),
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
      _events.load(),
      _attendees.load(),
    ]);
  }

  @override
  void dispose() {
    _events.dispose();
    _attendees.dispose();
    _settings.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _settings,
      builder: (BuildContext context, Widget? _) {
        return MaterialApp(
          title: 'Tap Counter',
          debugShowCheckedModeBanner: false,
          theme: buildLightTheme(),
          darkTheme: buildDarkTheme(),
          themeMode: _settings.themeMode,
          home: const HomeShell(),
          onGenerateRoute: onGenerateRoute,
          builder: (BuildContext context, Widget? child) {
            return AppScope(
              settings: _settings,
              events: _events,
              attendees: _attendees,
              child: child ?? const SizedBox.shrink(),
            );
          },
        );
      },
    );
  }
}
