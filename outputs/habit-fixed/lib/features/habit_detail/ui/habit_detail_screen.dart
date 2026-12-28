import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../providers/habit_provider.dart';
import '../../../widgets/monthly_heatmap_calendar.dart';
import '../../create_edit_habit/ui/create_edit_habit_screen.dart';

class HabitDetailScreen extends StatelessWidget {
  final String habitId;
  const HabitDetailScreen({super.key, required this.habitId});
  @override
  Widget build(BuildContext context) {
    final p = context.watch<HabitProvider>();
    final h = p.habits.where((h) => h.id == habitId).firstOrNull;
    if (h == null) return const Scaffold();
    final streak = p.getStreak(habitId);
    return Scaffold(
        appBar: AppBar(title: Text(h.name), actions: [
          IconButton(
              tooltip: 'Edit habit',
              icon: const Icon(Icons.edit_outlined),
              onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute(
                      builder: (_) => CreateEditHabitScreen(habit: h)))),
          IconButton(
              tooltip: h.isArchived ? 'Restore' : 'Archive',
              icon: Icon(h.isArchived
                  ? Icons.unarchive_outlined
                  : Icons.archive_outlined),
              onPressed: () async {
                await p.setHabitArchived(habitId, !h.isArchived);
                if (context.mounted) Navigator.pop(context);
              }),
          IconButton(
              tooltip: 'Delete habit',
              icon: const Icon(Icons.delete_outline),
              onPressed: () async {
                final yes = await showDialog<bool>(
                    context: context,
                    builder: (c) => AlertDialog(
                            title: const Text('Delete habit?'),
                            content:
                                const Text('This also removes all check-ins.'),
                            actions: [
                              TextButton(
                                  onPressed: () => Navigator.pop(c, false),
                                  child: const Text('Cancel')),
                              FilledButton(
                                  onPressed: () => Navigator.pop(c, true),
                                  child: const Text('Delete'))
                            ]));
                if (yes == true) {
                  await p.deleteHabit(habitId);
                  if (context.mounted) Navigator.pop(context);
                }
              })
        ]),
        body: Center(
            child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 640),
                child: Column(children: [
                  if (h.description?.isNotEmpty == true)
                    Padding(
                        padding: const EdgeInsets.all(12),
                        child: Text(h.description!,
                            maxLines: 3, overflow: TextOverflow.ellipsis)),
                  Padding(
                      padding: const EdgeInsets.all(16),
                      child: Text(
                          'Current ${streak.currentStreak}   ·   Best ${streak.longestStreak}   ·   Total ${p.getCheckInCount(habitId)}')),
                  Expanded(
                      child: MonthlyHeatmapCalendar(
                          colorValue: h.colorValue,
                          checkInDates: p.getCheckInsForHabit(habitId),
                          onDayTap: (date) {
                            final d = DateTime.parse(date);
                            if (!d.isAfter(DateTime.now()))
                              p.toggleCheckIn(habitId, d);
                          }))
                ]))));
  }
}
