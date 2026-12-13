import type { Recipe } from './catalog.js';

const workspace = `import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter/services.dart' show Clipboard, ClipboardData;
part 'app/app.dart';
part 'app/theme.dart';
part 'feature.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final prefs = await SharedPreferences.getInstance();
  runApp(
    MaterialApp(
      debugShowCheckedModeBanner: false,
      title: title,
      theme: workspaceTheme(),
      home: Workspace(prefs),
    ),
  );
}

`;

const theme = `part of '../main.dart';

ThemeData workspaceTheme() => ThemeData(
  colorSchemeSeed: const Color(0xff006557),
  scaffoldBackgroundColor: const Color(0xfffaf8f3),
  inputDecorationTheme: const InputDecorationTheme(border: OutlineInputBorder()),
);
`;

const app = `part of '../main.dart';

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
        title: Text('\${entry.key} · demo PIN \${entry.value}'),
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
`;

function localApp(id: string, displayName: string, triggers: string[], feature: string, test: string): Recipe {
  return {
    id, displayName, triggers,
    description: displayName + ' with device-local storage and sample data. Accounts and orders are demonstrations.',
    options: { seedColor: '#006557', backend: 'local', localPreferences: true },
    featureFiles: (pkg) => [
      { path: 'web/index.html', content: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + displayName + '</title></head><body><script src="flutter_bootstrap.js" async></script></body></html>' },
      { path: 'lib/main.dart', content: id === 'dashboard' ? workspace : workspace.replace(/^import .*services[.]dart.*/m, '') },
      { path: 'lib/app/app.dart', content: app },
      { path: 'lib/app/theme.dart', content: theme },
      { path: 'lib/feature.dart', content: feature },
      { path: 'test/widget_test.dart', content: test.replace('../lib/main.dart', 'package:' + pkg + '/main.dart') },
      { path: 'README.md', content: '# ' + displayName + '\n\nRun flutter pub get, flutter test and flutter run -d chrome. Data is stored locally on this device. Use fictional data. Demo accounts simulate roles. There is no shared server, payment processing or delivery.\n' },
    ],
  };
}

export const businessRecipes: Recipe[] = [
  localApp("booking", "Service appointments", ["service booking", "appointment booking"], `part of 'main.dart';

const emptyMessage = 'No appointments yet. Choose a time below.';
const title = 'Service appointments';
const accounts = {'Asha': '1111', 'Ravi': '2222', 'Admin': '3333'};
Map seed() => {
  'services': ['Consultation'],
  'slots': {},
};

extension Feature on WorkspaceState {
  List<Widget> content() {
    final services = data['services'] as List;
    final slots = data['slots'] as Map;
    final now = DateTime.now();
    final times = [
      for (var day = 1; day <= 3; day++)
        for (final hour in [10, 15])
          DateTime(
            now.year,
            now.month,
            now.day + day,
            hour,
          ).toString().substring(0, 16),
    ];
    return [
      if (user == 'Admin')
        panel([
          heading('Manage services'),
          field('Service name'),
          action('Add service', () {
            final name = value('Service name');
            if (name.isEmpty || services.contains(name)) return;
            save(() => services.add(name));
          }),
        ]),
      heading('Your appointments'),
      if (!slots.values.any((owner) => owner == user || user == 'Admin'))
        const Text(emptyMessage),
      for (final key in slots.keys.where(
        (k) => slots[k] == user || user == 'Admin',
      ))
        panel([
          Text('$key · \${slots[key]}'),
          action('Cancel booking', () {
            if (slots[key] == user || user == 'Admin') {
              save(() => slots.remove(key));
            }
          }),
        ]),
      heading('Available times · local time'),
      for (final service in services)
        panel([
          heading(service),
          if (user == 'Admin')
            TextButton(
              onPressed: () => save(() => services.remove(service)),
              child: const Text('Retire service'),
            ),
          for (final time in times) slot(slots, '$service · $time', time),
        ]),
    ];
  }

  Widget slot(Map slots, String key, String time) => slots.containsKey(key)
      ? Text('$time · Reserved')
      : action('Book $time', () {
          if (slots.containsKey(key) || user.isEmpty) return;
          save(() => slots[key] = user);
        });
}
`, `import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../lib/main.dart' as app;

void main() {
  testWidgets('Primary workflow on a phone', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    SharedPreferences.setMockInitialValues({});
    await app.main();
    await tester.pumpAndSettle();
    Future<void> tap(String label) async {
      final target = find.text(label).first;
      await tester.ensureVisible(target);
      await tester.pumpAndSettle();
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    Future<void> enter(String value) async {
      await tester.enterText(find.byType(TextField).first, value);
      await tester.pump();
    }

    await enter('1111');
    await tap('Sign in');
    // Empty state is visible here.
    await tap(
      tester
          .widgetList<Text>(find.byType(Text))
          .firstWhere((w) => w.data?.startsWith('Book ') == true)
          .data!,
    );
    expect(find.text('Cancel booking'), findsOneWidget);
    await tap('Cancel booking');
    expect(find.text('Cancel booking'), findsNothing);
  });
}
`),
  localApp("inventory", "Stock ledger", ["inventory manager", "stock adjustments"], `part of 'main.dart';

const emptyMessage = 'Adjust stock to record a movement.';
const title = 'Stock ledger';
const accounts = <String, String>{};
Map seed() => {
  'items': {'Cotton tote': 4, 'Brass lamp': 12},
  'history': [],
};

extension Feature on WorkspaceState {
  List<Widget> content() {
    final items = data['items'] as Map;
    final history = data['history'] as List;
    return [
      panel([
        heading('Add a product'),
        field('Product name'),
        action('Create product', () {
          final name = value('Product name');
          if (name.isEmpty || items.containsKey(name)) {
            notice('Enter a new product name');
            return;
          }
          save(() {
            items[name] = 0;
            history.insert(0, '\${DateTime.now()} · Created $name');
          });
        }),
      ]),
      search('Search products'),
      for (final String name in items.keys.where(
        (n) => n.toLowerCase().contains(query),
      ))
        panel([
          heading(name),
          Text('\${items[name]} units \${items[name] < 5 ? "· Low stock" : ""}'),
          field('Adjustment for $name (+ or −)', number: true),
          action('Update $name', () {
            final delta = int.tryParse(value('Adjustment for $name (+ or −)'));
            if (delta == null || delta == 0 || items[name] + delta < 0) {
              notice(
                'Enter a nonzero whole adjustment that keeps stock positive or zero',
              );
              return;
            }
            save(() {
              items[name] += delta;
              history.insert(
                0,
                '\${DateTime.now()} · $name · $delta → \${items[name]}',
              );
            });
          }),
        ]),
      heading('Stock history'),
      if (history.isEmpty) const Text(emptyMessage),
      for (final h in history) Text(h),
    ];
  }
}
`, `import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../lib/main.dart' as app;

void main() {
  testWidgets('Primary workflow on a phone', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    SharedPreferences.setMockInitialValues({});
    await app.main();
    await tester.pumpAndSettle();
    Future<void> tap(String label) async {
      final target = find.text(label).first;
      await tester.ensureVisible(target);
      await tester.pumpAndSettle();
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    Future<void> enter(String value) async {
      await tester.enterText(find.byType(TextField).first, value);
      await tester.pump();
    }

    await enter('Silk');
    // Empty state is visible here.
    await tap('Create product');
    expect(find.text('Update Silk'), findsOneWidget);
    await tester.enterText(find.byType(TextField).last, '7');
    await tap('Update Silk');
    expect(find.textContaining('Silk · 7 → 7'), findsOneWidget);
  });
}
`),
  localApp("dashboard", "Customer overview", ["customer dashboard", "customer analytics"], `part of 'main.dart';

const emptyMessage = 'No matching customers. Try another name or date range.';
const title = 'Customer overview';
const accounts = {'Analyst': '1234'};
Map seed() => {
  'rows': [
    for (int i = 0; i < 32; i++)
      {
        'name': '\${["Asha", "Ravi", "Meera", "Arun"][i % 4]} \${i + 1}',
        'date': DateTime.now()
            .subtract(Duration(days: i))
            .toIso8601String()
            .substring(0, 10),
        'sales': 500 + i * 75,
      },
  ],
};

extension Feature on WorkspaceState {
  List<Widget> content() {
    final start = value('start'), end = value('end');
    final rows = (data['rows'] as List)
        .where(
          (r) =>
              r['name'].toLowerCase().contains(query) &&
              (start.isEmpty || r['date'].compareTo(start) >= 0) &&
              (end.isEmpty || r['date'].compareTo(end) <= 0),
        )
        .toList();
    final total = rows.fold<int>(0, (sum, r) => sum + (r['sales'] as int));
    return [
      const Text('Sample customer activity'),
      search('Search customers'),
      action(start.isEmpty ? 'Choose date range' : '$start – $end', () async {
        final range = await showDateRangePicker(
          context: context,
          firstDate: DateTime(2000),
          lastDate: DateTime.now(),
        );
        if (range != null && mounted) {
          refresh(() {
            fields['start'] = range.start.toString().substring(0, 10);
            fields['end'] = range.end.toString().substring(0, 10);
            page = 0;
          });
        }
      }),
      TextButton(
        onPressed: () => refresh(() {
          fields.clear();
          page = 0;
        }),
        child: const Text('All dates'),
      ),
      heading('\${rows.length} customers · ₹$total'),
      if (rows.isEmpty)
        const Text(emptyMessage)
      else ...[
        panel([
          heading('Sales by customer'),
          for (final r in rows.skip(page * 5).take(5)) ...[
            Text('\${r["name"]} · \${r["date"]} · ₹\${r["sales"]}'),
            LinearProgressIndicator(
              value: r['sales'] / total,
              semanticsLabel: '\${r["name"]} share of filtered sales',
            ),
          ],
        ]),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            TextButton(
              onPressed: page > 0 ? () => refresh(() => page--) : null,
              child: const Text('Previous'),
            ),
            Text('\${page + 1} / \${(rows.length / 5).ceil()}'),
            TextButton(
              onPressed: (page + 1) * 5 < rows.length
                  ? () => refresh(() => page++)
                  : null,
              child: const Text('Next'),
            ),
          ],
        ),
        action('Copy filtered CSV', () async {
          final csv = [
            'Customer,Date,Sales INR',
            for (final r in rows) '\${r["name"]},\${r["date"]},\${r["sales"]}',
          ].join('\\r\\n');
          await Clipboard.setData(ClipboardData(text: csv));
          if (mounted) notice('CSV copied');
        }),
      ],
    ];
  }
}
`, `import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../lib/main.dart' as app;

void main() {
  testWidgets('Primary workflow on a phone', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    SharedPreferences.setMockInitialValues({});
    await app.main();
    await tester.pumpAndSettle();
    Future<void> tap(String label) async {
      final target = find.text(label).first;
      await tester.ensureVisible(target);
      await tester.pumpAndSettle();
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    Future<void> enter(String value) async {
      await tester.enterText(find.byType(TextField).first, value);
      await tester.pump();
    }

    await enter('1234');
    await tap('Sign in');
    await tap('Next');
    expect(find.text('2 / 7'), findsOneWidget);
    await enter('missing');
    // Empty state is visible here.
    expect(find.text('Copy filtered CSV'), findsNothing);
  });
}
`),
  localApp("ecommerce", "Craft market", ["storefront", "shopping cart"], `part of 'main.dart';

const emptyMessage = 'Choose an item above to start an order.';
const title = 'Craft market';
const accounts = <String, String>{};
const products = {
  'Jaipur tote': (850, 'Block-printed cotton with reinforced handles'),
  'Kochi mug': (490, 'Hand-glazed stoneware · 300 ml'),
  'Kutch throw': (1850, 'Woven cotton · 120 × 180 cm'),
};
Map seed() => {'cart': {}, 'orders': []};

extension Feature on WorkspaceState {
  List<Widget> content() {
    final cart = data['cart'] as Map;
    final orders = data['orders'] as List;
    final total = cart.keys.fold<int>(
      0,
      (sum, k) => sum + products[k]!.$1 * (cart[k] as int),
    );
    return [
      const Text(
        'Local order demo · No payment or delivery service is connected.',
      ),
      for (final p in products.entries)
        panel([
          heading(p.key),
          Text(p.value.$2),
          action(
            'Add \${p.key} · ₹\${p.value.$1}',
            () => save(() => cart[p.key] = (cart[p.key] ?? 0) + 1),
          ),
        ]),
      heading('Cart · ₹$total'),
      if (cart.isEmpty) const Text(emptyMessage),
      for (final k in cart.keys)
        ListTile(
          title: Text('$k × \${cart[k]}'),
          trailing: Wrap(
            children: [
              IconButton(
                tooltip: 'Remove one $k',
                icon: const Icon(Icons.remove),
                onPressed: () => save(() {
                  if (--cart[k] == 0) cart.remove(k);
                }),
              ),
              IconButton(
                tooltip: 'Add one $k',
                icon: const Icon(Icons.add),
                onPressed: () => save(() => cart[k]++),
              ),
            ],
          ),
        ),
      if (cart.isNotEmpty)
        panel([
          field('Full name'),
          field('Address'),
          field('Postal PIN', number: true),
          action('Place demo order', () {
            if (cart.isEmpty) return;
            if (value('Full name').length < 2 ||
                value('Address').length < 5 ||
                !RegExp(r'^[1-9][0-9]{5}$').hasMatch(value('Postal PIN'))) {
              notice('Enter a name, address and six-digit Indian PIN');
              return;
            }
            save(() {
              orders.insert(
                0,
                'Order \${orders.length + 1} · ₹$total · \${cart.entries.map((e) => "\${e.key} × \${e.value}").join(", ")} · \${value("Full name")}, \${value("Address")} \${value("Postal PIN")}',
              );
              cart.clear();
            });
          }),
        ]),
      heading('Order history'),
      for (final order in orders) Text(order),
    ];
  }
}
`, `import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../lib/main.dart' as app;

void main() {
  testWidgets('Primary workflow on a phone', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    SharedPreferences.setMockInitialValues({});
    await app.main();
    await tester.pumpAndSettle();
    Future<void> tap(String label) async {
      final target = find.text(label).first;
      await tester.ensureVisible(target);
      await tester.pumpAndSettle();
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    Future<void> enter(String value) async {
      await tester.enterText(find.byType(TextField).first, value);
      await tester.pump();
    }

    await tap('Add Jaipur tote · ₹850');
    expect(find.text('Cart · ₹850'), findsOneWidget);
    await enter('Asha');
    await tap('Place demo order');
    expect(find.textContaining('Enter a name'), findsOneWidget);
    await tester.enterText(find.byType(TextField).at(1), 'Market Road');
    await tester.enterText(find.byType(TextField).at(2), '560001');
    await tap('Place demo order');
    expect(find.textContaining('Order 1 · ₹850'), findsOneWidget);
    // Empty state is visible here.
  });
}
`),
  localApp("tasks", "Team projects", ["team task manager", "task assignment", "team tasks"], `part of 'main.dart';

const emptyMessage = 'The project owner can assign the first task.';
const title = 'Team projects';
const accounts = {'Asha': '1111', 'Ravi': '2222', 'Meera': '3333'};
Map seed() => {
  'projects': [
    {
      'name': 'Launch',
      'members': ['Asha', 'Ravi'],
      'tasks': [],
    },
    {
      'name': 'Design',
      'members': ['Meera', 'Asha'],
      'tasks': [],
    },
  ],
};

extension Feature on WorkspaceState {
  List<Widget> content() => [
    search('Search tasks'),
    field('New project'),
    action('Create project', () {
      final name = value('New project');
      if (name.isEmpty) return;
      save(
        () => data['projects'].add({
          'name': name,
          'members': [user],
          'tasks': [],
        }),
      );
    }),
    for (final p in data['projects'])
      if (p['members'].contains(user)) project(p),
  ];
  Widget project(Map p) {
    final members = p['members'] as List;
    final tasks = p['tasks'] as List;
    final owner = members.first == user;
    final id = data['projects'].indexOf(p);
    return panel([
      heading(p['name']),
      Text('Members · \${members.join(", ")}'),
      if (owner) ...[
        for (final person in accounts.keys.where((n) => !members.contains(n)))
          TextButton(
            onPressed: () => save(() => members.add(person)),
            child: Text('Invite $person'),
          ),
        field('Task for \${p["name"]} #$id'),
        Wrap(
          spacing: 8,
          children: [
            for (final person in members)
              action('Assign to $person', () {
                final name = value('Task for \${p["name"]} #$id');
                if (name.isEmpty || members.first != user) return;
                save(
                  () => tasks.add({
                    'name': name,
                    'person': person,
                    'status': 'Open',
                    'comments': [],
                  }),
                );
              }),
          ],
        ),
      ],
      if (tasks.isEmpty)
        const Text(emptyMessage),
      for (final t in tasks)
        if ('\${t["name"]} \${t["person"]} \${t["status"]}'.toLowerCase().contains(
          query,
        )) ...[
          const Divider(),
          heading(t['name']),
          Text('\${t["person"]} · \${t["status"]}'),
          if (owner || t['person'] == user)
            Wrap(
              children: [
                for (final status in ['Open', 'In progress', 'Done'])
                  TextButton(
                    onPressed: () => save(() => t['status'] = status),
                    child: Text(status),
                  ),
              ],
            ),
          for (final message in t['comments']) Text(message),
          comment(t, 'Comment $id.\${tasks.indexOf(t)}'),
        ],
    ]);
  }

  Widget comment(Map task, String label) => Row(
    children: [
      Expanded(child: field(label)),
      IconButton(
        tooltip: 'Post comment',
        icon: const Icon(Icons.send),
        onPressed: () {
          if (value(label).isNotEmpty) {
            save(() => task['comments'].add('$user · \${value(label)}'));
          }
        },
      ),
    ],
  );
}
`, `import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../lib/main.dart' as app;

void main() {
  testWidgets('Primary workflow on a phone', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    SharedPreferences.setMockInitialValues({});
    await app.main();
    await tester.pumpAndSettle();
    Future<void> tap(String label) async {
      final target = find.text(label).first;
      await tester.ensureVisible(target);
      await tester.pumpAndSettle();
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    Future<void> enter(String value) async {
      await tester.enterText(find.byType(TextField).first, value);
      await tester.pump();
    }

    await enter('1111');
    await tap('Sign in');
    // Empty state is visible here.
    await tester.enterText(find.byType(TextField).at(2), 'Review');
    await tap('Assign to Ravi');
    expect(find.text('Ravi · Open'), findsOneWidget);
    await tap('Done');
    expect(find.text('Ravi · Done'), findsOneWidget);
  });
}
`),
];
