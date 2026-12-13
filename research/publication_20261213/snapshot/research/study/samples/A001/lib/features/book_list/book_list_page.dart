import 'package:flutter/material.dart';

import '../../app/app_scope.dart';
import '../../data/models/book.dart';
import '../../ui/components/app_async_view.dart';
import '../../ui/components/app_icon_button.dart';
import '../book_detail/book_detail_page.dart';
import '../book_form/book_form_page.dart';

class BookListPage extends StatefulWidget {
  const BookListPage({super.key, this.entityId});

  final String? entityId;

  @override
  State<BookListPage> createState() => _BookListPageState();
}

class _BookListPageState extends State<BookListPage> {
  final TextEditingController _searchController = TextEditingController();
  String _query = '';
  String? _filter;

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  List<Book> _visible(List<Book> source) {
    final filter = _filter;
    if (filter == null) return source;
    return source.where((item) => item.status == filter).toList(growable: false);
  }

  void _clearFilters() {
    _searchController.clear();
    setState(() {
      _query = '';
      _filter = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final controller = scope.books;
    return Scaffold(
      appBar: AppBar(
        title: Text('Books'),
      actions: <Widget>[
        AppIconButton(
          icon: Icons.add,
          tooltip: 'New Book',
          onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const BookFormPage(),
                          ),
                        );
                      },
        ),
      ],
      ),
      floatingActionButton: Semantics(
        button: true,
        label: 'New Book',
        child: ExcludeSemantics(
          child: FloatingActionButton(
            tooltip: 'New Book',
            onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const BookFormPage(),
                          ),
                        );
                      },
            child: const Icon(Icons.add),
          ),
        ),
      ),
      body: Column(
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: TextField(
              controller: _searchController,
              textInputAction: TextInputAction.search,
              onChanged: (value) {
                setState(() {
                  _query = value;
                });
              },
              decoration: InputDecoration(
                hintText: 'Search books',
                prefixIcon: const Icon(Icons.search),
                border: const OutlineInputBorder(),
                suffixIcon: _query.isEmpty
                    ? null
                    : AppIconButton(
                        icon: Icons.clear,
                        tooltip: 'Clear search',
                        onPressed: _clearFilters,
                      ),
              ),
            ),
          ),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
        child: Wrap(
          spacing: 8,
          runSpacing: 4,
          children: <Widget>[
            ChoiceChip(
              label: const Text('All'),
              selected: _filter == null,
              onSelected: (_) {
                setState(() {
                  _filter = null;
                });
              },
            ),
            ChoiceChip(
              label: Text(_label('Want to Read')),
              selected: _filter == 'Want to Read',
              onSelected: (selected) {
                setState(() {
                  _filter = selected ? 'Want to Read' : null;
                });
              },
            ),
            ChoiceChip(
              label: Text(_label('Reading')),
              selected: _filter == 'Reading',
              onSelected: (selected) {
                setState(() {
                  _filter = selected ? 'Reading' : null;
                });
              },
            ),
            ChoiceChip(
              label: Text(_label('Finished')),
              selected: _filter == 'Finished',
              onSelected: (selected) {
                setState(() {
                  _filter = selected ? 'Finished' : null;
                });
              },
            ),
            ChoiceChip(
              label: Text(_label('Paused')),
              selected: _filter == 'Paused',
              onSelected: (selected) {
                setState(() {
                  _filter = selected ? 'Paused' : null;
                });
              },
            ),
          ],
        ),
      ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: controller.load,
              child: ListenableBuilder(
                listenable: controller,
                builder: (context, _) {
                  final items = controller.items;
                  final visible = _visible(controller.search(_query));
                  final filtered = _query.trim().isNotEmpty || _filter != null;
                  return AppAsyncView(
                    isLoading: controller.isLoading && items.isEmpty,
                    error: items.isEmpty ? controller.error : null,
                    onRetry: controller.load,
                    isEmpty: items.isEmpty || visible.isEmpty,
                    emptyIcon: filtered ? Icons.search_off : Icons.inbox_outlined,
                    emptyTitle: filtered
                        ? 'No matches'
                        : 'No books yet',
                    emptyMessage: filtered
                        ? 'Try a different search or clear the filters.'
                        : 'A reading-list entry with author, reading state, rating, and finish date.',
                    emptyAction: filtered
                        ? TextButton(
                            onPressed: _clearFilters,
                            child: const Text('Clear filters'),
                          )
                        : FilledButton.icon(
                    onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const BookFormPage(),
                          ),
                        );
                      },
                    icon: const Icon(Icons.add),
                    label: const Text('New Book'),
                    style: FilledButton.styleFrom(minimumSize: const Size(48, 48)),
                  ),
                    child: ListView.builder(
                      physics: const AlwaysScrollableScrollPhysics(),
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 96),
                      itemCount: visible.length,
                      itemBuilder: (context, index) {
                        final item = visible[index];
                        final parts = _summary(context, item);
                        return Padding(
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
                                item.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                              subtitle: Text(
                                parts,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                              trailing: const Icon(Icons.chevron_right),
                              onTap: () {
                          Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) => BookDetailPage(entityId: item.id),
                            ),
                          );
                        },
                            ),
                          ),
                        );
                      },
                    ),
                  );
                },
              ),
            ),
          ),
        ],
      ),
    );
  }
}

String _label(String value) {
  if (value.isEmpty) return '';
  final text = value.replaceAll('_', ' ');
  return text[0].toUpperCase() + text.substring(1);
}

String _summary(BuildContext context, Book item) {
  final parts = <String>[
      item.author.trim(),
      item.status.isEmpty ? '' : _label(item.status),
  ].where((part) => part.isNotEmpty).toList(growable: false);
  return parts.isEmpty ? 'Open record' : parts.join(' • ');
}
