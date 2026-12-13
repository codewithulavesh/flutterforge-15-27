import type { EngineerEvent } from '@/agent/engineClient';
import type { TraceNode } from '@/components/ui/ai-thinking-and-tool-calls';

/** Public execution events only; never synthesize reasoning or tool output. */
export function executionTrace(events: EngineerEvent[], runId?: string, running = false): TraceNode[] {
  const nodes = new Map<string, TraceNode>();
  for (const event of events) {
    if (runId && event.runId !== runId) continue;
    if (event.type !== 'tool_start' && event.type !== 'tool_end') continue;
    const id = `${event.runId}:${event.callId ?? event.seq}`;
    const previous = nodes.get(id);
    nodes.set(id, {
      ...previous, id, type: 'tool', toolName: event.tool ?? previous?.toolName ?? 'tool',
      secondary: event.path ?? previous?.secondary,
      args: event.path ? { path: event.path } : previous?.args,
      status: event.type === 'tool_start' ? (running ? 'running' : 'pending') : event.ok === false ? 'failed' : 'completed',
      durationMs: event.durationMs,
      details: event.summary ? [{ text: event.summary, tone: event.ok === false ? 'error' : 'muted' }] : previous?.details,
    });
  }
  return [...nodes.values()];
}
