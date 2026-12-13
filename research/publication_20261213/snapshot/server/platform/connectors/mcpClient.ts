import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ValidationError } from '../kernel/errors.js';
import type { McpConnection } from './agentCapabilities.js';

export function validateMcpEndpoint(raw: string, allowed = process.env.FLUTTERFORGE_MCP_ALLOWED_ORIGINS ?? '') {
  const url = new URL(raw);
  const origins = allowed.split(',').map(value => value.trim()).filter(Boolean);
  if (!origins.includes(url.origin)) throw new ValidationError('Add this server origin to FLUTTERFORGE_MCP_ALLOWED_ORIGINS on the engine, then retry.');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash) throw new ValidationError('Use HTTPS, or HTTP on explicitly allowed localhost, without URL credentials or query parameters.');
  return url;
}
export async function withMcp<T>(server: McpConnection, action: (client: Client, signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
  const url = validateMcpEndpoint(server.url);
  const token = server.tokenEnv ? process.env[server.tokenEnv] : undefined;
  if (server.tokenEnv && !token) throw new ValidationError('The configured MCP token environment variable is not set on the engine.');
  const deadline = AbortSignal.any([AbortSignal.timeout(30000), ...(signal ? [signal] : [])]);
  const client = new Client({ name: 'FlutterForge', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    fetch: (input, init) => fetch(input, { ...init, redirect: 'error', signal: AbortSignal.any([deadline, ...(init?.signal ? [init.signal] : [])]) }),
  });
  try { await client.connect(transport); return await action(client, deadline); }
  finally { await client.close().catch(() => undefined); }
}
export async function discoverMcp(server: McpConnection, signal?: AbortSignal) {
  return withMcp(server, async (client, deadline) => {
    const tools = [];
    let cursor: string | undefined;
    do {
      const result = await client.listTools({ cursor }, { signal: deadline });
      tools.push(...result.tools);
      cursor = result.nextCursor;
      if (tools.length > 200) throw new ValidationError('This server exposes more than 200 tools. Connect a smaller tool collection.');
    } while (cursor);
    return { name: client.getServerVersion()?.name ?? server.name, tools, checkedAt: new Date().toISOString() };
  }, signal);
}
