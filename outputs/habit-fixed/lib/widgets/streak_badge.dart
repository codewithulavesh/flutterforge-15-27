import 'package:flutter/material.dart';

/// Variant of the streak badge to distinguish visual styling.
enum StreakVariant {
  /// Current consecutive-day streak (flame icon, vibrant color).
  current,

  /// Longest streak ever achieved (trophy icon, muted gold).
  longest,
}

/// A compact chip widget displaying a streak count with an icon.
///
/// Used on habit cards and detail screens to show:
/// - [StreakVariant.current]: fire icon with the current streak count
/// - [StreakVariant.longest]: trophy/star icon with the longest streak count
class StreakBadge extends StatelessWidget {
  const StreakBadge({
    super.key,
    required this.streak,
    this.variant = StreakVariant.current,
    this.label,
    this.compact = false,
  });

  /// The streak count to display.
  final int streak;

  /// Visual variant determining icon and color scheme.
  final StreakVariant variant;

  /// Optional label override (e.g., "Streak" or "Best").
  final String? label;

  /// Whether to use compact styling (smaller padding and font).
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isActive = streak > 0;

    final Color backgroundColor;
    final Color foregroundColor;
    final IconData icon;
    final String displayLabel;

    switch (variant) {
      case StreakVariant.current:
        backgroundColor = isActive
            ? theme.colorScheme.primary.withValues(alpha: 0.2)
            : theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.5);
        foregroundColor = isActive
            ? theme.colorScheme.primary
            : theme.colorScheme.onSurfaceVariant.withValues(alpha: 0.6);
        icon = isActive
            ? Icons.local_fire_department
            : Icons.local_fire_department_outlined;
        displayLabel = label ?? 'Streak';
      case StreakVariant.longest:
        backgroundColor = isActive
            ? const Color(0xFFF59E0B).withValues(alpha: 0.15)
            : theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.5);
        foregroundColor = isActive
            ? const Color(0xFFF59E0B)
            : theme.colorScheme.onSurfaceVariant.withValues(alpha: 0.6);
        icon = Icons.emoji_events;
        displayLabel = label ?? 'Best';
    }

    final hPadding = compact ? 8.0 : 12.0;
    final vPadding = compact ? 4.0 : 6.0;
    final iconSize = compact ? 14.0 : 16.0;
    final fontSize = compact ? 12.0 : 14.0;
    final countFontSize = compact ? 13.0 : 16.0;

    return Semantics(
      label: '$displayLabel: $streak ${streak == 1 ? 'day' : 'days'}',
      child: Container(
        decoration: BoxDecoration(
          color: backgroundColor,
          borderRadius: BorderRadius.circular(20),
          border: isActive
              ? Border.all(
                  color: foregroundColor.withValues(alpha: 0.3),
                  width: 1,
                )
              : null,
        ),
        padding: EdgeInsets.symmetric(horizontal: hPadding, vertical: vPadding),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              icon,
              size: iconSize,
              color: foregroundColor,
            ),
            SizedBox(width: compact ? 4 : 6),
            Text(
              '$streak',
              style: theme.textTheme.labelLarge?.copyWith(
                color: foregroundColor,
                fontSize: countFontSize,
                fontWeight: FontWeight.w700,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
            if (!compact) ...[
              SizedBox(width: 4),
              Text(
                displayLabel,
                style: theme.textTheme.labelSmall?.copyWith(
                  color: foregroundColor.withValues(alpha: 0.8),
                  fontSize: fontSize,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// A row containing both current and longest streak badges.
///
/// Useful on the habit detail screen to show both stats side by side.
class StreakBadgeRow extends StatelessWidget {
  const StreakBadgeRow({
    super.key,
    required this.currentStreak,
    required this.longestStreak,
    this.spacing = 8.0,
  });

  final int currentStreak;
  final int longestStreak;
  final double spacing;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        StreakBadge(
          streak: currentStreak,
          variant: StreakVariant.current,
        ),
        SizedBox(width: spacing),
        StreakBadge(
          streak: longestStreak,
          variant: StreakVariant.longest,
        ),
      ],
    );
  }
}

/// An animated streak counter that smoothly transitions between values.
///
/// Wraps [StreakBadge] with an [AnimatedSwitcher] for the number
/// to provide visual feedback when the streak changes.
class AnimatedStreakBadge extends StatefulWidget {
  const AnimatedStreakBadge({
    super.key,
    required this.streak,
    this.variant = StreakVariant.current,
  });

  final int streak;
  final StreakVariant variant;

  @override
  State<AnimatedStreakBadge> createState() => _AnimatedStreakBadgeState();
}

class _AnimatedStreakBadgeState extends State<AnimatedStreakBadge>
    with SingleTickerProviderStateMixin {
  late AnimationController _controller;
  late Animation<double> _scaleAnimation;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      duration: const Duration(milliseconds: 300),
      vsync: this,
    );
    _scaleAnimation = Tween<double>(begin: 1.0, end: 1.15).animate(
      CurvedAnimation(parent: _controller, curve: Curves.easeOutBack),
    );
  }

  @override
  void didUpdateWidget(AnimatedStreakBadge oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.streak != oldWidget.streak) {
      _controller.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _scaleAnimation,
      builder: (context, child) {
        return Transform.scale(
          scale: _scaleAnimation.value,
          child: child,
        );
      },
      child: StreakBadge(
        streak: widget.streak,
        variant: widget.variant,
      ),
    );
  }
}
