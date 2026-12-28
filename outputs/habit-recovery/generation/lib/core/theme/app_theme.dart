import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Application-wide spacing constants.
class AppSpacing {
  AppSpacing._();
  static const double xxs = 4;
  static const double xs = 8;
  static const double sm = 12;
  static const double md = 16;
  static const double lg = 20;
  static const double xl = 24;
  static const double xxl = 32;
  static const double xxxl = 40;
  static const double huge = 48;
  static const double massive = 64;
}

/// Application-wide border radius constants.
class AppRadius {
  AppRadius._();
  static const double xs = 4;
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double xl = 24;
  static const double xxl = 32;
}

/// Dark theme seed color (deep violet).
const Color _seedColor = Color(0xFF7C3AED);

/// Returns the production [ThemeData] for the app (dark, Material 3).
ThemeData buildAppTheme() {
  final darkScheme = const ColorScheme.dark(
    primary: Color(0xFFA78BFA),
    onPrimary: Color(0xFF1E1B2E),
    primaryContainer: Color(0xFF4C1D95),
    onPrimaryContainer: Color(0xFFEDE9FE),
    secondary: Color(0xFFF472B6),
    onSecondary: Color(0xFF1E1B2E),
    secondaryContainer: Color(0xFF831843),
    onSecondaryContainer: Color(0xFFFCE7F3),
    tertiary: Color(0xFF22D3EE),
    onTertiary: Color(0xFF1E1B2E),
    tertiaryContainer: Color(0xFF164E63),
    onTertiaryContainer: Color(0xFFCFFAFE),
    surface: Color(0xFF1E1B2E),
    onSurface: Color(0xFFE8E0F0),
    surfaceVariant: Color(0xFF2A2640),
    onSurfaceVariant: Color(0xFFA89BC2),
    error: Color(0xFFFCA5A5),
    onError: Color(0xFF1A0000),
    errorContainer: Color(0xFF7F1D1D),
    onErrorContainer: Color(0xFFFEE2E2),
    outline: Color(0xFF4B4363),
    outlineVariant: Color(0xFF362F50),
    inverseSurface: Color(0xFFE8E0F0),
    inversePrimary: Color(0xFF7C3AED),
    scrim: Color(0xFF000000),
  );

  final baseTextTheme = GoogleFonts.interTextTheme(
    ThemeData(brightness: Brightness.dark).textTheme,
  );

  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    colorScheme: darkScheme,
    scaffoldBackgroundColor: const Color(0xFF13111C),
    textTheme: baseTextTheme.apply(
      bodyColor: const Color(0xFFE8E0F0),
      displayColor: const Color(0xFFF0ECF7),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: const Color(0xFF1E1B2E),
      foregroundColor: const Color(0xFFE8E0F0),
      elevation: 0,
      scrolledUnderElevation: 4,
      centerTitle: false,
      titleTextStyle: GoogleFonts.inter(
        fontSize: 22,
        fontWeight: FontWeight.w700,
        color: const Color(0xFFF0ECF7),
      ),
    ),
    cardTheme: CardTheme(
      color: const Color(0xFF2A2640),
      elevation: 1,
      shadowColor: Colors.black.withValues(alpha: 0.3),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.lg),
      ),
      margin: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.xs,
      ),
    ),
    dialogTheme: DialogTheme(
      backgroundColor: const Color(0xFF2A2640),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.xl),
      ),
    ),
    bottomNavigationBarTheme: const BottomNavigationBarThemeData(
      backgroundColor: Color(0xFF1E1B2E),
      selectedItemColor: Color(0xFFA78BFA),
      unselectedItemColor: Color(0xFFA89BC2),
      type: BottomNavigationBarType.fixed,
      elevation: 0,
    ),
    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: Color(0xFFA78BFA),
      foregroundColor: Color(0xFF1E1B2E),
      elevation: 6,
    ),
    chipTheme: ChipThemeData(
      backgroundColor: const Color(0xFF2A2640),
      selectedColor: const Color(0xFF4C1D95),
      labelStyle: GoogleFonts.inter(
        fontSize: 12,
        fontWeight: FontWeight.w500,
        color: const Color(0xFFE8E0F0),
      ),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.sm),
      ),
      side: const BorderSide(color: Color(0xFF4B4363)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: const Color(0xFF2A2640),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        borderSide: const BorderSide(color: Color(0xFF4B4363)),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        borderSide: const BorderSide(color: Color(0xFF4B4363)),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        borderSide: const BorderSide(color: Color(0xFFA78BFA), width: 2),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        borderSide: const BorderSide(color: Color(0xFFFCA5A5)),
      ),
      contentPadding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm,
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: const Color(0xFF2A2640),
      contentTextStyle: GoogleFonts.inter(
        color: const Color(0xFFE8E0F0),
        fontSize: 14,
      ),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      behavior: SnackBarBehavior.floating,
    ),
    dividerTheme: const DividerThemeData(
      color: Color(0xFF362F50),
      thickness: 1,
      space: 1,
    ),
    listTileTheme: const ListTileThemeData(
      contentPadding: EdgeInsets.symmetric(horizontal: AppSpacing.md),
    ),
  );
}
