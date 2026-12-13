import 'package:flutter/material.dart';

import '../../app/app_scope.dart';
import '../../data/models/course.dart';
import '../../ui/components/app_async_view.dart';
import '../../ui/components/app_confirm_dialog.dart';
import '../../ui/components/app_icon_button.dart';
import '../../ui/components/app_info_row.dart';
import '../../ui/components/app_section_header.dart';
import '../course_form/course_form_page.dart';

class CourseDetailPage extends StatelessWidget {
  const CourseDetailPage({super.key, this.entityId});

  final String? entityId;

  Course? _find(List<Course> items) {
    final id = entityId;
    if (id == null) return null;
    for (final item in items) {
      if (item.id == id) return item;
    }
    return null;
  }

  Future<void> _delete(BuildContext context, Course item) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'Delete course?',
      message:
          'This permanently removes "' + (item.title) + '" from this device.',
      confirmLabel: 'Delete',
    );
    if (!confirmed) return;
    final controller = AppScope.of(context).courses;
    try {
      await controller.remove(item.id);
      if (!context.mounted) return;
      Navigator.of(context).maybePop();
    } catch (error) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not delete: ' + error.toString())),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final controller = scope.courses;
    final scheme = Theme.of(context).colorScheme;
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final item = _find(controller.items);
        return Scaffold(
          appBar: AppBar(
            title: Text('Course Detail'),
            actions: item == null
                ? null
                : <Widget>[
          AppIconButton(
            icon: Icons.edit_outlined,
            tooltip: 'Edit course',
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => CourseFormPage(entityId: item.id),
                ),
              );
            },
          ),
          AppIconButton(
            icon: Icons.delete_outline,
            tooltip: 'Delete course',
            onPressed: () {
              _delete(context, item);
            },
          ),
                ],
          ),
          body: RefreshIndicator(
            onRefresh: controller.load,
            child: AppAsyncView(
              isLoading: controller.isLoading && controller.items.isEmpty,
              error: controller.items.isEmpty ? controller.error : null,
              onRetry: controller.load,
              isEmpty: item == null,
              emptyIcon: Icons.search_off,
              emptyTitle: 'Record not found',
              emptyMessage: 'It may have been removed. Go back and pick another record.',
              emptyAction: OutlinedButton.icon(
                onPressed: () {
                  Navigator.of(context).maybePop();
                },
                icon: const Icon(Icons.arrow_back),
                label: const Text('Back'),
                style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48)),
              ),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 720),
                  child: ListView(
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.all(16),
                    children: <Widget>[
                      _header(context, item!),
                      const SizedBox(height: 16),
                      const AppSectionHeader(title: 'Details'),
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                          child: Column(
                            children: <Widget>[
                AppInfoRow(
                  icon: Icons.short_text,
                  label: 'Course',
                  value: item.title.trim().isEmpty ? const Text('Not set') : Text(item.title),
                ),
                const Divider(height: 1),
                AppInfoRow(
                  icon: Icons.short_text,
                  label: 'Instructor',
                  value: item.instructor.trim().isEmpty ? const Text('Not set') : Text(item.instructor),
                ),
                const Divider(height: 1),
                AppInfoRow(
                  icon: Icons.notes,
                  label: 'Description',
                  value: item.description == null || item.description!.trim().isEmpty
            ? const Text('Not set')
            : Text(item.description!),
                ),
                const Divider(height: 1),
                AppInfoRow(
                  icon: Icons.numbers,
                  label: 'Progress %',
                  value: Text(item.progress.toString()),
                ),
                const Divider(height: 1),
                AppInfoRow(
                  icon: Icons.event_outlined,
                  label: 'Created',
                  value: Text(_dateLabel(context, item.createdAt)),
                ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _header(BuildContext context, Course item) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            CircleAvatar(
              radius: 28,
              backgroundColor: scheme.primaryContainer,
              child: Icon(
                Icons.article_outlined,
                color: scheme.onPrimaryContainer,
              ),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    item.title,
                    style: theme.textTheme.headlineSmall,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'A structured learning path with an instructor and completion progress.',
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: scheme.onSurfaceVariant,
                    ),
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

String _dateLabel(BuildContext context, DateTime? value) {
  if (value == null) return 'Not set';
  return MaterialLocalizations.of(context).formatMediumDate(value.toLocal());
}
