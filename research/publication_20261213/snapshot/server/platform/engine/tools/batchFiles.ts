import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { applyPatch, normalizePatchPath } from '../../patch/transaction.js';
import { ConflictError, ValidationError } from '../../kernel/errors.js';
import { languageForPath } from '../../../harness/workspace.js';
import { resolveInside } from '../paths.js';
import type { EngineerToolSpec } from '../types.js';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
export const writeFilesInput = z.object({
  files: z.array(z.object({
    path: z.string().min(1).max(500),
    content: z.string().max(MAX_FILE_BYTES),
    expectedSha256: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional()
      .describe('Optional precondition: SHA-256 of existing file; null requires the file not to exist.'),
  }).strict()).min(1).max(32),
}).strict();

/** Related source files land through the existing transactional patch engine. */
export const writeFilesTool: EngineerToolSpec = {
  name: 'write_files',
  description: 'Atomically create or replace up to 32 related project files in one call (2 MiB per file, 4 MiB total). Every path and optional expectedSha256 is validated before any source change. Use for cohesive multi-file implementation after inspecting existing source. No deletes; unchanged files are not reported as modifications.',
  schema: writeFilesInput,
  invoke: async (input, context) => {
    const parsed = writeFilesInput.safeParse(input);
    if (!parsed.success) throw new ValidationError('Invalid write_files input. Supply 1–32 files with valid paths, string content, and optional SHA-256 preconditions.');
    const seen = new Set<string>();
    let total = 0;
    // Validate the whole batch first. An unsafe second file must not alter the first.
    const files = parsed.data.files.map(file => {
      const relative = normalizePatchPath(file.path);
      resolveInside(context.projectRoot, relative);
      if (seen.has(relative)) throw new ValidationError(`Duplicate normalized file path: ${relative}`);
      seen.add(relative);
      const bytes = Buffer.byteLength(file.content, 'utf8');
      total += bytes;
      if (bytes > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES) throw new ValidationError('write_files exceeds the 2 MiB per-file or 4 MiB total UTF-8 limit.');
      return { ...file, path: relative };
    });
    const byPath = new Map(files.map(file => [file.path, file]));
    const projectKey = createHash('sha256').update(context.threadId).digest('hex');
    const result = await applyPatch({
      workspaceRoot: context.projectRoot,
      transactionRoot: path.join(context.artifactsDir, 'transactions', projectKey),
      actor: context.actor, runId: context.runId, message: 'Engineer atomic source batch',
      files: files.map(file => ({ path: file.path, content: file.content })),
      limits: { maxFiles: 32, maxFileBytes: MAX_FILE_BYTES, maxTotalBytes: MAX_TOTAL_BYTES },
      validate: async () => {
        context.signal?.throwIfAborted();
        for (const file of files) {
          // Recheck confinement under the transaction's workspace lock.
          const target = resolveInside(context.projectRoot, file.path);
          if (file.expectedSha256 === undefined) continue;
          const current = await fs.readFile(target).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
          const actual = current === null ? null : createHash('sha256').update(current).digest('hex');
          if (actual !== file.expectedSha256) throw new ConflictError(`Source precondition failed for ${file.path}. Read the current file before retrying.`, 'SOURCE_PRECONDITION_FAILED');
        }
      },
    });
    const changedFiles = result.changes.flatMap(change => change.action === 'created' || change.action === 'modified'
      ? [{ path: change.path, action: change.action, content: byPath.get(change.path)!.content, language: languageForPath(change.path) }]
      : []);
    return {
      content: `Atomic source batch committed: ${changedFiles.length} changed, ${result.changes.length - changedFiles.length} unchanged.\n${changedFiles.map(file => `${file.action} ${file.path}`).join('\n')}`,
      data: { transactionId: result.transactionId, changed: changedFiles.length, unchanged: result.changes.length - changedFiles.length },
      changedFiles,
    };
  },
};
