// Opt-in live chat check. Uses a new project and the configured model.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { transferableAbortController } from 'node:util';
import { expect, it, vi } from 'vitest';
import { PythonEngineConversation, PythonEngineProvider } from './PythonEngineWorkspace';
import { writeBrowserProjects } from '@/services/browserProjects';
import { useProjectStore } from '@/stores/project.store';
import { pythonRequest, type PythonJob } from '@/agent/pythonEngineClient';
import type { Project } from '@/types';

const token = process.env.FF_CHAT_LIVE_TOKEN;
it.runIf(token)('sends a live Ask prompt, rates and edits the reply, and restores the transcript', async () => {
  vi.stubGlobal('AbortController', transferableAbortController().constructor);
  const project = { id: crypto.randomUUID(), name: 'Chat UI check' } as Project;
  const prompt = 'How does Flutter LayoutBuilder help a dashboard adapt to a phone? Answer from general knowledge without tools. Give two bullet points and a tiny fenced Dart example using constraints.maxWidth. Under 90 words.';
  sessionStorage.setItem('flutterforge:local-engine-token', token!);
  writeBrowserProjects([{ project, files: [], versions: [] }]);
  const mount = () => render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
  try {
    await useProjectStore.getState().loadProject(project.id);
    const view = mount();
    const input = await screen.findByLabelText('Instructions') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: prompt } });
    const send = screen.getByRole('button', { name: 'Ask' }) as HTMLButtonElement;
    await waitFor(() => expect(send.disabled).toBe(false));
    fireEvent.click(send);
    await screen.findByLabelText('Current job', {}, { timeout: 12000 });
    console.log('Live project', project.id);
    await waitFor(() => expect(screen.getByLabelText('Current job').querySelector('.python-engine-heading [role=status]')?.textContent).toMatch(/^(Completed|Failed|Cancelled)$/),
      { timeout: 300000, interval: 1000 });
    const jobs = await pythonRequest<PythonJob[]>(`projects/${project.id}/jobs`, token!);
    expect(jobs).toHaveLength(1);
    const job = jobs[0];
    expect(job.status, job.error || 'engine result').toBe('completed');
    expect(job.kind).toBe('chat');
    expect(job.result?.changes).toHaveLength(0);
    const reply = job.result!.reply!;
    console.log('Live response characters', reply.length, 'Usage', job.result!.usage);
    expect(reply).toMatch(/LayoutBuilder|maxWidth/i);
    const answer = screen.getByLabelText('assistant message');
    expect(answer.querySelector('pre')).toBeTruthy();
    const good = screen.getByLabelText('Good response');
    fireEvent.click(good);
    expect(good.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByLabelText('Edit message'));
    expect(input.value).toBe(prompt);
    const rendered = answer.querySelector('.python-engine-reply')?.textContent;
    view.unmount();
    mount();
    const restored = await screen.findByLabelText('assistant message', {}, { timeout: 10000 });
    expect(restored.querySelector('.python-engine-reply')?.textContent).toBe(rendered);
    expect(screen.getByLabelText('Good response').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('user message').textContent).toContain(prompt);
  } finally {
    cleanup();
    sessionStorage.clear();
    localStorage.clear();
    vi.unstubAllGlobals();
  }
}, 330000);
