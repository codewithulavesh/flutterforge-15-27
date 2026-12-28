/** Handles UTF-8 and SSE frames split across arbitrary network chunks. */
export async function readServerSentEvents<T>(body: ReadableStream<Uint8Array>, onEvent: (event: T) => void, signal?: AbortSignal) {
  const reader = body.getReader(); const decoder = new TextDecoder(); let buffer = '';
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    while (!signal?.aborted) {
      const { done, value } = await reader.read(); if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      let boundary;
      while ((boundary = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
        const data = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        if (data) onEvent(JSON.parse(data) as T);
      }
      if (buffer.length > 1_000_000) throw new Error('Execution event exceeded the transport limit.');
    }
  } finally { signal?.removeEventListener('abort', cancel); await reader.cancel().catch(() => undefined); reader.releaseLock(); }
}
