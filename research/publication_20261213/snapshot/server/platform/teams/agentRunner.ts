import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export interface AgentActivation {
  seq: number;
  agent: string;
  sender: string | null;
  content: string;
  lease: string;
  expires: number;
  fencingToken?: number;
  runId?: string;
  attempt?: number;
  checkpoint?: { id: string; state: {
    summary: string; nextAction: string; revision?: string;
    completedTasks: string[]; remainingTasks: string[]; artifactReferences: string[];
  } };
}

/** Model-free heartbeat renewal. Lease loss aborts processing before completion is submitted. */
export async function runAgentWorker(options: {
  endpoint: URL;
  authorization: string;
  agent?: string;
  workerId?: string;
  signal: AbortSignal;
  process: (task: AgentActivation, signal: AbortSignal) => Promise<string>;
  transport?: typeof fetch;
  pollMs?: number;
}) {
  const workerId = options.workerId ?? randomUUID();
  const command = async (body: object, signal = options.signal) => {
    const response = await (options.transport ?? fetch)(options.endpoint, { method: 'POST',
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      headers: { authorization: options.authorization, 'content-type': 'application/json' },
      body: JSON.stringify(body) });
    if (!response.ok) throw new Error(`Agent control request failed (HTTP ${response.status}).`);
    return response.json();
  };
  while (!options.signal.aborted) {
    const { activation } = await command({ op: 'claim', agent: options.agent, workerId }) as { activation: AgentActivation | null };
    if (!activation) {
      await delay(options.pollMs ?? 1000, undefined, { signal: options.signal });
      continue;
    }
    const controller = new AbortController();
    const renewalStop = new AbortController();
    const signal = AbortSignal.any([options.signal, controller.signal]);
    let expires = activation.expires;
    let expiryTimer: ReturnType<typeof setTimeout>;
    const armExpiry = () => {
      clearTimeout(expiryTimer);
      expiryTimer = setTimeout(() => controller.abort(new Error('Agent lease expired.')), Math.max(0, expires - Date.now()));
    };
    armExpiry();
    const renewalSignal = AbortSignal.any([signal, renewalStop.signal]);
    const renewal = (async () => {
      while (!renewalSignal.aborted) {
        await delay(Math.max(1, Math.floor((expires - Date.now()) / 3)), undefined, { signal: renewalSignal });
        const updated = await command({ op: 'heartbeat', agent: activation.agent, lease: activation.lease }, renewalSignal);
        expires = updated.expires;
        if (!Number.isFinite(expires) || expires <= Date.now()) throw new Error('Invalid heartbeat deadline.');
        armExpiry();
      }
    })().catch(error => {
      if (!renewalStop.signal.aborted) controller.abort(error);
    });
    try {
      const content = await options.process(activation, signal);
      signal.throwIfAborted();
      const completion = { op: 'complete', agent: activation.agent, lease: activation.lease, content };
      try {
        await command(completion, signal);
      } catch {
        signal.throwIfAborted();
        // A lost response may follow a committed result. The same lease/result is idempotent.
        await command(completion, signal);
      }
    } catch (error) {
      if (options.signal.aborted) throw error;
      // If ownership is already lost, the coordinator reclaims by expiration.
      if (!controller.signal.aborted) await command({ op: 'fail', agent: activation.agent, lease: activation.lease });
    } finally {
      renewalStop.abort();
      clearTimeout(expiryTimer!);
      await renewal;
    }
  }
}
