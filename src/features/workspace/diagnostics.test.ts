import { expect, it } from 'vitest';
import { parseDiagnostics } from './diagnostics';

it('links Flutter format and analyze failures to the exact editor positions', () => {
  const log = [
    "line 90, column 7 of lib/main.dart: Expected to find ';'.",
    "line 1, column 1 of lib/unrelated.dart: Expected an identifier.",
    "error • Duplicate argument • lib/main.dart:22:11 • duplicate_named_argument",
  ].join('\n');
  expect(parseDiagnostics(log, ['lib/main.dart'])).toEqual([
    { path: 'lib/main.dart', line: 90, column: 7, severity: 'error', message: "Expected to find ';'." },
    expect.objectContaining({ path: 'lib/main.dart', line: 22, column: 11, severity: 'error' }),
  ]);
});
