import 'package:flutter/material.dart';

import '../../app/app_scope.dart';
import '../../ui/components/app_confirm_dialog.dart';
import '../../ui/components/app_section_header.dart';

class SettingsPage extends StatefulWidget {
  const SettingsPage({super.key, this.entityId});

  final String? entityId;

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  bool _reminders = true;
  bool _haptics = false;
  bool _resetting = false;

  Future<void> _resetDemoData() async {
    final scope = AppScope.of(context);
    final confirmed = await showConfirmDialog(
      context,
      title: 'Reset demo data?',
      message: 'Reloads the seeded records for every collection on this device. Local changes are replaced by the demo data.',
      confirmLabel: 'Reset',
    );
    if (!confirmed || !mounted) return;
    setState(() {
      _resetting = true;
    });
    try {
      await Future.wait(<Future<void>>[
      scope.books.load(),
      scope.mediaItems.load(),
      ]);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Demo data reloaded')),
      );
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not reset: ' + error.toString())),
      );
    } finally {
      if (mounted) {
        setState(() {
          _resetting = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text('Settings')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: <Widget>[
              const AppSectionHeader(title: 'Appearance'),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text('Theme', style: theme.textTheme.titleSmall),
                      const SizedBox(height: 4),
                      Text(
                        'Choose how the app looks on this device.',
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                      const SizedBox(height: 12),
                      ListenableBuilder(
                        listenable: scope.settings,
                        builder: (context, _) {
                          return SegmentedButton<ThemeMode>(
                            segments: const <ButtonSegment<ThemeMode>>[
                              ButtonSegment<ThemeMode>(
                                value: ThemeMode.system,
                                label: Text('System'),
                              ),
                              ButtonSegment<ThemeMode>(
                                value: ThemeMode.light,
                                label: Text('Light'),
                              ),
                              ButtonSegment<ThemeMode>(
                                value: ThemeMode.dark,
                                label: Text('Dark'),
                              ),
                            ],
                            selected: <ThemeMode>{scope.settings.themeMode},
                            showSelectedIcon: false,
                            onSelectionChanged: (selection) {
                              if (selection.isEmpty) return;
                              scope.settings.setThemeMode(selection.first);
                            },
                          );
                        },
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 8),
              const AppSectionHeader(title: 'Notifications'),
              Card(
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: <Widget>[
                    SwitchListTile(
                      title: const Text('Daily reminders'),
                      subtitle: const Text('Demo preference — saved on this screen only.'),
                      value: _reminders,
                      onChanged: (value) {
                        setState(() {
                          _reminders = value;
                        });
                      },
                    ),
                    const Divider(height: 1),
                    SwitchListTile(
                      title: const Text('Haptic feedback'),
                      subtitle: const Text('Demo preference — saved on this screen only.'),
                      value: _haptics,
                      onChanged: (value) {
                        setState(() {
                          _haptics = value;
                        });
                      },
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              const AppSectionHeader(title: 'Data'),
              Card(
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: <Widget>[
                    ListTile(
                      leading: const Icon(Icons.restart_alt),
                      title: const Text('Reset demo data'),
                      subtitle: const Text('Reload the seeded records from the local store.'),
                      trailing: _resetting
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Text('Reload'),
                      enabled: !_resetting,
                      onTap: () {
                        _resetDemoData();
                      },
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              const AppSectionHeader(title: 'About'),
              Card(
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: <Widget>[
                    ListTile(
                      leading: const Icon(Icons.info_outline),
                      title: Text('Slot Booking'),
                      subtitle: Text(
                        'Keep a reading list, rate every book, and remember what mattered.',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                      onTap: () {
                        showAboutDialog(
                          context: context,
                          applicationName: 'Slot Booking',
                          applicationVersion: '1.0.0',
                          children: <Widget>[
                            Text('A media collection and recommendations app for flutter application called slotbooking that helps a user book service appointments with conflict detection. Track author, reading status, rating, and finish dates. Everything is editable, searchable, and available offline.'),
                          ],
                        );
                      },
                    ),
                    const Divider(height: 1),
                    const ListTile(
                      leading: Icon(Icons.tag),
                      title: Text('App version'),
                      trailing: Text('1.0.0 (1)'),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 24),
            ],
          ),
        ),
      ),
    );
  }
}
