import '../../weekly_calendar/ui/weekly_calendar_screen.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../models/habit.dart';
import '../../../providers/habit_provider.dart';
import '../../../widgets/habit_card.dart';
import '../../../widgets/empty_state.dart';
import '../../create_edit_habit/ui/create_edit_habit_screen.dart';
import '../../habit_detail/ui/habit_detail_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  bool _isReorderMode = false;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final provider = context.watch<HabitProvider>();
    final habits =
        provider.showArchived ? provider.archivedHabits : provider.activeHabits;
    final screenWidth = MediaQuery.of(context).size.width;
    final isWide = screenWidth >= 600;

    return Scaffold(
      appBar: AppBar(
        title: Text(
          provider.showArchived ? 'Archived Habits' : 'My Habits',
          style: theme.textTheme.headlineSmall?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        actions: [
          IconButton(
              tooltip: 'Weekly calendar',
              icon: const Icon(Icons.calendar_month_outlined),
              onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute(
                      builder: (_) => Scaffold(
                          appBar: AppBar(title: const Text('Weekly calendar')),
                          body:
                              const SafeArea(child: WeeklyCalendarScreen()))))),
          if (provider.archivedCount > 0 || provider.showArchived)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: FilterChip(
                selected: provider.showArchived,
                onSelected: (_) => provider.toggleShowArchived(),
                avatar: const Icon(Icons.archive_rounded, size: 18),
                label: Text(provider.showArchived ? 'All' : 'Archive'),
              ),
            ),
          if (habits.isNotEmpty && !provider.showArchived)
            IconButton(
              icon: Icon(
                _isReorderMode
                    ? Icons.drag_handle_rounded
                    : Icons.reorder_rounded,
              ),
              onPressed: () => setState(() => _isReorderMode = !_isReorderMode),
              tooltip: _isReorderMode ? 'Done reordering' : 'Reorder habits',
            ),
        ],
      ),
      body: SafeArea(
        child: habits.isEmpty
            ? _buildEmptyState(context, provider)
            : isWide && !_isReorderMode
                ? _buildGrid(context, habits, provider)
                : _buildList(context, habits, provider),
      ),
      floatingActionButton: provider.showArchived || habits.isEmpty
          ? null
          : FloatingActionButton.extended(
              onPressed: () => _navigateToCreate(context),
              icon: const Icon(Icons.add_rounded),
              label: const Text('New Habit'),
            ),
    );
  }

  Widget _buildEmptyState(BuildContext context, HabitProvider provider) {
    if (provider.showArchived) {
      return const EmptyState(
        icon: Icons.archive_rounded,
        title: 'No archived habits',
        description: 'Archived habits will appear here',
      );
    }
    return EmptyState(
      icon: Icons.spa_rounded,
      title: 'Create your first habit',
      description: 'Start building better routines one day at a time',
      actionLabel: 'Create Habit',
      onAction: () => _navigateToCreate(context),
    );
  }

  Widget _buildList(
    BuildContext context,
    List<Habit> habits,
    HabitProvider provider,
  ) {
    if (_isReorderMode && !provider.showArchived) {
      return ReorderableListView.builder(
        itemCount: habits.length,
        onReorderItem: (oldIndex, newIndex) =>
            _handleReorder(oldIndex, newIndex, habits, provider),
        itemBuilder: (context, index) {
          final habit = habits[index];
          final streak = provider.getStreak(habit.id);
          final checkIns = provider.getCheckInsForHabit(habit.id);
          return HabitCard(
            key: ValueKey(habit.id),
            habit: habit,
            streakResult: streak,
            lastCheckInDate: checkIns.isNotEmpty ? checkIns.last : null,
            onTap: () => _navigateToDetail(context, habit.id),
            onCheckIn: () => _handleCheckIn(provider, habit.id),
          );
        },
      );
    }

    return ListView.builder(
      padding: const EdgeInsets.only(bottom: 96),
      itemCount: habits.length,
      itemBuilder: (context, index) {
        final habit = habits[index];
        final streak = provider.getStreak(habit.id);
        final checkIns = provider.getCheckInsForHabit(habit.id);
        return HabitCard(
          key: ValueKey(habit.id),
          habit: habit,
          streakResult: streak,
          lastCheckInDate: checkIns.isNotEmpty ? checkIns.last : null,
          onTap: () => _navigateToDetail(context, habit.id),
          onCheckIn: () => _handleCheckIn(provider, habit.id),
        );
      },
    );
  }

  Widget _buildGrid(
    BuildContext context,
    List<Habit> habits,
    HabitProvider provider,
  ) {
    return GridView.builder(
      padding: const EdgeInsets.fromLTRB(8, 8, 8, 96),
      gridDelegate: SliverGridDelegateWithMaxCrossAxisExtent(
        maxCrossAxisExtent: 400,
        mainAxisSpacing: 8,
        crossAxisSpacing: 8,
        mainAxisExtent: 200,
      ),
      itemCount: habits.length,
      itemBuilder: (context, index) {
        final habit = habits[index];
        final streak = provider.getStreak(habit.id);
        final checkIns = provider.getCheckInsForHabit(habit.id);
        return SizedBox(
          child: HabitCard(
            habit: habit,
            streakResult: streak,
            lastCheckInDate: checkIns.isNotEmpty ? checkIns.last : null,
            onTap: () => _navigateToDetail(context, habit.id),
            onCheckIn: () => _handleCheckIn(provider, habit.id),
          ),
        );
      },
    );
  }

  Future<void> _handleReorder(
    int oldIndex,
    int newIndex,
    List<Habit> habits,
    HabitProvider provider,
  ) async {
    final reordered = List<Habit>.from(habits);
    final item = reordered.removeAt(oldIndex);
    reordered.insert(newIndex, item);
    await provider.reorderHabits(reordered.map((h) => h.id).toList());
  }

  Future<void> _handleCheckIn(HabitProvider provider, String habitId) async {
    await provider.toggleTodayCheckIn(habitId);
  }

  void _navigateToCreate(BuildContext context) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => const CreateEditHabitScreen(),
      ),
    );
  }

  void _navigateToDetail(BuildContext context, String habitId) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => HabitDetailScreen(habitId: habitId),
      ),
    );
  }
}
