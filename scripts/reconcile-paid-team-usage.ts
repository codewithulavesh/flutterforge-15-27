import { promises as fs } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { TeamMetering } from '../server/platform/teams/metering.js';

const usageReceipt = z.object({
  tenantId: z.string().min(1),
  runId: z.string().min(1),
  attemptId: z.string().min(1),
  provider: z.string().min(1),
  model: z.string().min(1),
  providerReceiptId: z.string().min(1),
  promptTokens: z.number().int().nonnegative(),
  completionTokens: z.number().int().nonnegative(),
  cachedTokens: z.number().int().nonnegative().optional(),
}).strict();

async function main() {
  const [operation, dataDir, receiptFile, extra] = process.argv.slice(2);
  if (!dataDir || extra || (operation === 'list' && receiptFile) || (operation !== 'list' && !(operation === 'settle' && receiptFile))) {
    throw new Error('Usage: reconcile-paid-team-usage.ts list DATA_DIR | settle DATA_DIR VERIFIED_RECEIPT_JSON');
  }
  const file = path.join(dataDir, 'paid-teams', 'metering.sqlite');
  await fs.access(file);
  // Settling uses the price version that was frozen in the attempt.
  const meter = new TeamMetering({ file, prices: {} });
  try {
    if (operation === 'list') {
      const entries = meter.unsettledRuns().map(reference => {
        const run = meter.status(reference.tenantId, reference.runId);
        return { ...reference, attempts: run?.attempts.filter(attempt => attempt.state === 'unresolved') };
      });
      console.log(JSON.stringify(entries, null, 2));
      return;
    }
    const receipt = usageReceipt.parse(JSON.parse(await fs.readFile(receiptFile, 'utf8')));
    const { tenantId, runId, attemptId, provider, model, ...usage } = receipt;
    const run = meter.status(tenantId, runId);
    const attempt = run?.attempts.find(entry => entry.attemptId === attemptId);
    if (!run?.closedAt || !attempt || attempt.provider !== provider || attempt.model !== model ||
        !['unresolved', 'settled'].includes(attempt.state)) {
      throw new Error('The receipt must match an unresolved or previously reconciled attempt on a closed run.');
    }
    const settled = meter.reconcileAttempt({ tenantId, runId, attemptId, outcome: 'used', usage });
    console.log(JSON.stringify(settled, null, 2));
  } finally {
    meter.close();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Reconciliation failed.');
  process.exitCode = 1;
});
