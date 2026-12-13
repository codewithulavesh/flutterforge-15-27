import { setTimeout as delay } from 'node:timers/promises';
/** Server-only credential rotation. Never exposes keys in diagnostics. */
export function configuredKeys(env: NodeJS.ProcessEnv, provider: string, primary?: string): string[] {
  const prefix = provider === 'openrouter' ? 'OPENROUTER' : provider === 'deepseek' ? 'DEEPSEEK' : 'FLUTTERFORGE_LLM';
  const values = [primary, env[`${prefix}_API_KEY`], env[`${prefix}_API_KEYS`],
    ...(provider === 'openai-compatible' ? [] : [env[`VITE_${prefix}_API_KEY`], env[`VITE_${prefix}_API_KEYS`]]),
    ...Object.keys(env).filter(name => new RegExp(`^(?:VITE_)?${prefix}_API_KEY_\\d+$`).test(name)).sort().map(name => env[name])];
  return [...new Set(values.flatMap(value => (value ?? '').split(/[\s,;]+/)).map(value => value.trim()).filter(Boolean))];
}

export class ServerKeyPool {
  private cursor = 0;
  private cooldowns = new Map<string, { until: number; status: number }>();
  private keys: string[];
  private readonly accessDenied = new Set<string>();
  constructor(keys: string[], private readonly now = Date.now) {
    this.keys = [...new Set(keys.filter(Boolean))];
    if (!this.keys.length) throw new Error('No model credentials configured.');
  }
  /** Called by trusted server configuration reloads after replacing provider credentials. */
  reload(keys: string[]) {
    const replacement = [...new Set(keys.map(key => key.trim()).filter(Boolean))];
    if (!replacement.length) throw new Error('No model credentials configured.');
    this.keys = replacement;
    this.cursor = 0;
    this.cooldowns.clear();
    this.accessDenied.clear();
  }

  /** Metadata only; suitable for diagnostics without revealing credentials. */
  status() {
    return { total: this.keys.length, available: this.keys.filter(key => (this.cooldowns.get(key)?.until ?? 0) <= this.now()).length };
  }
  private next(tried: Set<string>) {
    for (let count = 0; count < this.keys.length; count++) {
      const key = this.keys[this.cursor++ % this.keys.length];
      if (!tried.has(key) && (this.cooldowns.get(key)?.until ?? 0) <= this.now()) return key;
    }
    return undefined;
  }
  private unavailableResponse() {
    const [first] = [...this.cooldowns.values()].sort((a, b) => a.until - b.until);
    const status = first?.status ?? 429;
    const headers = new Headers();
    let message = 'The configured provider quota is exhausted.';
    if (status === 401 || status === 403) message = 'The provider rejected the configured credentials. Update the server credentials.';
    if (status === 402) message = 'The provider rejected the request for billing reasons. Check the provider balance.';
    if (first && Number.isFinite(first.until)) {
      const seconds = Math.max(1, Math.ceil((first.until - this.now()) / 1000));
      headers.set('Retry-After', String(seconds));
      message += ' Next credential retry in ' + seconds + ' seconds.';
    }
    return Response.json({ error: { message, code: status } }, { status, headers });
  }
  fetch(transport: typeof fetch = globalThis.fetch): typeof fetch {
    return async (input, init) => {
      const tried = new Set<string>();
      // Clone before retries so Request bodies, as well as SDK string bodies, can be replayed.
      const template = new Request(input, init);
      let model = '';
      if (template.method === 'POST') {
        try {
          const body = await template.clone().json() as { model?: unknown };
          if (typeof body.model === 'string') model = body.model;
        } catch { /* Non-JSON requests use the endpoint as the access boundary. */ }
      }
      const accessScope = JSON.stringify([template.url, template.method, model]);
      const forbidden = () => Response.json({ error: { code: 403,
        message: 'The provider denied access to this model or operation. Check model permissions and provider policy, then reload the server credentials.' } }, { status: 403 });
      if (this.accessDenied.has(accessScope)) return forbidden();
      for (;;) {
        template.signal.throwIfAborted();
        const key = this.next(tried);
        if (!key) return this.unavailableResponse();
        tried.add(key);
        const request = template.clone();
        request.headers.set('Authorization', `Bearer ${key}`);
        let response = await transport(request);
        // Retry a gateway failure once, before any successful stream is consumed.
        if ([502, 503, 504].includes(response.status) && !response.headers.has('retry-after')) {
          await response.body?.cancel().catch(() => undefined);
          await delay(750, undefined, { signal: template.signal });
          const retryRequest = template.clone();
          retryRequest.headers.set('Authorization', request.headers.get('Authorization')!);
          response = await transport(retryRequest);
        }
        if (![401, 402, 403, 429].includes(response.status)) return response;
        const now = this.now();
        const retry = response.headers.get('retry-after');
        const retryAt = retry ? (Number.isFinite(Number(retry)) ? now + Number(retry) * 1000 : Date.parse(retry)) : NaN;
        const errorBody = await response.text();
        if (response.status === 403) {
          let code = '';
          try {
            const parsed = JSON.parse(errorBody) as { error?: { code?: string; type?: string } };
            code = String(parsed.error?.code ?? parsed.error?.type ?? '');
          } catch { /* Unknown forbidden responses are scoped to the requested operation. */ }
          if (!/^(invalid_api_key|invalid_authentication|authentication_error|invalid_token|token_expired)$/i.test(code)) {
            this.accessDenied.add(accessScope);
            return forbidden();
          }
        }
        const daily = /free-models-per-day|daily|per.day/i.test(errorBody);
        const nextDay = (Math.floor(now / 86400000) + 1) * 86400000;
        const until = (response.status === 401 || response.status === 403) ? Infinity : Number.isFinite(retryAt) ? Math.max(now + 1000, retryAt)
          : daily ? nextDay : now + (response.status === 402 ? 3600000 : 60000);
        this.cooldowns.set(key, { until, status: response.status });
        // Each credential is attempted at most once. Streams are returned untouched on success;
        // never restart a response after the caller has received generated tokens.
      }
    };
  }
}
