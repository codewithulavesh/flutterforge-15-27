import { promises as fs } from 'node:fs';
import { resolveInside } from './paths.js';
import { snapshotFiles } from '../../harness/workspace.js';
import { stripDartCommentsAndStrings } from '../qa/contract.js';
import { tokenize, significantTokens } from '../dart/lexer.js';
import type { EngineerDiagnostic } from './types.js';

/** Shared delivery expectations for planning and implementation; not a visual certification. */
export const PROFESSIONAL_PRODUCT_BRIEF = `Professional product standard:
- For a product request, deliver a domain-specific application, not the Flutter counter template, a collection of disconnected cards, or a single generic demo screen. Respect an explicitly narrow user request; do not invent extra scope for a small edit or example.
- Choose a distinct visual direction suited to the audience. Specify concrete palette roles, typography sizes, spacing tokens, corner radii, density and component states. Carry these through ThemeData and reusable components; Material 3 defaults alone are not a finished design.
- Prioritize the primary workflow as a complete vertical slice: navigation, data entry, validation, state update, persistence where required, and visible result. Search, filters, menus, exports and settings must perform their named behavior if shown.
- Give desktop layouts purposeful navigation and content density; adapt the same workflow to mobile without overflow. Include keyboard focus, accessible labels, contrast, touch targets and useful loading, empty, error and success states.
- Use realistic domain content. Label seeded/demo records and unavailable integrations. Never present fake login, fake payments, arbitrary metrics or local-only storage as a connected production service.
- Use feature-oriented Dart modules, reusable visual components, a consistent state approach and explicit data/repository boundaries where the application needs them. Keep main.dart focused on bootstrapping. Avoid unnecessary packages and architecture for small tasks.
- Add restrained transitions for meaningful state/navigation changes, honor reduced motion, and preserve task responsiveness. Animation must not hide incomplete behavior.
- For broad requests, implement ordered, independently working milestones within the run budget. Deliver an honest completed slice and explicit remaining work instead of pretending the whole product is done.
- Test observable user behavior and regression-sensitive interactions. Inspect the rendered preview at phone and desktop sizes when browser tooling is available. Report compiler, behavior, visual and external-service evidence separately; never infer one from another.`;

/** Narrow objective guard: catch the unchanged SDK starter, not subjective aesthetics. */
export async function findStarterScaffold(root: string): Promise<string | null> {
  const target = resolveInside(root, 'lib/main.dart');
  const source = await fs.readFile(target, 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; });
  const sdkTitle = /Flutter Demo(?: Home Page)?/.test(source);
  const counterMessage = /You have (?:pushed|clicked) the button this many times/.test(source);
  const sdkStructure = /class\s+MyHomePage\s+extends\s+StatefulWidget/.test(source) && /_incrementCounter/.test(source);
  return sdkTitle && counterMessage && sdkStructure
    ? 'The project still contains the Flutter SDK demo counter. Replace the starter with the requested application and update its behavior tests before delivery.'
    : null;
}

// Match only a direct assertion on the validator input, optionally following
// the generated null/empty guard. Other control flow can establish parseability.
const validatorParameter = String.raw`^validator : \( (?:String (?:\? )?)?(?<input>[\w$]+) \) `;
const emptyGuard = String.raw`(?:if \( \k<input> == null \|\| \k<input> \. (?:trim \( \) \. )?isEmpty \) \{ return <string> ; \} )?`;
const forcedParse = String.raw`(?:double|int|num) \. tryParse \( \k<input> (?:! )?\) !(?: |$)`;
const unsafeNumericValidator = new RegExp(validatorParameter + '(?:=> |\\{ ' + emptyGuard + '(?:return |if \\( ! ))' + forcedParse);

function reportUnsafeNumericValidators(source: string, file: string, diagnostics: EngineerDiagnostic[]) {
  const tokens = significantTokens(tokenize(source).tokens);
  for (let i = 0; i < tokens.length && diagnostics.length < 24; i++) {
    if (tokens[i].value !== 'validator') continue;
    const prefix = tokens.slice(i, i + 48).map(token => token.kind === 'string' ? '<string>' : token.value).join(' ');
    if (unsafeNumericValidator.test(prefix)) diagnostics.push({
      code: 'UNSAFE_NUMERIC_VALIDATOR', severity: 'error', file, line: tokens[i].line,
      message: 'This validator forces a nullable numeric parse. Parse once and return a validation message when the result is null.',
    });
  }
}

/** Narrow source blockers; this cannot establish the completeness of an app. */
export async function findProductBlockers(root: string): Promise<EngineerDiagnostic[]> {
  const diagnostics: EngineerDiagnostic[] = [];
  for (const [file, entry] of await snapshotFiles(root)) {
    if (!file.startsWith('lib/') || !file.endsWith('.dart') || /\.(?:g|freezed)\.dart$/.test(file)) continue;
    resolveInside(root, file);
    const code = stripDartCommentsAndStrings(entry.content);
    const emptyCallback = /\b(onPressed|onTap|onChanged|onSubmitted)\s*:\s*\([^)]*\)\s*(?:async\s*)?\{\s*\}/.exec(code);
    if (emptyCallback) diagnostics.push({ code: 'EMPTY_UI_CALLBACK', severity: 'error', file,
      message: `${emptyCallback[1]} has an empty implementation. Wire the control to its intended behavior, or remove the unused handler rather than presenting an active no-op.` });
    if (/\bthrow\s+(?:new\s+)?UnimplementedError\s*\(/.test(code)) diagnostics.push({ code: 'UNIMPLEMENTED_PRODUCT_CODE', severity: 'error', file,
      message: 'Application code throws UnimplementedError. Implement the requested behavior or explicitly scope the unavailable feature before delivery.' });
    if (code.includes('tryParse') && code.includes('validator')) reportUnsafeNumericValidators(entry.content, file, diagnostics);
    if (diagnostics.length >= 24) break;
  }
  return diagnostics;
}
