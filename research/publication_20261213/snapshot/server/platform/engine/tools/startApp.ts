import { z } from 'zod';
import { recipeStarter } from '../../generation/recipes/index.js';
import { businessRecipes } from '../../generation/recipes/business.js';
import type { EngineerToolSpec } from '../types.js';
import { writeFilesTool } from './batchFiles.js';

export function dartLiteral(value: string) {
  return JSON.stringify(value).replaceAll('$', '\\$');
}

export const startAppTool: EngineerToolSpec = {
  name: 'start_flutter_app',
  description: 'Create and verify a Flutter web starter with a workflow test in a new project, before flutter create. Existing target files block the entire write. Data is device-local. Demo sign-in, permissions and orders require real services for production.',
  schema: z.object({
    title: z.string().trim().min(1).max(64).optional(),
    emptyMessage: z.string().trim().min(1).max(180).optional(),
    introduction: z.string().trim().min(1).max(180).optional(),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    kind: z.enum(['booking', 'inventory', 'dashboard', 'ecommerce', 'tasks']),
  }).strict(),
  async invoke(input, context) {
    const recipe = businessRecipes.find(item => item.id === input.kind);
    if (!recipe) throw new Error('Unknown Flutter starter');
    const files = recipeStarter(recipe, recipe.displayName, recipe.id + '_app')
      .map(file => ({ ...file, expectedSha256: null }));
    for (const file of files) {
      if (file.path === 'lib/feature.dart' && input.emptyMessage) {
        file.content = file.content.replace(/^const emptyMessage = .*;$/m, () => 'const emptyMessage = ' + dartLiteral(input.emptyMessage) + ';');
      }
      if (file.path === 'lib/feature.dart' && input.title) {
        file.content = file.content.replace(/^const title = .*;$/m, () => 'const title = ' + dartLiteral(input.title) + ';');
      }
      if (file.path === 'lib/app/theme.dart' && input.accent) {
        file.content = file.content.replace('0xff006557', '0xff' + input.accent.slice(1));
      }
      if (file.path === 'lib/app/app.dart' && input.introduction) {
        file.content = file.content.replace('if (locked) ...login()', () =>
          'const Text(' + dartLiteral(input.introduction) + '),\n                    if (locked) ...login()');
      }
    }
    const result = await writeFilesTool.invoke({ files }, context);
    // Return the first verified revision to the graph for checkpointing before
    // subsequent edits. Only complete_project can seal the requested delivery.
    try {
      const verification = await context.verify();
      return {
        ...result,
        verification,
        content: [
          result.content,
          verification.summary,
          'Review lib/feature.dart and test/widget_test.dart. Preserve working flows. Make targeted changes for missing requirements, then run complete_project. Report local demo limitations.',
        ].join('\n'),
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return {
        ...result,
        data: { ...result.data, ok: false },
        content: result.content + '\nFiles already exist. Retry verification with verify_project. ' + reason,
      };
    }
  },
};
