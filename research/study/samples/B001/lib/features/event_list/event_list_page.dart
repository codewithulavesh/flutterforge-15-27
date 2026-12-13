import 'package:flutter/material.dart';

import '../../app/app_scope.dart';
import '../../data/models/event.dart';
import '../../ui/components/app_async_view.dart';
import '../../ui/components/app_icon_button.dart';
import '../event_detail/event_detail_page.dart';
import '../event_form/event_form_page.dart';

class EventListPage extends StatefulWidget {
  const EventListPage({super.key, this.entityId});

  final String? entityId;

  @override
  State<EventListPage> createState() => _EventListPageState();
}

class _EventListPageState extends State<EventListPage> {
  final TextEditingController _searchController = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  List<Event> _visible(List<Event> source) {
    return source;
  }

  void _clearFilters() {
    _searchController.clear();
    setState(() {
      _query = '';
    });
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final controller = scope.events;
    return Scaffold(
      appBar: AppBar(
        title: Text('Events'),
      actions: <Widget>[
        AppIconButton(
          icon: Icons.add,
          tooltip: 'New Event',
          onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const EventFormPage(),
                          ),
                        );
                      },
        ),
      ],
      ),
      floatingActionButton: Semantics(
        button: true,
        label: 'New Event',
        child: ExcludeSemantics(
          child: FloatingActionButton(
            tooltip: 'New Event',
            onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const EventFormPage(),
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
                hintText: 'Search events',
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
          Expanded(
            child: RefreshIndicator(
              onRefresh: controller.load,
              child: ListenableBuilder(
                listenable: controller,
                builder: (context, _) {
                  final items = controller.items;
                  final visible = _visible(controller.search(_query));
                  final filtered = _query.trim().isNotEmpty;
                  return AppAsyncView(
                    isLoading: controller.isLoading && items.isEmpty,
                    error: items.isEmpty ? controller.error : null,
                    onRetry: controller.load,
                    isEmpty: items.isEmpty || visible.isEmpty,
                    emptyIcon: filtered ? Icons.search_off : Icons.inbox_outlined,
                    emptyTitle: filtered
                        ? 'No matches'
                        : 'No events yet',
                    emptyMessage: filtered
                        ? 'Try a different search or clear the filters.'
                        : 'A scheduled gathering with venue, capacity, and live check-in count.',
                    emptyAction: filtered
                        ? TextButton(
                            onPressed: _clearFilters,
                            child: const Text('Clear filters'),
                          )
                        : FilledButton.icon(
                    onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const EventFormPage(),
                          ),
                        );
                      },
                    icon: const Icon(Icons.add),
                    label: const Text('New Event'),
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
                                item.name,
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
                              builder: (_) => EventDetailPage(entityId: item.id),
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


String _summary(BuildContext context, Event item) {
  final parts = <String>[
      item.location.trim(),
      item.capacity.toString(),
  ].where((part) => part.isNotEmpty).toList(growable: false);
  return parts.isEmpty ? 'Open record' : parts.join(' • ');
}
