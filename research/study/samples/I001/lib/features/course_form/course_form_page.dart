import 'package:flutter/material.dart';

import '../../app/app_scope.dart';
import '../../data/models/course.dart';
import '../../ui/components/app_async_view.dart';
import '../../ui/components/app_icon_button.dart';

class CourseFormPage extends StatefulWidget {
  const CourseFormPage({super.key, this.entityId});

  final String? entityId;

  @override
  State<CourseFormPage> createState() => _CourseFormPageState();
}

class _CourseFormPageState extends State<CourseFormPage> {
  final GlobalKey<FormState> _formKey = GlobalKey<FormState>();
  late final TextEditingController _titleController;
  late final TextEditingController _instructorController;
  late final TextEditingController _descriptionController;
  late final TextEditingController _progressController;
  DateTime? _valueCreatedAt;
  AppScope? _scope;
  Course? _existing;
  bool _hydrated = false;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _titleController = TextEditingController();
    _instructorController = TextEditingController();
    _descriptionController = TextEditingController();
    _progressController = TextEditingController();
    _hydrated = widget.entityId == null;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final scope = AppScope.of(context);
    if (identical(scope, _scope)) return;
    _scope?.courses.removeListener(_handleControllerChanged);
    _scope = scope;
    scope.courses.addListener(_handleControllerChanged);
    if (_hydrated) return;
    final item = _find(scope.courses.items);
    if (item != null) {
      _applyItem(item);
      _existing = item;
      _hydrated = true;
    }
  }

  @override
  void dispose() {
    _scope?.courses.removeListener(_handleControllerChanged);
    _titleController.dispose();
    _instructorController.dispose();
    _descriptionController.dispose();
    _progressController.dispose();
    super.dispose();
  }

  void _handleControllerChanged() {
    if (!mounted) return;
    final scope = _scope;
    if (scope == null) return;
    if (!_hydrated) {
      final item = _find(scope.courses.items);
      if (item != null) {
        _applyItem(item);
        setState(() {
          _existing = item;
          _hydrated = true;
        });
        return;
      }
    }
    setState(() {});
  }

  Course? _find(List<Course> items) {
    final id = widget.entityId;
    if (id == null) return null;
    for (final item in items) {
      if (item.id == id) return item;
    }
    return null;
  }

  void _applyItem(Course item) {
    _titleController.text = item.title;
    _instructorController.text = item.instructor;
    _descriptionController.text = item.description ?? '';
    _progressController.text = item.progress.toString();
    _valueCreatedAt = item.createdAt;
  }

  Future<void> _save() async {
    final form = _formKey.currentState;
    if (form == null || !form.validate()) return;
    final scope = AppScope.of(context);
    final controller = scope.courses;
    setState(() {
      _saving = true;
    });
    try {
      final draft = Course(
        id: _existing?.id ?? '',
      title: _titleController.text.trim(),
      instructor: _instructorController.text.trim(),
      description: _nullableText(_descriptionController.text),
      progress: int.tryParse(_progressController.text.trim()) ?? 0,
      createdAt: (_valueCreatedAt ?? DateTime.now()),
      );
      if (_existing == null) {
        final created = await controller.create(draft);
        if (!mounted) return;
        if (created == null) {
          setState(() {
            _saving = false;
          });
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Could not save. Please try again.')),
          );
          return;
        }
      } else {
        await controller.update(draft);
        if (!mounted) return;
      }
      setState(() {
        _saving = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Saved')),
      );
      Navigator.of(context).maybePop();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not save: ' + error.toString())),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final controller = scope.courses;
    final isEditing = widget.entityId != null;
    return Scaffold(
      appBar: AppBar(
        title: Text('Edit Course'),
      ),
      body: ListenableBuilder(
        listenable: Listenable.merge(<Listenable>[controller]),
        builder: (context, _) {
          if (isEditing && !_hydrated) {
            return AppAsyncView(
              isLoading: controller.isLoading,
              error: controller.error,
              onRetry: controller.load,
              isEmpty: !controller.isLoading,
              emptyIcon: Icons.search_off,
              emptyTitle: 'Record not found',
              emptyMessage: 'It may have been removed. Go back and try again.',
              emptyAction: OutlinedButton.icon(
                onPressed: () {
                  Navigator.of(context).maybePop();
                },
                icon: const Icon(Icons.arrow_back),
                label: const Text('Back'),
                style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48)),
              ),
              child: const SizedBox.shrink(),
            );
          }
          return _formBody(context);
        },
      ),
    );
  }

  Widget _formBody(BuildContext context) {
    final theme = Theme.of(context);
    final editing = _existing != null;
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 720),
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: <Widget>[
    TextFormField(
      controller: _titleController,
      textInputAction: TextInputAction.next,
      decoration: const InputDecoration(
        labelText: 'Course',
        border: OutlineInputBorder(),
      ),
      validator: (value) {
      final text = value?.trim() ?? '';
      if (text.isEmpty) return 'Course is required';
      return null;
      },
    ),
    TextFormField(
      controller: _instructorController,
      textInputAction: TextInputAction.next,
      decoration: const InputDecoration(
        labelText: 'Instructor',
        border: OutlineInputBorder(),
      ),
      validator: (value) {
      final text = value?.trim() ?? '';
      if (text.isEmpty) return 'Instructor is required';
      return null;
      },
    ),
    TextFormField(
      controller: _descriptionController,
      textInputAction: TextInputAction.newline,
      minLines: 3,
      maxLines: 6,
      keyboardType: TextInputType.multiline,
      decoration: const InputDecoration(
        labelText: 'Description',
        border: OutlineInputBorder(),
      ),
      validator: (value) {
      final text = value?.trim() ?? '';
      if (text.isEmpty) return null;
      return null;
      },
    ),
    TextFormField(
      controller: _progressController,
      textInputAction: TextInputAction.next,
      keyboardType: TextInputType.number,
      decoration: const InputDecoration(
        labelText: 'Progress %',
        border: OutlineInputBorder(),
      ),
      validator: (value) {
      final text = value?.trim() ?? '';
      if (text.isEmpty) return 'Progress % is required';
      if (int.tryParse(text) == null) return 'Enter a whole number';
      return null;
      },
    ),
    _dateField(
      label: 'Created',
      value: _valueCreatedAt,
      isRequired: true,
      onChanged: (value) {
        setState(() {
          _valueCreatedAt = value;
        });
      },
    ),
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: _saving ? null : _save,
                icon: _saving
                    ? SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: theme.colorScheme.onPrimary,
                        ),
                      )
                    : const Icon(Icons.check),
                label: Text(
                  _saving
                      ? 'Saving…'
                      : editing
                          ? 'Save changes'
                          : 'Save Course',
                ),
                style: FilledButton.styleFrom(minimumSize: const Size(48, 48)),
              ),
              const SizedBox(height: 8),
              OutlinedButton(
                onPressed: _saving
                    ? null
                    : () {
                        Navigator.of(context).maybePop();
                      },
                style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48)),
                child: const Text('Cancel'),
              ),
              const SizedBox(height: 24),
            ],
          ),
        ),
      ),
    );
  }

  Widget _dateField({
    required String label,
    required DateTime? value,
    required bool isRequired,
    required ValueChanged<DateTime?> onChanged,
  }) {
    return FormField<DateTime>(
      initialValue: value,
      validator: (current) {
        if (isRequired && current == null) {
          return label + ' is required';
        }
        return null;
      },
      builder: (field) {
        final theme = Theme.of(field.context);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.event_outlined),
              title: Text(label),
              subtitle: Text(
                field.value == null
                    ? 'Not set'
                    : MaterialLocalizations.of(field.context).formatMediumDate(
                        field.value!.toLocal(),
                      ),
              ),
              trailing: field.value == null
                  ? null
                  : AppIconButton(
                      icon: Icons.close,
                      tooltip: 'Clear ' + label,
                      onPressed: () {
                        field.didChange(null);
                        onChanged(null);
                      },
                    ),
              onTap: () async {
                final picked = await showDatePicker(
                  context: field.context,
                  initialDate: field.value ?? DateTime.now(),
                  firstDate: DateTime(1900),
                  lastDate: DateTime(2100),
                );
                if (picked == null) return;
                field.didChange(picked);
                onChanged(picked);
              },
            ),
            if (field.hasError)
              Padding(
                padding: const EdgeInsets.only(left: 16, bottom: 8),
                child: Text(
                  field.errorText!,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.error,
                  ),
                ),
              ),
          ],
        );
      },
    );
  }

  String? _nullableText(String value) {
    final text = value.trim();
    return text.isEmpty ? null : text;
  }
}


