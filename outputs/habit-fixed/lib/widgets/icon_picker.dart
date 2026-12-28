import 'package:flutter/material.dart';

class IconPicker extends StatelessWidget {
  final IconData selectedIcon;
  final ValueChanged<IconData> onIconSelected;

  const IconPicker({
    super.key,
    required this.selectedIcon,
    required this.onIconSelected,
  });

  static const List<({String label, IconData icon})> curatedIcons = [
    (label: 'Fitness', icon: Icons.fitness_center),
    (label: 'Running', icon: Icons.directions_run),
    (label: 'Reading', icon: Icons.menu_book),
    (label: 'Music', icon: Icons.music_note),
    (label: 'Water', icon: Icons.local_drink),
    (label: 'Meditation', icon: Icons.self_improvement),
    (label: 'Sleep', icon: Icons.bedtime),
    (label: 'Coding', icon: Icons.code),
    (label: 'Writing', icon: Icons.edit_note),
    (label: 'Cooking', icon: Icons.soup_kitchen),
    (label: 'Garden', icon: Icons.local_florist),
    (label: 'Photography', icon: Icons.photo_camera),
    (label: 'Painting', icon: Icons.palette),
    (label: 'Language', icon: Icons.translate),
    (label: 'Budget', icon: Icons.savings),
    (label: 'Health', icon: Icons.favorite),
    (label: 'Gratitude', icon: Icons.favorite_border),
    (label: 'Walk', icon: Icons.hiking),
    (label: 'Yoga', icon: Icons.accessibility_new),
    (label: 'Podcast', icon: Icons.podcasts),
    (label: 'Study', icon: Icons.school),
    (label: 'Clean', icon: Icons.cleaning_services),
    (label: 'Sunrise', icon: Icons.wb_twilight),
    (label: 'Journal', icon: Icons.book),
  ];

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Semantics(
      label: 'Icon picker, ${curatedIcons.length} options',
      child: Wrap(
        spacing: 12,
        runSpacing: 12,
        children: curatedIcons.map((entry) {
          final isSelected = entry.icon == selectedIcon;
          return Semantics(
            label: '${entry.label}${isSelected ? ', selected' : ''}',
            button: true,
            selected: isSelected,
            child: GestureDetector(
              onTap: () => onIconSelected(entry.icon),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 200),
                width: 56,
                height: 56,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(12),
                  color: isSelected
                      ? theme.colorScheme.primaryContainer
                      : theme.colorScheme.surfaceContainerHighest,
                  border: Border.all(
                    color: isSelected
                        ? theme.colorScheme.primary
                        : theme.colorScheme.outlineVariant,
                    width: isSelected ? 2 : 1,
                  ),
                ),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(
                      entry.icon,
                      size: 24,
                      color: isSelected
                          ? theme.colorScheme.primary
                          : theme.colorScheme.onSurfaceVariant,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      entry.label,
                      style: theme.textTheme.labelSmall?.copyWith(
                        fontSize: 9,
                        color: isSelected
                            ? theme.colorScheme.primary
                            : theme.colorScheme.onSurfaceVariant,
                      ),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
            ),
          );
        }).toList(),
      ),
    );
  }
}

IconData habitIcon(int code) => IconPicker.curatedIcons
    .firstWhere((entry) => entry.icon.codePoint == code,
        orElse: () => IconPicker.curatedIcons.first)
    .icon;
