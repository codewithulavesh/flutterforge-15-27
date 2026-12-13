import { useEffect, useRef, useState } from 'react';
import { EngineerRequestError } from '@/agent/engineClient';
import { teamClient, teamRunIsTerminal, type TeamEligibility, type TeamRun } from '@/agent/teamClient';

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function useTeamRun(projectId: string | undefined, sourceReady: boolean) {
  const [eligibility, setEligibility] = useState<TeamEligibility>();
  const [eligibilityRevision, setEligibilityRevision] = useState(0);
  const [runId, setRunId] = useState<string>();
  const [run, setRun] = useState<TeamRun>();
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState('');
  const [connectionError, setConnectionError] = useState('');
  const request = useRef<{ prompt: string; requestId: string } | null>(null);
  const scope = useRef<AbortController | null>(null);
  const action = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    setEligibility(undefined);
    setRunId(undefined);
    setRun(undefined);
    setStarting(false);
    setCancelling(false);
    setError('');
    setConnectionError('');
    request.current = null;
    action.current = false;
    return () => controller.abort();
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    void teamClient.eligibility(projectId, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setEligibility(result);
      setRunId(current => current ?? result.activeRunId ?? result.latestRunId);
    }).catch(() => {
      // A temporary eligibility failure must leave single-engineer requests available.
    });
    return () => controller.abort();
  }, [projectId, sourceReady, eligibilityRevision]);

  useEffect(() => {
    if (!projectId || !runId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 1000;
    async function poll(project: string, id: string) {
      try {
        const status = await teamClient.state(project, id, controller.signal);
        if (controller.signal.aborted) return;
        if (status.runId !== id || !Array.isArray(status.assignments)) throw new Error('The server returned an invalid team status.');
        setRun(status);
        setConnectionError('');
        if (!teamRunIsTerminal(status)) delay = 1000;
        else if (status.budget?.status === 'open') delay = 2000;
        else if (status.budget?.status === 'reconciliation_required') delay = 10_000;
        else return;
      } catch (cause) {
        if (controller.signal.aborted) return;
        setConnectionError(errorMessage(cause, 'Could not refresh team progress.'));
        if (cause instanceof EngineerRequestError && cause.status === 404) {
          setRunId(undefined);
          setRun(undefined);
          return;
        }
        delay = Math.min(10000, delay * 2);
      }
      timer = setTimeout(() => void poll(project, id), delay);
    }
    void poll(projectId, runId);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [projectId, runId]);

  function resetDraft() {
    request.current = null;
    setError('');
  }

  const running = Boolean(runId && (run?.runId !== runId || !teamRunIsTerminal(run)));
  const canCancel = running && (run?.runId !== runId || run?.canCancel !== false);

  async function start(prompt: string) {
    const controller = scope.current;
    if (!projectId || !controller || controller.signal.aborted || action.current || running) return false;
    action.current = true;
    setStarting(true);
    setError('');
    try {
      if (request.current?.prompt !== prompt) request.current = { prompt, requestId: crypto.randomUUID() };
      const accepted = await teamClient.start(projectId, request.current, controller.signal);
      if (controller.signal.aborted) return false;
      if (!accepted.runId) throw new Error('The server did not return a team run ID. Retry the same request to recover it.');
      setRun(undefined);
      setRunId(accepted.runId);
      setConnectionError('');
      request.current = null;
      return true;
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause, 'Could not start the team build.'));
      return false;
    } finally {
      if (!controller.signal.aborted) { action.current = false; setStarting(false); }
    }
  }

  async function cancel() {
    const controller = scope.current;
    if (!projectId || !runId || !controller || controller.signal.aborted || action.current || !canCancel) return;
    action.current = true;
    setCancelling(true);
    setError('');
    try {
      await teamClient.cancel(projectId, runId, controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause, 'Could not cancel the team build.'));
    } finally {
      if (!controller.signal.aborted) { action.current = false; setCancelling(false); }
    }
  }

  function refreshEligibility() {
    setEligibilityRevision(revision => revision + 1);
  }

  return { eligibility, run: run?.runId === runId ? run : undefined, running, canCancel, starting, cancelling, error: error || connectionError, start, cancel, resetDraft, refreshEligibility };
}
