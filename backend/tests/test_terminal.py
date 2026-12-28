import unittest

from flutterforge.terminal import CommandError, parse_command


class TerminalCommandTests(unittest.TestCase):
    def test_allowlist_accepts_known_commands(self):
        self.assertEqual(parse_command('flutter analyze'), ['flutter', 'analyze'])
        self.assertEqual(parse_command('ls -la lib'), ['ls', '-la', 'lib'])
        self.assertEqual(parse_command('cat "lib/main.dart"'), ['cat', 'lib/main.dart'])

    def test_rejects_unknown_commands_and_shell_operators(self):
        for command in ('bash -c whoami', 'curl https://example.com', 'flutter run', 'flutter',
                        'ls | cat', 'cat file > out', 'rm -rf / && echo done', 'echo $(whoami)',
                        'ls\ncat x', 'cat "unbalanced'):
            with self.subTest(command=command), self.assertRaises(CommandError):
                parse_command(command)
