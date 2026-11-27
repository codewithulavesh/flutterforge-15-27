import { useState } from 'react';
import { teamRunIsTerminal, type TeamRun } from '@/agent/teamClient';
import { EngineCheckpointHistory } from './EngineCheckpointHistory';
import './visual-editor.css';

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });
const words = (value: string) => value.replace(/[_-]/g, ' ');

export function TeamRunProgress({ projectId, run, waiting, disabled, onRestored }: {
  projectId: string;
  run?: TeamRun;
  waiting: boolean;
  disabled: boolean;
  onRestored: () => Promise<void>;
}) {
  const [checkpointsOpen, setCheckpointsOpen] = useState(false);
  if (!run && !waiting) return null;
  return <section className="engine-team-progress" aria-label="Team build progress">
    <details open>
      <summary><strong>Agent team</strong><span role="status">{run ? words(run.status) : 'Connecting to team build…'}</span></summary>
      {run?.error && <p className="engine-error" role="alert">{run.error}</p>}
      {run && <div className="engine-team-report">
        <h3>Workers</h3>
        <ul aria-label="Team workers">{run.assignments.map(worker => <li key={worker.id}>
          <span>{words(worker.role)}{worker.task && <small>{worker.task}</small>}{worker.queueWaitMs !== undefined && worker.queueWaitMs >= 1000 && <small>Queued for {(worker.queueWaitMs / 1000).toFixed(1)} s</small>}</span>
          <span>{words(worker.status)}{worker.attempt ? ` · attempt ${worker.attempt}` : ''}</span>
        </li>)}</ul>
        <h3>Verification</h3>
        {run.checks?.length ? <ul aria-label="Team build checks">{run.checks.map(check => <li key={check.id}>
          <span>{check.id}{check.detail && <small>{check.detail}</small>}</span><span>{words(check.status)}</span>
        </li>)}</ul> : <p>{teamRunIsTerminal(run) ? 'No verification checks were recorded.' : 'Checks appear during verification.'}</p>}
        <h3>Budget</h3>
        {run.budget ? <dl className="engine-team-budget">
          {typeof run.budget.limitMicros === 'number' && <><dt>Limit</dt><dd>{usd.format(run.budget.limitMicros / 1_000_000)}</dd></>}
          {typeof run.budget.reservedMicros === 'number' && <><dt>Reserved</dt><dd>{usd.format(run.budget.reservedMicros / 1_000_000)}</dd></>}
          {typeof run.budget.spentMicros === 'number' && <><dt>Spent</dt><dd>{usd.format(run.budget.spentMicros / 1_000_000)}</dd></>}
          {!!run.budget.unresolvedMicros && <><dt>Pending reconciliation</dt><dd>{usd.format(run.budget.unresolvedMicros / 1_000_000)}</dd></>}
          {run.budget.status && <><dt>Metering</dt><dd>{words(run.budget.status)}</dd></>}
        </dl> : <p>Waiting for usage details.</p>}
        <h3>Changed files</h3>
        {run.diff?.length ? <ul aria-label="Team source diff">{run.diff.map(change => <li key={change.path}>
          <div>{change.patch ? <details><summary><code>{change.path}</code></summary><pre>{change.patch}</pre></details> : <code>{change.path}</code>}</div>
          <span>{words(change.action)}</span>
        </li>)}</ul> : <p>{teamRunIsTerminal(run) ? 'No changes were integrated.' : 'No integrated changes yet.'}</p>}
        <h3>Rollback</h3>
        {run.rollback?.detail && <p>{run.rollback.detail}</p>}
        {run.rollback?.status && <p>{words(run.rollback.status)}</p>}
        {run.rollback?.checkpointId && <p>Rollback checkpoint <code>{run.rollback.checkpointId}</code></p>}
        <button type="button" className="engine-button-secondary" disabled={disabled} aria-expanded={checkpointsOpen} onClick={() => setCheckpointsOpen(value => !value)}>View rollback checkpoints</button>
        {checkpointsOpen && <div className="engine-team-checkpoints">
          <EngineCheckpointHistory projectId={projectId} disabled={disabled} onRestored={onRestored} onClose={() => setCheckpointsOpen(false)} />
        </div>}
      </div>}
    </details>
  </section>;
}
