import 'package:flutter/material.dart';

import '../features/dashboard/dashboard_page.dart';
import '../features/course_list/course_list_page.dart';
import '../features/course_detail/course_detail_page.dart';
import '../features/course_form/course_form_page.dart';
import '../features/settings/settings_page.dart';
import 'navigation.dart';
import 'theme.dart';

/// Resolves every route declared by the product spec.
///
/// Detail and form routes receive the trailing identifier as `entityId`; pages
/// own the decoding of that identifier into a repository lookup. Unmatched
/// routes render [NotFoundPage] instead of crashing or showing a blank screen.
Route<dynamic>? onGenerateRoute(RouteSettings settings) {
  final String routeName = settings.name ?? '/';
  final Uri? parsed = Uri.tryParse(routeName);
  final String path = parsed == null || parsed.path.isEmpty ? routeName : parsed.path;

  switch (path) {
    // Spec route: /
    case '/':
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (BuildContext context) => const DashboardPage(),
      );
    // Spec route: /courses
    case '/courses':
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (BuildContext context) => const CourseListPage(),
      );
    // Spec route: /settings
    case '/settings':
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (BuildContext context) => const SettingsPage(),
      );
    default:
      break;
  }

    // Spec route: /courses/:id
    final RegExp courseDetailRoutePattern = RegExp('^/courses/([^/]+)\$');
    final RegExpMatch? courseDetailRouteMatch = courseDetailRoutePattern.firstMatch(path);
    if (courseDetailRouteMatch != null) {
      final String rawId = courseDetailRouteMatch.group(1) ?? '';
      final String entityId = Uri.decodeComponent(rawId);
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (BuildContext context) => CourseDetailPage(entityId: entityId),
      );
    }
    // Spec route: /courses/:id/edit
    final RegExp courseFormRoutePattern = RegExp('^/courses/([^/]+)/edit\$');
    final RegExpMatch? courseFormRouteMatch = courseFormRoutePattern.firstMatch(path);
    if (courseFormRouteMatch != null) {
      final String rawId = courseFormRouteMatch.group(1) ?? '';
      final String entityId = Uri.decodeComponent(rawId);
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (BuildContext context) => CourseFormPage(entityId: entityId),
      );
    }

  return MaterialPageRoute<void>(
    settings: settings,
    builder: (BuildContext context) => NotFoundPage(routeName: routeName),
  );
}

/// Friendly terminal state for a link that no longer maps to a screen.
class NotFoundPage extends StatelessWidget {
  const NotFoundPage({super.key, this.routeName});

  /// The requested route, shown so a broken link is easy to report.
  final String? routeName;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme colorScheme = theme.colorScheme;
    final String? missingRoute = routeName;

    return Scaffold(
      appBar: AppBar(title: const Text('Page not found')),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(appSpaceXl),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(
                  Icons.explore_off_outlined,
                  size: 56,
                  color: colorScheme.primary,
                ),
                const SizedBox(height: appSpaceLg),
                Text(
                  'That page does not exist',
                  style: theme.textTheme.headlineSmall,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: appSpaceSm),
                Text(
                  'The link may be out of date. Return to the app shell and pick a destination.',
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: colorScheme.onSurfaceVariant,
                  ),
                  textAlign: TextAlign.center,
                ),
                if (missingRoute != null && missingRoute.isNotEmpty) ...<Widget>[
                  const SizedBox(height: appSpaceSm),
                  Text(
                    missingRoute,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colorScheme.onSurfaceVariant,
                    ),
                    textAlign: TextAlign.center,
                  ),
                ],
                const SizedBox(height: appSpaceXl),
                FilledButton.icon(
                  onPressed: () {
                    Navigator.of(context).pushAndRemoveUntil(
                      MaterialPageRoute<void>(
                        builder: (BuildContext context) => const HomeShell(),
                      ),
                      (Route<dynamic> route) => false,
                    );
                  },
                  icon: const Icon(Icons.home_outlined),
                  label: const Text('Go home'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
