import type { PythonEvent } from '@/agent/pythonEngineClient';
import {
  fileCitations, webCitations, type CitationSource,
} from '@/components/ui/inline-citation';

export type EngineTraceStatus = 'done' | 'running' | 'error';

export interface EngineTraceStep {
  key: string;
  title: string;
  status: EngineTraceStatus;
  /** Tool that produced this step, used to attach its structured payload. */
  tool?: string;
  /** Inline citations: web results for web search, files for source search. */
  citations?: CitationSource[];
  /** Short monospace snippet: a terminal command, path or query. */
  detail?: string;
  /** Bounded tool output, expandable under the step. */
  output?: string;
  /** File touched by the step, clickable when the trace has a file handler. */
  path?: string;
  operation?: string;
}

export interface EngineTraceTask {
  key: string;
  agent: string;
  title: string;
  finishedTitle: string;
  failedTitle: string;
  status: EngineTraceStatus;
  steps: EngineTraceStep[];
  startedAt?: number;
  duration?: number;
  result?: string;
}

type TaskLabels = [running: string, done: string, failed: string];

const ROLE_TITLES: Record<string, TaskLabels> = {
  product: ['Defining the product', 'Defined the product', 'Product planning failed'],
  design: ['Designing the interface', 'Designed the interface', 'Interface design failed'],
  architecture: ['Planning the architecture', 'Planned the architecture', 'Architecture planning failed'],
  database: ['Writing database changes', 'Wrote database changes', 'Database changes failed'],
  backend: ['Building backend services', 'Built backend services', 'Backend work failed'],
  flutter: ['Implementing Flutter screens', 'Implemented Flutter screens', 'Flutter implementation failed'],
  integration: ['Connecting app services', 'Connected app services', 'Integration failed'],
  qa: ['Writing tests', 'Wrote tests', 'Test work failed'],
  devops: ['Preparing setup notes', 'Prepared setup notes', 'Release notes failed'],
  repair: ['Repairing validation issues', 'Repaired validation issues', 'Repair failed'],
  security: ['Reviewing security', 'Reviewed security', 'Security review failed'],
  performance: ['Reviewing performance', 'Reviewed performance', 'Performance review failed'],
  assistant: ['Thinking', 'Thought it through', 'Assistant failed'],
  engine: ['Researching the web', 'Researched the web', 'Web research failed'],
};

const VALIDATION_TITLES: TaskLabels = [
  'Verifying the Flutter build',
  'Verified the Flutter build',
  'Flutter verification failed',
];

const FILE_TITLES: TaskLabels = [
  'Saving project files',
  'Saved project files',
  'Saving project files failed',
];

const TOOL_TITLES: Record<string, string> = {
  read_range: 'Reading source lines', find_references: 'Finding references', dependency_graph: 'Checking imports',
  apply_patch: 'Applying edits', restore_checkpoint: 'Restoring a file', get_diagnostics: 'Reading diagnostics',
  get_runtime_logs: 'Reading preview logs', flutter_check: 'Running Flutter checks', inspect_preview: 'Testing the preview',
  read_file: 'Reading project source',
  move_file: 'Moving a file',
  file_diff: 'Inspecting changes',
  patch_file: 'Editing source',
  terminal_history: 'Inspecting command history',
  project_inspect: 'Inspecting project structure',
  search_source: 'Searching project source',
  list_files: 'Listing workspace files',
  write_file: 'Writing workspace file',
  delete_file: 'Deleting workspace file',
  run_command: 'Running terminal command',
  read_memory: 'Checking project memory',
  remember: 'Recording a project decision',
  send_message: 'Sending a handoff message',
  read_inbox: 'Reading handoff messages',
  run_skill: 'Running a project skill',
  web_search: 'Searching the web',
  web_read: 'Reading a web page',
  flutter_validation: 'Verifying the Flutter build',
  'flutter-validation': 'Verifying the Flutter build',
};

const COMPLETED_TOOLS: Record<string, string> = {
  read_range: 'Read source lines', find_references: 'Searched for references', dependency_graph: 'Checked imports',
  apply_patch: 'Applied edits', restore_checkpoint: 'Restored a file', get_diagnostics: 'Read diagnostics',
  get_runtime_logs: 'Read preview logs', flutter_check: 'Ran Flutter checks', inspect_preview: 'Tested the preview',
  read_file: 'Read project source', move_file: 'Moved a file', file_diff: 'Inspected changes',
  patch_file: 'Edited source', terminal_history: 'Inspected command history',
  project_inspect: 'Inspected project structure', search_source: 'Searched project source',
  list_files: 'Listed workspace files', write_file: 'Wrote workspace file', delete_file: 'Deleted workspace file',
  run_command: 'Ran terminal command', read_memory: 'Checked project memory',
  remember: 'Recorded a project decision', send_message: 'Sent a handoff message',
  read_inbox: 'Read handoff messages', run_skill: 'Ran a project skill',
};

export function stepLabel(step: EngineTraceStep, status: EngineTraceStatus) {
  if (!step.tool || status === 'running') return step.title;
  const tool = step.tool;
  if (status === 'error' && /^Web (search|read) failed/i.test(step.title)) return step.title;
  if (status === 'error') return tool === 'run_command' ? 'Command failed' : `Failed · ${step.title}`;
  if (step.title.startsWith('Creating ')) return step.title.replace('Creating ', 'Created ');
  return step.title === TOOL_TITLES[tool] ? COMPLETED_TOOLS[tool] ?? step.title : step.title;
}

/** Tools whose structured events already have a dedicated trace row. */
const QUIET_COMPLETIONS = new Set(['web_search', 'web_read', 'flutter-validation', 'flutter_validation']);

function toolDetail(event: NormalizedEvent): string | undefined {
  const args = event.arguments ?? {};
  if (event.tool === 'inspect_preview' && args.width && args.height) {
    return [`${args.width} × ${args.height}`, args.steps ? `${args.steps} actions` : 'Page load'].join(' · ');
  }
  if (event.tool === 'flutter_check') return [args.check, args.path].filter(Boolean).join(' · ');
  if (event.tool === 'read_range') return `${args.path} · lines ${args.first}–${args.last}`;
  const command = args.command;
  if (typeof command === 'string' && command.trim()) return `$ ${command.trim()}`;
  const path = args.path;
  if (typeof path === 'string' && path.trim()) {
    const characters = args.characters;
    return typeof characters === 'number' ? `${path} · ${characters} characters` : path;
  }
  const query = args.query;
  if (typeof query === 'string' && query.trim()) return query.trim();
  const url = args.url;
  if (typeof url === 'string' && url.trim()) return url.trim();
  const id = args.id;
  return typeof id === 'string' ? id : undefined;
}

const GATE_TITLES: Record<string, string> = {
  scaffold: 'Project scaffold',
  'pub get': 'Dependencies resolved',
  format: 'Formatting',
  analyze: 'Static analysis',
  test: 'Tests',
  'service checks': 'Service checks',
  'build web': 'Web build',
  'runtime health': 'Runtime health',
};

export interface NormalizedEvent extends PythonEvent {
  error?: string;
  skills?: string[];
}

function normalizeTask(task: string) {
  if (!task) return '';
  if (task.startsWith('review.security.')) return 'review.security';
  if (task.startsWith('review.performance.')) return 'review.performance';
  return task.replace(/:attempt\d+$/, '');
}

function roleLabels(role: string): TaskLabels {
  return ROLE_TITLES[role] ?? [`Working on ${role}`, `Finished ${role}`, `${role} failed`];
}

function labelsFor(key: string, agent: string): TaskLabels {
  if (key === 'inventory') return ['Counting project files', 'Counted project files', 'File count failed'];
  if (key.startsWith('flutter-check')) return VALIDATION_TITLES;
  if (key.startsWith('review.security')) return ROLE_TITLES.security;
  if (key.startsWith('review.performance')) return ROLE_TITLES.performance;
  if (key.startsWith('files:')) return FILE_TITLES;
  return roleLabels(agent || 'engine');
}

/** Local search results arrive either as recorded path keys or, for older
 *  engine events, as the ranked-source JSON in the tool output. */
function sourceCitations(event: NormalizedEvent): CitationSource[] {
  const excerpts: Record<string, string> = {};
  let paths = event.paths;
  if (!paths?.length && event.output) {
    try {
      const parsed: unknown = JSON.parse(event.output);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        paths = Object.keys(parsed);
        for (const path of paths) {
          excerpts[path] = String((parsed as Record<string, unknown>)[path]).slice(0, 600);
        }
      }
    } catch {
      // Clipped or plain-text output: nothing reliable to cite.
    }
  }
  return fileCitations(paths, excerpts);
}

function eventCitations(event: NormalizedEvent): CitationSource[] {
  if (event.type === 'web_search') return webCitations(event.results);
  if (event.type === 'web_read' && event.url) {
    return [{ kind: 'web', title: event.title || event.url, url: event.url }];
  }
  if (event.type !== 'tool_completed') return [];
  if (event.tool === 'list_files' || event.tool === 'project_inspect') return fileCitations(event.paths);
  if (event.tool === 'search_source') return sourceCitations(event);
  if (event.tool === 'read_range' && typeof event.arguments?.path === 'string' && !event.error) {
    return fileCitations([event.arguments.path]);
  }
  if (event.tool === 'web_read') {
    const url = typeof event.arguments?.url === 'string' ? event.arguments.url : undefined;
    return url ? [{ kind: 'web', title: event.title || url, url }] : [];
  }
  return [];
}

function gateTitle(gate: string, passed: boolean) {
  const label = GATE_TITLES[gate] ?? (gate ? gate.charAt(0).toUpperCase() + gate.slice(1) : 'Validation');
  return `${label} ${passed ? 'passed' : 'failed'}`;
}

export function buildEngineTrace(events: PythonEvent[]): EngineTraceTask[] {
  const tasks = new Map<string, EngineTraceTask & { order: number; batch?: number }>();
  let counter = 0;

  const ensureTask = (key: string, agent: string, labels = labelsFor(key, agent)) => {
    let task = tasks.get(key);
    if (!task) {
      task = {
        key,
        agent,
        title: labels[0],
        finishedTitle: labels[1],
        failedTitle: labels[2],
        status: 'running',
        steps: [],
        order: counter++,
      };
      tasks.set(key, task);
    }
    return task;
  };

  const finishRunningSteps = (task: EngineTraceTask) => {
    for (const step of task.steps) {
      if (step.status === 'running') step.status = 'done';
    }
  };

  for (const raw of events) {
    const event = raw as NormalizedEvent;
    const type = event.type;
    const key = normalizeTask(event.task ?? '');
    const agent = event.agent ?? '';

    if (type === 'route_selected' && event.message) {
      const task = ensureTask('route', 'engine', ['Choosing workflow', event.message, 'Workflow selection failed']);
      task.status = 'done';
      continue;
    }
    if (type === 'prompt_enhanced' && event.message) {
      const task = ensureTask('prompt-enhance', 'engine', ['Enhancing prompt', event.message, 'Prompt enhancement failed']);
      task.status = 'done';
      continue;
    }
    if (type === 'visual_qa' && event.message) {
      const task = ensureTask('visual-qa', 'qa', ['Running responsive QA', event.message, event.message]);
      task.status = event.outcome === 'error' ? 'error' : 'done';
      continue;
    }
    if ((type === 'debug_started' || type === 'debug_retry') && key) {
      const task = ensureTask(key, agent || 'repair');
      task.steps.push({
        key: `${task.key}:debug:${event.seq}`, title: event.message || 'Diagnosing failure',
        status: 'done', detail: event.paths?.join(', '), output: event.output,
      });
      continue;
    }

    if (type === 'task_started') {
      if (!key) continue;
      const task = ensureTask(key, agent || key);
      task.status = 'running';
      task.startedAt = event.at;
      if (event.paths?.length) {
        task.title = 'Writing ' + event.paths.map(path => path.split('/').pop()).join(', ');
        for (const p of event.paths) {
          if (!task.steps.some(s => s.path === p)) {
            task.steps.push({
              key: `${task.key}:target:${p}`,
              title: `Creating ${p}`,
              status: 'running',
              tool: 'write_file',
              path: p,
            });
          }
        }
      } else if (event.skills?.length) {
        task.steps.push({
          key: `${task.key}:skills:${event.seq}`,
          title: `Applying skills: ${event.skills.join(', ')}`,
          status: 'running',
          tool: 'run_skill',
        });
      }
      continue;
    }

    if (type === 'task_progress' && key) {
      const task = ensureTask(key, agent || key);
      const existing = task.steps.find(s => s.key === `${key}:progress`);
      if (existing) {
        existing.title = event.message || existing.title;
        existing.status = 'running';
      } else {
        task.steps.push({
          key: `${key}:progress`,
          title: event.message || `Running ${agent || key}…`,
          status: 'running',
        });
      }
      continue;
    }

    if ((type === 'design_fallback' || type === 'task_retry') && key) {
      const task = ensureTask(key, agent || key);
      if (type === 'design_fallback') task.finishedTitle = 'Used Material 3 defaults';
      else task.title = 'Retrying ' + (agent || key);
      task.steps.push({
        key: `${key}:${type}:${event.seq}`,
        title: event.message || 'Adjusting the plan',
        status: 'done',
      });
      continue;
    }

    if (type === 'task_completed') {
      if (!key) continue;
      const task = tasks.get(key);
      if (!task) continue;
      if (event.at != null && task.startedAt != null) task.duration = Math.max(0, event.at - task.startedAt);
      task.result = event.message || event.output;
      task.steps = task.steps.filter(step => step.key !== `${key}:progress`);
      finishRunningSteps(task);
      if (!task.steps.some(step => step.status === 'error')) task.status = 'done';
      continue;
    }

    if (type === 'tool_started') {
      if (!key) continue;
      const tool = event.tool ?? 'tool';
      const validation = tool === 'flutter-validation' || key.startsWith('flutter-check');
      const task = ensureTask(key, agent || (validation ? 'qa' : key), labelsFor(key, agent));
      finishRunningSteps(task);
      if (!QUIET_COMPLETIONS.has(tool)) {
        task.steps.push({
          key: `${task.key}:tool:${event.seq}`,
          title: TOOL_TITLES[tool] ?? `Running ${tool.replaceAll('_', ' ')}`,
          status: 'running',
          tool,
          detail: toolDetail(event),
        });
      }
      continue;
    }

    if (type === 'tool_completed') {
      if (!key) continue;
      const tool = event.tool ?? '';
      const output = [event.error, event.diff || event.output].filter((part, index, all) => part && all.indexOf(part) === index).join('\n');
      const task = ensureTask(key, agent || key, labelsFor(key, agent));
      const step = [...task.steps].reverse().find(item => item.tool === tool && item.status === 'running');
      if (!step) {
        if (QUIET_COMPLETIONS.has(tool)) continue;
        const citations = eventCitations(event);
        task.steps.push({
          key: `${task.key}:tool:${event.seq}`,
          title: TOOL_TITLES[tool] ?? `Ran ${tool.replaceAll('_', ' ')}`,
          status: event.outcome === 'error' || event.error ? 'error' : 'done',
          tool,
          detail: toolDetail(event),
          output,
          path: event.path,
          operation: event.operation,
          ...(citations.length ? { citations } : {}),
        });
        continue;
      }
      step.status = event.outcome === 'error' || event.error ? 'error' : 'done';
      step.detail = step.detail ?? toolDetail(event);
      if (output) step.output = output;
      if (event.path) step.path = event.path;
      if (event.operation) step.operation = event.operation;
      const citations = eventCitations(event);
      if (citations.length) step.citations = citations;
      continue;
    }

    if (type === 'web_search' || type === 'web_read') {
      const task = key
        ? ensureTask(key, agent || key, labelsFor(key, agent))
        : ensureTask('web-research', 'engine', ROLE_TITLES.engine);
      finishRunningSteps(task);
      const failed = Boolean(event.error) || /^Web (search|read) failed/i.test(event.message ?? '');
      if (!key) task.status = failed ? 'error' : 'done';
      task.steps.push({
        key: `${task.key}:${type}:${event.seq}`,
        title: event.message?.trim() || (type === 'web_search' ? 'Searched the web' : 'Read a web page'),
        status: failed ? 'error' : 'done',
        tool: type,
        citations: eventCitations(event),
      });
      continue;
    }

    if (type === 'validation_gate') {
      if (!key) continue;
      const task = ensureTask(key, agent || 'qa', VALIDATION_TITLES);
      const message = event.message ?? '';
      const [gate = 'validation', result = ''] = message.split(':');
      const failed = /failed/i.test(result) || /\bfailed\b/i.test(message);
      task.steps.push({
        key: `${task.key}:gate:${event.seq}`,
        title: gateTitle(gate.trim(), !failed),
        output: event.output,
        status: failed ? 'error' : 'done',
      });
      if (failed) task.status = 'error';
      continue;
    }

    if (type === 'candidate_file_updated') {
      const owner = agent || 'engine';
      const latest = tasks.get(key) ?? [...tasks.values()].reverse().find(task => task.agent === owner);
      const task = latest ?? ensureTask(`files:${owner}`, owner, FILE_TITLES);
      // A target and its landed diff describe one edit, even when the
      // proposal checkpoint was emitted first.
      task.steps = task.steps.filter(step => step.key !== `${task.key}:target:${event.path}`);
      const verb = event.operation === 'create' ? 'Created'
        : event.operation === 'delete' ? 'Deleted' : 'Updated';
      task.steps.push({
        key: `${task.key}:file:${event.seq}`,
        title: `${verb} ${event.path ?? 'file'}`,
        status: 'done',
        tool: 'file',
        path: event.path,
        operation: event.operation,
        ...(event.diff ? { output: event.diff } : {}),
      });
      continue;
    }

    if (type === 'completed') {
      for (const task of tasks.values()) {
        if (task.status !== 'running') continue;
        finishRunningSteps(task);
        task.status = task.steps.some(step => step.status === 'error') ? 'error' : 'done';
      }
    }

    if (type === 'failed') {
      // An old worker could checkpoint a preflight failure without emitting any gates.
      const check = [...tasks.values()].reverse().find(item => item.key.startsWith('flutter-check'));
      if (check && !check.steps.length) check.status = 'error';
      for (const task of tasks.values()) {
        if (task.status !== 'running') continue;
        finishRunningSteps(task);
        task.status = 'error';
      }
    }
  }

  const ordered = [...tasks.values()].sort((left, right) => left.order - right.order);
  const duplicates = new Map<string, number>();
  for (const task of ordered) {
    const base = `${task.agent}:${task.title}:${task.finishedTitle}:${task.failedTitle}`;
    duplicates.set(base, (duplicates.get(base) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return ordered.map(task => {
    const base = `${task.agent}:${task.title}:${task.finishedTitle}:${task.failedTitle}`;
    const total = duplicates.get(base) ?? 1;
    const index = (seen.get(base) ?? 0) + 1;
    seen.set(base, index);
    const suffix = total > 1 ? ` (${index})` : '';
    return {
      key: task.key,
      agent: task.agent,
      title: `${task.title}${suffix}`,
      finishedTitle: `${task.finishedTitle}${suffix}`,
      failedTitle: `${task.failedTitle}${suffix}`,
      status: task.status,
      steps: task.steps,
      duration: task.duration,
      result: task.result,
    };
  });
}
