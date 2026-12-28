import { useState } from 'react';
import {
  CircleAlertIcon, CircleCheckIcon, FilePenLine, FileText, FolderTree, Globe,
  LoaderCircleIcon, Search, SquareTerminal, Trash2, Wrench,
} from 'lucide-react';
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger,
  TraceIcon, TraceLine, TraceTitle,
} from '@/components/ui/trace';
import { InlineCitation } from '@/components/ui/inline-citation';
import type { PythonEvent } from '@/agent/pythonEngineClient';
import { CodeBlock } from './chat/CodeBlock';
import {
  buildEngineTrace, type EngineTraceStatus, type EngineTraceStep, type EngineTraceTask,
} from './traceModel';

type Status = 'running' | 'error' | undefined;

function displayStatus(status: EngineTraceStatus, streaming: boolean): EngineTraceStatus {
  return status === 'running' && !streaming ? 'error' : status;
}

function toLineStatus(status: EngineTraceStatus): Status {
  return status === 'done' ? undefined : status;
}

function StatusIcon({ status }: { status: Status }) {
  if (status === 'running') return <LoaderCircleIcon className="animate-spin" />;
  return status === 'error' ? <CircleAlertIcon /> : <CircleCheckIcon />;
}

/** TerminalDemo-style tool glyphs: the icon names what the row actually did. */
function ToolIcon({ tool }: { tool?: string }) {
  if (tool === 'run_command') return <SquareTerminal />;
  if (tool === 'read_file') return <FileText />;
  if (tool === 'search_source') return <Search />;
  if (tool === 'list_files') return <FolderTree />;
  if (tool === 'write_file' || tool === 'file') return <FilePenLine />;
  if (tool === 'delete_file') return <Trash2 />;
  if (tool === 'web_search' || tool === 'web_read') return <Globe />;
  return <Wrench />;
}

function Citations({ step, onOpenFile }: { step: EngineTraceStep; onOpenFile?: (path: string) => void }) {
  if (!step.citations?.length) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5">
      {step.citations.map(source => source.kind === 'file' && onOpenFile ? (
        <button key={source.path} type="button" className="ff-file-link" title={source.path} aria-label={'Open ' + source.path}
          onClick={() => onOpenFile(source.path)}><FileText size={13} />{source.path.split('/').pop()}</button>
      ) : (
        <InlineCitation key={source.kind === 'web' ? source.url : source.path} source={source} />
      ))}
    </span>
  );
}

function StepRow({ step, streaming, latest, onOpenFile }: {
  step: EngineTraceStep;
  streaming: boolean;
  latest: boolean;
  onOpenFile?: (path: string) => void;
}) {
  const [override, setOverride] = useState<boolean>();
  const status = displayStatus(step.status, streaming);
  const lineStatus = toLineStatus(status);
  const canOpenFile = Boolean(step.path && onOpenFile);
  const expandable = Boolean(step.output?.trim()) || canOpenFile;
  // Active and latest rows stay open by default so live output is visible without a click.
  const open = override ?? (status === 'error' || (streaming && (step.status === 'running' || latest)));
  const title = (
    <>
      {step.title}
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
              language={step.tool === 'run_command' ? 'terminal' : step.tool ?? 'output'}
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

function TaskRow({ task, streaming, onOpenFile }: {
  task: EngineTraceTask;
  streaming: boolean;
  onOpenFile?: (path: string) => void;
}) {
  const [open, setOpen] = useState<boolean>();
  const status = displayStatus(task.status, streaming);
  const lineStatus = toLineStatus(status);
  const steps = task.steps.map(step => ({
    ...step,
    status: displayStatus(step.status, streaming),
  }));
  const title = status === 'done' ? task.finishedTitle
    : status === 'error' ? task.failedTitle : task.title;

  if (steps.length === 0) {
    return (
      <TraceLine status={lineStatus}>
        <TraceIcon><StatusIcon status={lineStatus} /></TraceIcon>
        <TraceTitle>{title}</TraceTitle>
      </TraceLine>
    );
  }

  return (
    <TraceCollapsible open={open ?? status === 'running'} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>
        <TraceLine status={lineStatus}>
          <TraceIcon><StatusIcon status={lineStatus} /></TraceIcon>
          <TraceTitle>{title}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted>
        <Trace className="pl-[30px]">
          {steps.map((step, index) => (
            <StepRow
              key={step.key}
              step={step}
              streaming={streaming}
              latest={index === steps.length - 1}
              onOpenFile={onOpenFile}
            />
          ))}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

export function EngineTrace({ events, active, onOpenFile }: {
  events: PythonEvent[];
  active: boolean;
  onOpenFile?: (path: string) => void;
}) {
  const tasks = buildEngineTrace(events);

  if (!tasks.length) {
    return active ? (
      <Trace className="my-1" aria-label="Engine progress">
        <TraceLine status="running">
          <TraceIcon><StatusIcon status="running" /></TraceIcon>
          <TraceTitle>Working on your request…</TraceTitle>
        </TraceLine>
      </Trace>
    ) : null;
  }

  return (
    <Trace className="my-1" aria-label="Engine progress">
      {tasks.map(task => (
        <TaskRow key={task.key} task={task} streaming={active} onOpenFile={onOpenFile} />
      ))}
    </Trace>
  );
}
