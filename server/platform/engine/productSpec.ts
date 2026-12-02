import { z } from 'zod';
import type { Database } from '../storage/database.js';
import { ConflictError, ValidationError } from '../kernel/errors.js';
import { maxImageUrlLength } from './inputImages.js';

const title = z.string().trim().min(1).max(120);
const description = z.string().trim().min(1).max(500);
const checks = z.array(description).min(1).max(8);
export const designBriefSchema = z.object({
  audience: description,
  primaryJourney: z.array(description).min(1).max(8),
  visualDirection: description,
  contentStrategy: description,
  responsiveBehavior: description,
  accessibility: description,
  states: z.array(description).min(1).max(8),
  assumptions: z.array(description).max(8),
  nonGoals: z.array(description).max(8),
}).strict();
export const productSpecSchema = z.object({
  title, objective: z.string().trim().min(1).max(1200),
  designBrief: designBriefSchema.optional(),
  screens: z.array(description).min(1).max(12),
  designSystem: z.object({ palette: description, typography: description, spacing: description, components: description }).strict(),
  acceptanceChecks: checks,
  milestones: z.array(z.object({ title, deliverable: description, acceptanceChecks: checks }).strict()).min(1).max(8),
}).strict();
export const saveSpecInput = z.object({ expectedRevision: z.number().int().nonnegative(), spec: productSpecSchema }).strict();
export const milestoneInput = z.object({
  expectedRevision: z.number().int().positive(),
  files: z.array(z.object({ path: z.string().min(1).max(500), content: z.string().max(2 * 1024 * 1024) })).max(3000).optional(),
  images: z.array(z.string().max(maxImageUrlLength)).max(3).optional(),
}).strict();
export type ProductSpec = z.infer<typeof productSpecSchema>;
export type MilestoneStatus = 'pending' | 'running' | 'verified' | 'failed' | 'cancelled';
export interface Milestone { index: number; title: string; status: MilestoneStatus; runId: string | null; detail: string | null }
export interface SpecSnapshot { spec: ProductSpec | null; revision: number; milestones: Milestone[] }
export type MilestoneClaim = { revision: number; index: number };
export const specTables = `
CREATE TABLE IF NOT EXISTS engineer_specs(thread_id TEXT PRIMARY KEY,revision INTEGER NOT NULL,spec TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS engineer_milestones(thread_id TEXT NOT NULL,position INTEGER NOT NULL,status TEXT NOT NULL,
 run_id TEXT,detail TEXT,PRIMARY KEY(thread_id,position));
`;

export async function getSpec(db: Database, id: string): Promise<SpecSnapshot> {
  const rows = await db.all<{ revision: number; spec: string; position: number; status: MilestoneStatus; run_id: string | null; detail: string | null }>(
    'SELECT s.revision,s.spec,m.position,m.status,m.run_id,m.detail FROM engineer_specs s JOIN engineer_milestones m ON s.thread_id=m.thread_id WHERE s.thread_id=? ORDER BY m.position', id);
  if (!rows.length) return { revision: 0, spec: null, milestones: [] };
  const spec = productSpecSchema.parse(JSON.parse(rows[0].spec));
  return { revision: rows[0].revision, spec, milestones: rows.map(row => ({
    index: row.position, title: spec.milestones[row.position].title, status: row.status, runId: row.run_id, detail: row.detail,
  })) };
}

export async function saveSpec(db: Database, id: string, input: z.infer<typeof saveSpecInput>) {
  const parsed = saveSpecInput.safeParse(input);
  if (!parsed.success) throw new ValidationError('Invalid product specification. Check the required sections and limits.');
  const { spec, expectedRevision } = parsed.data;
  return db.transaction(async tx => {
    const previous = await getSpec(db, id);
    if (previous.revision !== expectedRevision) throw new ConflictError('The product specification changed. Reload before saving.');
    if (previous.milestones.some(item => item.status === 'running')) throw new ConflictError('Finish or cancel the active milestone before changing the specification.');
    if (JSON.stringify(previous.spec) === JSON.stringify(spec)) return previous;
    const revision = expectedRevision + 1;
    if (expectedRevision) {
      const saved = await tx.run('UPDATE engineer_specs SET spec=?,revision=? WHERE thread_id=? AND revision=?', JSON.stringify(spec), revision, id, expectedRevision);
      if (!saved.changes) throw new ConflictError('The product specification changed. Reload before saving.');
    } else {
      const saved = await tx.run('INSERT OR IGNORE INTO engineer_specs(thread_id,revision,spec) VALUES(?,?,?)', id, revision, JSON.stringify(spec));
      if (!saved.changes) throw new ConflictError('A product specification already exists. Reload before saving.');
    }
    // Keep a verified prefix when its requirements and predecessors are unchanged.
    const { milestones: nextSteps, ...requirements } = spec;
    const { milestones: oldSteps, ...oldRequirements } = previous.spec ?? {} as ProductSpec;
    let prefix = 0;
    if (JSON.stringify(requirements) === JSON.stringify(oldRequirements)) {
      while (prefix < nextSteps.length && previous.milestones[prefix]?.status === 'verified' &&
        JSON.stringify(nextSteps[prefix]) === JSON.stringify(oldSteps[prefix])) prefix++;
    }
    await tx.run('DELETE FROM engineer_milestones WHERE thread_id=? AND position>=?', id, prefix);
    for (let i = prefix; i < nextSteps.length; i++) {
      await tx.run("INSERT INTO engineer_milestones(thread_id,position,status) VALUES(?,?,'pending')", id, i);
    }
    return getSpec(db, id);
  });
}

export async function claimMilestone(db: Database, id: string, claim: MilestoneClaim, runId: string) {
  const result = await db.run(`UPDATE engineer_milestones SET status='running',run_id=?,detail=NULL WHERE thread_id=? AND position=?
    AND status IN ('pending','cancelled','failed') AND EXISTS(SELECT 1 FROM engineer_specs WHERE thread_id=? AND revision=?)
    AND NOT EXISTS(SELECT 1 FROM engineer_milestones WHERE thread_id=? AND position<? AND status!='verified')`,
  runId, id, claim.index, id, claim.revision, id, claim.index);
  if (!result.changes) throw new ConflictError('Milestone or specification changed. Reload before continuing.');
}

export async function finishMilestone(db: Database, id: string, runId: string, status: MilestoneStatus, detail: string) {
  await db.run("UPDATE engineer_milestones SET status=?,detail=? WHERE thread_id=? AND run_id=? AND status='running'",
    status, detail.slice(0, 1800), id, runId);
}
