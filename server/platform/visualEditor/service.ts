import { createHash, randomBytes } from 'node:crypto';
import { promises as fs, lstatSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SandboxRunner } from '../sandbox/types.js';
import { resolveInside } from '../engine/paths.js';
import { PlatformError } from '../kernel/errors.js';

export interface VisualProperty { name: 'text' | 'color'; kind: 'text' | 'color'; value: string }
export interface VisualWidget { id: string; path: string; line: number; column: number; widget: 'Text'; properties: VisualProperty[] }
interface AstProperty extends VisualProperty { offset: number; length: number }
export interface AstWidget extends Omit<VisualWidget, 'properties'> { properties: AstProperty[]; constructorOffset: number; constructorLength: number; argumentOffset: number }
export interface VisualSession { sessionId: string; revision: string; previewUrl: string; widgets: VisualWidget[]; canUndo: boolean; canRedo: boolean }
export interface VisualChange { path: string; before: string; after: string }
export interface VisualMutation { sessionId: string; expectedRevision: string }
export interface VisualEdit extends VisualMutation { widgetId: string; property: 'text' | 'color'; value: string }
interface Snapshot { revision: string; files: Map<string, Buffer> }
interface Session { id: string; revision: string; origin: string; widgets: AstWidget[]; previewUrl: string; expires: number }
export interface VisualEditorOptions {
  projectRoot: string;
  sandbox: SandboxRunner;
  publish: (buildRoot: string) => Promise<{ url: string | null }>;
  signal?: AbortSignal;
  // Trusted internal test seams; never accepted from HTTP clients.
  parse?: (files: { path: string; content: string }[]) => Promise<AstWidget[]>;
  build?: (stageRoot: string, widgets: AstWidget[], session: { id: string; revision: string; origin: string }) => Promise<string>;
}
const OMIT = new Set(['.git', '.dart_tool', '.flutterforge', '.idea', '.vscode', '.gradle', 'build', 'node_modules', 'Pods', 'ephemeral', '.symlinks']);
const LIMIT_BYTES = 128 * 1024 * 1024;
const ASSETS = fileURLToPath(new URL('./dart/', import.meta.url));
function fail(code: string, message: string, statusCode = 409): never { throw new PlatformError({ code, message, statusCode }); }
function digest(files: Map<string, Buffer>) {
  const hash = createHash('sha256');
  for (const [name, bytes] of [...files].sort(([a], [b]) => a.localeCompare(b))) hash.update(name).update('\0').update(createHash('sha256').update(bytes).digest());
  return hash.digest('hex');
}
export function dartString(value: string): string { return JSON.stringify(value).replaceAll('$', '\\$'); }
export function applyVisualProperty(source: string, widget: AstWidget, property: string, value: string): string {
  const target = widget.properties.find(p => p.name === property);
  if (!target) fail('VISUAL_UNSUPPORTED_PROPERTY', 'This widget property is not supported by the visual editor.', 400);
  if (typeof value !== 'string' || value.length > 10000) fail('VISUAL_INVALID_VALUE', 'Property values must be strings of at most 10,000 characters.', 400);
  let replacement: string;
  if (property === 'text') replacement = dartString(value);
  else if (property === 'color' && /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) replacement = `Color(0x${value.length === 7 ? 'FF' : ''}${value.slice(1).toUpperCase()})`;
  else fail('VISUAL_INVALID_VALUE', 'Use a hexadecimal color in #RRGGBB or #AARRGGBB format.', 400);
  if (!Number.isInteger(target.offset) || target.offset < 0 || !Number.isInteger(target.length) || target.length < 1 || target.offset + target.length > source.length) fail('VISUAL_INVALID_RANGE', 'The source mapping is invalid; reopen the editor.');
  return source.slice(0, target.offset) + replacement + source.slice(target.offset + target.length);
}

/** One service per authorized project. Runtime must hold its project mutation lease. */
export class FlutterVisualEditor {
  private session?: Session;
  private history: VisualChange[] = [];
  private cursor = 0;
  private busy = false;
  private toolsReady = false;
  constructor(private readonly options: VisualEditorOptions) {}
  invalidate() { this.session = undefined; this.history = []; this.cursor = 0; }
  private async exclusive<T>(run: () => Promise<T>): Promise<T> {
    if (this.busy) fail('VISUAL_BUSY', 'A visual edit is already in progress.');
    this.busy = true;
    try { return await run(); } finally { this.busy = false; }
  }
  private async snapshot(): Promise<Snapshot> {
    const files = new Map<string, Buffer>(); let total = 0;
    const walk = async (relative: string) => {
      const directory = relative ? resolveInside(this.options.projectRoot, relative) : this.options.projectRoot;
      for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        if (OMIT.has(entry.name) || entry.name.startsWith('.env') || entry.name.startsWith('.')) continue;
        if (entry.isSymbolicLink()) fail('VISUAL_SYMLINK', 'Visual editing does not follow source symlinks.', 400);
        const name = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.isDirectory()) await walk(name);
        else if (entry.isFile()) {
          if (files.size >= 5000) fail('VISUAL_PROJECT_LIMIT', 'Project exceeds the visual editor file limit.', 400);
          const absolute = resolveInside(this.options.projectRoot, name);
          const stat = await fs.stat(absolute);
          if (stat.size > 16 * 1024 * 1024 || total + stat.size > LIMIT_BYTES) fail('VISUAL_PROJECT_LIMIT', 'Project exceeds the visual editor size limit.', 400);
          const bytes = await fs.readFile(absolute); total += bytes.length; files.set(name, bytes);
        }
      }
    };
    await walk(''); return { files, revision: digest(files) };
  }
  private async run(argv: string[], cwd: string, stdin?: string) {
    const result = await this.options.sandbox.run({ argv, cwd, stdin, timeoutMs: 600000 }, { signal: this.options.signal });
    if (result.exitCode !== 0 || result.killed || result.timedOut || result.truncated) fail('VISUAL_VALIDATION_FAILED', `${argv.slice(0, 3).join(' ')} failed: ${(result.stderr || result.stdout).slice(-6000)}`, 422);
    return result.stdout;
  }
  private controlPath(relative: string) {
    // Internal names only; user paths must continue rejecting bookkeeping access.
    if (!/^[a-z]+$/.test(relative)) fail('VISUAL_INTERNAL_PATH', 'Invalid internal editor path.', 500);
    let current = path.resolve(this.options.projectRoot);
    for (const part of ['', '.flutterforge', 'visual-editor', relative]) {
      current = path.join(current, part);
      try { if (lstatSync(current).isSymbolicLink()) fail('VISUAL_SYMLINK', 'Visual editor storage cannot be symlinked.', 400); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    return current;
  }
  private async ensureTools() {
    const root = this.controlPath('tools');
    if (!this.toolsReady) {
      await fs.mkdir(root, { recursive: true });
      for (const file of ['pubspec.yaml', 'pubspec.lock', 'parser.dart']) await fs.copyFile(path.join(ASSETS, file), resolveInside(root, file));
      await this.run(['dart', 'pub', 'get'], root); this.toolsReady = true;
    }
    return root;
  }
  private async parse(files: Map<string, Buffer>): Promise<AstWidget[]> {
    const sources = [...files].filter(([name]) => name.startsWith('lib/') && name.endsWith('.dart')).map(([name, bytes]) => ({ path: name, content: bytes.toString('utf8') }));
    if (this.options.parse) return this.options.parse(sources);
    const root = await this.ensureTools();
    const output = await this.run(['dart', 'run', 'parser.dart'], root, JSON.stringify({ files: sources }));
    const parsed = JSON.parse(output);
    if (!Array.isArray(parsed.widgets) || parsed.errors?.length) fail('VISUAL_PARSE_FAILED', 'Dart source did not pass parser validation.', 422);
    return parsed.widgets;
  }
  private async stage(snapshot: Snapshot, widgets: AstWidget[], session: Session): Promise<string> {
    const control = this.controlPath('stages'); await fs.mkdir(control, { recursive: true });
    const stage = await fs.mkdtemp(path.join(control, 'preview-'));
    try {
      for (const [name, bytes] of snapshot.files) {
        const target = resolveInside(stage, name); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, bytes);
      }
      if (this.options.build) return await this.options.build(stage, widgets, session);
      await this.run(['flutter', 'pub', 'get'], stage);
      await this.run(['flutter', 'analyze', '--no-pub', '--no-fatal-infos'], stage);
      const groups = new Map<string, AstWidget[]>();
      for (const widget of widgets) groups.set(widget.path, [...(groups.get(widget.path) ?? []), widget]);
      for (const [name, items] of groups) {
        let source = snapshot.files.get(name)!.toString('utf8');
        const edits = items.flatMap(widget => [
          { offset: widget.constructorOffset, length: widget.constructorLength, text: '_ff.FFText' },
          { offset: widget.argumentOffset, length: 0, text: `, ffId: ${dartString(widget.id)}` },
        ]).sort((a, b) => b.offset - a.offset);
        for (const edit of edits) source = source.slice(0, edit.offset) + edit.text + source.slice(edit.offset + edit.length);
        const bridgeRelative = path.posix.relative(path.posix.dirname(name), 'lib/__ff_visual_bridge.dart');
        source = `import '${bridgeRelative}' as _ff;\n${source}`;
        await fs.writeFile(resolveInside(stage, name), source);
      }
      if (snapshot.files.has('lib/__ff_visual_bridge.dart') || snapshot.files.has('lib/__ff_visual_entry.dart')) fail('VISUAL_RESERVED_PATH', 'Project uses a reserved preview instrumentation filename.', 400);
      await fs.copyFile(path.join(ASSETS, 'bridge.dart'), resolveInside(stage, 'lib/__ff_visual_bridge.dart'));
      await fs.writeFile(resolveInside(stage, 'lib/__ff_visual_entry.dart'), "import 'main.dart' as app;\nimport '__ff_visual_bridge.dart';\nvoid main() { installFlutterForgeEditor(); app.main(); }\n");
      await this.run(['flutter', 'build', 'web', '--no-pub', '--target=lib/__ff_visual_entry.dart', `--dart-define=FF_VISUAL_SESSION=${session.id}`, `--dart-define=FF_VISUAL_REVISION=${session.revision}`, `--dart-define=FF_VISUAL_PARENT_ORIGIN=${session.origin}`], stage);
      const result = await this.options.publish(path.join(stage, 'build', 'web'));
      if (!result.url) fail('VISUAL_PREVIEW_FAILED', 'The validated preview could not be published.', 422);
      return result.url;
    } finally { await fs.rm(stage, { recursive: true, force: true }); }
  }
  private publicSession(): VisualSession {
    const s = this.session!;
    return { sessionId: s.id, revision: s.revision, previewUrl: s.previewUrl, widgets: s.widgets.map(w => ({ id: w.id, path: w.path, line: w.line, column: w.column, widget: w.widget, properties: w.properties.map(p => ({ name: p.name, kind: p.kind, value: p.value })) })), canUndo: this.cursor > 0, canRedo: this.cursor < this.history.length };
  }
  async start(parentOrigin: string): Promise<VisualSession> {
    return this.exclusive(async () => {
      let origin: URL;
      try { origin = new URL(parentOrigin); } catch { fail('VISUAL_INVALID_ORIGIN', 'A valid workspace origin is required.', 400); }
      if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== parentOrigin) fail('VISUAL_INVALID_ORIGIN', 'A valid HTTP workspace origin is required.', 400);
      const source = await this.snapshot(); const widgets = await this.parse(source.files);
      if (!widgets.length) fail('VISUAL_NO_WIDGETS', 'No supported literal Text widgets were found. Computed text, part files and custom Text classes require source editing.', 422);
      const session: Session = { id: randomBytes(24).toString('hex'), revision: source.revision, origin: parentOrigin, widgets, previewUrl: '', expires: Date.now() + 30 * 60 * 1000 };
      session.previewUrl = await this.stage(source, widgets, session);
      if ((await this.snapshot()).revision !== source.revision) fail('VISUAL_STALE_SOURCE', 'Source changed while preparing the preview. Reopen the editor.');
      this.session = session; this.history = []; this.cursor = 0;
      return this.publicSession();
    });
  }
  private async authorize(input: VisualMutation): Promise<Snapshot> {
    if (!this.session || input.sessionId !== this.session.id || Date.now() > this.session.expires) fail('VISUAL_SESSION_INVALID', 'Visual editing session expired or belongs to another project. Reopen the editor.', 403);
    const source = await this.snapshot();
    if (input.expectedRevision !== this.session.revision || source.revision !== input.expectedRevision) fail('VISUAL_STALE_SOURCE', 'Source changed after this preview was built. Reopen the editor before editing.');
    return source;
  }
  private async commit(source: Snapshot, change: VisualChange, nextCursor: number, nextHistory: VisualChange[]) {
    const session = this.session!;
    const candidateFiles = new Map(source.files); candidateFiles.set(change.path, Buffer.from(change.after));
    const candidate = { files: candidateFiles, revision: digest(candidateFiles) };
    const widgets = await this.parse(candidateFiles);
    const next = { ...session, revision: candidate.revision, widgets, expires: Date.now() + 30 * 60 * 1000 };
    next.previewUrl = await this.stage(candidate, widgets, next);
    if ((await this.snapshot()).revision !== source.revision) fail('VISUAL_STALE_SOURCE', 'Source changed during validation; the visual change was not applied.');
    const target = resolveInside(this.options.projectRoot, change.path);
    const temporary = `${target}.visual-${randomBytes(8).toString('hex')}`;
    try { await fs.writeFile(temporary, change.after); await fs.rename(temporary, target); }
    finally { await fs.rm(temporary, { force: true }).catch(() => {}); }
    this.session = next; this.cursor = nextCursor; this.history = nextHistory;
    return { ...this.publicSession(), change };
  }
  async apply(input: VisualEdit): Promise<VisualSession & { change: VisualChange }> {
    return this.exclusive(async () => {
      const source = await this.authorize(input);
      const widget = this.session!.widgets.find(w => w.id === input.widgetId);
      if (!widget) fail('VISUAL_WIDGET_NOT_FOUND', 'This widget is not part of the current preview.', 404);
      const before = source.files.get(widget.path)?.toString('utf8');
      if (before === undefined) fail('VISUAL_STALE_SOURCE', 'The selected source file no longer exists.');
      const after = applyVisualProperty(before, widget, input.property, input.value);
      if (after === before) return { ...this.publicSession(), change: { path: widget.path, before, after } };
      const change = { path: widget.path, before, after };
      const history = [...this.history.slice(0, this.cursor), change].slice(-50);
      return this.commit(source, change, history.length, history);
    });
  }
  async undo(input: VisualMutation) { return this.move(input, -1); }
  async redo(input: VisualMutation) { return this.move(input, 1); }
  private async move(input: VisualMutation, direction: -1 | 1): Promise<VisualSession & { change: VisualChange }> {
    return this.exclusive(async () => {
      const source = await this.authorize(input);
      const original = this.history[direction === -1 ? this.cursor - 1 : this.cursor];
      if (!original) fail('VISUAL_HISTORY_EMPTY', `There is no change to ${direction === -1 ? 'undo' : 'redo'}.`, 400);
      const change = direction === -1 ? { path: original.path, before: original.after, after: original.before } : original;
      if (source.files.get(change.path)?.toString('utf8') !== change.before) fail('VISUAL_STALE_SOURCE', 'Source conflicts with visual edit history.');
      return this.commit(source, change, this.cursor + direction, this.history);
    });
  }
}
