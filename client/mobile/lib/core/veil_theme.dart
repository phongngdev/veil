import 'package:material_ui/material_ui.dart';

enum VeilAccent {
  graphite('graphite', 'Graphite', Color(0xFF18181B), Color(0xFFE4E4E7)),
  ocean('ocean', 'Ocean', Color(0xFF0E7490), Color(0xFF22D3EE)),
  sage('sage', 'Sage', Color(0xFF2F6F5E), Color(0xFF6EE7B7)),
  sand('sand', 'Sand', Color(0xFF9A5B25), Color(0xFFFBBF24)),
  rose('rose', 'Rose', Color(0xFFBE3455), Color(0xFFFB7185)),
  indigo('indigo', 'Indigo', Color(0xFF4338CA), Color(0xFF818CF8));

  const VeilAccent(this.id, this.label, this.lightPrimary, this.darkPrimary);

  final String id;
  final String label;
  final Color lightPrimary;
  final Color darkPrimary;

  static VeilAccent fromId(String? id) {
    for (final a in VeilAccent.values) {
      if (a.id == id) return a;
    }
    return VeilAccent.graphite;
  }
}

class VeilTheme {
  static ThemeData light(VeilAccent accent) {
    final isGraphite = accent == VeilAccent.graphite;
    final seeded = ColorScheme.fromSeed(
      seedColor: accent.lightPrimary,
      brightness: Brightness.light,
    );
    final scheme = seeded.copyWith(
      primary: accent.lightPrimary,
      onPrimary: Colors.white,
      primaryContainer: isGraphite
          ? const Color(0xFFE4E4E7)
          : accent.lightPrimary.withValues(alpha: 0.14),
      onPrimaryContainer: isGraphite
          ? const Color(0xFF18181B)
          : accent.lightPrimary,
      secondary: isGraphite ? const Color(0xFF3F3F46) : accent.lightPrimary,
      onSecondary: Colors.white,
      secondaryContainer: isGraphite
          ? const Color(0xFFE4E4E7)
          : accent.lightPrimary.withValues(alpha: 0.14),
      onSecondaryContainer: isGraphite
          ? const Color(0xFF18181B)
          : accent.lightPrimary,
      surface: const Color(0xFFF6F7F9),
      surfaceContainerLowest: Colors.white,
      surfaceContainerLow: const Color(0xFFF0F1F4),
      surfaceContainer: const Color(0xFFEBEDF1),
      surfaceContainerHigh: const Color(0xFFE4E7EC),
      surfaceContainerHighest: const Color(0xFFDDE1E7),
      outlineVariant: const Color(0xFFE2E5EB),
    );
    return _build(scheme, isDark: false);
  }

  static ThemeData dark(VeilAccent accent) {
    final isGraphite = accent == VeilAccent.graphite;
    final seeded = ColorScheme.fromSeed(
      seedColor: accent.darkPrimary,
      brightness: Brightness.dark,
    );
    final scheme = seeded.copyWith(
      primary: accent.darkPrimary,
      onPrimary: const Color(0xFF0E0F12),
      primaryContainer: isGraphite
          ? const Color(0xFF27272A)
          : accent.darkPrimary.withValues(alpha: 0.2),
      onPrimaryContainer: isGraphite
          ? const Color(0xFFF4F4F5)
          : accent.darkPrimary,
      secondary: isGraphite ? const Color(0xFFA1A1AA) : accent.darkPrimary,
      onSecondary: const Color(0xFF0E0F12),
      secondaryContainer: isGraphite
          ? const Color(0xFF27272A)
          : accent.darkPrimary.withValues(alpha: 0.2),
      onSecondaryContainer: isGraphite
          ? const Color(0xFFF4F4F5)
          : accent.darkPrimary,
      surface: const Color(0xFF0E0F12),
      surfaceContainerLowest: const Color(0xFF121418),
      surfaceContainerLow: const Color(0xFF16181D),
      surfaceContainer: const Color(0xFF1B1E24),
      surfaceContainerHigh: const Color(0xFF22252D),
      surfaceContainerHighest: const Color(0xFF282C35),
      outlineVariant: const Color(0xFF2C303A),
    );
    return _build(scheme, isDark: true);
  }

  static ThemeData _build(ColorScheme scheme, {required bool isDark}) {
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: scheme.surface,
      appBarTheme: AppBarTheme(
        backgroundColor: scheme.surface,
        surfaceTintColor: Colors.transparent,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleTextStyle: TextStyle(
          color: scheme.onSurface,
          fontSize: 20,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.3,
        ),
      ),
      cardTheme: CardThemeData(
        color: isDark ? scheme.surfaceContainerLow : scheme.surfaceContainerLowest,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: BorderSide(color: scheme.outlineVariant.withValues(alpha: 0.7)),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: isDark
            ? scheme.surfaceContainer
            : scheme.surfaceContainerLowest,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: scheme.outlineVariant),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: scheme.outlineVariant.withValues(alpha: 0.85)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: scheme.primary, width: 1.6),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        height: 68,
        backgroundColor: isDark
            ? scheme.surfaceContainerLowest
            : scheme.surfaceContainerLowest,
        indicatorColor: scheme.primaryContainer,
        surfaceTintColor: Colors.transparent,
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return TextStyle(
            fontSize: 12,
            fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
            color: selected ? scheme.onSurface : scheme.onSurfaceVariant,
          );
        }),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: scheme.surfaceContainerLow,
        surfaceTintColor: Colors.transparent,
        showDragHandle: true,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: scheme.surfaceContainerLow,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
      dividerTheme: DividerThemeData(
        color: scheme.outlineVariant.withValues(alpha: 0.65),
        space: 1,
        thickness: 1,
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
      ),
    );
  }
}
