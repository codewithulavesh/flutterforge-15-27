import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:google_fonts/google_fonts.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const CreateAHabitApp());
}

class CreateAHabitApp extends StatelessWidget {
  const CreateAHabitApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        Provider<AppStorage>.value(
          value: AppStorage(),
        ),
      ],
      child: MaterialApp(
        title: 'Create a Habit',
        debugShowCheckedModeBanner: false,
        theme: buildDarkTheme(),
        themeMode: ThemeMode.dark,
        darkTheme: buildDarkTheme(),
        home: const HomeScreen(),
      ),
    );
  }
}

/// Simple in-memory storage since Hive is not available.
class AppStorage {
  final List<Map<String, dynamic>> habits = [];
  final Map<String, List<String>> checkIns = {};
}

ThemeData buildDarkTheme() {
  final colorScheme = const ColorScheme.dark(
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

  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    colorScheme: colorScheme,
    scaffoldBackgroundColor: const Color(0xFF13111C),
    textTheme: GoogleFonts.interTextTheme(
      ThemeData(brightness: Brightness.dark).textTheme,
    ).apply(
      bodyColor: const Color(0xFFE8E0F0),
      displayColor: const Color(0xFFE8E0F0),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: const Color(0xFF1E1B2E),
      foregroundColor: const Color(0xFFE8E0F0),
      elevation: 0,
      centerTitle: true,
    ),
    cardTheme: CardTheme(
      color: const Color(0xFF1E1B2E),
      elevation: 2,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
      ),
    ),
    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: Color(0xFFA78BFA),
      foregroundColor: Color(0xFF1E1B2E),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: const Color(0xFF2A2640),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: Color(0xFF4B4363)),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: Color(0xFF362F50)),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: Color(0xFFA78BFA), width: 2),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: const Color(0xFFA78BFA),
        foregroundColor: const Color(0xFF1E1B2E),
        minimumSize: const Size(88, 48),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
        ),
      ),
    ),
  );
}

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Create a Habit'),
        actions: [
          IconButton(
            icon: const Icon(Icons.archive_outlined),
            onPressed: () {},
            tooltip: 'Archive',
          ),
        ],
      ),
      body: Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              Icons.check_circle_outline,
              size: 80,
              color: theme.colorScheme.primary.withValues(alpha: 0.5),
            ),
            const SizedBox(height: 24),
            Text(
              'No habits yet',
              style: theme.textTheme.headlineSmall?.copyWith(
                color: theme.colorScheme.onSurface,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              'Tap + to create your first habit',
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
      floatingActionButton: FloatingActionButton(
        onPressed: () {
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => const CreateHabitScreen(),
            ),
          );
        },
        icon: const Icon(Icons.add),
        tooltip: 'Create Habit',
      ),
    );
  }
}

class CreateHabitScreen extends StatefulWidget {
  const CreateHabitScreen({super.key});

  @override
  State<CreateHabitScreen> createState() => _CreateHabitScreenState();
}

class _CreateHabitScreenState extends State<CreateHabitScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _descriptionController = TextEditingController();
  int _selectedColor = 0xFFA78BFA;
  int _selectedIconCode = 0xe3f3; // Icons.check_circle

  static const List<({String label, Color color})> palette = [
    (label: 'Violet', color: Color(0xFFA78BFA)),
    (label: 'Red', color: Color(0xFFF44336)),
    (label: 'Pink', color: Color(0xFFF472B6)),
    (label: 'Orange', color: Color(0xFFFB923C)),
    (label: 'Amber', color: Color(0xFFFBBF24)),
    (label: 'Green', color: Color(0xFF4ADE80)),
    (label: 'Teal', color: Color(0xFF2DD4BF)),
    (label: 'Cyan', color: Color(0xFF22D3EE)),
    (label: 'Blue', color: Color(0xFF60A5FA)),
    (label: 'Indigo', color: Color(0xFF818CF8)),
    (label: 'Rose', color: Color(0xFFFB7185)),
    (label: 'Lime', color: Color(0xFFA3E635)),
  ];

  @override
  void dispose() {
    _nameController.dispose();
    _descriptionController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(
        title: const Text('New Habit'),
      ),
      body: SafeArea(
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.all(24),
            children: [
              // Name field
              TextFormField(
                controller: _nameController,
                decoration: const InputDecoration(
                  labelText: 'Habit Name',
                  hintText: 'e.g., Read 20 minutes',
                  prefixIcon: Icon(Icons.edit_outlined),
                ),
                validator: (value) {
                  if (value == null || value.trim().isEmpty) {
                    return 'Please enter a habit name';
                  }
                  return null;
                },
                textInputAction: TextInputAction.next,
              ),
              const SizedBox(height: 16),

              // Description field
              TextFormField(
                controller: _descriptionController,
                decoration: const InputDecoration(
                  labelText: 'Description (optional)',
                  hintText: 'Why is this habit important?',
                  prefixIcon: Icon(Icons.notes_outlined),
                ),
                maxLines: 3,
                textInputAction: TextInputAction.done,
              ),
              const SizedBox(height: 32),

              // Color picker
              Text(
                'Accent Color',
                style: theme.textTheme.titleSmall?.copyWith(
                  color: theme.colorScheme.onSurface,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 12,
                runSpacing: 12,
                children: palette.map((item) {
                  final isSelected = _selectedColor == item.color.toARGB32();
                  return GestureDetector(
                    onTap: () {
                      setState(() {
                        _selectedColor = item.color.toARGB32();
                      });
                    },
                    child: AnimatedContainer(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        color: item.color,
                        shape: BoxShape.circle,
                        border: isSelected
                            ? Border.all(color: Colors.white, width: 3)
                            : null,
                        boxShadow: isSelected
                            ? [
                                BoxShadow(
                                  color: item.color.withValues(alpha: 0.4),
                                  blurRadius: 8,
                                  spreadRadius: 2,
                                ),
                              ]
                            : null,
                      ),
                      child: isSelected
                          ? const Icon(Icons.check, color: Colors.white, size: 20)
                          : null,
                    ),
                  );
                }).toList(),
              ),
              const SizedBox(height: 32),

              // Save button
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  onPressed: _saveHabit,
                  icon: const Icon(Icons.save_outlined),
                  label: const Text('Create Habit'),
                  style: ElevatedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 16),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _saveHabit() {
    if (_formKey.currentState!.validate()) {
      Navigator.of(context).pop();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Habit "${_nameController.text.trim()}" created!'),
          behavior: SnackBarBehavior.floating,
        ),
      );
    }
  }
}
