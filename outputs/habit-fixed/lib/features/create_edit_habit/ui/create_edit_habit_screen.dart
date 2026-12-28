import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../models/habit.dart';
import '../../../providers/habit_provider.dart';
import '../../../widgets/icon_picker.dart';
import '../../../widgets/color_picker.dart';

class CreateEditHabitScreen extends StatefulWidget {
  final Habit? habit;
  const CreateEditHabitScreen({super.key, this.habit});
  @override
  State<CreateEditHabitScreen> createState() => _Editor();
}

class _Editor extends State<CreateEditHabitScreen> {
  late final name = TextEditingController(text: widget.habit?.name);
  late final description =
      TextEditingController(text: widget.habit?.description);
  late int color = widget.habit?.colorValue ?? 0xff009688;
  late IconData icon =
      habitIcon(widget.habit?.iconCodePoint ?? Icons.menu_book.codePoint);
  final form = GlobalKey<FormState>();
  bool busy = false;
  @override
  void dispose() {
    name.dispose();
    description.dispose();
    super.dispose();
  }

  Future<void> save() async {
    if (busy || !form.currentState!.validate()) return;
    setState(() => busy = true);
    final provider = context.read<HabitProvider>();
    try {
      final h = widget.habit;
      if (h == null) {
        await provider.addHabit(
            name: name.text.trim(),
            description: description.text.trim(),
            colorValue: color,
            iconCodePoint: icon.codePoint);
      } else {
        await provider.updateHabit(
            id: h.id,
            name: name.text.trim(),
            description: description.text.trim(),
            colorValue: color,
            iconCodePoint: icon.codePoint);
      }
      if (mounted) Navigator.pop(context);
    } catch (e) {
      if (mounted) {
        setState(() => busy = false);
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
            content: Text('Could not save this habit. Please try again.')));
      }
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(
          title: Text(widget.habit == null ? 'New habit' : 'Edit habit'),
          actions: [
            TextButton(onPressed: busy ? null : save, child: const Text('Save'))
          ]),
      body: Center(
          child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 620),
              child: Form(
                  key: form,
                  child: ListView(padding: const EdgeInsets.all(20), children: [
                    TextFormField(
                        controller: name,
                        maxLength: 64,
                        validator: (v) =>
                            v!.trim().isEmpty ? 'Name your habit' : null,
                        decoration: InputDecoration(
                            labelText: 'Habit name',
                            prefixIcon: Icon(icon, color: Color(color)))),
                    TextFormField(
                        controller: description,
                        maxLength: 200,
                        maxLines: 2,
                        decoration: const InputDecoration(
                            labelText: 'Description (optional)')),
                    const Text('Color'),
                    const SizedBox(height: 12),
                    ColorPicker(
                        selectedColorValue: color,
                        onColorSelected: (c) => setState(() => color = c)),
                    const SizedBox(height: 22),
                    const Text('Icon'),
                    const SizedBox(height: 12),
                    IconPicker(
                        selectedIcon: icon,
                        onIconSelected: (i) => setState(() => icon = i))
                  ])))));
}
