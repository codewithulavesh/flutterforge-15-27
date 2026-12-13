import 'package:flutter/material.dart';

import '../data/repositories/book_repository.dart';
import '../data/repositories/media_item_repository.dart';
import '../data/seed/book_seed.dart';
import '../data/seed/media_item_seed.dart';
import '../state/app_settings_controller.dart';
import '../state/book_controller.dart';
import '../state/media_item_controller.dart';
import 'app_scope.dart';
import 'navigation.dart';
import 'router.dart';
import 'theme.dart';

/// Root widget: owns controller lifetime, theme mode and the route table.
class SlotBookingApp extends StatefulWidget {
  const SlotBookingApp({super.key});

  @override
  State<SlotBookingApp> createState() => _SlotBookingAppState();
}

class _SlotBookingAppState extends State<SlotBookingApp> {
  late final AppSettingsController _settings;
  late final BookController _books;
  late final MediaItemController _mediaItems;

  @override
  void initState() {
    super.initState();
    _settings = AppSettingsController();
    _books = BookController(
      InMemoryBookRepository(seedBooks()),
    );
    _mediaItems = MediaItemController(
      InMemoryMediaItemRepository(seedMediaItems()),
    );
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) {
        return;
      }
      Future<void>.microtask(_loadControllers);
    });
  }

  Future<void> _loadControllers() async {
    if (!mounted) {
      return;
    }
    await Future.wait(<Future<void>>[
      _books.load(),
      _mediaItems.load(),
    ]);
  }

  @override
  void dispose() {
    _books.dispose();
    _mediaItems.dispose();
    _settings.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _settings,
      builder: (BuildContext context, Widget? _) {
        return MaterialApp(
          title: 'Slot Booking',
          debugShowCheckedModeBanner: false,
          theme: buildLightTheme(),
          darkTheme: buildDarkTheme(),
          themeMode: _settings.themeMode,
          home: const HomeShell(),
          onGenerateRoute: onGenerateRoute,
          builder: (BuildContext context, Widget? child) {
            return AppScope(
              settings: _settings,
              books: _books,
              mediaItems: _mediaItems,
              child: child ?? const SizedBox.shrink(),
            );
          },
        );
      },
    );
  }
}
