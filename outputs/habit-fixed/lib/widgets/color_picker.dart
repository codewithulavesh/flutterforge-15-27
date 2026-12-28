import 'package:flutter/material.dart';

class ColorPicker extends StatelessWidget {
  final int selectedColorValue;
  final ValueChanged<int> onColorSelected;

  const ColorPicker({
    super.key,
    required this.selectedColorValue,
    required this.onColorSelected,
  });

  static const List<({String label, Color color})> palette = [
    (label: 'Red', color: Color(0xFFF44336)),
    (label: 'Pink', color: Color(0xFFE91E63)),
    (label: 'Purple', color: Color(0xFF9C27B0)),
    (label: 'Deep Purple', color: Color(0xFF673AB7)),
    (label: 'Indigo', color: Color(0xFF3F51B5)),
    (label: 'Blue', color: Color(0xFF2196F3)),
    (label: 'Cyan', color: Color(0xFF00BCD4)),
    (label: 'Teal', color: Color(0xFF009688)),
    (label: 'Green', color: Color(0xFF4CAF50)),
    (label: 'Amber', color: Color(0xFFFFC107)),
    (label: 'Orange', color: Color(0xFFFF9800)),
    (label: 'Deep Orange', color: Color(0xFFFF5722)),
  ];

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Semantics(
      label: 'Color picker, ${palette.length} options',
      child: Wrap(
        spacing: 12,
        runSpacing: 12,
        children: palette.map((entry) {
          final isSelected = entry.color.toARGB32() == selectedColorValue;
          return Semantics(
            label: '${entry.label}${isSelected ? ', selected' : ''}',
            button: true,
            selected: isSelected,
            child: GestureDetector(
              onTap: () => onColorSelected(entry.color.toARGB32()),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 200),
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: entry.color,
                  border: isSelected
                      ? Border.all(
                          color: theme.colorScheme.onSurface,
                          width: 3,
                        )
                      : Border.all(
                          color: theme.colorScheme.outlineVariant,
                          width: 1.5,
                        ),
                  boxShadow: isSelected
                      ? [
                          BoxShadow(
                            color: entry.color.withValues(alpha: 0.4),
                            blurRadius: 8,
                            spreadRadius: 1,
                          ),
                        ]
                      : null,
                ),
                child: isSelected
                    ? Icon(
                        Icons.check,
                        size: 20,
                        color: _computeContrastColor(entry.color),
                      )
                    : null,
              ),
            ),
          );
        }).toList(),
      ),
    );
  }

  static Color _computeContrastColor(Color bg) {
    final luminance = bg.computeLuminance();
    return luminance > 0.5 ? Colors.black : Colors.white;
  }
}
