part of '../main.dart';

class Workspace extends StatefulWidget {
  final SharedPreferences prefs;
  const Workspace(this.prefs, {super.key});
  @override
  State<Workspace> createState() => WorkspaceState();
}

class WorkspaceState extends State<Workspace> {
  late Map<String, dynamic> data = jsonDecode(
    widget.prefs.getString(title) ?? jsonEncode(seed()),
  );
  String user = '',
      query = '',
      account = accounts.keys.firstOrNull ?? '',
      pin = '';
  int page = 0;
  bool busy = false;
  final fields = <String, String>{};
  String value(String key) => fields[key]?.trim() ?? '';
  void refresh(VoidCallback change) => setState(change);
  void notice(String text) =>
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  Future<void> save(VoidCallback change) async {
    if (busy) return;
    final previous = jsonEncode(data);
    setState(() {
      busy = true;
      change();
    });
    try {
      if (!await widget.prefs.setString(title, jsonEncode(data))) {
        throw StateError('Storage unavailable');
      }
    } catch (_) {
      data = jsonDecode(previous);
      if (mounted) notice('Could not save. Please retry.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Widget field(String label, {bool number = false}) => TextFormField(
    key: ValueKey(label),
    initialValue: value(label),
    keyboardType: number ? TextInputType.number : null,
    decoration: InputDecoration(labelText: label),
    onChanged: (s) => fields[label] = s,
  );
  Widget search(String label) => TextField(
    decoration: InputDecoration(
      labelText: label,
      prefixIcon: const Icon(Icons.search),
    ),
    onChanged: (s) => setState(() {
      query = s.trim().toLowerCase();
      page = 0;
    }),
  );
  Widget action(String label, VoidCallback run) =>
      FilledButton(onPressed: busy ? null : run, child: Text(label));
  Widget heading(String label) =>
      Text(label, style: Theme.of(context).textTheme.titleLarge);
  Widget panel(List<Widget> children) => Card(
    color: Colors.white,
    elevation: 0,
    child: Padding(
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: children,
      ),
    ),
  );
  List<Widget> login() => [
    heading('Local demo sign-in'),
    const Text('Sample accounts on this device only. Use fictional data.'),
    for (final entry in accounts.entries)
      RadioListTile<String>(
        value: entry.key,
        title: Text('${entry.key} · demo PIN ${entry.value}'),
      ),
    TextField(
      obscureText: true,
      decoration: const InputDecoration(labelText: 'Demo PIN'),
      onChanged: (v) => pin = v,
    ),
    action('Sign in', () {
      if (accounts[account] != pin) {
        notice('Check your demo PIN');
        return;
      }
      setState(() {
        user = account;
        pin = '';
      });
    }),
  ];
  @override
  Widget build(BuildContext context) {
    final locked = accounts.isNotEmpty && user.isEmpty;
    return Scaffold(
      appBar: AppBar(
        title: Text(user.isEmpty ? 'FlutterForge' : user),
        actions: [
          if (user.isNotEmpty)
            TextButton(
              onPressed: () => setState(() {
                user = '';
                fields.clear();
                query = '';
                page = 0;
              }),
              child: const Text('Sign out'),
            ),
        ],
      ),
      body: SafeArea(
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 780),
            child: SingleChildScrollView(
              key: ValueKey(user),
              padding: const EdgeInsets.all(22),
              child: RadioGroup<String>(
                groupValue: account,
                onChanged: (v) => setState(() => account = v!),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  spacing: 16,
                  children: [
                    Text(
                      title,
                      style: Theme.of(context).textTheme.headlineLarge
                          ?.copyWith(fontWeight: FontWeight.bold),
                    ),
                    const Text("TapCounter - Simple Event Counter"),
                    const Text("Count events with a single tap. Large buttons for easy use."),
                    if (locked) ...login() else ...content(),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
