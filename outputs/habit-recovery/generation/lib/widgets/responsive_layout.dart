import 'package:flutter/material.dart';

/// Breakpoints for responsive layout decisions.
///
/// - [mobile]: < 600 — single column
/// - [tablet]: 600–839 — two columns
/// - [desktop]: >= 840 — three columns
class ResponsiveBreakpoints {
  ResponsiveBreakpoints._();

  static const double mobile = 600;
  static const double tablet = 840;
  static const double desktop = 1200;

  static const double maxWidth = 1200;
}

/// Enum representing the current responsive size class.
enum ScreenSize {
  mobile,
  tablet,
  desktop,
}

/// A layout builder that provides responsive column count and constraints
/// based on available width.
///
/// Switches between:
/// - Single column below 600dp
/// - Two-column grid at 600–839dp
/// - Three-column grid at 840dp+
class ResponsiveLayout extends StatelessWidget {
  const ResponsiveLayout({
    super.key,
    required this.builder,
    this.padding = const EdgeInsets.symmetric(horizontal: 16),
  });

  /// The builder function receiving [BuildContext] and a [ResponsiveInfo].
  final Widget Function(BuildContext context, ResponsiveInfo info) builder;

  /// Default horizontal padding applied to the content.
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth;
        final screenSize = _resolveScreenSize(width);
        final columns = _resolveColumns(screenSize);
        final crossAxisSpacing = 16.0;
        final mainAxisSpacing = 12.0;

        // Calculate child aspect ratio based on columns
        final availableWidth = width - padding.horizontal;
        final totalSpacing = crossAxisSpacing * (columns - 1);
        final childWidth = (availableWidth - totalSpacing) / columns;
        // Use a reasonable aspect ratio for habit cards
        final aspectRatio = childWidth > 0 ? childWidth / 140.0 : 1.0;

        final info = ResponsiveInfo(
          screenSize: screenSize,
          screenWidth: width,
          columns: columns,
          crossAxisSpacing: crossAxisSpacing,
          mainAxisSpacing: mainAxisSpacing,
          aspectRatio: aspectRatio.clamp(0.8, 2.0),
          maxWidth: ResponsiveBreakpoints.maxWidth,
          horizontalPadding: padding,
        );

        return builder(context, info);
      },
    );
  }

  ScreenSize _resolveScreenSize(double width) {
    if (width >= ResponsiveBreakpoints.tablet) return ScreenSize.desktop;
    if (width >= ResponsiveBreakpoints.mobile) return ScreenSize.tablet;
    return ScreenSize.mobile;
  }

  int _resolveColumns(ScreenSize size) {
    switch (size) {
      case ScreenSize.mobile:
        return 1;
      case ScreenSize.tablet:
        return 2;
      case ScreenSize.desktop:
        return 3;
    }
  }
}

/// Information about the current responsive layout context.
class ResponsiveInfo {
  const ResponsiveInfo({
    required this.screenSize,
    required this.screenWidth,
    required this.columns,
    required this.crossAxisSpacing,
    required this.mainAxisSpacing,
    required this.aspectRatio,
    required this.maxWidth,
    required this.horizontalPadding,
  });

  /// The resolved screen size class.
  final ScreenSize screenSize;

  /// The full available width in logical pixels.
  final double screenWidth;

  /// Recommended number of columns for the current width.
  final int columns;

  /// Recommended cross-axis (horizontal) spacing between grid items.
  final double crossAxisSpacing;

  /// Recommended main-axis (vertical) spacing between grid items.
  final double mainAxisSpacing;

  /// Recommended aspect ratio for grid children (width / height).
  final double aspectRatio;

  /// Maximum content width for centering on very wide screens.
  final double maxWidth;

  /// Padding to apply on the horizontal axis.
  final EdgeInsets horizontalPadding;

  /// Whether we are on a mobile-sized viewport.
  bool get isMobile => screenSize == ScreenSize.mobile;

  /// Whether we are on a tablet-sized viewport.
  bool get isTablet => screenSize == ScreenSize.tablet;

  /// Whether we are on a desktop-sized viewport.
  bool get isDesktop => screenSize == ScreenSize.desktop;

  /// Wrap content in a centered ConstrainedBox with maxWidth.
  Widget constrainContent(Widget child) {
    return Center(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: Padding(
          padding: horizontalPadding,
          child: child,
        ),
      ),
    );
  }
}

/// A responsive grid wrapper that automatically adjusts column count.
///
/// Uses [ResponsiveLayout] internally and builds a [GridView] with
/// appropriate column configuration.
class ResponsiveGrid extends StatelessWidget {
  const ResponsiveGrid({
    super.key,
    required this.children,
    this.padding = const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
  });

  final List<Widget> children;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    return ResponsiveLayout(
      padding: padding,
      builder: (context, info) {
        return CustomScrollView(
          slivers: [
            SliverPadding(
              padding: info.horizontalPadding,
              sliver: SliverGrid(
                gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: info.columns,
                  crossAxisSpacing: info.crossAxisSpacing,
                  mainAxisSpacing: info.mainAxisSpacing,
                  childAspectRatio: info.aspectRatio,
                ),
                childCount: children.length,
                children: children,
              ),
            ),
          ],
        );
      },
    );
  }
}

/// A responsive single/multi-column list.
///
/// On mobile, renders as a single-column list. On wider screens,
/// arranges items in a grid.
class ResponsiveList extends StatelessWidget {
  const ResponsiveList({
    super.key,
    required this.itemBuilder,
    required this.itemCount,
    this.padding = const EdgeInsets.symmetric(horizontal: 16),
    this.itemExtent = 120,
  });

  final Widget Function(BuildContext context, int index) itemBuilder;
  final int itemCount;
  final EdgeInsets padding;
  final double itemExtent;

  @override
  Widget build(BuildContext context) {
    return ResponsiveLayout(
      padding: padding,
      builder: (context, info) {
        if (info.columns == 1) {
          return ListView.separated(
            padding: EdgeInsets.zero,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: itemCount,
            separatorBuilder: (_, __) =>
                SizedBox(height: info.mainAxisSpacing),
            itemBuilder: (context, index) => itemBuilder(context, index),
          );
        }

        return GridView.builder(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: info.columns,
            crossAxisSpacing: info.crossAxisSpacing,
            mainAxisSpacing: info.mainAxisSpacing,
            childAspectRatio: info.aspectRatio,
          ),
          itemCount: itemCount,
          itemBuilder: (context, index) => itemBuilder(context, index),
        );
      },
    );
  }
}
