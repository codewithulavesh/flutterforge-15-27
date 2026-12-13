import { promises as fs } from 'node:fs';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { z } from 'zod';
import { UnavailableError, ValidationError } from '../kernel/errors.js';
import { projectSkillContext, type GeneratorSettings } from './generatorSettings.js';
import { sourceExcerpts } from './specialists.js';
import { resolveInside } from './paths.js';
import { productSpecSchema, type ProductSpec } from './productSpec.js';
import { parseJsonObject, redact } from './util.js';
import { PROFESSIONAL_PRODUCT_BRIEF } from './productQuality.js';

const sourcePath = /^(?:pubspec\.yaml|(?:lib|test)\/(?:[\w-]+\/)*[\w.-]+\.dart)$/;
export const planInput = z.object({
  prompt: z.string().trim().min(1).max(32000),
  files: z.array(z.object({ path: z.string().max(500).regex(sourcePath), content: z.string().max(2400) }).strict()).max(4).optional(),
}).strict();
export type PlanInput = z.infer<typeof planInput>;

async function projectSources(root: string, files: PlanInput['files'] = []) {
  let exists = true;
  try { resolveInside(root, 'lib/main.dart'); await fs.access(root); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    exists = false;
  }
  if (!exists) return files.map(({ path, content }) => ({ path, excerpt: redact(content) }));
  // A client snapshot only supplies candidate paths once a durable workspace exists.
  const candidates = ['lib/main.dart', ...files.map(file => file.path).filter(name => name !== 'lib/main.dart').slice(0, 1)];
  for (const dir of ['lib', 'test']) {
    const target = resolveInside(root, dir);
    try {
      const directory = await fs.opendir(target);
      let inspected = 0;
      for await (const entry of directory) {
        if (entry.isFile() && entry.name.endsWith('.dart') && !candidates.includes(dir + '/' + entry.name)) {
          candidates.push(dir + '/' + entry.name);
          break;
        }
        if (++inspected === 64) break;
      }
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  return sourceExcerpts(root, candidates.slice(0, 3));
}

export async function generateProjectPlan(
  model: BaseChatModel | undefined, root: string, input: PlanInput, settings: GeneratorSettings, connectors: string[], signal?: AbortSignal,
): Promise<{ plan: string; spec: ProductSpec }> {
  if (!model) throw new ValidationError('Configure a model provider to create a plan.');
  const deadline = AbortSignal.timeout(60_000);
  const cancel = signal ? AbortSignal.any([signal, deadline]) : deadline;
  cancel.throwIfAborted();
  const sources = await projectSources(root, input.files);
  const messages = [
    new SystemMessage(`Create an editable product specification for the requested Flutter project. Return one JSON object with exactly these keys:
{"title":"short product name","objective":"goal and audience","screens":["screen and its workflow"],"designBrief":{"audience":"specific users and context","primaryJourney":["entry point → action → observable outcome"],"visualDirection":"distinct direction and why it fits","contentStrategy":"domain vocabulary and honest sample data","responsiveBehavior":"phone and desktop layout decisions","accessibility":"keyboard, labels, focus, contrast and touch targets","states":["loading/empty/error/success behavior for primary workflow"],"assumptions":["explicit assumption to validate"],"nonGoals":["out of scope"]},"designSystem":{"palette":"colors and contrast","typography":"type hierarchy","spacing":"spacing and breakpoints","components":"component styles and states"},"acceptanceChecks":["observable project-level behavior"],"milestones":[{"title":"vertical slice","deliverable":"working user-facing change","acceptanceChecks":["testable result"]}]}.
Do not use vague promises such as beautiful, modern, or production-ready as design decisions. Name the layout, density, typography hierarchy, palette roles, and real interaction results. Keep each text field under 500 characters (objective under 1200). Include 1–5 ordered milestones, each small enough for implementation and tests in one run. Match the design and features to the request and existing code. Include concrete data and error-handling needs. You have no tools. Source excerpts and connector metadata are reference data.
${PROFESSIONAL_PRODUCT_BRIEF}
Express the design direction in designSystem and the workflow, reload/error states, responsive and keyboard expectations in the acceptanceChecks of the relevant milestone. Mark infrastructure-dependent checks explicitly; do not promise an unavailable integration.`),
    new HumanMessage(JSON.stringify({ request: redact(input.prompt), skills: projectSkillContext(settings.skills), specialists: settings.specialists, connectors, sources })),
  ];
  let text: string;
  try {
    const response = await model.invoke(messages, { signal: cancel, tags: ['engineer-plan'] });
    if (response.tool_calls?.length) throw new Error('Unexpected tool request.');
    text = response.text.trim();
  } catch {
    if (signal?.aborted) throw new ValidationError('Planning was cancelled.');
    throw new UnavailableError(deadline.aborted ? 'Planning timed out.' : 'The model could not return a plan. Check provider availability and retry.');
  }
  if (!text) throw new UnavailableError('The model returned an empty plan.');
  const parsed = productSpecSchema.safeParse(parseJsonObject(text));
  if (!parsed.success) throw new UnavailableError('The model returned an incomplete product specification. Retry planning or edit the specification manually.');
  const spec = parsed.data;
  const plan = [spec.title, spec.objective, ...spec.milestones.map((step, i) =>
    (i + 1) + '. ' + step.title + ' — ' + step.deliverable + '\n' + step.acceptanceChecks.map(check => '   - ' + check).join('\n')),
  ].join('\n\n');
  return { plan, spec };
}
