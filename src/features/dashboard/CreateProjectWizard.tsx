import { useNavigate } from 'react-router-dom';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  ChevronDown,
  FileCode2,
  Layers,
  ShoppingCart,
  Users,
  UtensilsCrossed,
  Wallet,
  Database,
  HardDrive,
} from 'lucide-react';
import { useProjectStore } from '@/stores/project.store';
import { Modal } from '@/components/ui/Modal';
import { TEMPLATES } from '@/utils/constants';
import { detectSupabaseNeed } from '@/utils/backendNeed';
import { toast } from '@/components/ui/toast-events';
import { cn } from '@/utils/cn';
import type { Template } from '@/types';

const TEMPLATE_ICONS: Record<string, LucideIcon> = {
  FileCode2,
  ShoppingCart,
  LayoutDashboard,
  Users,
  ShieldCheck,
  Wallet,
  UtensilsCrossed,
  MessageSquare,
};

const MAX_PROMPT = 2000;

const STATE_LABELS: Record<string, string> = { provider: 'Provider', riverpod: 'Riverpod', bloc: 'BLoC' };
const THEME_LABELS: Record<string, string> = { dark: 'Dark', light: 'Light', system: 'System' };
const PLATFORM_LABELS: Record<string, string> = {
  web: 'Web',
  mobile: 'Mobile',
  desktop: 'Desktop',
  macos: 'macOS',
  windows: 'Windows',
};

function SettingSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <label className="mb-1.5 block font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--fb-muted)]" htmlFor={id}>
        {label}
      </label>
      <select
        className="h-10 w-full rounded-xl border border-[var(--fb-line)] bg-[var(--fb-card)] px-3 text-[12.5px] text-[var(--fb-ink)] outline-none transition-all focus:border-[var(--dash-accent-text)] focus:ring-1 focus:ring-[var(--dash-accent-text)]"
        id={id}
        onChange={(e) => onChange(e.target.value)}
        value={value}
      >
        {children}
      </select>
    </div>
  );
}

function suggestedName(description: string) {
  const title = description.trim().match(/^(?:build|create|make)\s+([A-Z][\w-]{1,39})(?=,|\s+[-–—])/i);
  return title?.[1] ?? '';
}

export function CreateProjectWizard({
  open,
  onClose,
  initialDescription = '',
}: {
  open: boolean;
  onClose: () => void;
  initialDescription?: string;
}) {
  const navigate = useNavigate();
  const { createProject } = useProjectStore();

  const [prompt, setPrompt] = useState(initialDescription);
  const [name, setName] = useState(() => suggestedName(initialDescription));
  const [selectedTemplate, setSelectedTemplate] = useState<Template>(TEMPLATES[0]);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Advanced options (sensible defaults)
  const [flutterVersion, setFlutterVersion] = useState('3.24.0');
  const [stateManagement, setStateManagement] = useState('provider');
  const [themeMode, setThemeMode] = useState('dark');
  const [platform, setPlatform] = useState('web');
  const [backendMode, setBackendMode] = useState<'auto' | 'supabase' | 'local'>('auto');
  const [loading, setLoading] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const promptId = useId();
  const advancedId = useId();

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

  // Sync initial description from Hero or dashboard
  const prevOpen = useRef(open);
  useEffect(() => {
    if (open && !prevOpen.current) {
      if (initialDescription) {
        setPrompt(initialDescription);
        if (!name) {
          setName(suggestedName(initialDescription));
        }
      }
      setTimeout(() => textareaRef.current?.focus(), 60);
    }
    prevOpen.current = open;
  }, [open, initialDescription, name]);

  // Live read-out of what "Auto" backend mode would decide.
  const autoNeedsSupabase = useMemo(
    () => detectSupabaseNeed(`${prompt} ${name} ${selectedTemplate.description}`),
    [prompt, name, selectedTemplate.description],
  );
  const willUseSupabase = backendMode === 'supabase' ? true : backendMode === 'local' ? false : autoNeedsSupabase;

  // Explicit requirements take precedence over the wizard presets.
  const sdkOnly = /\b(no (?:external |third[- ]party )?(?:packages|dependencies)|flutter sdk only|sdk[- ]only)\b/i.test(prompt);
  const resolvedState = sdkOnly ? 'setState' : stateManagement;
  const explicitTheme = /\blight (?:mode|theme)\b/i.test(prompt) ? 'light'
    : /\bdark (?:mode|theme)\b/i.test(prompt) ? 'dark' : undefined;
  const resolvedTheme = explicitTheme ?? themeMode;

  const settingsSummary = [
    sdkOnly ? 'Flutter SDK' : STATE_LABELS[stateManagement] ?? stateManagement,
    THEME_LABELS[resolvedTheme] ?? resolvedTheme,
    PLATFORM_LABELS[platform] ?? platform,
    willUseSupabase ? 'Supabase' : 'Local',
  ].join(' · ');

  function reset() {
    setPrompt('');
    setName('');
    setSelectedTemplate(TEMPLATES[0]);
    setShowAdvanced(false);
    setFlutterVersion('3.24.0');
    setStateManagement('provider');
    setThemeMode('dark');
    setPlatform('web');
    setBackendMode('auto');
  }

  function handleSelectTemplate(tpl: Template) {
    setSelectedTemplate(tpl);
    if (!prompt.trim() || TEMPLATES.some((t) => t.defaultPrompt === prompt)) {
      setPrompt(tpl.defaultPrompt || tpl.description);
    }
    if (!name.trim() || TEMPLATES.some((t) => t.suggestedName === name)) {
      setName(tpl.suggestedName || tpl.name);
    }
  }

  async function handleCreate() {
    if (loading) return;
    const finalPrompt = prompt.trim();
    if (!finalPrompt) {
      textareaRef.current?.focus();
      return;
    }

    const finalName = name.trim() || suggestedName(finalPrompt) || selectedTemplate.suggestedName || 'My Flutter App';
    const usesSupabase = backendMode === 'supabase'
      ? true
      : backendMode === 'local'
        ? false
        : detectSupabaseNeed(`${finalPrompt} ${finalName} ${selectedTemplate.description}`);
    setLoading(true);

    let project;
    try {
      project = await createProject({
        name: finalName,
        description: finalPrompt,
        ...(sdkOnly && !usesSupabase && selectedTemplate.id === 'blank' ? { starter: 'empty' as const } : {}),
        template: selectedTemplate.id,
        flutter_version: flutterVersion,
        state_management: resolvedState,
        theme_mode: resolvedTheme,
        platform,
      });
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not create the project. Check your connection and try again.');
      return;
    } finally {
      setLoading(false);
    }

    if (project) {
      const backendLine = usesSupabase
        ? 'Supabase (auth where useful, database, RLS)'
        : 'None — local only (no auth, no database, no SQL)';
      const backendRequirements = usesSupabase
        ? 'Include Supabase initialization, auth where useful, RLS SQL migrations, complete services and screens.'
        : sdkOnly ? 'Use only the Flutter SDK and flutter_test. Keep all state in memory. No third-party packages.'
        : 'Do NOT use Supabase or any backend. Keep state local (shared_preferences/Hive if persistence is needed). No SQL, no auth screens, no service layer.';

      const richPrompt =
        `Build a Flutter app called "${finalName}".\n\n` +
        `Project: ${finalName}\n` +
        `Template: ${selectedTemplate.id} - ${selectedTemplate.description}\n` +
        `Description: ${finalPrompt}\n` +
        `Platform: ${platform}\n` +
        `Backend: ${backendLine}\n` +
        `State Management: ${resolvedState}\n` +
        `Theme Mode: ${resolvedTheme} (preset, follow explicit colors in Description)\n` +
        `Flutter Version: ${flutterVersion} (Flutter target, use the worker Dart SDK for environment.sdk)\n\n` +
        `Requirements: Generate complete, runnable Flutter code with Material 3, a coherent theme, responsive layouts and every requested feature. ${backendRequirements}`;

      reset();
      onClose();
      // Persist the first prompt for this project. Route state is consumed and
      // cleared by the workspace; the storage copy survives StrictMode
      // double-mounts and a reload between create and first render.
      try {
        localStorage.setItem(`ff-handoff:${project.id}`, richPrompt);
      } catch {
        // private mode / storage unavailable — route state still works
      }
      toast('success', `Created ${finalName}. Opening your workspace…`);
      navigate(`/project/${project.id}`, {
        state: {
          initialPrompt: finalPrompt,
          richPrompt,
          template: selectedTemplate.id,
          projectName: finalName,
          platform,
          usesSupabase,
          stateManagement: resolvedState,
          themeMode: resolvedTheme,
        },
      });
    } else {
      toast('error', useProjectStore.getState().error ?? 'Could not create the project. Check your connection and try again.');
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleCreate();
    }
  }

  function handleClose() {
    if (loading) return;
    reset();
    onClose();
  }

  const remaining = MAX_PROMPT - prompt.length;

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Create Flutter App"
      size="md"
      variant="metallic"
      className="ff-wizard p-4 sm:p-6"
    >
      <div className="ff-fade-in flex flex-col">
        {/* Scrollable body (keeps footer visible on short / mobile screens) */}
        <div className="max-h-[calc(100dvh-13rem)] space-y-5 overflow-y-auto overscroll-contain pr-0.5 sm:max-h-[calc(100dvh-14rem)]">
          {/* Prompt — main focus */}
          <section>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                className="font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--dash-accent-text)]"
                htmlFor={promptId}
              >
                What do you want to build?
              </label>
              <span className="hidden font-mono text-[10px] uppercase tracking-wider text-[var(--fb-muted)] sm:inline">
                {isMac ? '⌘' : 'Ctrl'} + Enter to generate
              </span>
            </div>
            <textarea
              className="min-h-[110px] w-full resize-none rounded-2xl border border-[var(--fb-line)] bg-[var(--fb-soft)] p-3.5 text-base leading-relaxed text-[var(--fb-ink)] placeholder:text-[var(--fb-muted)] outline-none transition-all focus:border-[var(--dash-accent-text)] focus:ring-2 focus:ring-[var(--dash-accent-text)]/20 sm:min-h-[100px] sm:text-sm"
              id={promptId}
              maxLength={MAX_PROMPT}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Describe your Flutter app… e.g. E-commerce store with catalog, cart, Stripe checkout, and Supabase auth."
              ref={textareaRef}
              rows={4}
              value={prompt}
            />
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--fb-muted)]">
              <span>The more specific you are, the better the first build.</span>
              <span className={cn('font-mono tabular-nums', remaining < 100 ? 'font-semibold text-rose-400' : 'text-[var(--fb-muted)]')}>
                {prompt.length}/{MAX_PROMPT}
              </span>
            </div>
          </section>

          {/* App name */}
          <section>
            <label
              className="mb-1.5 block font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--dash-accent-text)]"
              htmlFor={`${promptId}-name`}
            >
              App name <span className="font-normal normal-case tracking-normal text-[var(--fb-muted)]">(optional)</span>
            </label>
            <input
              className="h-11 w-full rounded-xl border border-[var(--fb-line)] bg-[var(--fb-soft)] px-3.5 text-[13.5px] text-[var(--fb-ink)] placeholder:text-[var(--fb-muted)] outline-none transition-all focus:border-[var(--dash-accent-text)] focus:ring-2 focus:ring-[var(--dash-accent-text)]/20"
              id={`${promptId}-name`}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. ShopFlow, HabitPulse"
              value={name}
            />
          </section>

          {/* Archetypes */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--dash-accent-text)]">
                Start from an archetype
              </span>
              {selectedTemplate.id !== 'blank' && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--dash-accent-text)]/30 bg-[var(--dash-accent-text)]/10 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--dash-accent-text)]">
                  <span className="h-1 w-1 rounded-full bg-[var(--dash-accent-text)]" />
                  {selectedTemplate.name}
                </span>
              )}
            </div>

            <div
              aria-label="Archetype"
              className="grid grid-cols-2 gap-2 sm:grid-cols-3"
              role="group"
            >
              {TEMPLATES.map((tpl) => {
                const Icon = TEMPLATE_ICONS[tpl.icon] ?? FileCode2;
                const isSelected = selectedTemplate.id === tpl.id;

                return (
                  <button
                    aria-pressed={isSelected}
                    className={cn(
                      'group flex min-h-[46px] items-center gap-2.5 rounded-[16px] border px-3 py-2 text-left text-xs transition-all',
                      isSelected
                        ? 'border-[var(--dash-accent-text)] bg-[var(--dash-accent-text)]/15 font-bold text-[var(--fb-ink)] shadow-sm'
                        : 'border-[var(--fb-line)] bg-[var(--fb-soft)] font-medium text-[var(--fb-muted)] hover:-translate-y-px hover:border-[var(--fb-line)] hover:bg-[var(--fb-elevated)] hover:text-[var(--fb-ink)]',
                    )}
                    key={tpl.id}
                    onClick={() => handleSelectTemplate(tpl)}
                    title={tpl.description}
                    type="button"
                  >
                    <span
                      className={cn(
                        'flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors',
                        isSelected
                          ? 'bg-[var(--dash-accent-text)] text-[var(--fb-card)] shadow-sm'
                          : 'border border-[var(--fb-line)] bg-[var(--fb-soft)] text-[var(--fb-muted)] group-hover:text-[var(--fb-ink)]',
                      )}
                    >
                      <Icon size={14} className={isSelected ? 'text-[var(--fb-card)]' : undefined} />
                    </span>
                    <span className="min-w-0 truncate">{tpl.name}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Settings */}
          <section className="rounded-2xl border border-[var(--fb-line)] bg-[var(--fb-soft)] overflow-hidden transition-colors">
            <button
              aria-controls={advancedId}
              aria-expanded={showAdvanced}
              className="flex min-h-[46px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs font-medium text-[var(--fb-muted)] transition-colors hover:text-[var(--fb-ink)] hover:bg-[var(--fb-soft)]"
              onClick={() => setShowAdvanced((v) => !v)}
              type="button"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Layers className="shrink-0 text-[var(--dash-accent-text)]" size={14} />
                <span className="shrink-0 font-semibold text-[var(--fb-ink)]">Settings</span>
                <span className="truncate font-mono text-[10.5px] text-[var(--fb-muted)]">{settingsSummary}</span>
              </span>
              <ChevronDown
                className={cn('shrink-0 text-[var(--fb-muted)] transition-transform duration-200', showAdvanced && 'rotate-180 text-[var(--dash-accent-text)]')}
                size={14}
              />
            </button>

            {showAdvanced && (
              <div className="ff-fade-in space-y-3.5 border-t border-[var(--fb-line)] p-3.5" id={advancedId}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {sdkOnly ? <p className="text-xs self-center">Flutter SDK · setState (no packages)</p> : <SettingSelect label="State management" onChange={setStateManagement} value={stateManagement}>
                    <option value="provider">Provider</option>
                    <option value="riverpod">Riverpod</option>
                    <option value="bloc">BLoC</option>
                  </SettingSelect>}

                  {explicitTheme ? <p className="text-xs self-center">Theme · {THEME_LABELS[explicitTheme]} (from prompt)</p> : <SettingSelect label="Theme preset" onChange={setThemeMode} value={resolvedTheme}>
                    <option value="dark">Dark</option>
                    <option value="light">Light</option>
                    <option value="system">System</option>
                  </SettingSelect>}

                  <SettingSelect
                    label="Backend"
                    onChange={(v) => setBackendMode(v as 'auto' | 'supabase' | 'local')}
                    value={backendMode}
                  >
                    <option value="auto">Auto (only if needed)</option>
                    <option value="supabase">Supabase</option>
                    <option value="local">Local only</option>
                  </SettingSelect>

                  <SettingSelect label="Platform" onChange={setPlatform} value={platform}>
                    <option value="web">Web</option>
                    <option value="mobile">Mobile (iOS + Android)</option>
                    <option value="desktop">Desktop (macOS + Windows)</option>
                    <option value="macos">macOS only</option>
                    <option value="windows">Windows only</option>
                  </SettingSelect>

                  <SettingSelect label="Flutter version" onChange={setFlutterVersion} value={flutterVersion}>
                    <option value="3.24.0">3.24.0 (Stable)</option>
                    <option value="3.22.0">3.22.0</option>
                  </SettingSelect>
                </div>

                {/* What the backend decision will be */}
                <p
                  className={cn(
                    'flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-[11px] leading-relaxed',
                    willUseSupabase
                      ? 'border border-[var(--dash-accent-text)]/30 bg-[var(--dash-accent-text)]/10 text-[var(--dash-accent-text)]'
                      : 'border border-[var(--fb-line)] bg-[var(--fb-soft)] text-[var(--fb-muted)]',
                  )}
                >
                  {willUseSupabase ? (
                    <Database className="mt-0.5 shrink-0 text-[var(--dash-accent-text)]" size={14} />
                  ) : (
                    <HardDrive className="mt-0.5 shrink-0 text-[var(--fb-muted)]" size={14} />
                  )}
                  <span>
                    {willUseSupabase
                      ? 'Supabase will be set up with auth, database tables and RLS policies.'
                      : 'Local-only app — no backend, auth or SQL will be generated.'}
                    {backendMode === 'auto' && ' (detected from your description)'}
                  </span>
                </p>
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="mt-5 flex flex-col-reverse gap-2.5 border-t border-[var(--fb-line)] pt-4 sm:flex-row sm:items-center sm:justify-end">
          <button
            className="inline-flex h-10 w-full items-center justify-center rounded-full border border-[var(--fb-line)] bg-transparent px-5 text-xs font-bold uppercase tracking-wider text-[var(--fb-ink)] transition-all hover:bg-[var(--fb-elevated)] sm:w-auto"
            onClick={handleClose}
            disabled={loading}
            type="button"
          >
            Cancel
          </button>
          <button
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[var(--dash-accent-text)] px-6 text-xs font-bold uppercase tracking-wider text-[var(--fb-card)] transition-all hover:-translate-y-px hover:shadow-[0_4px_20px_rgba(244,182,141,0.35)] disabled:bg-[var(--fb-soft)] disabled:text-[var(--fb-muted)] disabled:pointer-events-none sm:w-auto"
            disabled={!prompt.trim() || loading}
            onClick={handleCreate}
            type="button"
          >
            {loading ? (
              <span className="size-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
            ) : (
              <Sparkles size={14} />
            )}
            <span>Generate App</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
