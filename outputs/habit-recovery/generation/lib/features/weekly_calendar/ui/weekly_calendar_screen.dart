import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:intl/intl.dart';

import '../../../models/habit.dart';
import '../../../providers/habit_provider.dart';

class WeeklyCalendarScreen extends StatefulWidget {
  const WeeklyCalendarScreen({super.key});

  @override
  State<WeeklyCalendarScreen> createState() => _WeeklyCalendarScreenState();
}

class _WeeklyCalendarScreenState extends State<WeeklyCalendarScreen> {
  late final PageController _pageController;
  int _currentPage = 0;
  late DateTime _currentWeekStart;

  static const List<String> _dayLabels = [
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
    'Sun',
  ];

  @override
  void initState() {
    super.initState();
    _currentWeekStart = _getMonday(DateTime.now());
    _pageController = PageController();
  }

  @override
  void dispose() {
    _pageController.dispose();
    super.dispose();
  }

  static DateTime _getMonday(DateTime date) {
    final d = DateTime(date.year, date.month, date.day);
    final weekday = d.weekday;
    return d.subtract(Duration(days: weekday - 1));
  }

  String _formatWeekLabel(DateTime weekStart) {
    final weekEnd = weekStart.add(const Duration(days: 6));
    final fmt = DateFormat('MMM d');
    final yearFmt = weekStart.year != DateTime.now().year
        ? ' ${weekStart.year}'
        : '';
    return '${fmt.format(weekStart)} \u2013 ${fmt.format(weekEnd)}$yearFmt';
  }

  void _navigateToWeek(int direction) {
    final newPage = _currentPage + direction;
    _pageController.animateToPage(
      newPage,
      duration: const Duration(milliseconds: 300),
      curve: Curves.easeInOut,
    );
  }

  void _goToCurrentWeek() {
    final now = DateTime.now();
    final targetMonday = _getMonday(now);
    final currentMonday = _getMonday(DateTime.now());
    final diffWeeks =
        targetMonday.difference(currentMonday).inDays ~/ 7;
    final targetPage = _currentPage + diffWeeks;
    _pageController.animateToPage(
      targetPage,
      duration: const Duration(milliseconds: 300),
      curve: Curves.easeInOut,
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final provider = context.watch<HabitProvider>();
    final activeHabits = provider.activeHabits;
    final isCurrentWeek = _isCurrentWeek(_currentWeekStart);

    if (!provider.isLoaded) {
      return const Center(child: CircularProgressIndicator());
    }

    return Column(
      children: [
        _WeekNavigationBar(
          weekLabel: _formatWeekLabel(_currentWeekStart),
          isCurrentWeek: isCurrentWeek,
          onPrevious: () => _navigateToWeek(-1),
          onNext: () => _navigateToWeek(1),
          onToday: _goToCurrentWeek,
        ),
        Expanded(
          child: activeHabits.isEmpty
              ? _buildEmptyWeek()
              : _buildCalendarGrid(activeHabits, provider),
        ),
      ],
    );
  }

  bool _isCurrentWeek(DateTime monday) {
    final now = DateTime.now();
    final todayMonday = _getMonday(now);
    return monday.year == todayMonday.year &&
        monday.month == todayMonday.month &&
        monday.day == todayMonday.day;
  }

  Widget _buildEmptyWeek() {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            Icons.calendar_month_outlined,
            size: 64,
            color: Theme.of(context).colorScheme.onSurfaceVariant,
          ),
          const SizedBox(height: 16),
          Text(
            'No habits yet',
            style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
          ),
          const SizedBox(height: 8),
          Text(
            'Create a habit to see your weekly calendar',
            style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant
                      .withValues(alpha: 0.7),
                ),
            textAlign: TextAlign.center,
          ),
        ],
      ),
    );
  }

  Widget _buildCalendarGrid(
    List<Habit> habits,
    HabitProvider provider,
  ) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final isWide = constraints.maxWidth >= 600;

        return SingleChildScrollView(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _DayHeaderRow(
                  dayLabels: _dayLabels,
                  weekStart: _currentWeekStart,
                  isWide: isWide,
                ),
                const SizedBox(height: 8),
                ...habits.map(
                  (habit) => Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: _HabitCalendarRow(
                      habit: habit,
                      weekStart: _currentWeekStart,
                      provider: provider,
                      isWide: isWide,
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// Navigation bar with week label and arrows.
class _WeekNavigationBar extends StatelessWidget {
  final String weekLabel;
  final bool isCurrentWeek;
  final VoidCallback onPrevious;
  final VoidCallback onNext;
  final VoidCallback onToday;

  const _WeekNavigationBar({
    required this.weekLabel,
    required this.isCurrentWeek,
    required this.onPrevious,
    required this.onNext,
    required this.onToday,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          IconButton.filledTonal(
            onPressed: onPrevious,
            icon: const Icon(Icons.chevron_left),
            tooltip: 'Previous week',
            style: IconButton.styleFrom(
              backgroundColor: theme.colorScheme.surfaceVariant,
              foregroundColor: theme.colorScheme.onSurface,
            ),
          ),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                weekLabel,
                style: theme.textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w600,
                  color: theme.colorScheme.onSurface,
                ),
              ),
              if (!isCurrentWeek) ...[
                const SizedBox(width: 8),
                TextButton(
                  onPressed: onToday,
                  child: const Text('Today'),
                  style: TextButton.styleFrom(
                    foregroundColor: theme.colorScheme.primary,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 4,
                    ),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                ),
              ],
            ],
          ),
          IconButton.filledTonal(
            onPressed: onNext,
            icon: const Icon(Icons.chevron_right),
            tooltip: 'Next week',
            style: IconButton.styleFrom(
              backgroundColor: theme.colorScheme.surfaceVariant,
              foregroundColor: theme.colorScheme.onSurface,
            ),
          ),
        ],
      ),
    );
  }
}

/// Header row showing Mon–Sun labels.
class _DayHeaderRow extends StatelessWidget {
  final List<String> dayLabels;
  final DateTime weekStart;
  final bool isWide;

  const _DayHeaderRow({
    required this.dayLabels,
    required this.weekStart,
    required this.isWide,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final today = DateTime.now();
    final todayDate = DateTime(today.year, today.month, today.day);

    return Row(
      children: [
        SizedBox(
          width: isWide ? 120 : 80,
          child: const SizedBox.shrink(),
        ),
        Expanded(
          child: Row(
            children: List.generate(7, (index) {
              final date = weekStart.add(Duration(days: index));
              final dateOnly =
                  DateTime(date.year, date.month, date.day);
              final isToday = dateOnly == todayDate;

              return Expanded(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      dayLabels[index],
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: isToday
                            ? theme.colorScheme.primary
                            : theme.colorScheme.onSurfaceVariant,
                        fontWeight: isToday
                            ? FontWeight.w700
                            : FontWeight.w500,
                      ),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '${date.day}',
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: isToday
                            ? theme.colorScheme.primary
                            : theme.colorScheme.onSurface,
                        fontWeight:
                            isToday ? FontWeight.w700 : FontWeight.w400,
                      ),
                      textAlign: TextAlign.center,
                    ),
                  ],
                ),
              );
            }),
          ),
        ),
      ],
    );
  }
}

/// A single row in the weekly calendar grid for one habit.
class _HabitCalendarRow extends StatelessWidget {
  final Habit habit;
  final DateTime weekStart;
  final HabitProvider provider;
  final bool isWide;

  const _HabitCalendarRow({
    required this.habit,
    required this.weekStart,
    required this.provider,
    required this.isWide,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final habitColor = Color(habit.colorValue);
    final checkIns = provider.getCheckInsForHabit(habit.id).toSet();
    final today = DateTime.now();
    final todayDate = DateTime(today.year, today.month, today.day);

    return Container(
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: theme.colorScheme.outlineVariant.withValues(alpha: 0.5),
        ),
      ),
      child: Row(
        children: [
          // Habit info column
          SizedBox(
            width: isWide ? 120 : 80,
            child: Padding(
              padding: EdgeInsets.symmetric(
                horizontal: isWide ? 12 : 6,
                vertical: 12,
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: isWide ? 32 : 24,
                    height: isWide ? 32 : 24,
                    decoration: BoxDecoration(
                      color: habitColor.withValues(alpha: 0.15),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Icon(
                      IconData(
                        habit.iconCodePoint,
                        fontFamily: habit.iconFontFamily,
                      ),
                      size: isWide ? 18 : 14,
                      color: habitColor,
                    ),
                  ),
                  if (isWide) ...[
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        habit.name,
                        style: theme.textTheme.bodySmall?.copyWith(
                          fontWeight: FontWeight.w600,
                          color: theme.colorScheme.onSurface,
                        ),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          // Day cells
          Expanded(
            child: Row(
              children: List.generate(7, (index) {
                final date = weekStart.add(Duration(days: index));
                final dateOnly =
                    DateTime(date.year, date.month, date.day);
                final dateStr =
                    '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
                final isCheckedIn = checkIns.contains(dateStr);
                final isFuture = dateOnly.isAfter(todayDate);
                final isToday = dateOnly == todayDate;

                return Expanded(
                  child: _CalendarCell(
                    habitColor: habitColor,
                    isCheckedIn: isCheckedIn,
                    isFuture: isFuture,
                    isToday: isToday,
                    habitName: habit.name,
                    dateStr: dateStr,
                    onTap: isFuture
                        ? null
                        : () => _onCellTap(
                              context,
                              habit.id,
                              date,
                              isCheckedIn,
                              habit.name,
                            ),
                  ),
                );
              }),
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _onCellTap(
    BuildContext context,
    String habitId,
    DateTime date,
    bool wasCheckedIn,
    String habitName,
  ) async {
    await provider.toggleCheckIn(habitId, date);
    if (!context.mounted) return;

    final scaffoldMessenger = ScaffoldMessenger.of(context);
    scaffoldMessenger.showSnackBar(
      SnackBar(
        content: Text(
          wasCheckedIn
              ? '$habitName: check-in removed'
              : '$habitName: check-in added!',
        ),
        duration: const Duration(seconds: 1),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }
}

/// Individual calendar cell showing check-in status.
class _CalendarCell extends StatelessWidget {
  final Color habitColor;
  final bool isCheckedIn;
  final bool isFuture;
  final bool isToday;
  final String habitName;
  final String dateStr;
  final VoidCallback? onTap;

  const _CalendarCell({
    required this.habitColor,
    required this.isCheckedIn,
    required this.isFuture,
    required this.isToday,
    required this.habitName,
    required this.dateStr,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Semantics(
      button: onTap != null,
      label:
          '$habitName on $dateStr: ${isCheckedIn ? 'checked in' : 'not checked in'}',
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(8),
        child: Container(
          height: 48,
          margin:
              const EdgeInsets.symmetric(horizontal: 2, vertical: 4),
          decoration: BoxDecoration(
            color: isCheckedIn
                ? habitColor.withValues(alpha: 0.25)
                : isToday
                    ? theme.colorScheme.primary
                        .withValues(alpha: 0.06)
                    : Colors.transparent,
            borderRadius: BorderRadius.circular(8),
            border: isToday
                ? Border.all(
                    color: theme.colorScheme.primary
                        .withValues(alpha: 0.4),
                    width: 1,
                  )
                : null,
          ),
          child: Center(
            child: isCheckedIn
                ? AnimatedScale(
                    scale: 1.0,
                    duration: const Duration(milliseconds: 200),
                    child: Icon(
                      Icons.check_circle,
                      color: habitColor,
                      size: 22,
                    ),
                  )
                : isFuture
                    ? Icon(
                        Icons.circle_outlined,
                        color: theme.colorScheme.outlineVariant
                            .withValues(alpha: 0.3),
                        size: 10,
                      )
                    : Icon(
                        Icons.circle_outlined,
                        color: theme.colorScheme.outlineVariant
                            .withValues(alpha: 0.5),
                        size: 10,
                      ),
          ),
        ),
      ),
    );
  }
}
