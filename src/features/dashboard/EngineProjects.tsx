import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { pythonEngineUrl, pythonRequest, readLocalEngineToken, type EngineSource } from '@/agent/pythonEngineClient';
import { browserFile, readBrowserProjects, writeBrowserProjects } from '@/services/browserProjects';
import { isSupabaseConfigured } from '@/services/supabase';
import { useProjectStore } from '@/stores/project.store';
import type { Project } from '@/types';

type Entry = Pick<Project, 'id' | 'name'>;

export function EngineProjects({ projects }: { projects: Entry[] }) {
  const navigate = useNavigate();
  const token = !isSupabaseConfigured && pythonEngineUrl ? readLocalEngineToken() : '';
  const [available, setAvailable] = useState<Entry[]>([]);
  const [opening, setOpening] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    pythonRequest<Entry[]>('projects', token, { signal: controller.signal })
      .then(items => { if (!controller.signal.aborted) setAvailable(items); })
      .catch(() => { /* Local projects remain usable when disconnected. */ });
    return () => controller.abort();
  }, [token]);
  const missing = available.filter(item => !projects.some(project => project.id === item.id));
  if (!token || !missing.length) return null;
  async function open({ id, name }: Entry) {
    setOpening(id);
    setError('');
    try {
      const saved = await pythonRequest<{ files: EngineSource; verified_job_id?: string }>(
        `projects/${id}/files`, token);
      const entries = readBrowserProjects();
      if (!entries.some(item => item.project.id === id)) {
        const now = new Date().toISOString();
        const project: Project = {
          id, name, user_id: 'browser', description: '', template: 'blank', flutter_version: '3.24.0',
          state_management: 'provider', theme_mode: 'system', platform: 'web',
          status: saved.verified_job_id ? 'ready' : 'created', config: {},
          preview_url: null, deployment_url: null, created_at: now, updated_at: now,
        };
        const files = Object.entries(saved.files).map(([path, content]) => browserFile(id, path, content));
        writeBrowserProjects([{ project, files, versions: [] }, ...entries]);
      }
      await useProjectStore.getState().loadProjects();
      navigate(`/project/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the engine project.');
    } finally {
      setOpening('');
    }
  }
  return <section aria-label="Saved on this engine" className="launch-starters">
    <span>Saved on this engine</span>
    {missing.map(item => <button key={item.id} type="button" disabled={Boolean(opening)}
      onClick={() => void open(item)}>{opening === item.id ? 'Opening…' : 'Open ' + item.name}</button>)}
    {error && <span role="alert">{error}</span>}
  </section>;
}
