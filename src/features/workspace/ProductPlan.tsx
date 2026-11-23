import { useEffect, useState } from 'react';
import { engineerRequest } from '@/agent/engineClient';
import { useEngineerSession } from './useEngineerSession';

interface ProductSpec {
  title: string;
  objective: string;
  screens: string[];
  designSystem: { palette: string; typography: string; spacing: string; components: string };
  acceptanceChecks: string[];
  milestones: Array<{ title: string; deliverable: string; acceptanceChecks: string[] }>;
}
interface Snapshot {
  spec: ProductSpec | null;
  revision: number;
  milestones: Array<{ index: number; title: string; status: string; detail: string | null }>;
}

export function ProductPlan({ projectId }: { projectId: string }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [draft, setDraft] = useState<ProductSpec | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const { state, refresh } = useEngineerSession(projectId);
  const active = state && ['reasoning','executing','verifying','building','paused','awaiting_approval'].includes(state.status);
  useEffect(() => {
    const abort = new AbortController();
    engineerRequest<Snapshot>(projectId, 'spec', undefined, abort.signal).then(value => {
      if (abort.signal.aborted) return;
      setSnapshot(value);
      if (!dirty) setDraft(value.spec);
    }).catch(reason => { if (!abort.signal.aborted) setError(reason.message); });
    return () => abort.abort();
  }, [projectId, state?.status, dirty]);
  function edit(value: ProductSpec) { setDraft(value); setDirty(true); }
  async function save() {
    if (!snapshot || !draft) return;
    setBusy(true); setError('');
    try {
      const value = await engineerRequest<Snapshot>(projectId, 'spec', { spec: draft, expectedRevision: snapshot.revision });
      setSnapshot(value); setDraft(value.spec); setDirty(false);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save specification.'); }
    finally { setBusy(false); }
  }
  async function start() {
    if (!snapshot) return;
    setBusy(true); setError('');
    try { await engineerRequest(projectId, 'milestone', { expectedRevision: snapshot.revision }); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not start milestone.'); }
    finally { setBusy(false); }
  }
  if (!draft) return <section className="product-plan"><h3>Product specification</h3><p>Use Plan in project chat to define screens, design direction, and acceptance checks.</p>{error && <p role="alert">{error}</p>}</section>;
  return <section className="product-plan">
    <header><h3>Product specification</h3><span>Revision {snapshot?.revision}</span></header>
    <label>Product name<input value={draft.title} disabled={!!active || busy} onChange={e => edit({...draft,title:e.target.value})}/></label>
    <label>Objective<textarea value={draft.objective} disabled={!!active || busy} onChange={e => edit({...draft,objective:e.target.value})}/></label>
    <label>Screens · one per line<textarea value={draft.screens.join('\n')} disabled={!!active || busy} onChange={e => edit({...draft,screens:e.target.value.split('\n')})}/></label>
    <h4>Design system</h4>
    {Object.entries(draft.designSystem).map(([key,value]) => <label key={key}>{key}<textarea value={value} disabled={!!active || busy} onChange={e => edit({...draft,designSystem:{...draft.designSystem,[key]:e.target.value}})}/></label>)}
    <label>Acceptance checks · one per line<textarea value={draft.acceptanceChecks.join('\n')} disabled={!!active || busy} onChange={e => edit({...draft,acceptanceChecks:e.target.value.split('\n')})}/></label>
    <button disabled={!dirty || busy || !!active} onClick={() => void save()}>Save specification</button>
    <h4>Implementation milestones</h4>
    <ol>{draft.milestones.map((milestone,index) => <li key={index}><strong>{milestone.title}</strong><span>{snapshot?.milestones.find(item => item.index === index)?.status ?? 'pending'}</span><p>{milestone.deliverable}</p><ul>{milestone.acceptanceChecks.map(check => <li key={check}>{check}</li>)}</ul></li>)}</ol>
    <button disabled={busy || dirty || !!active || snapshot?.milestones.every(item => item.status === 'verified')} onClick={() => void start()}>Build next milestone</button>
    {error && <p role="alert">{error}</p>}
  </section>;
}
