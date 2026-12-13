import 'package:flutter/widgets.dart';

import '../state/app_settings_controller.dart';
import '../state/event_controller.dart';
import '../state/attendee_controller.dart';

/// Exposes the app's long-lived controllers to every route.
///
/// Screens read state with `AppScope.of(context).<entityName>` and rebuild with
/// a [ListenableBuilder] on that controller. The scope itself never changes its
/// identity, so [updateShouldNotify] stays false and pages avoid needless work.
class AppScope extends InheritedWidget {
  const AppScope({
    super.key,
    required this.settings,
    required this.events,
    required this.attendees,
    required super.child,
  });

  /// Theme preference shared by the whole app.
  final AppSettingsController settings;

  final EventController events;
  final AttendeeController attendees;

  /// Looks up the nearest scope and registers a dependency edge.
  static AppScope of(BuildContext context) {
    final AppScope? scope =
        context.dependOnInheritedWidgetOfExactType<AppScope>();
    assert(scope != null, 'AppScope.of() called without an AppScope ancestor.');
    return scope!;
  }

  @override
  bool updateShouldNotify(AppScope oldWidget) => false;
}
