import { useState } from 'react';
import {
  CircleAlertIcon, CircleCheckIcon, FilePenLine, FileText, FlaskConical, FolderTree, Globe,
  Clock, LoaderCircleIcon, Search, SquareTerminal, Trash2, Wrench,
} from 'lucide-react';
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger,
  TraceDescription, TraceIcon, TraceLine, TraceTitle,
} from '@/components/ui/trace';
import { Badge } from '@/components/ui/Badge';
import { InlineCitation } from '@/components/ui/inline-citation';
import type { PythonEvent, PythonJobStatus } from '@/agent/pythonEngineClient';
import { CodeBlock } from './chat/CodeBlock';
import {
  buildEngineTrace, stepLabel, type EngineTraceStatus, type EngineTraceStep, type EngineTraceTask,
} from './traceModel';

type Status = 'running' | 'error' | 'pending' | undefined;

function displayStatus(status: EngineTraceStatus, streaming: boolean): EngineTraceStatus {
  return status === 'running' && !streaming ? 'error' : status;
}

function toLineStatus(status: EngineTraceStatus): Status {
  return status === 'done' ? undefined : status;
}

function StatusIcon({ status }: { status: Status }) {
  if (status === 'pending') return <Clock />;
  if (status === 'running') return <LoaderCircleIcon className="animate-spin" />;
  return status === 'error' ? <CircleAlertIcon /> : <CircleCheckIcon />;
}

/** TerminalDemo-style tool glyphs: the icon names what the row actually did. */
function ToolIcon({ tool }: { tool?: string }) {
  if (tool === 'run_command') return <SquareTerminal />;
  if (tool === 'read_file' || tool === 'read_range') return <FileText />;
  if (tool === 'search_source' || tool === 'find_references') return <Search />;
  if (tool === 'list_files' || tool === 'dependency_graph') return <FolderTree />;
  if (tool === 'write_file' || tool === 'patch_file' || tool === 'apply_patch' || tool === 'file') return <FilePenLine />;
  if (tool === 'delete_file') return <Trash2 />;
  if (tool === 'web_search' || tool === 'web_read' || tool === 'inspect_preview') return <Globe />;
  if (tool === 'flutter-validation' || tool === 'flutter_validation' || tool === 'flutter_check') return <FlaskConical />;
  return <Wrench />;
}

function Citations({ step, onOpenFile }: { step: EngineTraceStep; onOpenFile?: (path: string) => void }) {
  if (!step.citations?.length) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5">
      {step.citations.map(source => source.kind === 'file' && onOpenFile ? (
        <button key={source.path} type="button" className="ff-file-link" title={source.path} aria-label={'Open ' + source.path}
          onClick={() => onOpenFile(source.path)}><FileText size={13} />{source.path.split('/').pop()}</button>
      ) : source.kind === 'web' ? (
        <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="no-underline">
          <Badge variant="secondary" className="gap-1 text-[11px]">
            <Globe size={11} aria-hidden="true" />
            {(() => { try { return new URL(source.url).hostname.replace(/^www\./, ''); } catch { return source.title; } })()}
          </Badge>
        </a>
      ) : (
        <InlineCitation key={source.path} source={source} />
      ))}
    </span>
  );
}

function StepRow({ step, streaming, waiting, onOpenFile }: {
  waiting?: string;
  step: EngineTraceStep;
  streaming: boolean;
  onOpenFile?: (path: string) => void;
}) {
  const [override, setOverride] = useState<boolean>();
  const status = displayStatus(step.status, streaming || Boolean(waiting));
  const lineStatus = waiting && status === 'running' ? 'pending' : toLineStatus(status);
  const canOpenFile = Boolean(step.path && onOpenFile);
  const expandable = Boolean(step.output?.trim()) || canOpenFile;
  const open = override ?? (streaming || status === 'error');
  const title = (
    <>
      {lineStatus === 'pending' ? `${waiting} · ${step.title}` : stepLabel(step, status)}
      {step.detail && <span className="ff-trace-detail">{step.detail}</span>}
    </>
  );

  if (!expandable) {
    return (
      <TraceLine status={lineStatus}>
        <TraceIcon><ToolIcon tool={step.tool} /></TraceIcon>
        <TraceTitle>{title}<Citations step={step} onOpenFile={onOpenFile} /></TraceTitle>
      </TraceLine>
    );
  }

  return (
    <TraceCollapsible open={open} onOpenChange={setOverride}>
      <TraceCollapsibleTrigger>
        <TraceLine status={lineStatus}>
          <TraceIcon><ToolIcon tool={step.tool} /></TraceIcon>
          <TraceTitle>{title}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <div className="ff-trace-output">
          {step.path && onOpenFile && (
            <button type="button" className="ff-file-link" onClick={() => onOpenFile(step.path!)}>
              {step.path}
            </button>
          )}
          {step.output?.trim() && (
            <CodeBlock
              language={step.tool === 'run_command' || step.tool === 'flutter_check' ? 'terminal' : (step.tool === 'file' || step.tool === 'patch_file' || step.tool === 'apply_patch') ? 'diff' : step.tool ?? 'output'}
              code={step.output}
              maxHeight={240}
            />
          )}
          <Citations step={step} onOpenFile={onOpenFile} />
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function TaskRow({ task, streaming, waiting, onOpenFile }: {
  waiting?: string;
  task: EngineTraceTask;
  streaming: boolean;
  onOpenFile?: (path: string) => void;
}) {
  const [open, setOpen] = useState<boolean>();
  const status = displayStatus(task.status, streaming || Boolean(waiting));
  const lineStatus = waiting && status === 'running' ? 'pending' : toLineStatus(status);
  const steps = task.steps;
  const title = status === 'done' ? task.finishedTitle
    : status === 'error' ? task.failedTitle : task.title;

  return (
    <TraceCollapsible open={open ?? (streaming || status === 'error')} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>
        <TraceLine status={lineStatus}>
          <TraceIcon><StatusIcon status={lineStatus} /></TraceIcon>
          <TraceTitle>{lineStatus === 'pending' ? `${task.agent} · ${waiting}` : title}</TraceTitle>
          {(steps.length > 0 || task.duration != null) && (
            <TraceDescription>
              {steps.length > 0 && `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`}
              {task.duration != null && `${steps.length ? ' · ' : ''}${task.duration.toFixed(1)} s`}
            </TraceDescription>
          )}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted>
        <div className="ff-agent-label">{task.agent} agent</div>
        <Trace className="ff-trace-nested">
          {steps.length > 0 ? steps.map(step => (
            <StepRow
              key={step.key}
              step={step}
              streaming={streaming}
              waiting={waiting}
              onOpenFile={onOpenFile}
            />
          )) : (
            <TraceLine status={lineStatus}>
              <TraceIcon><StatusIcon status={lineStatus} /></TraceIcon>
              <TraceTitle>
                {lineStatus === 'pending' ? waiting : status === 'running' ? `Running ${task.agent} agent…` : status === 'error' ? 'Stopped before completion' : 'Completed'}
              </TraceTitle>
            </TraceLine>
          )}
        </Trace>
        {task.result && <p className="ff-agent-result">{task.result}</p>}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

export function EngineTrace({ events, active: busy, jobStatus, onOpenFile, embedded = false }: {
  embedded?: boolean;
  jobStatus?: PythonJobStatus;
  events: PythonEvent[];
  active: boolean;
  onOpenFile?: (path: string) => void;
}) {
  const waiting = jobStatus === 'paused' ? 'Paused' : jobStatus === 'queued' ? 'Queued'
    : jobStatus === 'approval' ? 'Awaiting approval' : jobStatus === 'cancelled' ? 'Cancelled' : undefined;
  const active = busy && !waiting;
  const tasks = buildEngineTrace(events);
  const start = events.findLast(event => event.type === 'reply_started');
  const answer = start && events.find(event => event.seq > start.seq && event.type === 'answer_started');
  const thinking = active && start && !answer;
  const duration = start?.at != null && answer?.at != null ? Math.max(0, answer.at - start.at) : undefined;
  const [expanded, setExpanded] = useState<boolean>();
  const hadErrors = tasks.some(task => displayStatus(task.status, active || Boolean(waiting)) === 'error');
  const completedWithErrors = jobStatus === 'completed' && hadErrors;
  const failed = hadErrors && !completedWithErrors;
  const summaryStatus = active ? 'running' : failed ? 'error' : waiting ? 'pending' : 'done';
  const count = tasks.reduce((sum, task) => sum + Math.max(1, task.steps.length), 0);

  if (!tasks.length) {
    return active && !answer ? (
      <Trace className="my-1" aria-label="Engine progress">
        <TraceLine status="running">
          <TraceIcon><StatusIcon status="running" /></TraceIcon>
          <TraceTitle>{thinking ? 'Thinking…' : 'Working on your request…'}</TraceTitle>
        </TraceLine>
      </Trace>
    ) : duration != null ? (
      <Trace aria-label="Engine progress">
        <TraceLine><TraceIcon><CircleCheckIcon /></TraceIcon><TraceTitle>Response started in {duration.toFixed(1)} s</TraceTitle></TraceLine>
      </Trace>
    ) : embedded ? <p>No recorded activity.</p> : null;
  }

  const rows = <Trace className="ff-trace-nested">
    {tasks.map(task => (
      <TaskRow key={task.key} task={task} waiting={waiting} streaming={active} onOpenFile={onOpenFile} />
    ))}
  </Trace>;
  if (embedded) return rows;

  return (
    <Trace className="my-1" aria-label="Engine progress">
      <TraceCollapsible open={expanded ?? (active || failed)} onOpenChange={setExpanded}>
        <TraceCollapsibleTrigger>
          <TraceLine status={summaryStatus}>
            <TraceIcon><StatusIcon status={summaryStatus === 'done' ? undefined : summaryStatus} /></TraceIcon>
            <TraceTitle>{waiting ?? (thinking ? 'Thinking' : active ? 'Working' : failed ? 'Activity with errors' : completedWithErrors ? 'Completed with earlier errors' : 'Activity')} · {count} {count === 1 ? 'step' : 'steps'}</TraceTitle>
            {duration != null && <TraceDescription title="Time to first reply">{duration.toFixed(1)} s to reply</TraceDescription>}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted>
          {rows}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
