// Run through backend/benchmarks/studio_live.py with isolated services and real inference.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { transferableAbortController } from 'node:util';
import { expect, it, vi } from 'vitest';
import { PythonEngineConversation, PythonEnginePreview, PythonEngineProvider } from './PythonEngineWorkspace';
import { browserFile, readBrowserProject, writeBrowserProjects } from '@/services/browserProjects';
import { useProjectStore } from '@/stores/project.store';
import { isSupabaseConfigured } from '@/services/supabase';
import { exportPythonSource, pythonRequest, type PythonJob, type EngineSource } from '@/agent/pythonEngineClient';
import type { Project } from '@/types';

const token = process.env.FF_STUDIO_LIVE_TOKEN;
it.runIf(token)('hands a wizard prompt to the worker, reconnects, imports Code and serves the preview', async () => {
  // Node fetch checks signal identity across the jsdom boundary.
  vi.stubGlobal('AbortController', transferableAbortController().constructor);
  expect(isSupabaseConfigured).toBe(false);
  const project = { id: crypto.randomUUID(), name: 'Meter' } as Project;
  const prompt = 'Build Meter, a dark Material 3 counter with initial count 0, Add and Reset text buttons. Test both actions. Flutter SDK only. Only pubspec.yaml, lib/main.dart and test/widget_test.dart.';
  sessionStorage.setItem('flutterforge:local-engine-token', token!);
  const fixture = process.env.FF_STUDIO_FIXTURE;
  const source: EngineSource = fixture ? JSON.parse(readFileSync(fixture, 'utf8')) : {};
  const files = Object.entries(source).map(([path, content]) => browserFile(project.id, path, content));
  writeBrowserProjects([{project, files, versions: []}]);
  await useProjectStore.getState().loadProject(project.id);
  const mount = () => render(<PythonEngineProvider project={project} initialPrompt={fixture ? undefined : prompt}>
    <PythonEngineConversation /><PythonEnginePreview />
  </PythonEngineProvider>);
  const jobs = () => pythonRequest<PythonJob[]>(`projects/${project.id}/jobs`, token!);
  try {
    const first = mount();
    if (fixture) {
      const input = await screen.findByLabelText('Instructions');
      fireEvent.change(input, {target: {value: 'run this'}});
      fireEvent.click(await screen.findByRole('button', {name: 'Validate'}));
    }
    await screen.findByLabelText('Current job', {}, { timeout: 12000 });
    const [original] = await jobs();
    expect(original.kind).toBe(fixture ? 'validate' : 'generate');
    first.unmount();
    mount();
    await screen.findByLabelText('Current job', {}, { timeout: 12000 });
    await waitFor(async () => {
      const list = await jobs();
      expect(list).toHaveLength(1);
      expect(list[0].id).toBe(original.id);
      if (list[0].status === 'failed') return;
      expect(list[0].status).toBe('completed');
    }, { interval: 2500, timeout: 900000 });
    const [job] = await jobs();
    expect(job.status, job.error || 'final status').toBe('completed');
    expect(job.result?.validation?.passed).toBe(true);
    await screen.findByText('Applied to Studio', {}, { timeout: 15000 });
    const saved = readBrowserProject(project.id)!.files;
    const {files} = await pythonRequest<{files:EngineSource}>(`jobs/${job.id}/source`,token!);
    expect(Object.fromEntries(saved.map(f => [f.path, f.content]))).toEqual(files);
    for (const path of ['lib/main.dart','CLAUDE.md','WATERMARK.md','pubspec.lock','test/widget_test.dart']) {
      expect(files[path]?.length).toBeGreaterThan(0);
    }
    if (!fixture) {
      fireEvent.click(screen.getByText('View project plan'));
      await screen.findByText('Acceptance checklist', {}, {timeout:5000});
    }
    const frame = await screen.findByTitle('Verified Flutter preview') as HTMLIFrameElement;
    const preview = await fetch(frame.src);
    expect(preview.ok).toBe(true);
    expect(await preview.text()).toContain('flutter_bootstrap.js');
    expect((await exportPythonSource(job.id, token!)).size).toBeGreaterThan(100);
    console.log('Studio verified', saved.length, 'files and', job.result?.validation?.steps.length, 'Flutter gates');
  } finally {
    cleanup();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    localStorage.clear();
  }
}, 960000);
