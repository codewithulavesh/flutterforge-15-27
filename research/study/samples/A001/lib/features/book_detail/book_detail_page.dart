import 'package:flutter/material.dart';

import '../../app/app_scope.dart';
import '../../data/models/book.dart';
import '../../ui/components/app_async_view.dart';
import '../../ui/components/app_confirm_dialog.dart';
import '../../ui/components/app_icon_button.dart';
import '../../ui/components/app_info_row.dart';
import '../../ui/components/app_section_header.dart';
import '../book_form/book_form_page.dart';

class BookDetailPage extends StatelessWidget {
  const BookDetailPage({super.key, this.entityId});

  final String? entityId;

  Book? _find(List<Book> items) {
    final id = entityId;
    if (id == null) return null;
    for (final item in items) {
      if (item.id == id) return item;
    }
    return null;
  }

  Future<void> _delete(BuildContext context, Book item) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'Delete book?',
      message:
          'This permanently removes "' + (item.title) + '" from this device.',
      confirmLabel: 'Delete',
    );
    if (!confirmed) return;
    final controller = AppScope.of(context).books;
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
    final controller = scope.books;
    final scheme = Theme.of(context).colorScheme;
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final item = _find(controller.items);
        return Scaffold(
          appBar: AppBar(
            title: Text('Book Detail'),
            actions: item == null
                ? null
                : <Widget>[
          AppIconButton(
            icon: Icons.edit_outlined,
            tooltip: 'Edit book',
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => BookFormPage(entityId: item.id),
                ),
              );
            },
          ),
          AppIconButton(
            icon: Icons.delete_outline,
            tooltip: 'Delete book',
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
                  label: 'Title',
                  value: item.title.trim().isEmpty ? const Text('Not set') : Text(item.title),
                ),
                const Divider(height: 1),
                AppInfoRow(
                  icon: Icons.short_text,
                  label: 'Author',
                  value: item.author.trim().isEmpty ? const Text('Not set') : Text(item.author),
                ),
                const Divider(height: 1),
                AppInfoRow(
                  icon: Icons.label_outline,
                  label: 'Status',
                  value: item.status.isEmpty
            ? const Text('Not set')
            : Align(
                alignment: Alignment.centerLeft,
                child: Chip(
                  label: Text(_label(item.status)),
                ),
              ),
                ),
                const Divider(height: 1),
                AppInfoRow(
                  icon: Icons.numbers,
                  label: 'Rating',
                  value: item.rating == null ? const Text('Not set') : Text(item.rating!.toString()),
                ),
                const Divider(height: 1),
                AppInfoRow(
                  icon: Icons.event_outlined,
                  label: 'Finished',
                  value: Text(_dateLabel(context, item.finishedAt)),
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

  Widget _header(BuildContext context, Book item) {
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
                    'A reading-list entry with author, reading state, rating, and finish date.',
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

String _label(String value) {
  if (value.isEmpty) return 'Not set';
  final text = value.replaceAll('_', ' ');
  return text[0].toUpperCase() + text.substring(1);
}
