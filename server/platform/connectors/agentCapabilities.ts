import { z } from 'zod';
import type { Database } from '../storage/database.js';
import { ConflictError, ValidationError } from '../kernel/errors.js';

export const capabilitySchema = z.object({
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1),
  skills: z.array(z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(80), instructions: z.string().trim().min(1).max(12000), enabled: z.boolean() }).strict()).max(12),
  servers: z.array(z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(80), url: z.string().url().max(500), tokenEnv: z.string().regex(/^(FF_MCP_TOKEN_[A-Z0-9_]+)?$/), enabled: z.boolean() }).strict()).max(8),
}).strict();
export type AgentCapabilities = z.infer<typeof capabilitySchema>;
export type McpConnection = AgentCapabilities['servers'][number];
export type CapabilityScope = { tenantId: string; projectId: string };
const key = (scope: CapabilityScope) => 'capabilities:' + JSON.stringify([scope.tenantId, scope.projectId]);
export async function loadCapabilities(db: Database, scope: CapabilityScope): Promise<AgentCapabilities> {
  const row = await db.get<{value_json: string}>('SELECT value_json FROM platform_settings WHERE key = ?', key(scope));
  return row ? capabilitySchema.parse(JSON.parse(row.value_json)) : { revision: 0, skills: [], servers: [] };
}
export async function saveCapabilities(db: Database, scope: CapabilityScope, input: unknown) {
  const parsed = capabilitySchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Invalid agent configuration. Use up to 12 skills (12,000 characters each) and 8 MCP servers.');
  const value = parsed.data;
  for (const entries of [value.skills, value.servers]) if (new Set(entries.map(entry => entry.id)).size !== entries.length) throw new ValidationError('Duplicate capability IDs.');
  for (const server of value.servers) {
    const url = new URL(server.url);
    if (url.username || url.password || url.hash || url.search || !['http:', 'https:'].includes(url.protocol)) throw new ValidationError('Use an HTTP endpoint without embedded credentials, query parameters, or fragments.');
  }
  const next = { ...value, revision: value.revision + 1 };
  const args = [JSON.stringify(next), next.revision, key(scope)];
  const result = value.revision === 0
    ? await db.run('INSERT INTO platform_settings (value_json, updated_at, key) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING', ...args)
    : await db.run('UPDATE platform_settings SET value_json = ?, updated_at = ? WHERE key = ? AND updated_at = ?', ...args, value.revision);
  if (!result.changes) throw new ConflictError('Agent configuration changed in another session. Reload before saving.');
  return next;
}
export async function capabilityContext(db: Database, scope: CapabilityScope): Promise<string[]> {
  const settings = await loadCapabilities(db, scope);
  return [
    ...settings.skills.filter(skill => skill.enabled).map(skill => 'User-configured project skill: ' + JSON.stringify({ name: skill.name, instructions: skill.instructions })),
    'External MCP tools are available in Build mode through mcp_list_tools and mcp_call_tool. Calls require user approval. Enabled server IDs: ' + JSON.stringify(settings.servers.filter(server => server.enabled).map(({id, name}) => ({id, name}))),
  ];
}
