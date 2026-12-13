import { EngineerInbox } from './inbox.js';
import { specTables, getSpec, saveSpec, saveSpecInput, milestoneInput, claimMilestone, finishMilestone, type MilestoneClaim } from './productSpec.js';
import type { z } from 'zod';
import { loadGeneratorSettings, projectSkillContext } from './generatorSettings.js';
import { capabilityContext } from '../connectors/agentCapabilities.js';
import { listProjectConnectorContext } from '../connectors/projectConnectors.js';
import type { ExecutionMode } from './executionMode.js';
import { generateProjectPlan, type PlanInput } from './plan.js';
import { runImages, validateInputImages } from './inputImages.js';
import { EngineerPreview } from './preview.js';
import { PostgresEngineAdmission } from './postgresAdmission.js';
import { EngineAdmission, admissionLimits, type AdmissionLimits } from './admission.js';
import { FlutterVisualEditor, type VisualEdit, type VisualMutation } from '../visualEditor/service.js';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { Command, Overwrite } from '@langchain/langgraph';
import { HumanMessage, ToolMessage } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import { Database } from '../storage/database.js';
import { ConflictError, NotFoundError, ValidationError, UnavailableError } from '../kernel/errors.js';
import { createSandboxRunner, type SandboxRunner } from '../sandbox/index.js';
import { createEngineerGraph } from './graph.js';
import { createEngineerToolRegistry, type EngineerToolRegistry } from './tools/index.js';
import { createEngineerModel, resolveModelConfig } from './model.js';
import { createEngineCheckpointer } from './checkpointer.js';
import { ServerKeyPool } from './keyPool.js';
import { EngineEventBus } from './events.js';
import { ProjectMemoryStore } from './memory.js';
import { createArtifactPort, createCheckpointPort, createEmptyDatabasePort, LazyBrowser, createPreviewPort } from './runtimePorts.js';
import { verifyWorkspace } from './verification.js';
import { DEFAULT_BUDGET, type ToolContext, type EngineerVerification, type EngineBudgetLimits, type SpecialistRole } from './types.js';
import type { EngineerStateType } from './state.js';
import { resolveInside } from './paths.js';
import { getCredentialBundle } from '../../credentials.js';
import { redact } from './util.js';

export interface RuntimeIdentity { tenantId: string; actor: string; projectId: string }
interface ThreadRow { id: string; tenant_id: string; project_id: string; status: string; run_id: string; lease: string | null; expires: number; pause: number }
export interface RuntimeOptions {
  db: Database; dataDir: string; checkpointer?: BaseCheckpointSaver;
  model?: BaseChatModel;
  planModel?: BaseChatModel;
  /** @deprecated Use planModel for explicit Plan requests. */
  specialistModel?: BaseChatModel;
  registry?: EngineerToolRegistry;
  context?: (base: ToolContext) => ToolContext;
  sandbox?: (root: string) => Promise<SandboxRunner>;
  admissionLimits?: AdmissionLimits;
}
const buildOnly = Symbol('buildOnly');
const emptyUsage = { modelCalls: 0, toolCalls: 0, iterations: 0, promptTokens: 0, completionTokens: 0 };
export class EngineerRuntime {
  readonly events: EngineEventBus;
  private readonly previews = new Map<string, EngineerPreview>();
  private readonly contexts = new Map<string, ToolContext>();
  private readonly visualEditors = new Map<string, { editor: FlutterVisualEditor; preview: EngineerPreview; abort: AbortController }>();
  private readonly active = new Map<string, { abort: AbortController; done: Promise<void> }>();
  private planModel?: BaseChatModel;
  private readonly admission: EngineAdmission | PostgresEngineAdmission;
  private graph!: ReturnType<typeof createEngineerGraph>;
  private saver!: BaseCheckpointSaver;
  readonly registry: EngineerToolRegistry;
  private constructor(private readonly options: RuntimeOptions) {
    const limits = options.admissionLimits ?? admissionLimits();
    this.admission = process.env.FLUTTERFORGE_PLATFORM_DB_DRIVER === 'postgres'
      ? new PostgresEngineAdmission(process.env.FLUTTERFORGE_PLATFORM_DB_PG_URL ?? '', limits)
      : new EngineAdmission(options.db, limits);
    this.events = new EngineEventBus(options.db);
    this.registry = options.registry ?? createEngineerToolRegistry(options.db);
  }
  static async create(options: RuntimeOptions) {
    const self = new EngineerRuntime(options);
    await options.db.exec(`CREATE TABLE IF NOT EXISTS engineer_threads (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, project_id TEXT NOT NULL, status TEXT NOT NULL,
      run_id TEXT NOT NULL, lease TEXT, expires INTEGER NOT NULL DEFAULT 0, pause INTEGER NOT NULL DEFAULT 0,
      UNIQUE(tenant_id, project_id));
      CREATE TABLE IF NOT EXISTS engine_events (thread_id TEXT NOT NULL, run_id TEXT NOT NULL, seq INTEGER NOT NULL,
      type TEXT NOT NULL, payload_json TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(thread_id, seq));
      CREATE TABLE IF NOT EXISTS engineer_instructions (id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id TEXT NOT NULL, content TEXT NOT NULL);`);
    options.db.exec(specTables);
    self.saver = (await createEngineCheckpointer({ dataDir: options.dataDir, checkpointer: options.checkpointer })).saver;
    const credentials = getCredentialBundle();
    const config = resolveModelConfig({ ...process.env, OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || credentials.openrouter, DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY || credentials.deepseek });
    if (!options.model && !config) throw new ValidationError('Configure a server-side model API key before starting the engineer.');
    const pool = config ? new ServerKeyPool(config.apiKeys ?? [config.apiKey]) : undefined;
    const model = options.model ?? createEngineerModel(config!, self.registry.langchainTools(), pool);
    self.planModel = options.planModel ?? options.specialistModel ?? (config && !options.model ? createEngineerModel(config, [], pool, 4096) : undefined);
    self.graph = createEngineerGraph({
      modelForRun: config && !options.model ? (effort, localModel) => createEngineerModel({ ...config,
        ...(localModel ? { provider: 'openai-compatible' as const, model: localModel, baseUrl: 'http://127.0.0.1:11434/v1', apiKey: 'local', apiKeys: ['local'], fallbackModels: [], headers: {} } : {}),
        reasoningEffort: effort || config.reasoningEffort,
      }, self.registry.langchainTools(), localModel ? undefined : pool) : undefined,
      registry: self.registry, model, checkpointer: self.saver,
      localFallback: options.model ? undefined : process.env.FLUTTERFORGE_OLLAMA_FALLBACK?.trim(),
      localModel: options.model ? undefined : process.env.FLUTTERFORGE_OLLAMA_MODEL?.trim(),
      contextFor: id => { const context = self.contexts.get(id); if (!context) throw new Error('No active execution context.'); return context; } });
    return self;
  }
  threadId(identity: RuntimeIdentity) {
    return createHash('sha256').update(JSON.stringify([identity.tenantId, identity.projectId])).digest('hex');
  }
  projectRoot(identity: RuntimeIdentity) {
    return path.join(this.options.dataDir, 'engine', 'projects', this.threadId(identity));
  }
  async withTeamCommit<T>(identity: RuntimeIdentity, signal: AbortSignal, work: (context: {
    root: string; signal: AbortSignal; fence: () => Promise<void>; preview: EngineerPreview; checkpoints: ToolContext['checkpoints'];
    recordVerification: (verification: EngineerVerification) => Promise<void>;
  }) => Promise<T>): Promise<T> {
    const row = await this.row(identity);
    const lease = `team:${randomUUID()}`;
    const root = this.projectRoot(identity);
    const abort = new AbortController();
    const combined = AbortSignal.any([signal, abort.signal]);
    const fence = async () => {
      combined.throwIfAborted();
      const now = Date.now();
      const renewed = await this.options.db.run('UPDATE engineer_threads SET expires = ? WHERE id = ? AND lease = ? AND expires > ?', now + 120_000, row.id, lease, now);
      if (!renewed.changes || !await this.admission.renew(row.id, lease)) throw new ConflictError('The team run lost its project lease.');
      combined.throwIfAborted();
    };
    signal.throwIfAborted();
    await this.admission.acquire(row.id, identity.tenantId, lease);
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    try {
      const now = Date.now();
      const claimed = await this.options.db.run(`UPDATE engineer_threads SET lease = ?, expires = ? WHERE id = ?
        AND status NOT IN ('paused','awaiting_approval','interrupted')
        AND (lease IS NULL OR (lease LIKE 'team:%' AND expires <= ?))`, lease, now + 120_000, row.id, now);
      if (!claimed.changes) throw new ConflictError('Finish the current project operation before integrating team changes.');
      heartbeat = setInterval(() => void fence().catch(error => abort.abort(error)), 10_000);
      heartbeat.unref();
      this.visualEditors.get(row.id)?.editor.invalidate();
      let preview = this.previews.get(row.id);
      if (!preview) { preview = new EngineerPreview(identity.projectId, root); this.previews.set(row.id, preview); }
      return await work({ root, signal: combined, fence, preview, checkpoints: createCheckpointPort(this.options.dataDir, row.id, root),
        recordVerification: async verification => {
          await this.graph.updateState({ configurable: { thread_id: row.id } }, {
            verification, verificationRequired: false, changedFiles: new Overwrite([]),
          });
        },
      });
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      try { await this.options.db.run('UPDATE engineer_threads SET lease = NULL, expires = 0 WHERE id = ? AND lease = ?', row.id, lease); }
      finally { await this.admission.release(row.id, lease); }
    }
  }
  async row(identity: RuntimeIdentity): Promise<ThreadRow> {
    const id = this.threadId(identity);
    const read = () => this.options.db.get<ThreadRow>('SELECT * FROM engineer_threads WHERE id = ? AND tenant_id = ? AND project_id = ?', id, identity.tenantId, identity.projectId);
    let row = await read();
    const now = Date.now();
    if (row?.lease?.startsWith('team:') && row.expires <= now) {
      // Team recovery owns its own scheduler. A lost team process must never
      // turn the last single-engineer thread into a permanently interrupted run.
      await this.options.db.run('UPDATE engineer_threads SET lease = NULL, expires = 0 WHERE id = ? AND lease = ? AND expires <= ?', id, row.lease, now);
      row = await read();
    }
    if (!row) throw new NotFoundError('Engineer thread');
    return row;
  }
  async state(identity: RuntimeIdentity) {
    const row = await this.row(identity);
    const snapshot = await this.graph.getState({ configurable: { thread_id: row.id } });
    const state = snapshot.values as EngineerStateType;
    const interrupts = snapshot.tasks.flatMap(t => t.interrupts ?? []);
    const latest = await this.options.db.get<{ payload_json: string }>("SELECT payload_json FROM engine_events WHERE thread_id = ? AND run_id = ? AND type IN ('status', 'failed', 'cancelled') ORDER BY seq DESC LIMIT 1", row.id, row.run_id);
    const event = latest ? JSON.parse(latest.payload_json) : null;
    return { threadId: row.id, runId: row.run_id, status: row.lease && row.expires < Date.now() ? 'interrupted' : row.status === 'reasoning' ? event?.status ?? row.status : row.status,
      executionMode: state.executionMode ?? 'build', objective: state.objective, summary: state.finalSummary, error: this.events.persistenceFailed(row.id) ? 'Execution history could not be saved. Check storage availability before continuing.' : row.status === 'failed' ? event?.message ?? state.error : state.runId === row.run_id ? state.error : null, changedFiles: state.changedFiles ?? [],
      preview: this.previews.get(row.id)?.status() ?? null, verification: state.verification, lastVerifiedCheckpoint: state.lastVerifiedCheckpoint ?? null, specialistReports: state.runId === row.run_id ? state.specialistReports ?? [] : [], usage: state.usage, approval: state.approvalRequest, approvalHistory: state.approvalHistory ?? [], interrupts };
  }
  async plan(identity: RuntimeIdentity, input: PlanInput, signal?: AbortSignal) {
    const resourceId = this.threadId(identity) + ':plan';
    const lease = randomUUID();
    await this.admission.acquire(resourceId, identity.tenantId, lease);
    try {
      const [settings, connectors] = await Promise.all([
        loadGeneratorSettings(this.options.db, identity.tenantId, identity.projectId),
        Promise.all([listProjectConnectorContext(this.options.db, identity), capabilityContext(this.options.db, identity)]).then(parts => parts.flat()),
      ]);
      const root = path.join(this.options.dataDir, 'engine', 'projects', this.threadId(identity));
      const before = await this.getSpec(identity);
      const { plan, spec } = await generateProjectPlan(this.planModel, root, input, settings, connectors, signal);
      signal?.throwIfAborted();
      return { plan, ...await this.saveSpec(identity, { expectedRevision: before.revision, spec }) };
    } finally { await this.admission.release(resourceId, lease); }
  }
  getSpec(identity: RuntimeIdentity) {
    return getSpec(this.options.db, this.threadId(identity));
  }
  saveSpec(identity: RuntimeIdentity, input: z.infer<typeof saveSpecInput>) {
    return saveSpec(this.options.db, this.threadId(identity), input);
  }
  async startMilestone(identity: RuntimeIdentity, input: z.infer<typeof milestoneInput>) {
    const snapshot = await this.getSpec(identity);
    if (!snapshot.spec || snapshot.revision !== input.expectedRevision) throw new ConflictError('Reload the latest product specification before building.');
    const next = snapshot.milestones.find(item => item.status !== 'verified');
    if (!next) throw new ConflictError('Every milestone in this specification is verified.');
    if (next.status === 'running') throw new ConflictError('Resume or finish the active milestone before starting another.');
    const { milestones, ...requirements } = snapshot.spec;
    const scope = milestones[next.index];
    const prompt = [
      'Implement milestone ' + (next.index + 1) + ': ' + scope.title,
      'Product requirements and design system: ' + JSON.stringify(requirements),
      'Current deliverable: ' + scope.deliverable,
      'Acceptance checks: ' + JSON.stringify(scope.acceptanceChecks),
      'Inspect the current source and preserve previous milestones. Implement and test this deliverable only. Include focused tests for each observable acceptance check. Report manual checks separately.',
      next.detail ? 'Previous attempt: ' + next.detail : '',
    ].filter(Boolean).join('\n');
    return this.start(identity, prompt, input.files, {}, undefined, input.images, { revision: snapshot.revision, index: next.index });
  }
  async start(identity: RuntimeIdentity, prompt: string, files: Array<{ path: string; content: string }> = [], budgets: Partial<EngineBudgetLimits> = {}, specialists?: SpecialistRole[], images: string[] = [], milestone?: MilestoneClaim, executionMode: ExecutionMode = 'build', localModel = '', reasoningEffort?: 'low' | 'medium' | 'high') {
    if (!['chat', 'build'].includes(executionMode)) throw new ValidationError('Use the explicit plan endpoint for Plan mode.');
    if (specialists?.length) throw new ValidationError('Specialist delegation is no longer supported. Use Plan mode or the single engineer.');
    validateInputImages(images);
    if (!prompt.trim() || prompt.length > 32000) throw new ValidationError('Prompt must contain 1–32000 characters.');
    const id = this.threadId(identity);
    await this.options.db.run('INSERT OR IGNORE INTO engineer_threads (id, tenant_id, project_id, status, run_id) VALUES (?, ?, ?, ?, ?)', id, identity.tenantId, identity.projectId, 'idle', '');
    const row = await this.row(identity);
    if (['awaiting_approval', 'paused', 'interrupted'].includes(row.status) || (row.lease && row.expires < Date.now())) throw new ConflictError('Resume or cancel the existing execution first.');
    const budget = { ...DEFAULT_BUDGET, ...budgets };
    for (const key of Object.keys(DEFAULT_BUDGET) as Array<keyof EngineBudgetLimits>) {
      if (!Number.isInteger(budget[key]) || budget[key] < 1 || budget[key] > DEFAULT_BUDGET[key]) throw new ValidationError(`Invalid ${key} budget.`);
    }
    const [settings, savedSpec] = await Promise.all([
      loadGeneratorSettings(this.options.db, identity.tenantId, identity.projectId),
      this.getSpec(identity),
    ]);
    // Normal follow-up edits retain the saved visual and product requirements.
    const productContext = savedSpec.spec && !milestone ? [
      'Saved product specification (respect later user updates): ' + JSON.stringify({
        title: savedSpec.spec.title, objective: savedSpec.spec.objective, screens: savedSpec.spec.screens,
        designBrief: savedSpec.spec.designBrief, designSystem: savedSpec.spec.designSystem, acceptanceChecks: savedSpec.spec.acceptanceChecks,
      }),
    ] : [];
    return this.launch(identity, async context => {
      await runImages(this.options.dataDir, id, context.runId).save(images);
      const existing = await this.graph.getState({ configurable: { thread_id: id } });
      const previous = existing.values;
      const continueBuild = executionMode === 'build' && previous.executionMode === 'build' &&
        previous.objective === prompt && previous.status === 'failed' &&
        /model-call budget exhausted/i.test(previous.error ?? '');
      const continuation = continueBuild ? [
        'Continue the previous interrupted build from the current source. Check whether the existing implementation already satisfies the brief before making changes. Prioritize remaining failures and use complete_project once ready.',
        String(previous.finalSummary ?? '').slice(0, 1200),
      ] : [];
      // Existing workspaces are authoritative; never overwrite them with a stale browser snapshot.
      if (executionMode === 'build' && (!existing.values.project || (existing.values.executionMode === 'chat' && (await fs.readdir(context.projectRoot)).length === 0))) {
        if (files.length > 3000 || files.reduce((n, f) => n + Buffer.byteLength(f.content), 0) > 32 * 1024 * 1024) throw new ValidationError('Initial project snapshot is too large.');
        for (const file of files) {
          const target = resolveInside(context.projectRoot, file.path);
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.writeFile(target, file.content, { flag: 'wx' });
        }
      }
      if (executionMode === 'build') await context.checkpoints.create('Before execution');
      return { messages: [...((existing.values.pendingToolCalls ?? []) as Array<{ id: string; name: string }>).map(call => new ToolMessage({ tool_call_id: call.id, name: call.name, content: 'Previous execution ended; this pending call was not executed.' })), new HumanMessage({ content: prompt, id: 'request:' + context.runId })], inputImageCount: images.length, milestoneRun: !!milestone, objective: prompt, threadId: id, runId: context.runId,
        executionMode, localModelPreference: localModel, reasoningEffort: reasoningEffort ?? '', tenantId: identity.tenantId, actor: identity.actor,
        project: { projectId: identity.projectId, root: context.projectRoot, framework: 'flutter', targets: ['web'] },
        specialists: [], specialistReports: new Overwrite([]),
        startedAt: Date.now(), budget, usage: new Overwrite(emptyUsage), changedFiles: new Overwrite([]), diagnostics: new Overwrite([]),
        toolCalls: new Overwrite([]), verification: null, verificationRequired: executionMode === 'build', verifyAttempts: 0,
        pendingToolCalls: [], approvedToolCallIds: [], deniedToolCallIds: [], pendingInstructions: [], status: 'reasoning', error: null, finalSummary: '', cancellationRequested: false, approvalRequest: null,
        memoryContext: new Overwrite([...(await context.memory.list(identity.projectId)).map(m => m.content), ...await Promise.all([listProjectConnectorContext(this.options.db, identity), capabilityContext(this.options.db, identity)]).then(parts => parts.flat()), projectSkillContext(settings.skills), ...productContext, ...continuation]) };
    }, false, milestone, budget.maxWallMs);
  }
  async build(identity: RuntimeIdentity) {
    const row = await this.row(identity);
    if (['awaiting_approval', 'paused', 'interrupted'].includes(row.status) || row.lease) throw new ConflictError('Finish the current execution before building.');
    return this.launch(identity, async () => buildOnly);
  }
  async checkpoints(identity: RuntimeIdentity) {
    const row = await this.row(identity);
    const root = path.join(this.options.dataDir, 'engine', 'projects', row.id);
    // Host storage paths are not part of the browser API.
    return (await createCheckpointPort(this.options.dataDir, row.id, root).list()).map(({ path: _path, ...checkpoint }) => checkpoint);
  }
  async restoreCheckpoint(identity: RuntimeIdentity, checkpointId: string) {
    const row = await this.row(identity);
    if (['awaiting_approval', 'paused', 'interrupted'].includes(row.status) || row.lease) throw new ConflictError('Finish or cancel the current execution before restoring source.');
    if (!(await this.checkpoints(identity)).some(checkpoint => checkpoint.id === checkpointId)) throw new NotFoundError('Checkpoint');
    const run = await this.launch(identity, async context => {
      const recovery = await context.checkpoints.create('Before checkpoint restoration');
      await context.checkpoints.restore(checkpointId);
      await this.graph.updateState({ configurable: { thread_id: row.id } }, { verification: null, verificationRequired: true });
      context.emit({ type: 'progress', phase: 'restoring', message: 'Source checkpoint restored. Verifying and refreshing preview.', checkpointId, recoveryCheckpointId: recovery.id });
      return buildOnly;
    });
    return { ...run, checkpointId, accepted: true };
  }
  /** Visual commands are explicit user mutations, never tools available in Chat. */
  async visualEditor(identity: RuntimeIdentity, operation: 'session' | 'apply' | 'undo' | 'redo', input: { parentOrigin?: string } & Partial<VisualEdit>) {
    const row = await this.row(identity);
    if (['paused', 'awaiting_approval', 'interrupted'].includes(row.status)) throw new ConflictError('Finish or cancel the current execution before visual editing.');
    const lease = randomUUID();
    await this.admission.acquire(row.id, identity.tenantId, lease);
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    try {
      const claimed = await this.options.db.run('UPDATE engineer_threads SET lease = ?, expires = ? WHERE id = ? AND lease IS NULL', lease, Date.now() + 120000, row.id);
      if (!claimed.changes) throw new ConflictError('Wait until the active project operation finishes.');
      let entry = this.visualEditors.get(row.id);
      const root = path.join(this.options.dataDir, 'engine', 'projects', row.id);
      if (!entry) {
        const preview = new EngineerPreview(identity.projectId, root);
        const abort = new AbortController();
        const withWorker = async <T>(operation: (worker: SandboxRunner) => Promise<T>) => {
          const worker = this.options.sandbox ? await this.options.sandbox(root) : (await createSandboxRunner({ workspaceRoot: root, mode: 'docker', requireIsolation: true, network: 'bridge', limits: { memoryMb: 2048, cpuCores: 2, pidsLimit: 256 } })).runner;
          try { return await operation(worker); } finally { await worker.dispose?.(); }
        };
        const sandbox: SandboxRunner = {
          run: (command, options) => withWorker(worker => worker.run(command, options)),
          runVisualParser: (stdin, options) => withWorker(worker => {
            if (!worker.runVisualParser) throw new Error('The isolated visual parser is unavailable.');
            return worker.runVisualParser(stdin, options);
          }),
        };
        entry = { preview, abort, editor: new FlutterVisualEditor({ projectRoot: root, sandbox, publish: buildRoot => preview.publish(buildRoot), signal: abort.signal }) };
        this.visualEditors.set(row.id, entry);
      }
      const activeEntry = entry;
      heartbeat = setInterval(() => {
        void this.options.db.run('UPDATE engineer_threads SET expires = ? WHERE id = ? AND lease = ?', Date.now() + 120000, row.id, lease)
          .then(async result => { if (!result.changes || !await this.admission.renew(row.id, lease)) activeEntry.abort.abort(); }).catch(() => activeEntry.abort.abort());
      }, 10000);
      if (operation === 'session') return await entry.editor.start(input.parentOrigin!);
      await createCheckpointPort(this.options.dataDir, row.id, root).create(`Before visual ${operation}`);
      const result = operation === 'apply' ? await entry.editor.apply(input as VisualEdit)
        : await entry.editor[operation](input as VisualMutation);
      await this.graph.updateState({ configurable: { thread_id: row.id } }, { verification: null, verificationRequired: true });
      this.events.publish(row.id, row.run_id, { type: 'file_change', path: result.change.path, action: 'modified', message: `Visual ${operation} applied and preview rebuilt.` });
      return result;
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      try { await this.options.db.run('UPDATE engineer_threads SET lease = NULL, expires = 0 WHERE id = ? AND lease = ?', row.id, lease); }
      finally { await this.admission.release(row.id, lease); }
    }
  }
  async resume(identity: RuntimeIdentity, input: { approvalId?: string; approved?: boolean; instruction?: string } = {}) {
    const state = await this.state(identity);
    if (!['awaiting_approval', 'paused', 'interrupted'].includes(state.status)) throw new ConflictError('This execution is not resumable.');
    if (state.approval) {
      if (state.approval.id !== input.approvalId || typeof input.approved !== 'boolean') throw new ValidationError('An explicit decision and matching approvalId are required.');
    } else if (input.approvalId) throw new ValidationError('There is no pending approval.');
    await this.options.db.run('UPDATE engineer_threads SET pause = 0 WHERE id = ?', state.threadId);
    if (input.instruction) await this.instruct(identity, input.instruction);
    return this.launch(identity, async () => state.interrupts.length
      ? new Command({ resume: state.approval ? { approvalId: input.approvalId, approved: input.approved, actor: identity.actor } : true })
      : null, true);
  }
  async instruct(identity: RuntimeIdentity, content: string) {
    const row = await this.row(identity);
    if (!content.trim() || content.length > 8000) throw new ValidationError('Instruction must contain 1–8000 characters.');
    await this.options.db.run('INSERT INTO engineer_instructions (thread_id, content) VALUES (?, ?)', row.id, content);
  }
  async control(identity: RuntimeIdentity, action: 'pause' | 'cancel') {
    const row = await this.row(identity);
    if (action === 'pause') {
      await this.options.db.run('UPDATE engineer_threads SET pause = 1 WHERE id = ?', row.id);
    } else {
      await this.options.db.run("UPDATE engineer_threads SET status = 'cancelled' WHERE id = ?", row.id);
      const active = this.active.get(row.id);
      active?.abort.abort();
      if (active) await active.done;
      await finishMilestone(this.options.db, row.id, row.run_id, 'cancelled', 'Cancelled by the user.');
    }
  }
  private async launch(identity: RuntimeIdentity, input: (context: ToolContext) => Promise<any>, continuing = false, milestone?: MilestoneClaim, maxWallMs = DEFAULT_BUDGET.maxWallMs) {
    const id = this.threadId(identity), lease = randomUUID();
    if (this.active.has(id)) throw new ConflictError('A run already owns this project.');
    const previous = await this.row(identity);
    const runId = continuing ? previous.run_id : randomUUID();
    await this.admission.acquire(id, identity.tenantId, lease);
    try { await this.options.db.transaction(async tx => {
      const claimed = await tx.run("UPDATE engineer_threads SET lease = ?, expires = ?, status = 'reasoning', run_id = ? WHERE id = ? AND (lease IS NULL OR expires < ?)", lease, Date.now() + 120000, runId, id, Date.now());
      if (!claimed.changes) throw new ConflictError('A run already owns this project.');
      if (milestone) await claimMilestone(this.options.db, id, milestone, runId);
    }); } catch (error) { await this.admission.release(id, lease); throw error; }
    const abort = new AbortController();
    this.visualEditors.get(id)?.editor.invalidate();
    const done = this.execute(identity, id, runId, lease, abort, input, maxWallMs).finally(() => this.active.delete(id));
    this.active.set(id, { abort, done });
    // Errors are persisted in execute; no unhandled background rejection.
    void done.catch(() => undefined);
    return { threadId: id, runId };
  }
  private async execute(identity: RuntimeIdentity, id: string, runId: string, lease: string, abort: AbortController, input: (context: ToolContext) => Promise<any>, maxWallMs: number) {
    let context: ToolContext | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let timedOut = false;
    let deadline = setTimeout(() => { timedOut = true; abort.abort(); }, maxWallMs);
    let pause = false;
    const inbox = new EngineerInbox(this.options.db, id);
    try {
      await this.events.prime(id);
      const root = path.join(this.options.dataDir, 'engine', 'projects', id);
      await fs.mkdir(root, { recursive: true });
      let worker: SandboxRunner | undefined;
      const sandbox: SandboxRunner = this.options.sandbox ? await this.options.sandbox(root) : {
        run: async (command, options) => {
          worker ??= (await createSandboxRunner({ workspaceRoot: root, mode: 'docker', requireIsolation: true, network: 'bridge', limits: { memoryMb: 2048, cpuCores: 2, pidsLimit: 256 } })).runner;
          return worker.run(command, options);
        },
        dispose: async () => { await worker?.dispose?.(); },
      };
      let preview = this.previews.get(id);
      if (!preview) { preview = new EngineerPreview(identity.projectId, root); this.previews.set(id, preview); }
      context = { ...identity, readInputImages: runImages(this.options.dataDir, id, runId).read, threadId: id, runId, projectRoot: root, artifactsDir: path.join(this.options.dataDir, 'engine', 'artifacts'),
        sandbox, signal: abort.signal, preview: createPreviewPort(null), memory: new ProjectMemoryStore(this.options.db, identity.tenantId),
        database: createEmptyDatabasePort(), artifacts: createArtifactPort(this.options.dataDir, id),
        checkpoints: createCheckpointPort(this.options.dataDir, id, root), browser: new LazyBrowser(abort.signal),
        verify: async () => verifyWorkspace(context!), takeInstructions: () => inbox.take(), instructionReceipts: () => inbox.receipts(), cancelled: () => abort.signal.aborted,
        paused: () => pause, emit: event => this.events.publish(id, runId, JSON.parse(redact(JSON.stringify(event)))) };
      context.preview = preview.bind(context);
      context.verify = async () => {
        const result = await verifyWorkspace(context!);
        if (result.passed) {
          const published = await preview!.publish();
          result.previewUrl = published.url;
          context!.emit({ type: 'progress', phase: 'preview', message: 'Verified web preview is running.', previewUrl: published.url });
        }
        return result;
      };
      if (this.options.context) context = this.options.context(context);
      this.contexts.set(id, context);
      const poll = async () => {
        const result = await this.options.db.run('UPDATE engineer_threads SET expires = ? WHERE id = ? AND lease = ?', Date.now() + 120000, id, lease);
        if (!result.changes || !await this.admission.renew(id, lease)) { abort.abort(); return; }
        const row = await this.row(identity);
        pause = row.pause === 1;
        if (row.status === 'cancelled') abort.abort();
        const checkpoint = await this.graph.getState({ configurable: { thread_id: id } });
        await inbox.poll(checkpoint.values.messages ?? []);
      };
      await poll();
      heartbeat = setInterval(() => { void poll().catch(() => abort.abort()); }, 1000);
      context.emit({ type: 'run_started', status: 'reasoning' });
      const graphInput = await input(context);
      if (graphInput !== buildOnly) {
        const saved = graphInput?.budget ? graphInput : (await this.graph.getState({ configurable: { thread_id: id } })).values;
        const remaining = Math.min(maxWallMs, (saved.startedAt ?? Date.now()) + (saved.budget?.maxWallMs ?? maxWallMs) - Date.now());
        clearTimeout(deadline);
        if (remaining <= 0) { timedOut = true; abort.abort(); }
        else deadline = setTimeout(() => { timedOut = true; abort.abort(); }, remaining);
        abort.signal.throwIfAborted();
      }
      const executionMode = graphInput === buildOnly ? 'build' : graphInput?.executionMode ?? (await this.graph.getState({ configurable: { thread_id: id } })).values.executionMode ?? 'build';
      context.emit({ type: 'execution_mode', executionMode, message: `Execution mode: ${executionMode}` });
      // Refuse provider spending until the real worker can execute. Explicit
      // model injection is an internal test seam, never a client request field.
      if (executionMode === 'build' && !this.options.model) {
        context.emit({ type: 'progress', phase: 'readiness', message: 'Checking the isolated Flutter worker before generation.' });
        const readiness = await context.sandbox.run({ argv: ['flutter', '--version'], cwd: root, timeoutMs: Math.min(120000, maxWallMs) }, { signal: abort.signal });
        if (readiness.exitCode !== 0 || readiness.timedOut || readiness.killed) {
          throw new UnavailableError('The isolated Flutter worker failed its readiness check. No generation model calls were made. Check worker availability and SDK configuration before retrying.');
        }
        context.emit({ type: 'progress', phase: 'readiness', message: 'Isolated Flutter worker is ready.', workerVersion: redact(readiness.stdout).slice(0, 1000) });
      }
      if (graphInput === buildOnly) {
        context.emit({ type: 'status', status: 'verifying', message: 'Building the current source revision.' });
        const verification = await context.verify();
        const status = verification.passed ? 'completed' : 'failed';
        await this.graph.updateState({ configurable: { thread_id: id } }, {
          runId, executionMode: 'build', verification, status, specialists: [], specialistReports: new Overwrite([]), error: verification.passed ? null : verification.summary,
          finalSummary: verification.summary, changedFiles: new Overwrite([]), usage: new Overwrite(emptyUsage),
        }, 'finalize');
        await this.options.db.run('UPDATE engineer_threads SET status = ? WHERE id = ? AND lease = ?', status, id, lease);
        context.emit({ type: 'status', status, message: verification.summary });
        return;
      }
      const result = await this.graph.invoke(graphInput, { configurable: { thread_id: id }, recursionLimit: DEFAULT_BUDGET.recursionLimit,
        signal: abort.signal, tags: ['flutterforge', 'single-engineer'], metadata: { projectId: identity.projectId, threadId: id, runId } });
      const snapshot = await this.graph.getState({ configurable: { thread_id: id } });
      await inbox.poll(snapshot.values.messages ?? []);
      const interrupted = snapshot.tasks.some(t => (t.interrupts?.length ?? 0) > 0);
      const status = timedOut ? 'failed' : interrupted ? (result.approvalRequest ? 'awaiting_approval' : 'paused') : result.status;
      const detail = timedOut ? 'Execution exceeded its wall-clock budget.' : result.error || result.verification?.summary || result.finalSummary || status;
      await this.options.db.transaction(async tx => {
        const updated = await tx.run('UPDATE engineer_threads SET status = ? WHERE id = ? AND lease = ?', status, id, lease);
        if (updated.changes && !interrupted) {
          const outcome = status === 'completed' && result.verification?.passed ? 'verified' : status === 'cancelled' ? 'cancelled' : 'failed';
          await finishMilestone(this.options.db, id, runId, outcome, detail);
        }
      });
      context.emit({ type: 'status', status, ...(timedOut ? { message: detail } : {}) });
    } catch (error) {
      const status = timedOut ? 'failed' : abort.signal.aborted ? 'cancelled' : 'failed';
      const detail = timedOut ? 'Execution exceeded its wall-clock budget. Inspect the retained source and evidence before starting another run.' : redact(error instanceof Error ? error.message : String(error));
      await this.options.db.transaction(async tx => {
        const updated = await tx.run('UPDATE engineer_threads SET status = ? WHERE id = ? AND lease = ?', status, id, lease);
        if (updated.changes) await finishMilestone(this.options.db, id, runId, status, detail);
      });
      this.events.publish(id, runId, { type: status, message: detail });
    } finally {
      clearTimeout(deadline); if (heartbeat) clearInterval(heartbeat);
      await context?.browser.close().catch(() => undefined);
      await context?.sandbox.dispose?.().catch(() => undefined);
      this.contexts.delete(id);
      try { await this.events.flush(id); } catch {
        await this.options.db.run("UPDATE engineer_threads SET status = 'failed' WHERE id = ? AND lease = ?", id, lease);
      } finally {
        try { await this.options.db.run('UPDATE engineer_threads SET lease = NULL, expires = 0 WHERE id = ? AND lease = ?', id, lease); }
        finally { await this.admission.release(id, lease); }
      }
    }
  }
  async editFile(identity: RuntimeIdentity, relative: string, content: string | null, expectedContent: string | null, destination?: string) {
    const row = await this.row(identity);
    if (['paused', 'awaiting_approval'].includes(row.status)) throw new ConflictError('Cancel or resume the pending execution before editing source.');
    const lease = randomUUID();
    const claimed = await this.options.db.run('UPDATE engineer_threads SET lease = ?, expires = ? WHERE id = ? AND lease IS NULL', lease, Date.now() + 120000, row.id);
    if (!claimed.changes) throw new ConflictError('Wait until the engineer finishes before saving source changes.');
    try {
      if (content !== null && Buffer.byteLength(content) > 2 * 1024 * 1024) throw new ValidationError('File exceeds the size limit.');
      const root = path.join(this.options.dataDir, 'engine', 'projects', row.id);
      const file = resolveInside(root, relative);
      const current = await fs.readFile(file, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      if (current !== expectedContent) throw new ConflictError('The file changed in the engine workspace. Reload before saving.');
      await createCheckpointPort(this.options.dataDir, row.id, root).create(`Before editing ${relative}`);
      if (destination) {
        const target = resolveInside(root, destination);
        if (await fs.stat(target).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; })) throw new ConflictError('A file already exists at the destination.');
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.rename(file, target);
      } else if (content === null) {
        await fs.unlink(file);
      } else {
        await fs.mkdir(path.dirname(file), { recursive: true });
        const temporary = `${file}.${lease}.tmp`; await fs.writeFile(temporary, content); await fs.rename(temporary, file);
      }
      const snapshot = await this.graph.getState({ configurable: { thread_id: row.id } });
      if (snapshot.values.project) await this.graph.updateState({ configurable: { thread_id: row.id } }, { verification: null });
      // Keep the last built revision available while edited source awaits verification.
    } finally { await this.options.db.run('UPDATE engineer_threads SET lease = NULL, expires = 0 WHERE id = ? AND lease = ?', row.id, lease); }
  }
  async files(identity: RuntimeIdentity) {
    await this.row(identity);
    const { snapshotFiles } = await import('../../harness/workspace.js');
    const root = path.join(this.options.dataDir, 'engine', 'projects', this.threadId(identity));
    return [...await snapshotFiles(root)].filter(([relative]) => { try { resolveInside(root, relative); return true; } catch { return false; } }).map(([path, file]) => ({ path, content: file.content }));
  }
  async wait(identity: RuntimeIdentity) { await this.active.get(this.threadId(identity))?.done; }
  async close() {
    for (const active of this.active.values()) active.abort.abort();
    await Promise.allSettled([...this.active.values()].map(a => a.done));
    for (const preview of this.previews.values()) preview.close();
    for (const { preview, abort } of this.visualEditors.values()) { abort.abort(); preview.close(); }
    await this.events.flush();
    const saver = this.saver as BaseCheckpointSaver & { end?: () => Promise<void>; db?: { close: () => void } };
    await saver.end?.(); saver.db?.close();
    if (this.admission instanceof PostgresEngineAdmission) await this.admission.close();
  }
}
