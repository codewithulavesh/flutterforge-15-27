part of 'main.dart';

const emptyMessage = 'The project owner can assign the first task.';
const title = "TapCounter - Simple Event Counter";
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
      Text('Members · ${members.join(", ")}'),
      if (owner) ...[
        for (final person in accounts.keys.where((n) => !members.contains(n)))
          TextButton(
            onPressed: () => save(() => members.add(person)),
            child: Text('Invite $person'),
          ),
        field('Task for ${p["name"]} #$id'),
        Wrap(
          spacing: 8,
          children: [
            for (final person in members)
              action('Assign to $person', () {
                final name = value('Task for ${p["name"]} #$id');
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
        if ('${t["name"]} ${t["person"]} ${t["status"]}'.toLowerCase().contains(
          query,
        )) ...[
          const Divider(),
          heading(t['name']),
          Text('${t["person"]} · ${t["status"]}'),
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
          comment(t, 'Comment $id.${tasks.indexOf(t)}'),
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
            save(() => task['comments'].add('$user · ${value(label)}'));
          }
        },
      ),
    ],
  );
}
