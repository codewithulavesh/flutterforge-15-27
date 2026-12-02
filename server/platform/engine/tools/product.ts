import { z } from 'zod';
import type { Database } from '../../storage/database.js';
import { getSpec, saveSpec, saveSpecInput } from '../productSpec.js';
import { reviewProduct } from '../productReview.js';
import type { EngineerToolSpec } from '../types.js';
export function productTools(db: Database): EngineerToolSpec[] {
  return [{
    name: 'read_product_spec', description: 'Read the saved product specification, design brief, acceptance checks, and milestone progress for this project.',
    schema: z.object({}).strict(), invoke: async (_input, context) => ({ content: JSON.stringify(await getSpec(db, context.threadId)) }),
  }, {
    name: 'save_product_spec', description: 'Persist the product and design contract before building a new app or materially changing its scope. Read the current revision first. Preserve unrelated requirements. Do not use for trivial edits or while a milestone is running.',
    schema: saveSpecInput,
    invoke: async (input, context) => ({ content: JSON.stringify(await saveSpec(db, context.threadId, input)) }),
  }, {
    name: 'review_product', description: 'Review the actual source for unfinished handlers, starter scaffolds, tests, and advisory design signals. Saves a revision-bound report. This does NOT certify rendered visuals, user journeys, or external services. Use before final verification to identify gaps.',
    schema: z.object({}).strict(),
    invoke: async (_input, context) => {
      const report = await reviewProduct(context.projectRoot);
      const artifact = await context.artifacts.write(`product-review-${Date.now()}.json`, Buffer.from(JSON.stringify(report, null, 2)), 'application/json');
      return { content: JSON.stringify({ ...report, artifact }), data: { ok: report.blockers.length === 0, blockers: report.blockers.length } };
    },
  }];
}
