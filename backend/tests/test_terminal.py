import unittest

from flutterforge.terminal import (
    CommandError,
    is_mutating_command,
    parse_command,
    parse_synced_files,
)


class TerminalCommandTests(unittest.TestCase):
    def test_allowlist_accepts_known_commands(self):
        self.assertEqual(parse_command('flutter analyze'), ['flutter', 'analyze'])
        self.assertEqual(parse_command('flutter create --platforms=web .'), ['flutter', 'create', '--platforms=web', '.'])
        self.assertEqual(parse_command('cp lib/a.dart lib/b.dart'), ['cp', 'lib/a.dart', 'lib/b.dart'])
        self.assertEqual(parse_command('mv lib/a.dart lib/c.dart'), ['mv', 'lib/a.dart', 'lib/c.dart'])
        self.assertEqual(parse_command('dart fix --apply'), ['dart', 'fix', '--apply'])
        self.assertEqual(parse_command('ls -la lib'), ['ls', '-la', 'lib'])
        self.assertEqual(parse_command('cat "lib/main.dart"'), ['cat', 'lib/main.dart'])

    def test_rejects_unknown_commands_and_shell_operators(self):
        for command in ('bash -c whoami', 'curl https://example.com', 'flutter run', 'flutter',
                        'ls | cat', 'cat file > out', 'rm -rf / && echo done', 'echo $(whoami)',
                        'ls\ncat x', 'cat "unbalanced'):
            with self.subTest(command=command), self.assertRaises(CommandError):
                parse_command(command)

    def test_mutating_command_detection(self):
        self.assertTrue(is_mutating_command(['rm', 'test/widget_test.dart']))
        self.assertTrue(is_mutating_command(['cp', 'lib/a.dart', 'lib/b.dart']))
        self.assertTrue(is_mutating_command(['dart', 'fix', '--apply']))
        self.assertTrue(is_mutating_command(['flutter', 'create', '.']))
        self.assertFalse(is_mutating_command(['dart', 'fix', '--dry-run']))
        self.assertFalse(is_mutating_command(['dart', 'format', '--output=none', 'lib']))
        self.assertFalse(is_mutating_command(['flutter', 'analyze']))

    def test_parse_synced_files_ignores_build_artifacts_and_rejects_traversal(self):
        synced = parse_synced_files({
            'lib/main.dart': 'void main() {}\n',
            'build/web/index.html': '<html></html>',
            '.dart_tool/package_config.json': '{}',
            'pubspec.yaml': 'name: demo\n',
        })
        self.assertEqual(set(synced.keys()), {'lib/main.dart', 'pubspec.yaml'})
        self.assertEqual(parse_synced_files({'../etc/passwd': 'nope', 'lib/ok.dart': 'ok\n'}), {'lib/ok.dart': 'ok\n'})
