// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { PythonJob } from '@/agent/pythonEngineClient';
import { CheckResults, ImplementationPlan, RunError } from './RunDetails';
import { EngineTrace } from '../EngineTrace';

afterEach(cleanup);

it('keeps plan progress tied to actual file statuses', () => {
  render(<ImplementationPlan active events={[{ type: 'swarm_updated', seq: 1, board: {
    'lib/home.dart': { owner: 'flutter', status: 'landed', summary: 'Added the list' },
    'lib/form.dart': { owner: 'flutter', status: 'working' },
    'test/form_test.dart': { owner: 'qa', status: 'pending' },
  } }]} />);
  expect(screen.getByText('1 of 3 done')).toBeTruthy();
  expect(screen.getByText('Added the list')).toBeTruthy();
  expect(screen.getByText('qa · pending')).toBeTruthy();
});

it('opens failing checks with their log and keeps a full multiline error', () => {
  const job = { result: { validation: { passed: false, duration_ms: 350, logs: 'Broken widget',
    steps: [{ name: 'analyze', exit_code: 0 }, { name: 'widget tests', exit_code: 1 }] } } } as PythonJob;
  render(<><CheckResults job={job} /><RunError error={'Build failed\nlib/main.dart:88'} /></>);
  expect(screen.getByText('Flutter checks · 1 passed, 1 failed')).toBeTruthy();
  expect(screen.getByText('Broken widget')).toBeTruthy();
  expect(screen.getByText(/lib\/main.dart:88/)).toBeTruthy();
});

it('uses actual response timestamps and keeps nested tool state across toggles', () => {
  const events = [
    { seq: 1, type: 'reply_started', at: 10 },
    { seq: 2, type: 'tool_started', tool: 'run_command', task: 'assistant' },
    { seq: 3, type: 'tool_completed', tool: 'run_command', task: 'assistant', output: 'Success' },
  ];
  const { rerender } = render(<EngineTrace events={events} active />);
  const command = screen.getByRole('button', { name: 'Ran terminal command' });
  fireEvent.click(command);
  const summary = screen.getByRole('button', { name: /Thinking · 1 step/ });
  fireEvent.click(summary);
  fireEvent.click(summary);
  expect(command.getAttribute('aria-expanded')).toBe('false');
  rerender(<EngineTrace events={[...events, { seq: 4, type: 'answer_started', at: 12.5 }]} active />);
  expect(screen.getByText('2.5 s to reply')).toBeTruthy();
});

it('explains waiting and blocked dependencies and opens landed files', () => {
  let opened = '';
  render(<ImplementationPlan active onOpenFile={path => { opened = path; }} events={[{
    type: 'swarm_updated', seq: 1, board: {
      'lib/app.dart': { owner: 'flutter', status: 'landed' },
      'lib/form.dart': { owner: 'flutter', status: 'working' },
      'lib/list.dart': { owner: 'flutter', status: 'failed' },
      'test/form_test.dart': { owner: 'qa', status: 'pending', depends_on: ['lib/app.dart', 'lib/form.dart'] },
      'test/list_test.dart': { owner: 'qa', status: 'blocked', depends_on: ['lib/list.dart'] },
    },
  }]} />);
  expect(screen.getByText('Waiting for lib/form.dart')).toBeTruthy();
  expect(screen.getByText('Blocked by lib/list.dart')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'lib/app.dart' }));
  expect(opened).toBe('lib/app.dart');
});
