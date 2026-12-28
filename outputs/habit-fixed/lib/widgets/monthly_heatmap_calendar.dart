import 'package:flutter/material.dart';

/// MonthlyHeatmapCalendar renders a scrollable month-by-month vertical list.
/// Each month shows a 7-column grid with day cells shaded by the habit's
/// accent color at varying opacity based on check-in status.
class MonthlyHeatmapCalendar extends StatelessWidget {
  final int colorValue;
  final List<String> checkInDates;
  final DateTime? focusedMonth;
  final void Function(String dateStr)? onDayTap;

  const MonthlyHeatmapCalendar({
    super.key,
    required this.colorValue,
    required this.checkInDates,
    this.focusedMonth,
    this.onDayTap,
  });

  @override
  Widget build(BuildContext context) {
    final now = focusedMonth ?? DateTime.now();
    final accentColor = Color(colorValue);

    // Generate months from habit creation to now (up to 12 months back)
    final months = _generateMonths(now, 12);

    return ListView.builder(
      itemCount: months.length,
      itemBuilder: (context, index) {
        final month = months[index];
        return _MonthCalendar(
          month: month,
          accentColor: accentColor,
          checkInDates: checkInDates.toSet(),
          onDayTap: onDayTap,
        );
      },
    );
  }

  List<DateTime> _generateMonths(DateTime now, int maxMonths) {
    final months = <DateTime>[];
    var current = DateTime(now.year, now.month, 1);

    for (int i = 0; i < maxMonths; i++) {
      months.insert(0, current);
      current = DateTime(current.year, current.month - 1, 1);
    }

    return months;
  }
}

class _MonthCalendar extends StatelessWidget {
  final DateTime month;
  final Color accentColor;
  final Set<String> checkInDates;
  final void Function(String dateStr)? onDayTap;

  static const List<String> _weekdayLabels = [
    'M',
    'T',
    'W',
    'T',
    'F',
    'S',
    'S'
  ];
  static const List<String> _monthNames = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  const _MonthCalendar({
    required this.month,
    required this.accentColor,
    required this.checkInDates,
    this.onDayTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final daysInMonth = DateTime(month.year, month.month + 1, 0).day;
    final firstWeekday =
        DateTime(month.year, month.month, 1).weekday - 1; // Monday = 0

    final now = DateTime.now();
    final isCurrentMonth = month.year == now.year && month.month == now.month;
    final today = DateTime(now.year, now.month, now.day);

    // Count check-ins in this month for consistency indicator
    final monthPrefix =
        '${month.year}-${month.month.toString().padLeft(2, '0')}';
    final monthCheckIns =
        checkInDates.where((d) => d.startsWith(monthPrefix)).length;

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Month header
          Padding(
            padding: const EdgeInsets.only(bottom: 8, top: 8),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '${_monthNames[month.month - 1]} ${month.year}',
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w600,
                    color: theme.colorScheme.onSurface,
                  ),
                ),
                if (monthCheckIns > 0)
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                    decoration: BoxDecoration(
                      color: accentColor.withValues(alpha: 0.15),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      '$monthCheckIns check-ins',
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: accentColor,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          // Weekday headers
          Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Row(
              children: _weekdayLabels
                  .map(
                    (label) => Expanded(
                      child: Center(
                        child: Text(
                          label,
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant
                                .withValues(alpha: 0.6),
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
          // Day grid
          GridView.builder(
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 7,
              mainAxisSpacing: 2,
              crossAxisSpacing: 2,
            ),
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: 42, // 6 rows * 7 columns
            itemBuilder: (context, index) {
              final dayOffset = index - firstWeekday;

              if (dayOffset < 0 || dayOffset >= daysInMonth) {
                return const SizedBox.shrink();
              }

              final day = dayOffset + 1;
              final date = DateTime(month.year, month.month, day);
              final dateStr =
                  '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
              final isCheckedIn = checkInDates.contains(dateStr);
              final isToday = isCurrentMonth && day == today.day;
              final isFuture = date.isAfter(today);

              return _DayCell(
                day: day,
                dateStr: dateStr,
                accentColor: accentColor,
                isCheckedIn: isCheckedIn,
                isToday: isToday,
                isFuture: isFuture,
                onTap: onDayTap,
              );
            },
          ),
        ],
      ),
    );
  }
}

class _DayCell extends StatelessWidget {
  final int day;
  final String dateStr;
  final Color accentColor;
  final bool isCheckedIn;
  final bool isToday;
  final bool isFuture;
  final void Function(String dateStr)? onTap;

  const _DayCell({
    required this.day,
    required this.dateStr,
    required this.accentColor,
    required this.isCheckedIn,
    required this.isToday,
    required this.isFuture,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    final Color backgroundColor;
    final Color textColor;
    final BorderRadius borderRadius = BorderRadius.circular(8);

    if (isCheckedIn) {
      backgroundColor = accentColor.withValues(alpha: 0.8);
      textColor = theme.colorScheme.onPrimary;
    } else if (isFuture) {
      backgroundColor = Colors.transparent;
      textColor = theme.colorScheme.onSurfaceVariant.withValues(alpha: 0.3);
    } else {
      backgroundColor =
          theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.3);
      textColor = theme.colorScheme.onSurfaceVariant;
    }

    Widget cell = Container(
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: borderRadius,
        border: isToday ? Border.all(color: accentColor, width: 2) : null,
      ),
      child: Center(
        child: Text(
          '$day',
          style: theme.textTheme.labelMedium?.copyWith(
            color: textColor,
            fontWeight: isToday ? FontWeight.bold : FontWeight.normal,
          ),
        ),
      ),
    );

    if (!isFuture && onTap != null) {
      cell = GestureDetector(
        onTap: () => onTap!(dateStr),
        child: cell,
      );
    }

    return Semantics(
      label:
          '$dateStr${isCheckedIn ? ', checked in' : ''}${isToday ? ', today' : ''}',
      button: !isFuture && onTap != null,
      child: cell,
    );
  }
}
