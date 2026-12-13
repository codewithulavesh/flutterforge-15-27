import 'package:flutter/material.dart';

/// Icon-only button with the two things icon buttons usually miss:
/// a tooltip for pointer users and an explicit semantic label for screen
/// readers. Always at least 48x48 so it satisfies touch target guidance.
class AppIconButton extends StatelessWidget {
  const AppIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
    this.color,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      enabled: onPressed != null,
      label: tooltip,
      child: ExcludeSemantics(
        child: IconButton(
          tooltip: tooltip,
          onPressed: onPressed,
          color: color,
          constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
          icon: Icon(icon),
        ),
      ),
    );
  }
}
