import { createHash } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { IGNORED_DIRS } from '../../harness/workspace.js';
import { sourceManifest, sourceRevision } from '../engine/sourceRevision.js';
import type { EngineerVerification } from '../engine/types.js';
import { isInside, redact } from '../engine/util.js';
import { ConflictError, PlatformError, ValidationError } from '../kernel/errors.js';
import { createUnifiedDiff } from '../patch/diff.js';
import { merge3 } from '../patch/merge3.js';
import {
  DEFAULT_PATCH_LIMITS, applyPatch, normalizePatchPath, type PatchChange, type PatchInput,
} from '../patch/transaction.js';

export interface TeamWorkerPatch {
  workerId: string;
  attemptId: string;
  baseRevision: string;
  files: PatchInput[];
}

export interface PublishedTeamPreview {
  sessionId: string;
  status: 'running';
  url: string;
}

export interface PreparedTeamPreview {
  /** Preparation completes the fallible I/O. Activation changes the published pointer synchronously. */
  activate(): PublishedTeamPreview;
  discard(): Promise<void>;
}

export interface TeamIntegrationOptions {
  projectRoot: string;
  transactionRoot: string;
  actor: string;
  runId: string;
  baseRevision: string;
  patches: readonly TeamWorkerPatch[];
  signal?: AbortSignal;
  verify(candidateRoot: string): Promise<EngineerVerification>;
  preparePreview(candidateRoot: string, verifiedRevision: string): Promise<PreparedTeamPreview>;
  /** Revalidate ownership of the project lease. Callers must hold the lease through activation. */
  beforeCommit?(verifiedRevision: string): Promise<void>;
}

export type TeamPatchChange = PatchChange & { patch?: string };

export type TeamIntegrationResult =
  | { status: 'verified'; previousPreviewPreserved: false; revision: string; changes: TeamPatchChange[]; verification: EngineerVerification; preview: PublishedTeamPreview }
  | { status: 'conflict'; previousPreviewPreserved: true; summary: string; paths: string[] }
  | { status: 'verification_failed'; previousPreviewPreserved: true; verification: EngineerVerification };

const excluded = (name: string) => IGNORED_DIRS.has(name) || name === '.DS_Store';
const privatePath = /(?:^\.env(?!\.example$)|^\.netrc$|^\.npmrc$|(?:^|[._-])(?:credentials?|secrets?|private[-_]?key|keystore)(?:[._-]|$)|^id_(?:rsa|ed25519)|\.(?:pem|key|p12|pfx|jks)$)/i;

function teamPath(input: string): string {
  const file = normalizePatchPath(input);
  if (file !== input || /[\r\n]/.test(file) || file.split('/').some(excluded)) {
    throw new ValidationError(`Worker patch targets an invalid or protected path: ${JSON.stringify(file)}.`);
  }
  if (file.split('/').some(part => privatePath.test(part))) {
    throw new ValidationError('Team patches may not modify private credentials.');
  }
  return file;
}

function sameContent(left: Buffer | null, right: Buffer | null): boolean {
  return left === null || right === null ? left === right : left.equals(right);
}

function buffer(content: PatchInput['content']): Buffer | null {
  if (content === null) return null;
  if (typeof content === 'string' || Buffer.isBuffer(content)) return Buffer.from(content);
  throw new ValidationError('Worker patch content must be text, binary, or null.');
}

function utf8(contents: Buffer): string | null {
  const text = contents.toString('utf8');
  return contents.includes(0) || !Buffer.from(text).equals(contents) ? null : text;
}

/** Worker directories start at the same content-addressed source, including binary assets and lockfiles. */
export async function copyTeamSource(sourceRoot: string, destinationRoot: string, expectedRevision: string): Promise<void> {
  const source = path.resolve(sourceRoot);
  const destination = path.resolve(destinationRoot);
  if (isInside(source, destination)) {
    throw new ValidationError('Team candidates must be outside the live source directory.');
  }
  if (await sourceRevision(source) !== expectedRevision) throw new ConflictError('Live source changed before the team candidate was copied.', 'TEAM_SOURCE_CHANGED');
  await fs.mkdir(destination, { mode: 0o700 });
  try {
    await fs.cp(source, destination, {
      recursive: true,
      force: false,
      verbatimSymlinks: true,
      filter: input => input === source || !excluded(path.basename(input)),
    });
    if (await sourceRevision(destination) !== expectedRevision || await sourceRevision(source) !== expectedRevision) {
      throw new ConflictError('Live source changed while the team candidate was copied.', 'TEAM_SOURCE_CHANGED');
    }
  } catch (error) {
    await fs.rm(destination, { force: true, recursive: true });
    throw error;
  }
}

type SourceManifest = Awaited<ReturnType<typeof sourceManifest>>;
type SourceEntry = { hash: string; size: number };

async function readSource(root: string, file: string, entry: SourceEntry): Promise<Buffer> {
  if (entry.size > DEFAULT_PATCH_LIMITS.maxFileBytes) {
    throw new ValidationError(`Team patch file exceeds the ${DEFAULT_PATCH_LIMITS.maxFileBytes}-byte limit: ${file}.`);
  }
  const handle = await fs.open(path.join(root, file), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const content = await handle.readFile();
    if (content.length !== entry.size || createHash('sha256').update(content).digest('hex') !== entry.hash) {
      throw new ConflictError('Source changed while the team patch was collected.', 'TEAM_SOURCE_CHANGED');
    }
    return content;
  } finally {
    await handle.close();
  }
}

async function collectChanges(base: SourceManifest, changed: SourceManifest, candidateRoot: string): Promise<PatchInput[]> {
  const files: PatchInput[] = [];
  let bytes = 0;
  for (const [file, entry] of changed.entries) {
    if (base.entries.get(file)?.hash === entry.hash) continue;
    bytes += entry.size;
    if (bytes > DEFAULT_PATCH_LIMITS.maxTotalBytes || files.length >= DEFAULT_PATCH_LIMITS.maxFiles) {
      throw new ValidationError('The integrated team patch exceeds the total patch budget.');
    }
    files.push({ path: teamPath(file), content: await readSource(candidateRoot, file, entry) });
  }
  for (const file of base.entries.keys()) {
    if (changed.entries.has(file)) continue;
    if (files.length >= DEFAULT_PATCH_LIMITS.maxFiles) throw new ValidationError('The integrated team patch exceeds the file count limit.');
    files.push({ path: teamPath(file), content: null });
  }
  return files;
}

async function displayPatches(projectRoot: string, base: SourceManifest, files: PatchInput[]): Promise<Map<string, string>> {
  const patches = new Map<string, string>();
  const displayFileBytes = 8_192;
  let available = 16_384;
  for (const file of files) {
    if (available === 0) break;
    if (file.path.split('/').some(part => privatePath.test(part))) continue;
    const entry = base.entries.get(file.path);
    const updated = buffer(file.content);
    if ((entry?.size ?? 0) > displayFileBytes || (updated?.length ?? 0) > displayFileBytes) continue;
    const prior = entry ? utf8(await readSource(projectRoot, file.path, entry)) : '';
    const next = updated ? utf8(updated) : '';
    if (prior === null || next === null) continue;
    const patch = createUnifiedDiff({ path: file.path, oldText: prior, newText: next, context: 1 });
    if (patch !== redact(patch) || /(?:private key|api[_ -]?key|credential|password|secret|(?:access|refresh)[_ -]?token|https?:\/\/[^/\s]+:[^/\s]+@|\b(?:AKIA|gh[pousr]_))/i.test(patch)) continue;
    const bytes = Buffer.byteLength(patch);
    if (!bytes || bytes > available) continue;
    patches.set(file.path, patch);
    available -= bytes;
  }
  return patches;
}

function mergeContent(base: Buffer | null, ours: Buffer | null, theirs: Buffer | null): Buffer | null | undefined {
  if (sameContent(ours, theirs) || sameContent(theirs, base)) return ours;
  if (sameContent(ours, base)) return theirs;
  if (!base || !ours || !theirs) return undefined;
  const texts = [base, ours, theirs].map(utf8);
  if (texts[0] === null || texts[1] === null || texts[2] === null) return undefined;
  const merged = merge3({ base: texts[0], ours: texts[1], theirs: texts[2] });
  return merged.ok ? Buffer.from(merged.text) : undefined;
}

async function mergeWorkers(
  base: SourceManifest,
  candidateRoot: string,
  patches: readonly TeamWorkerPatch[],
): Promise<{ files: PatchInput[]; conflicts: string[] }> {
  const originals = new Map<string, Buffer | null>();
  const merged = new Map<string, Buffer | null>();
  const conflicts = new Set<string>();
  const workers = new Set<string>();
  let submittedBytes = 0;
  for (const worker of patches) {
    if (!worker.workerId || !worker.attemptId || workers.has(worker.workerId)) {
      throw new ValidationError('Each worker must submit one identified patch from its selected attempt.');
    }
    workers.add(worker.workerId);
    if (worker.files.length > DEFAULT_PATCH_LIMITS.maxFiles) throw new ValidationError('Worker patch exceeds the file count limit.');
    const seen = new Set<string>();
    for (const change of worker.files) {
      const file = teamPath(change.path);
      if (seen.has(file)) throw new ValidationError(`Duplicate path in worker patch: ${file}.`);
      seen.add(file);
      const content = buffer(change.content);
      submittedBytes += content?.length ?? 0;
      if ((content?.length ?? 0) > DEFAULT_PATCH_LIMITS.maxFileBytes || submittedBytes > DEFAULT_PATCH_LIMITS.maxTotalBytes) {
        throw new ValidationError('Worker patch exceeds the team patch budget.');
      }
      if (!originals.has(file)) {
        const entry = base.entries.get(file);
        originals.set(file, entry ? await readSource(candidateRoot, file, entry) : null);
        merged.set(file, originals.get(file)!);
      }
      const result = mergeContent(originals.get(file)!, merged.get(file)!, content);
      if (result === undefined) conflicts.add(file);
      else merged.set(file, result);
    }
  }
  const files = [...merged].filter(([file, content]) => !sameContent(content, originals.get(file)!))
    .sort(([left], [right]) => left.localeCompare(right, 'en')).map(([file, content]) => ({ path: file, content }));
  // Refuse file/directory replacement and case aliases consistently across host filesystems.
  const knownPaths = new Map<string, { name: string; directory: boolean }>();
  for (const file of [...base.entries.keys(), ...files.map(change => change.path)]) {
    const parts = file.split('/');
    for (let index = 0; index < parts.length; index += 1) {
      const name = parts.slice(0, index + 1).join('/');
      const directory = index !== parts.length - 1;
      const key = name.normalize('NFC').toLowerCase();
      const known = knownPaths.get(key);
      if (known && (known.name !== name || known.directory !== directory)) conflicts.add(file);
      else knownPaths.set(key, { name, directory });
    }
  }
  return { files, conflicts: [...conflicts].sort() };
}

function conflict(summary: string, paths: string[] = []): TeamIntegrationResult {
  return { status: 'conflict', previousPreviewPreserved: true, summary, paths };
}

/** Integrate only certified source. Failed checks and conflicts never publish the candidate. */
export async function integrateTeamPatches(options: TeamIntegrationOptions): Promise<TeamIntegrationResult> {
  const { projectRoot, transactionRoot, actor, runId, baseRevision, signal } = options;
  signal?.throwIfAborted();
  const base = await sourceManifest(projectRoot);
  if (base.revision !== baseRevision || options.patches.some(patch => patch.baseRevision !== baseRevision)) {
    return conflict('Team patches target a different source revision.');
  }

  await fs.mkdir(transactionRoot, { recursive: true });
  const stage = await fs.mkdtemp(path.join(transactionRoot, 'team-candidate-'));
  const candidate = path.join(stage, 'source');
  let preview: PreparedTeamPreview | undefined;
  let activated = false;
  try {
    await copyTeamSource(projectRoot, candidate, baseRevision);
    const merged = await mergeWorkers(base, candidate, options.patches);
    if (merged.conflicts.length) return conflict('Overlapping worker patches require resolution.', merged.conflicts);
    if (merged.files.length) {
      await applyPatch({ actor, runId, workspaceRoot: candidate, transactionRoot: path.join(stage, 'transactions'),
        files: merged.files, message: 'Integrate worker patches in the candidate workspace.' });
    }
    signal?.throwIfAborted();
    const verification = await options.verify(candidate);
    signal?.throwIfAborted();
    if (!verification.passed) return { status: 'verification_failed', previousPreviewPreserved: true, verification };
    const checked = await sourceManifest(candidate);
    if (verification.sourceRevision !== checked.revision) return conflict('Candidate source changed after verification.');
    const files = await collectChanges(base, checked, candidate);
    const patches = await displayPatches(projectRoot, base, files);
    preview = await options.preparePreview(candidate, checked.revision);
    const beforeCommit = async () => {
      if (await sourceRevision(projectRoot) !== baseRevision) {
        throw new ConflictError('Live source changed while the team candidate was being verified.', 'TEAM_SOURCE_CHANGED');
      }
      signal?.throwIfAborted();
      await options.beforeCommit?.(checked.revision);
    };
    let changes: TeamPatchChange[] = [];
    if (files.length) {
      const transaction = await applyPatch({ actor, runId, transactionRoot, workspaceRoot: projectRoot, files, beforeCommit,
        message: 'Apply the verified team patch.' });
      changes = transaction.changes.map(change => {
        const patch = patches.get(change.path);
        return patch ? { ...change, patch } : change;
      });
    } else {
      await beforeCommit();
    }
    const published = preview.activate();
    activated = true;
    return { status: 'verified', previousPreviewPreserved: false, revision: checked.revision,
      changes, verification: { ...verification, previewUrl: published.url }, preview: published };
  } catch (error) {
    if (error instanceof PlatformError && ['TEAM_SOURCE_CHANGED', 'PATCH_TARGET_CHANGED'].includes(error.code)) {
      return conflict(error.message);
    }
    throw error;
  } finally {
    if (preview && !activated) await preview.discard().catch(() => undefined);
    await fs.rm(stage, { force: true, recursive: true }).catch(() => undefined);
  }
}
