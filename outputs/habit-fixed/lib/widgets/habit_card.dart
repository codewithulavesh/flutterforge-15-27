import 'package:create_a_habit/widgets/icon_picker.dart';
import 'package:flutter/material.dart';

import '../models/habit.dart';

/// Reusable HabitCard widget displaying habit icon, name, streak count,
/// last check-in indicator, and a circular check-in action button.
class HabitCard extends StatelessWidget {
  final Habit habit;
  final StreakResult streakResult;
  final String? lastCheckInDate;
  final VoidCallback? onTap;
  final VoidCallback? onCheckIn;
  final Widget? trailing;
  final bool isDragging;
  final bool compact;

  const HabitCard({
    super.key,
    required this.habit,
    required this.streakResult,
    this.lastCheckInDate,
    this.onTap,
    this.onCheckIn,
    this.trailing,
    this.isDragging = false,
    this.compact = false,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final accentColor = Color(habit.colorValue);
    final isCheckedInToday = streakResult.isCheckedInToday;

    return AnimatedContainer(
      duration: const Duration(milliseconds: 200),
      curve: Curves.easeOut,
      margin: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: isDragging
              ? accentColor
              : theme.colorScheme.outlineVariant.withValues(alpha: 0.5),
          width: isDragging ? 2 : 1,
        ),
        boxShadow: [
          if (isDragging)
            BoxShadow(
              color: accentColor.withValues(alpha: 0.3),
              blurRadius: 12,
              spreadRadius: 2,
            )
          else
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.2),
              blurRadius: 4,
              offset: const Offset(0, 2),
            ),
        ],
      ),
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(16),
          child: Padding(
            padding: EdgeInsets.all(compact ? 12 : 16),
            child: Row(
              children: [
                // Drag handle or icon
                _buildLeading(accentColor, theme),
                const SizedBox(width: 12),
                // Habit info
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        habit.name,
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w600,
                          color: theme.colorScheme.onSurface,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      if (habit.description != null && !compact) ...[
                        const SizedBox(height: 4),
                        Text(
                          habit.description!,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ],
                      const SizedBox(height: 8),
                      _buildStreakRow(theme, accentColor),
                    ],
                  ),
                ),
                // Check-in button or trailing widget
                if (trailing != null)
                  trailing!
                else
                  _buildCheckInButton(accentColor, isCheckedInToday, theme),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildLeading(Color accentColor, ThemeData theme) {
    if (habit.isArchived) {
      return Container(
        width: 44,
        height: 44,
        decoration: BoxDecoration(
          color: theme.colorScheme.surfaceContainerHighest,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Icon(
          Icons.archive_rounded,
          color: theme.colorScheme.onSurfaceVariant,
          size: 22,
        ),
      );
    }

    return Container(
      width: 44,
      height: 44,
      decoration: BoxDecoration(
        color: accentColor.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Icon(
        habitIcon(habit.iconCodePoint),
        color: accentColor,
        size: 22,
      ),
    );
  }

  Widget _buildStreakRow(ThemeData theme, Color accentColor) {
    return Wrap(
      crossAxisAlignment: WrapCrossAlignment.center,
      runSpacing: 4,
      children: [
        // Streak badge
        _MiniStreakBadge(
          icon: Icons.local_fire_department_rounded,
          count: streakResult.currentStreak,
          color: streakResult.currentStreak >= 2
              ? accentColor
              : theme.colorScheme.onSurfaceVariant,
        ),
        const SizedBox(width: 8),
        // Longest streak
        _MiniStreakBadge(
          icon: Icons.emoji_events_rounded,
          count: streakResult.longestStreak,
          color: theme.colorScheme.onSurfaceVariant,
          showLabel: true,
        ),
        // Last check-in indicator
        if (lastCheckInDate != null && !compact) ...[
          const SizedBox(width: 8),
          Icon(
            Icons.calendar_today_rounded,
            size: 12,
            color: theme.colorScheme.onSurfaceVariant.withValues(alpha: 0.7),
          ),
          const SizedBox(width: 4),
          Text(
            _formatDate(lastCheckInDate!),
            style: theme.textTheme.labelSmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant.withValues(alpha: 0.7),
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildCheckInButton(
      Color accentColor, bool isCheckedIn, ThemeData theme) {
    return Semantics(
      label: isCheckedIn
          ? '${habit.name} - checked in today'
          : '${habit.name} - tap to check in today',
      button: true,
      child: GestureDetector(
        onTap: onCheckIn,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 200),
          width: 48,
          height: 48,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: isCheckedIn
                ? accentColor
                : theme.colorScheme.surfaceContainerHighest,
            border: Border.all(
              color: isCheckedIn ? accentColor : theme.colorScheme.outline,
              width: 2,
            ),
          ),
          child: Icon(
            isCheckedIn ? Icons.check_rounded : Icons.add_rounded,
            color: isCheckedIn
                ? theme.colorScheme.onPrimary
                : theme.colorScheme.onSurfaceVariant,
            size: 24,
          ),
        ),
      ),
    );
  }

  static String _formatDate(String dateStr) {
    final parts = dateStr.split('-');
    if (parts.length != 3) return dateStr;
    final date = DateTime(
      int.parse(parts[0]),
      int.parse(parts[1]),
      int.parse(parts[2]),
    );
    final months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    return '${months[date.month - 1]} ${date.day}';
  }
}

/// Compact streak badge for use within HabitCard.
class _MiniStreakBadge extends StatelessWidget {
  final IconData icon;
  final int count;
  final Color color;
  final bool showLabel;

  const _MiniStreakBadge({
    required this.icon,
    required this.count,
    required this.color,
    this.showLabel = false,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 14, color: color),
        const SizedBox(width: 2),
        Text(
          '$count',
          style: theme.textTheme.labelMedium?.copyWith(
            color: color,
            fontWeight: FontWeight.w600,
            fontFeatures: const [FontFeature.tabularFigures()],
          ),
        ),
        if (showLabel) ...[
          const SizedBox(width: 2),
          Text(
            'best',
            style: theme.textTheme.labelSmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant.withValues(alpha: 0.6),
            ),
          ),
        ],
      ],
    );
  }
}
