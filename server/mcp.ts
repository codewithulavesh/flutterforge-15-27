/** Project-scoped stdio bridge. stdout is reserved for the MCP transport. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { pathToFileURL } from 'node:url';

export function createFlutterForgeMcpServer(options: { baseUrl: string; projectId: string; token: string; allowBuild?: boolean; request?: typeof fetch }) {
  const base = new URL(options.baseUrl);
  if (base.username || base.password || base.search || base.hash || base.pathname !== '/' ||
    (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)))) throw new Error('Use an HTTPS engine origin, or HTTP localhost.');
  if (!options.projectId || !options.token) throw new Error('FLUTTERFORGE_PROJECT_ID and FLUTTERFORGE_API_TOKEN are required.');
  const server = new McpServer({ name: 'FlutterForge', version: '1.0.0' });
  async function request(operation: string, body?: unknown) {
    try {
      const response = await (options.request ?? fetch)(new URL(`/api/platform/engine/projects/${encodeURIComponent(options.projectId)}/${operation}`, base), {
        method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
        headers: { Authorization: `Bearer ${options.token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = await response.json();
      return { isError: !response.ok, content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
    } catch { return { isError: true, content: [{ type: 'text' as const, text: 'Cannot reach the FlutterForge engine. Check the origin, access token, and engine status.' }] }; }
  }
  server.registerTool('flutterforge_status', { description: 'Read status, preview, and pending approvals for the configured FlutterForge project.', inputSchema: {}, annotations: { readOnlyHint: true } }, () => request('state'));
  server.registerTool('flutterforge_capabilities', { description: 'Read configured custom skills and MCP server settings for this project. Secret token values are never returned.', inputSchema: {}, annotations: { readOnlyHint: true } }, () => request('capabilities'));
  server.registerTool('flutterforge_plan', { description: 'Generate and save a project plan. Uses the configured model and may incur model usage.', inputSchema: { prompt: z.string().min(1).max(32000) }, annotations: { readOnlyHint: false, destructiveHint: false } }, ({ prompt }) => request('plan', { prompt, files: [] }));
  if (options.allowBuild) server.registerTool('flutterforge_build', { description: 'Start an AI build that can modify the configured project. Inspect status afterwards and handle approvals in FlutterForge Studio.', inputSchema: { prompt: z.string().min(1).max(32000) }, annotations: { readOnlyHint: false, destructiveHint: true } }, ({ prompt }) => request('run', { prompt, executionMode: 'build' }));
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const server = createFlutterForgeMcpServer({ baseUrl: process.env.FLUTTERFORGE_API_URL ?? 'http://127.0.0.1:8787', projectId: process.env.FLUTTERFORGE_PROJECT_ID ?? '', token: process.env.FLUTTERFORGE_API_TOKEN ?? '', allowBuild: process.env.FLUTTERFORGE_MCP_ALLOW_BUILD === '1' });
    await server.connect(new StdioServerTransport());
  } catch (error) { console.error(error instanceof Error ? error.message : 'Could not start FlutterForge MCP.'); process.exitCode = 1; }
}
