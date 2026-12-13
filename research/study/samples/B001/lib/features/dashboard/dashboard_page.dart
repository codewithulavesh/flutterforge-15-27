import 'package:flutter/material.dart';

import '../../app/app_scope.dart';
import '../../data/models/event.dart';
import '../../ui/components/app_async_view.dart';
import '../../ui/components/app_icon_button.dart';
import '../../ui/components/app_section_header.dart';
import '../../ui/components/app_stat_tile.dart';
import '../event_detail/event_detail_page.dart';
import '../event_form/event_form_page.dart';
import '../event_list/event_list_page.dart';

class DashboardPage extends StatelessWidget {
  const DashboardPage({super.key, this.entityId});

  final String? entityId;

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final controller = scope.events;
    return Scaffold(
      appBar: AppBar(
        title: Text('Tap Counter'),
      actions: <Widget>[
        AppIconButton(
          icon: Icons.settings_outlined,
          tooltip: 'Open settings',
          onPressed: () {
            Navigator.of(context).pushNamed('/settings');
          },
        ),
      ],
      ),
      body: ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
          final items = controller.items;
          return RefreshIndicator(
            onRefresh: controller.load,
            child: AppAsyncView(
              isLoading: controller.isLoading && items.isEmpty,
              error: items.isEmpty ? controller.error : null,
              onRetry: controller.load,
              isEmpty: items.isEmpty,
              emptyIcon: Icons.inbox_outlined,
              emptyTitle: 'No events yet',
              emptyMessage: 'A scheduled gathering with venue, capacity, and live check-in count.',
              emptyAction: FilledButton.icon(
                      onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const EventFormPage(),
                          ),
                        );
                      },
                      icon: const Icon(Icons.add),
                      label: Text('New Event'),
                      style: FilledButton.styleFrom(minimumSize: const Size(48, 48)),
                    ),
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.all(16),
                children: <Widget>[
                  _GreetingHeader(
                    appName: 'Tap Counter',
                    tagline: 'Run check-in, watch capacity, and keep the door moving.',
                  ),
                  const SizedBox(height: 16),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: FilledButton.icon(
                      onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const EventFormPage(),
                          ),
                        );
                      },
                      icon: const Icon(Icons.add),
                      label: Text('New Event'),
                      style: FilledButton.styleFrom(minimumSize: const Size(48, 48)),
                    ),
                  ),
                  const SizedBox(height: 16),
                  LayoutBuilder(
                    builder: (context, constraints) {
                      const gap = 12.0;
                      final columns = constraints.maxWidth >= 700 ? 2 : 1;
                      final tileWidth =
                          columns == 1 ? constraints.maxWidth : (constraints.maxWidth - gap) / 2;
                      return Wrap(
                        spacing: gap,
                        runSpacing: gap,
                        children: <Widget>[
        AppStatTile(
          label: 'Total events',
          value: items.length.toString(),
          icon: Icons.dashboard_customize_outlined,
        ),
        AppStatTile(
          label: 'Total Capacity',
          value: items.fold<int>(0, (sum, item) => sum + item.capacity).toString(),
          icon: Icons.calculate_outlined,
        ),
        AppStatTile(
          label: 'Upcoming Starts',
          value: items.where((item) => item.startsAt.isAfter(DateTime.now())).length.toString(),
          icon: Icons.event_outlined,
        ),
        AppStatTile(
          label: 'Added this week',
          value: items.where((item) => item.createdAt.isAfter(DateTime.now().subtract(const Duration(days: 7)))).length.toString(),
          icon: Icons.trending_up,
        ),
                        ].map((tile) => SizedBox(width: tileWidth, child: tile)).toList(growable: false),
                      );
                    },
                  ),
                  if (controller.error != null) ...<Widget>[
                    const SizedBox(height: 12),
                    _InlineError(
                      message: controller.error!,
                      onRetry: controller.load,
                      onDismiss: controller.clearError,
                    ),
                  ],
                AppSectionHeader(
                  title: 'Recent events',
                  action: TextButton(
                    onPressed: () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => const EventListPage(),
                        ),
                      );
                    },
                    child: const Text('View all'),
                  ),
                ),
                  const SizedBox(height: 4),
                  ...items.take(5).map(
                    (item) => Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Card(
                        clipBehavior: Clip.antiAlias,
                        child: ListTile(
                          leading: CircleAvatar(
                            backgroundColor: Theme.of(context).colorScheme.secondaryContainer,
                            child: Icon(
                              Icons.article_outlined,
                              color: Theme.of(context).colorScheme.onSecondaryContainer,
                            ),
                          ),
                          title: Text(
                            item.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          subtitle: Text(
                            _summary(context, item),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () {
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => EventDetailPage(entityId: item.id),
                      ),
                    );
                  },
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

class _GreetingHeader extends StatelessWidget {
  const _GreetingHeader({required this.appName, required this.tagline});

  final String appName;
  final String tagline;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          _greeting(),
          style: theme.textTheme.titleMedium?.copyWith(
            color: theme.colorScheme.primary,
          ),
        ),
        const SizedBox(height: 4),
        Text(
          appName,
          style: theme.textTheme.headlineMedium,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
        ),
        const SizedBox(height: 4),
        Text(
          tagline,
          style: theme.textTheme.bodyMedium?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
          maxLines: 3,
          overflow: TextOverflow.ellipsis,
        ),
      ],
    );
  }
}

String _greeting() {
  final hour = DateTime.now().hour;
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

String _summary(BuildContext context, Event item) {
  final parts = <String>[
      item.location.trim(),
      item.capacity.toString(),
  ].where((part) => part.isNotEmpty).toList(growable: false);
  return parts.isEmpty ? 'Open record' : parts.join(' • ');
}
class _InlineError extends StatelessWidget {
  const _InlineError({
    required this.message,
    required this.onRetry,
    required this.onDismiss,
  });

  final String message;
  final Future<void> Function() onRetry;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      color: theme.colorScheme.errorContainer,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        child: Row(
          children: <Widget>[
            Icon(Icons.error_outline, color: theme.colorScheme.onErrorContainer),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                message,
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onErrorContainer,
                ),
              ),
            ),
            TextButton(
              onPressed: () {
                onRetry();
              },
              style: TextButton.styleFrom(
                foregroundColor: theme.colorScheme.onErrorContainer,
                minimumSize: const Size(48, 48),
              ),
              child: const Text('Retry'),
            ),
            AppIconButton(
              icon: Icons.close,
              tooltip: 'Dismiss error',
              onPressed: onDismiss,
              color: theme.colorScheme.onErrorContainer,
            ),
          ],
        ),
      ),
    );
  }
}
