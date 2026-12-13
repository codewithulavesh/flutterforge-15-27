import 'package:flutter/material.dart';

import '../../app/app_scope.dart';
import '../../data/models/event.dart';
import '../../ui/components/app_async_view.dart';
import '../../ui/components/app_icon_button.dart';

class EventFormPage extends StatefulWidget {
  const EventFormPage({super.key, this.entityId});

  final String? entityId;

  @override
  State<EventFormPage> createState() => _EventFormPageState();
}

class _EventFormPageState extends State<EventFormPage> {
  final GlobalKey<FormState> _formKey = GlobalKey<FormState>();
  late final TextEditingController _nameController;
  late final TextEditingController _locationController;
  late final TextEditingController _capacityController;
  late final TextEditingController _checkedInCountController;
  DateTime? _valueStartsAt;
  DateTime? _valueCreatedAt;
  AppScope? _scope;
  Event? _existing;
  bool _hydrated = false;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _nameController = TextEditingController();
    _locationController = TextEditingController();
    _capacityController = TextEditingController();
    _checkedInCountController = TextEditingController();
    _hydrated = widget.entityId == null;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final scope = AppScope.of(context);
    if (identical(scope, _scope)) return;
    _scope?.events.removeListener(_handleControllerChanged);
    _scope = scope;
    scope.events.addListener(_handleControllerChanged);
    if (_hydrated) return;
    final item = _find(scope.events.items);
    if (item != null) {
      _applyItem(item);
      _existing = item;
      _hydrated = true;
    }
  }

  @override
  void dispose() {
    _scope?.events.removeListener(_handleControllerChanged);
    _nameController.dispose();
    _locationController.dispose();
    _capacityController.dispose();
    _checkedInCountController.dispose();
    super.dispose();
  }

  void _handleControllerChanged() {
    if (!mounted) return;
    final scope = _scope;
    if (scope == null) return;
    if (!_hydrated) {
      final item = _find(scope.events.items);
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

  Event? _find(List<Event> items) {
    final id = widget.entityId;
    if (id == null) return null;
    for (final item in items) {
      if (item.id == id) return item;
    }
    return null;
  }

  void _applyItem(Event item) {
    _nameController.text = item.name;
    _valueStartsAt = item.startsAt;
    _locationController.text = item.location;
    _capacityController.text = item.capacity.toString();
    _checkedInCountController.text = item.checkedInCount.toString();
    _valueCreatedAt = item.createdAt;
  }

  Future<void> _save() async {
    final form = _formKey.currentState;
    if (form == null || !form.validate()) return;
    final scope = AppScope.of(context);
    final controller = scope.events;
    setState(() {
      _saving = true;
    });
    try {
      final draft = Event(
        id: _existing?.id ?? '',
      name: _nameController.text.trim(),
      startsAt: (_valueStartsAt ?? DateTime.now()),
      location: _locationController.text.trim(),
      capacity: int.tryParse(_capacityController.text.trim()) ?? 0,
      checkedInCount: int.tryParse(_checkedInCountController.text.trim()) ?? 0,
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
    final controller = scope.events;
    final isEditing = widget.entityId != null;
    return Scaffold(
      appBar: AppBar(
        title: Text('Edit Event'),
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
      controller: _nameController,
      textInputAction: TextInputAction.next,
      decoration: const InputDecoration(
        labelText: 'Event',
        border: OutlineInputBorder(),
      ),
      validator: (value) {
      final text = value?.trim() ?? '';
      if (text.isEmpty) return 'Event is required';
      return null;
      },
    ),
    _dateField(
      label: 'Starts',
      value: _valueStartsAt,
      isRequired: true,
      onChanged: (value) {
        setState(() {
          _valueStartsAt = value;
        });
      },
    ),
    TextFormField(
      controller: _locationController,
      textInputAction: TextInputAction.next,
      decoration: const InputDecoration(
        labelText: 'Location',
        border: OutlineInputBorder(),
      ),
      validator: (value) {
      final text = value?.trim() ?? '';
      if (text.isEmpty) return 'Location is required';
      return null;
      },
    ),
    TextFormField(
      controller: _capacityController,
      textInputAction: TextInputAction.next,
      keyboardType: TextInputType.number,
      decoration: const InputDecoration(
        labelText: 'Capacity',
        border: OutlineInputBorder(),
      ),
      validator: (value) {
      final text = value?.trim() ?? '';
      if (text.isEmpty) return 'Capacity is required';
      if (int.tryParse(text) == null) return 'Enter a whole number';
      return null;
      },
    ),
    TextFormField(
      controller: _checkedInCountController,
      textInputAction: TextInputAction.next,
      keyboardType: TextInputType.number,
      decoration: const InputDecoration(
        labelText: 'Checked in',
        border: OutlineInputBorder(),
      ),
      validator: (value) {
      final text = value?.trim() ?? '';
      if (text.isEmpty) return 'Checked in is required';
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
                          : 'Save Event',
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

}


