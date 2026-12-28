import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:google_fonts/google_fonts.dart';

void main() {
  group('Create a Habit App', () {
    testWidgets('renders empty state with no habits', (tester) async {
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            Provider<AppStorage>.value(value: AppStorage()),
          ],
          child: MaterialApp(
            title: 'Create a Habit',
            theme: buildDarkTheme(),
            darkTheme: buildDarkTheme(),
            themeMode: ThemeMode.dark,
            home: const HomeScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('No habits yet'), findsOneWidget);
      expect(find.text('Tap + to create your first habit'), findsOneWidget);
      expect(find.byIcon(Icons.check_circle_outline), findsOneWidget);
    });

    testWidgets('displays FAB to create habit', (tester) async {
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            Provider<AppStorage>.value(value: AppStorage()),
          ],
          child: MaterialApp(
            title: 'Create a Habit',
            theme: buildDarkTheme(),
            darkTheme: buildDarkTheme(),
            themeMode: ThemeMode.dark,
            home: const HomeScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(FloatingActionButton), findsOneWidget);
      expect(find.byIcon(Icons.add), findsOneWidget);
    });

    testWidgets('navigates to create habit screen', (tester) async {
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            Provider<AppStorage>.value(value: AppStorage()),
          ],
          child: MaterialApp(
            title: 'Create a Habit',
            theme: buildDarkTheme(),
            darkTheme: buildDarkTheme(),
            themeMode: ThemeMode.dark,
            home: const HomeScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byType(FloatingActionButton));
      await tester.pumpAndSettle();

      expect(find.text('New Habit'), findsOneWidget);
      expect(find.text('Habit Name'), findsOneWidget);
      expect(find.text('Accent Color'), findsOneWidget);
      expect(find.text('Create Habit'), findsOneWidget);
    });

    testWidgets('validates empty habit name', (tester) async {
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            Provider<AppStorage>.value(value: AppStorage()),
          ],
          child: MaterialApp(
            title: 'Create a Habit',
            theme: buildDarkTheme(),
            darkTheme: buildDarkTheme(),
            themeMode: ThemeMode.dark,
            home: const HomeScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byType(FloatingActionButton));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Create Habit'));
      await tester.pumpAndSettle();

      expect(find.text('Please enter a habit name'), findsOneWidget);
    });

    testWidgets('saves habit with valid name', (tester) async {
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            Provider<AppStorage>.value(value: AppStorage()),
          ],
          child: MaterialApp(
            title: 'Create a Habit',
            theme: buildDarkTheme(),
            darkTheme: buildDarkTheme(),
            themeMode: ThemeMode.dark,
            home: const HomeScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byType(FloatingActionButton));
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byType(TextFormField).first,
        'Read 20 minutes',
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Create Habit'));
      await tester.pumpAndSettle();

      expect(find.text('Habit "Read 20 minutes" created!'), findsOneWidget);
    });

    testWidgets('color palette displays all options', (tester) async {
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            Provider<AppStorage>.value(value: AppStorage()),
          ],
          child: MaterialApp(
            title: 'Create a Habit',
            theme: buildDarkTheme(),
            darkTheme: buildDarkTheme(),
            themeMode: ThemeMode.dark,
            home: const HomeScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byType(FloatingActionButton));
      await tester.pumpAndSettle();

      expect(find.text('Accent Color'), findsOneWidget);
      expect(CreateHabitScreen.palette.length, 12);
    });

    testWidgets('app storage initializes with empty collections', (tester) async {
      final storage = AppStorage();
      expect(storage.habits, isEmpty);
      expect(storage.checkIns, isEmpty);
    });

    testWidgets('theme applies dark mode correctly', (tester) async {
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            Provider<AppStorage>.value(value: AppStorage()),
          ],
          child: MaterialApp(
            title: 'Create a Habit',
            theme: buildDarkTheme(),
            darkTheme: buildDarkTheme(),
            themeMode: ThemeMode.dark,
            home: const HomeScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final context = tester.element(find.byType(Scaffold));
      final theme = Theme.of(context);
      expect(theme.brightness, Brightness.dark);
      expect(theme.useMaterial3, isTrue);
    });
  });
}
