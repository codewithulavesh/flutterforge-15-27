import { promises as fs } from 'node:fs';
import path from 'node:path';
import { resolveInside } from './paths.js';
import { tokenizeQuery } from '../../studio/knowledge/tokenize.js';
import { cosine, embedText } from '../../studio/knowledge/embed.js';
import { redact } from './util.js';

const guides = [
  ['Flutter testing · https://docs.flutter.dev/testing/overview', 'Use widget tests to exercise a real interaction, including invalid input, empty results and recovery. Check small screens and verify the final web build.'],
  ['Flutter layout · https://docs.flutter.dev/ui/adaptive-responsive', 'For responsive layouts use available constraints, scroll long forms, and check text scaling and accessible controls.'],
  ['Flutter persistence · https://docs.flutter.dev/cookbook/persistence/key-value', 'Device preferences suit small local demo data. Shared bookings, authentication, membership and payments need server-side enforcement. Preserve storage keys across edits.'],
  ['Flutter forms · https://docs.flutter.dev/cookbook/forms/validation', 'Validate user input before saving. Explain invalid values beside the relevant field and prevent duplicate submissions.'],
];
function terms(text: string) {
  const unicode = text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  return [...tokenizeQuery(text), ...unicode.filter(word => /[^a-z]/.test(word))];
}

function referenceText(text: string) {
  return redact(text
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g, '[redacted]')
    .replace(/(["']?(?:api[_-]?key|password|access[_-]?token|secret|authorization)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,}]+)/gi, '$1[redacted]'));
}

interface Passage { source: string; text: string }

// Read installed SDK documentation for matching APIs without copying the SDK into the prompt.
const sdkSources: Record<string,string> = {
  Form: 'widgets/form.dart', FutureBuilder: 'widgets/async.dart',
  ListView: 'widgets/scroll_view.dart', LayoutBuilder: 'widgets/layout_builder.dart',
  Navigator: 'widgets/navigator.dart', StatefulWidget: 'widgets/framework.dart',
  Semantics: 'widgets/basic.dart', TextField: 'material/text_field.dart',
  ChangeNotifier: 'foundation/change_notifier.dart',
};

async function sdkRoot() {
  if (process.env.FLUTTER_ROOT) return fs.realpath(process.env.FLUTTER_ROOT).catch(() => undefined);
  for (const directory of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(directory)) continue;
    const flutter = await fs.realpath(path.join(directory,'flutter')).catch(() => undefined);
    if (flutter) return path.dirname(path.dirname(flutter));
  }
}

async function sdkReferences(query: string): Promise<Passage[]> {
  const root = await sdkRoot();
  if (!root) return [];
  const results: Passage[] = [];
  for (const [symbol, file] of Object.entries(sdkSources)) {
    if (!query.toLowerCase().includes(symbol.toLowerCase())) continue;
    try {
      const name = 'packages/flutter/lib/src/'+file;
      const source = await fs.readFile(resolveInside(root,name),'utf8');
      const lines = source.split('\n');
      let start = lines.findIndex(line => line.includes('class '+symbol) && /^([a-z]+ )*class /.test(line));
      if (start < 0) continue;
      while (start && lines[start-1].startsWith('@')) start--;
      const end = start;
      while (start && lines[start-1].startsWith('///')) start--;
      const text = lines.slice(start,end).join('\n').replace(/^\/\/\/ ?/gm,'').slice(0,800);
      if (text) results.push({source:'Host Flutter SDK '+symbol+' '+file+'#L'+(start+1), text:referenceText(text)});
    } catch { /* SDK sources are optional outside isolated Flutter workspaces. */ }
  }
  return results;
}

/** Rebuild a bounded, project-local lexical index so edits and deletions take effect immediately. */
export async function retrieveContext(root: string, query: string, limit = 5): Promise<string> {
  const wanted = new Set(terms(query.slice(0, 6000)));
  if (!wanted.size) return '';
  const passages: Passage[] = guides.map(([source, text]) => ({ source, text }));
  passages.push(...await sdkReferences(query));
  const examples: string[] = [];
  const dirs = ['', 'docs', 'requirements', 'lib', 'test'];
  let bytes = 0;
  for (let i = 0; i < dirs.length && i < 80 && bytes < 1_000_000; i++) {
    const dir = dirs[i];
    let absolute: string;
    try { absolute = dir ? resolveInside(root, dir) : root; } catch { continue; }
    const entries = await fs.readdir(absolute, {withFileTypes:true}).catch(() => []);
    for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name)).slice(0, 180)) {
      if (bytes >= 1_000_000) break;
      if (entry.name.startsWith('.') || /secret|credential|private.key|password|token|service.account/i.test(entry.name)) continue;
      const name = path.posix.join(dir, entry.name);
      if (dir && entry.isDirectory()) dirs.push(name);
      if (!entry.isFile() || !(/\.(md|mdx|txt|dart)$/i.test(name) || name === 'pubspec.yaml' ||
          /^(docs|requirements)\/.*\.(json|ya?ml|csv)$/i.test(name))) continue;
      try {
        const file = resolveInside(root, name);
        const stat = await fs.stat(file);
        if (stat.size > 160_000 || stat.nlink !== 1) continue;
        bytes += stat.size;
        const lines = referenceText(await fs.readFile(file, 'utf8')).split('\n');
        if (/empty|message|copy|label|regression|widget test/i.test(query) && examples.length < 6) {
          const relevant = lines.filter(line => name.endsWith('_test.dart')
            ? /await |expect\(/.test(line)
            : /isEmpty|const Text\(/.test(line));
          if (relevant.length) examples.push('['+name+']\n'+relevant.slice(-16).join('\n').slice(0,900));
        }
        for (let line = 0; line < lines.length;) {
          const first = line;
          let text = '';
          while (line < lines.length && text.length < 550 && line-first < 25) text += lines[line++].slice(0, 750)+'\n';
          if (text.trim()) passages.push({source: name+'#L'+(first+1), text:text.trim().slice(0, 850)});
        }
      } catch { continue; }
    }
  }
  const frequency = new Map<string,number>();
  const indexed = passages.map(passage => {
    const matches = new Set(terms(passage.source+' '+passage.text).filter(word => wanted.has(word)));
    for (const word of matches) frequency.set(word, (frequency.get(word) ?? 0)+1);
    return {passage, matches};
  });
  const vector = embedText(query.slice(0,6000));
  const ranked = indexed.filter(item => item.matches.size).map(({passage,matches}) => ({
    ...passage,
    score: Math.max(0,cosine(vector,embedText(passage.text))) + Array.from(matches).reduce((sum,word) => sum+Math.log(1+passages.length/frequency.get(word)!),0)
      * (/^(docs|requirements)\//.test(passage.source) ? 1.6 : 1),
  })).filter(item => item.score > 0).sort((a,b) => b.score-a.score);
  const selected = ranked.slice(0,limit).map(item => '['+item.source+']\n'+item.text);
  return [...examples,...selected].join('\n\n').slice(0,6500);
}
