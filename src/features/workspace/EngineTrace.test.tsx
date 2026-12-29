// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PythonEvent } from '@/agent/pythonEngineClient';
import { EngineTrace } from './EngineTrace';
import { buildEngineTrace } from './traceModel';

const event = (seq: number, fields: Partial<PythonEvent> & { type: string }): PythonEvent => ({ seq, ...fields });

afterEach(cleanup);

describe('engine trace model', () => {
  it('connects harness tools to viewport, check and file details', () => {
    const tasks = buildEngineTrace([
      event(1, { type: 'route_selected', message: 'Selected sdk workflow' }),
      event(2, { type: 'tool_completed', task: 'assistant', tool: 'inspect_preview', arguments: { width: 390, height: 844, steps: 0 } }),
      event(3, { type: 'tool_completed', task: 'assistant', tool: 'flutter_check', arguments: { check: 'test', path: 'test/a.dart' } }),
      event(4, { type: 'tool_completed', task: 'assistant', tool: 'read_range', arguments: { path: 'lib/a.dart', first: 1, last: 7 } }),
    ]);
    expect(tasks[0].finishedTitle).toBe('Selected sdk workflow');
    expect(tasks[1].steps.map(step => step.detail)).toEqual(['390 × 844 · Page load', 'test · test/a.dart', 'lib/a.dart · lines 1–7']);
    expect(tasks[1].steps[2].citations).toHaveLength(1);
  });

  it('opens a cited workspace path from the inventory result', () => {
    const onOpenFile = vi.fn();
    render(<EngineTrace active onOpenFile={onOpenFile} events={[
      event(1, { type: 'tool_started', task: 'inventory', agent: 'assistant', tool: 'list_files' }),
      event(2, { type: 'tool_completed', task: 'inventory', agent: 'assistant', tool: 'list_files',
        paths: ['lib/home.dart'], output: 'lib/home.dart · 34 chars', outcome: 'done' }),
    ]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open lib/home.dart' }));
    expect(onOpenFile).toHaveBeenCalledWith('lib/home.dart');
  });

  it('groups tool calls into their started task and marks completed tasks done', () => {
    const tasks = buildEngineTrace([
      event(1, { type: 'task_started', task: 'architecture', agent: 'architecture' }),
      event(2, { type: 'tool_started', task: 'architecture:attempt0', agent: 'architecture', tool: 'read_file' }),
      event(3, { type: 'tool_started', task: 'architecture:attempt0', agent: 'architecture', tool: 'search_source' }),
      event(4, { type: 'task_completed', task: 'architecture' }),
      event(5, { type: 'candidate_file_updated', agent: 'architecture', path: 'pubspec.yaml', operation: 'create' }),
    ]);

    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      key: 'architecture',
      status: 'done',
      finishedTitle: 'Planned the architecture',
    });
    expect(tasks[0].steps.map(step => [step.title, step.status])).toEqual([
      ['Reading project source', 'done'],
      ['Searching project source', 'done'],
      ['Created pubspec.yaml', 'done'],
    ]);
  });

  it('does not label a failed preflight as verified when older workers omit gates', () => {
    const tasks = buildEngineTrace([
      event(1, { type: 'tool_started', task: 'flutter-check.1', agent: 'qa', tool: 'flutter-validation' }),
      event(2, { type: 'task_completed', task: 'flutter-check.1' }),
      event(3, { type: 'failed', message: 'Flutter validation failed.' }),
    ]);
    expect(tasks[0].status).toBe('error');
  });

  it('keeps earlier failures available after the build succeeds', () => {
    render(<EngineTrace active={false} jobStatus="completed" events={[
      event(1, { type: 'tool_started', task: 'flutter-check.1', tool: 'flutter-validation' }),
      event(2, { type: 'validation_gate', task: 'flutter-check.1', message: 'format: failed' }),
      event(3, { type: 'task_completed', task: 'flutter-check.1' }),
      event(4, { type: 'completed' }),
    ]} />);
    fireEvent.click(screen.getByText(/Completed with earlier errors/));
    expect(screen.getByText(/Flutter verification failed/)).toBeTruthy();
  });

  it('shows validation gates and marks a failed verification as an error', () => {
    const tasks = buildEngineTrace([
      event(1, { type: 'tool_started', task: 'flutter-check.1', agent: 'qa', tool: 'flutter-validation' }),
      event(2, { type: 'validation_gate', task: 'flutter-check.1', message: 'scaffold: passed' }),
      event(3, { type: 'validation_gate', task: 'flutter-check.1', message: 'format: failed' }),
      event(4, { type: 'task_completed', task: 'flutter-check.1' }),
      event(5, { type: 'failed', message: 'Flutter validation failed.' }),
    ]);

    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      status: 'error',
      failedTitle: 'Flutter verification failed',
    });
    expect(tasks[0].steps.map(step => [step.title, step.status])).toEqual([
      ['Project scaffold passed', 'done'],
      ['Formatting failed', 'error'],
    ]);
  });

  it('closes standalone research and assistant tools on successful completion', () => {
    const tasks = buildEngineTrace([
      event(1, { type: 'web_search', message: 'Searched the web for failed builds' }),
      event(2, { type: 'tool_started', task: 'assistant', agent: 'assistant', tool: 'web_read' }),
      event(3, { type: 'completed' }),
    ]);
    expect(tasks.map(task => task.status)).toEqual(['done', 'done']);
  });

  it('records web research and turns lingering running work into errors when inactive', async () => {
    const tasks = buildEngineTrace([
      event(1, { type: 'task_started', task: 'flutter.1', agent: 'flutter' }),
      event(2, { type: 'web_search', message: 'Searched the web for “flutter” · 3 results' }),
    ]);
    expect(tasks.map(task => task.key)).toEqual(['flutter.1', 'web-research']);

    const events = [event(1, { type: 'task_started', task: 'flutter.1', agent: 'flutter' })];
    render(<EngineTrace events={events} active={false} />);
    expect(await screen.findByText('Flutter implementation failed')).toBeTruthy();
  });

  it('collects web results and locally searched files as citations', () => {
    const tasks = buildEngineTrace([
      event(1, { type: 'task_started', task: 'flutter.1', agent: 'flutter' }),
      event(2, {
        type: 'web_search', task: 'flutter.1', agent: 'flutter',
        message: 'Searched the web for “flutter” · 2 results',
        results: [
          { title: 'Flutter docs', url: 'https://flutter.dev/docs' },
          { title: 'Pub', url: 'https://pub.dev/packages' },
        ],
      }),
      event(3, { type: 'tool_started', task: 'flutter.1', agent: 'flutter', tool: 'search_source' }),
      event(4, {
        type: 'tool_completed', task: 'flutter.1', agent: 'flutter', tool: 'search_source',
        paths: ['lib/main.dart', 'lib/home.dart'],
      }),
    ]);
    const citations = tasks.flatMap(task => task.steps.flatMap(step => step.citations ?? []));
    expect(citations).toEqual([
      { kind: 'web', title: 'Flutter docs', url: 'https://flutter.dev/docs' },
      { kind: 'web', title: 'Pub', url: 'https://pub.dev/packages' },
      { kind: 'file', path: 'lib/main.dart', excerpt: undefined },
      { kind: 'file', path: 'lib/home.dart', excerpt: undefined },
    ]);
  });

  it('carries terminal commands, output and workspace paths into tool steps', () => {
    const tasks = buildEngineTrace([
      event(1, { type: 'task_started', task: 'assistant', agent: 'assistant' }),
      event(2, { type: 'tool_started', task: 'assistant', agent: 'assistant', tool: 'run_command',
        arguments: { command: 'flutter analyze' } }),
      event(3, { type: 'tool_completed', task: 'assistant', agent: 'assistant', tool: 'run_command',
        outcome: 'done', arguments: { command: 'flutter analyze' }, output: 'No issues found!' }),
      event(4, { type: 'tool_started', task: 'assistant', agent: 'assistant', tool: 'write_file',
        arguments: { path: 'lib/theme.dart', characters: 12 } }),
      event(5, { type: 'tool_completed', task: 'assistant', agent: 'assistant', tool: 'write_file',
        path: 'lib/theme.dart', operation: 'create', output: 'Created lib/theme.dart' }),
      event(6, { type: 'tool_completed', task: 'assistant', agent: 'assistant', tool: 'run_command',
        outcome: 'error', error: 'Command is not allowed', output: 'Command is not allowed',
        arguments: { command: 'rm -rf /' } }),
    ]);

    const steps = tasks[0].steps;
    expect(steps[0]).toMatchObject({
      tool: 'run_command', detail: '$ flutter analyze', output: 'No issues found!', status: 'done',
    });
    expect(steps[1]).toMatchObject({
      tool: 'write_file', path: 'lib/theme.dart', operation: 'create', status: 'done',
    });
    expect(steps[2]).toMatchObject({ status: 'error', detail: '$ rm -rf /' });
  });
});

describe('EngineTrace component', () => {
  it('renders running tasks expanded with steps and collapses when toggled', () => {
    const events = [
      event(1, { type: 'task_started', task: 'design', agent: 'design' }),
      event(2, { type: 'tool_started', task: 'design:attempt0', agent: 'design', tool: 'run_skill' }),
    ];
    render(<EngineTrace events={events} active />);
    const trigger = screen.getByRole('button', { name: /Designing the interface/ });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Running a project skill')).toBeTruthy();
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows the live placeholder', () => {
    render(<EngineTrace events={[]} active />);
    expect(screen.getByText('Working on your request…')).toBeTruthy();
  });

  it('shows design recovery and the files currently being written', () => {
    const events = [
      event(1, { type: 'task_started', task: 'design', agent: 'design' }),
      event(2, { type: 'design_fallback', task: 'design', agent: 'design', message: 'Design time limit' }),
      event(3, { type: 'task_completed', task: 'design' }),
      event(4, { type: 'task_started', task: 'flutter.1', agent: 'flutter', paths: ['lib/login.dart'] }),
    ];
    render(<EngineTrace events={events} active />);
    expect(screen.getByText('Used Material 3 defaults')).toBeTruthy();
    expect(screen.getByText('Writing login.dart')).toBeTruthy();
  });

  it('shows terminal output expanded while active and opens workspace files', () => {
    const onOpenFile = vi.fn();
    const events = [
      event(1, { type: 'task_started', task: 'assistant', agent: 'assistant' }),
      event(2, { type: 'tool_started', task: 'assistant', agent: 'assistant', tool: 'run_command',
        arguments: { command: 'flutter analyze' } }),
      event(3, { type: 'tool_completed', task: 'assistant', agent: 'assistant', tool: 'run_command',
        outcome: 'done', arguments: { command: 'flutter analyze' }, output: 'No issues found!' }),
      event(4, { type: 'candidate_file_updated', agent: 'assistant', path: 'lib/theme.dart',
        operation: 'create' }),
    ];
    render(<EngineTrace events={events} active onOpenFile={onOpenFile} />);
    expect(screen.getByText('$ flutter analyze')).toBeTruthy();
    expect(screen.getByText('No issues found!')).toBeTruthy();
    const terminal = screen.getByRole('button', { name: /Ran terminal command/ });
    expect(terminal.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'lib/theme.dart' }));
    expect(onOpenFile).toHaveBeenCalledWith('lib/theme.dart');
  });
});

it.each(['paused', 'queued', 'approval', 'cancelled'] as const)('does not mislabel %s work as failed or thinking', jobStatus => {
  render(<EngineTrace active={jobStatus === 'queued'} jobStatus={jobStatus} events={[
    event(1, { type: 'reply_started' }),
    event(2, { type: 'tool_started', task: 'assistant', agent: 'assistant', tool: 'read_file' }),
  ]} />);
  expect(screen.queryByText(/Assistant failed|Activity with errors|Thinking/)).toBeNull();
  const summary = screen.getByRole('button', { name: /1 step/ });
  expect(summary.textContent).toContain(jobStatus === 'approval' ? 'Awaiting approval' : jobStatus[0].toUpperCase() + jobStatus.slice(1));
  expect(summary.querySelector('[data-status=pending]')).toBeTruthy();
});
