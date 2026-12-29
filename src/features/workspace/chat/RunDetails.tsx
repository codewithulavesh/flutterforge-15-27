import { useState } from 'react';
import { Check, Circle, CircleAlert, CircleDot, FlaskConical, Route, X } from 'lucide-react';
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger,
  TraceDescription, TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace';
import type { PythonEvent, PythonJob } from '@/agent/pythonEngineClient';
import { CodeBlock } from './CodeBlock';

export function ImplementationPlan({ events, active, onOpenFile }: {
  events: PythonEvent[]; active: boolean; onOpenFile?: (path: string) => void;
}) {
  const [open, setOpen] = useState<boolean>();
  const board = events.findLast(event => event.type === 'swarm_updated' && event.board)?.board;
  if (!board) return null;
  const tasks = Object.entries(board);
  if (!tasks.length) return null;
  const done = tasks.filter(([, item]) => item.status === 'landed').length;
  const failed = tasks.some(([, item]) => ['failed', 'blocked'].includes(item.status));
  const inProgress = active && done !== tasks.length;
  return <Trace aria-label="Implementation plan">
    <TraceCollapsible open={open ?? (inProgress || failed)} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>
        <TraceLine status={failed ? 'error' : inProgress ? 'running' : undefined}>
          <TraceIcon><Route /></TraceIcon>
          <TraceTitle>Implementation plan</TraceTitle>
          <TraceDescription>{done} of {tasks.length} done</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted>
        <Trace className="ff-trace-nested">
          {tasks.map(([path, item]) => {
            const dependencies = item.depends_on ?? [];
            const waiting = dependencies.filter(name => board[name]?.status !== 'landed');
            const blocked = item.status === 'blocked';
            const status = item.status === 'landed' ? 'done' : blocked || item.status === 'failed' ? 'error'
              : active && item.status === 'working' ? 'running' : 'pending';
            const Icon = { done: Check, running: CircleDot, pending: Circle, error: X }[status];
            return <TraceLine key={path} status={status}>
              <TraceIcon><Icon /></TraceIcon>
              <TraceTitle>
                {onOpenFile && status === 'done'
                  ? <button type="button" className="ff-file-link" onClick={() => onOpenFile(path)}>{path}</button>
                  : path}
                <span className="ff-trace-detail">{item.owner} · {blocked ? 'blocked' : status}</span>
                {waiting.length > 0 && (blocked || status === 'pending') &&
                  <span className="ff-agent-result">{blocked ? 'Blocked by' : 'Waiting for'} {waiting.join(', ')}</span>}
                {!waiting.length && dependencies.length > 0 && status !== 'pending' &&
                  <span className="ff-agent-result">Inputs · {dependencies.join(', ')}</span>}
                {item.summary && <span className="ff-agent-result">{item.summary}</span>}
              </TraceTitle>
            </TraceLine>;
          })}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>;
}

export function RunError({ error, live = false }: { error: string; live?: boolean }) {
  const [title, ...frames] = error.trim().split('\n');
  if (!frames.length) return <p role={live ? 'alert' : undefined} className="python-engine-error">{error}</p>;
  return <Trace role={live ? 'alert' : undefined}>
    <TraceCollapsible defaultOpen>
      <TraceCollapsibleTrigger>
        <TraceLine status="error"><TraceIcon><CircleAlert /></TraceIcon><TraceTitle>{title}</TraceTitle></TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <CodeBlock language="Stack trace" code={error} maxHeight={260} />
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>;
}

export function CheckResults({ job, onReview }: { job: PythonJob; onReview?: () => void }) {
  const checks = job.result?.validation;
  if (!checks) return null;
  const failed = checks.steps.filter(step => step.exit_code !== 0).length;
  const passed = checks.steps.length - failed;
  return <Trace aria-label="Validation results">
    <TraceCollapsible defaultOpen={!checks.passed}>
      <TraceCollapsibleTrigger>
        <TraceLine status={checks.passed ? 'done' : 'error'}>
          <TraceIcon><FlaskConical /></TraceIcon>
          <TraceTitle>{checks.steps.length ? `Flutter checks · ${passed} passed, ${failed} failed` : 'Preflight · Build did not start'}</TraceTitle>
          <TraceDescription>{(checks.duration_ms / 1000).toFixed(1)} s</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Trace className="ff-trace-nested">
          {checks.steps.map((step, index) => <TraceLine key={index} status={step.exit_code === 0 ? 'done' : 'error'}>
            <TraceIcon>{step.exit_code === 0 ? <Check /> : <X />}</TraceIcon>
            <TraceTitle>{step.name} · {step.exit_code === 0 ? 'Passed' : `Exit ${step.exit_code}`}</TraceTitle>
            {step.duration_ms != null && <TraceDescription>{(step.duration_ms / 1000).toFixed(1)} s</TraceDescription>}
          </TraceLine>)}
        </Trace>
        {checks.logs && checks.logs !== job.error && <CodeBlock language="Flutter" code={checks.logs} maxHeight={260} />}
        {!checks.steps.length && onReview && <button type="button" onClick={onReview}>Review project files</button>}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>;
}
