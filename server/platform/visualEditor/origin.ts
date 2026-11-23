import { ValidationError } from '../kernel/errors.js';

/** Caller-supplied message targets must be a workspace origin, not an arbitrary exfiltration destination. */
export function validateWorkspaceOrigin(value: string, allowedOrigins: readonly string[], local: boolean): string {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new ValidationError('Invalid workspace origin.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== value || parsed.username || parsed.password) throw new ValidationError('Invalid workspace origin.');
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (!allowedOrigins.includes(value) && !(local && parsed.protocol === 'http:' && loopback)) throw new ValidationError('Workspace origin is not configured for visual editing.');
  return value;
}
