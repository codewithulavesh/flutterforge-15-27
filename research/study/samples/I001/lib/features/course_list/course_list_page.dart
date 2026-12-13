import 'package:flutter/material.dart';

import '../../app/app_scope.dart';
import '../../data/models/course.dart';
import '../../ui/components/app_async_view.dart';
import '../../ui/components/app_icon_button.dart';
import '../course_detail/course_detail_page.dart';
import '../course_form/course_form_page.dart';

class CourseListPage extends StatefulWidget {
  const CourseListPage({super.key, this.entityId});

  final String? entityId;

  @override
  State<CourseListPage> createState() => _CourseListPageState();
}

class _CourseListPageState extends State<CourseListPage> {
  final TextEditingController _searchController = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  List<Course> _visible(List<Course> source) {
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
    final controller = scope.courses;
    return Scaffold(
      appBar: AppBar(
        title: Text('Courses'),
      actions: <Widget>[
        AppIconButton(
          icon: Icons.add,
          tooltip: 'New Course',
          onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const CourseFormPage(),
                          ),
                        );
                      },
        ),
      ],
      ),
      floatingActionButton: Semantics(
        button: true,
        label: 'New Course',
        child: ExcludeSemantics(
          child: FloatingActionButton(
            tooltip: 'New Course',
            onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const CourseFormPage(),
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
                hintText: 'Search courses',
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
                        : 'No courses yet',
                    emptyMessage: filtered
                        ? 'Try a different search or clear the filters.'
                        : 'A structured learning path with an instructor and completion progress.',
                    emptyAction: filtered
                        ? TextButton(
                            onPressed: _clearFilters,
                            child: const Text('Clear filters'),
                          )
                        : FilledButton.icon(
                    onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const CourseFormPage(),
                          ),
                        );
                      },
                    icon: const Icon(Icons.add),
                    label: const Text('New Course'),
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
                              builder: (_) => CourseDetailPage(entityId: item.id),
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


String _summary(BuildContext context, Course item) {
  final parts = <String>[
      item.instructor.trim(),
      item.progress.toString(),
  ].where((part) => part.isNotEmpty).toList(growable: false);
  return parts.isEmpty ? 'Open record' : parts.join(' • ');
}
