import { useEffect, useRef, useState } from 'react';
import { Plug, Upload, Trash2, RefreshCw, BookOpen, CheckCircle2 } from 'lucide-react';
import { engineerRequest } from '@/agent/engineClient';

type Skill = { id: string; name: string; instructions: string; enabled: boolean };
type Server = { id: string; name: string; url: string; tokenEnv: string; enabled: boolean };
type Configuration = { revision: number; skills: Skill[]; servers: Server[] };
type Discovery = { name: string; checkedAt: string; tools: Array<{ name: string; description?: string; inputSchema: unknown }> };
export function AgentCapabilities({ projectId, section }: { projectId: string; section: 'skills' | 'mcp' }) {
  return <CapabilityEditor key={projectId + section} projectId={projectId} section={section} />;
}
function CapabilityEditor({ projectId, section }: { projectId: string; section: 'skills' | 'mcp' }) {
  const [config, setConfig] = useState<Configuration | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const [name, setName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [tokenEnv, setTokenEnv] = useState('');
  const [results, setResults] = useState<Record<string, Discovery>>({});
  const [testing, setTesting] = useState<string | null>(null);
  const abort = useRef<AbortController>();
  const upload = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const controller = new AbortController(); abort.current = controller;
    setError(''); setConfig(null);
    engineerRequest<Configuration>(projectId, 'capabilities', undefined, controller.signal)
      .then(value => { if (!controller.signal.aborted) setConfig(value); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [projectId, reload]);
  async function save(next: Configuration) {
    if (busy) return false;
    setBusy(true); setError(''); setNotice('');
    const signal = abort.current?.signal;
    try {
      const saved = await engineerRequest<Configuration>(projectId, 'capabilities', next, signal);
      if (signal?.aborted) return false;
      setConfig(saved); setNotice('Saved. Changes apply to the next AI run.'); return true;
    } catch (reason) { if (!signal?.aborted) setError(reason instanceof Error ? reason.message : 'Could not save configuration.'); return false; }
    finally { if (!signal?.aborted) setBusy(false); }
  }
  async function test(server: Server) {
    setTesting(server.id); setError('');
    setResults(previous => { const next = { ...previous }; delete next[server.id]; return next; });
    try {
      const result = await engineerRequest<Discovery>(projectId, 'mcp-test', { serverId: server.id }, abort.current?.signal);
      if (!abort.current?.signal.aborted) setResults(previous => ({ ...previous, [server.id]: result }));
    } catch (reason) { if (!abort.current?.signal.aborted) setError(reason instanceof Error ? reason.message : 'Connection failed.'); }
    finally { if (!abort.current?.signal.aborted) setTesting(null); }
  }
  const isSkills = section === 'skills';
  return <section className="agent-capabilities" aria-label={isSkills ? 'Custom project skills' : 'MCP connections'}>
    <header><span className="agent-capability-icon">{isSkills ? <BookOpen size={20} /> : <Plug size={20} />}</span><div><h3>{isSkills ? 'Your project expertise' : 'Connect your tools'}</h3><p>{isSkills ? 'Reusable instructions for single-engineer Chat, Plan, and Build. Team runs use their own workflow.' : 'Connect Streamable HTTP MCP servers. Discover their tools, then use them in Build mode with approval.'}</p></div></header>
    {error && <div role="alert" className="agent-capability-error">{error} <button type="button" disabled={busy || !!testing} onClick={() => setReload(value => value + 1)}>Reload configuration</button></div>}
    {!config && !error && <p role="status">Loading project configuration…</p>}
    {config && <>
      <div className="agent-capability-list">
        {(isSkills ? config.skills : config.servers).map(item => <article key={item.id}>
          <div className="agent-capability-row"><strong>{item.name}</strong><label className="agent-enable"><input type="checkbox" role="switch" aria-label={`Enable ${item.name}`} checked={item.enabled} disabled={busy || !!testing} onChange={event => {
            if (isSkills) void save({ ...config, skills: config.skills.map(skill => skill.id === item.id ? { ...skill, enabled: event.target.checked } : skill) });
            else void save({ ...config, servers: config.servers.map(server => server.id === item.id ? { ...server, enabled: event.target.checked } : server) });
          }} />{item.enabled ? 'Enabled' : 'Disabled'}</label></div>
          {'instructions' in item ? <details><summary>Review instructions</summary><pre>{item.instructions}</pre><button type="button" disabled={busy} onClick={() => { setEditingId(item.id); setName(item.name); setContent(item.instructions); setNotice('Editing ' + item.name + '. Save below to apply your changes.'); }}>Edit instructions</button></details> : <>
            <p className="agent-endpoint">{item.url}</p><p className="agent-connection-state">{results[item.id] ? <><CheckCircle2 size={14} /> Verified at {new Date(results[item.id].checkedAt).toLocaleTimeString()} · {results[item.id].tools.length} tools</> : 'Saved · connection not verified in this session'}</p>
            <button type="button" disabled={busy || !!testing} onClick={() => void test(item)}><RefreshCw size={14} />{testing === item.id ? 'Testing…' : 'Test connection'}</button>
            {results[item.id] && <details><summary>Inspect available tools</summary>{results[item.id].tools.length === 0 && <p>This server exposes no tools.</p>}{results[item.id].tools.map(tool => <div className="agent-tool" key={tool.name}><strong>{tool.name}</strong><p>{tool.description}</p><details><summary>Arguments</summary><pre>{JSON.stringify(tool.inputSchema, null, 2)}</pre></details></div>)}</details>}
          </>}
          <button className="agent-remove" type="button" disabled={busy || !!testing || editingId === item.id} aria-label={`Remove ${item.name}`} onClick={() => void save(isSkills ? { ...config, skills: config.skills.filter(skill => skill.id !== item.id) } : { ...config, servers: config.servers.filter(server => server.id !== item.id) })}><Trash2 size={14} />Remove</button>
        </article>)}
        {(isSkills ? config.skills : config.servers).length === 0 && <div className="agent-empty"><strong>{isSkills ? 'Bring your team’s standards' : 'No MCP servers connected'}</strong><p>{isSkills ? 'Import a SKILL.md file or write a focused set of instructions below.' : 'Add a server endpoint below to make its tools available to this project.'}</p></div>}
      </div>
      <form className="agent-capability-form" onSubmit={async event => {
        event.preventDefault();
        const next = isSkills ? { ...config, skills: editingId ? config.skills.map(skill => skill.id === editingId ? { ...skill, name: name.trim(), instructions: content.trim() } : skill) : [...config.skills, { id: crypto.randomUUID(), name: name.trim(), instructions: content.trim(), enabled: true }] } : { ...config, servers: [...config.servers, { id: crypto.randomUUID(), name: name.trim(), url: content.trim(), tokenEnv: tokenEnv.trim(), enabled: true }] };
        if (await save(next)) { setName(''); setContent(''); setTokenEnv(''); setEditingId(null); }
      }}>
        <h4>{isSkills ? editingId ? 'Edit custom skill' : 'Add a custom skill' : 'Add an MCP server'}</h4>
        {editingId && <button type="button" onClick={() => { setEditingId(null); setName(''); setContent(''); }}>Cancel editing</button>}
        <label>Name<input required maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder={isSkills ? 'Team Flutter standards' : 'Design tools'} /></label>
        {isSkills ? <>
          <label>Instructions<textarea required maxLength={12000} value={content} onChange={event => setContent(event.target.value)} placeholder="Describe when to use this skill and the rules the engineer should follow…" /></label>
          <input ref={upload} type="file" accept=".md,.txt" hidden onChange={async event => {
            const file = event.target.files?.[0]; event.target.value = '';
            if (!file) return;
            if (file.size > 48000) { setError('Choose a skill file smaller than 48 KB.'); return; }
            const text = await file.text();
            if (abort.current?.signal.aborted) return;
            if (text.length > 12000 || !text.trim()) { setError('Skill instructions must contain 1–12,000 characters.'); return; }
            setContent(text); if (!name) setName(file.name.replace(/\.(md|txt)$/i, '').slice(0, 80));
          }} />
          <button type="button" onClick={() => upload.current?.click()}><Upload size={14} />Import SKILL.md</button>
        </> : <>
          <label>Server endpoint<input required type="url" value={content} onChange={event => setContent(event.target.value)} placeholder="https://tools.example.com/mcp" /></label>
          <label>Token environment variable <small>Optional</small><input value={tokenEnv} pattern="FF_MCP_TOKEN_[A-Z0-9_]+" onChange={event => setTokenEnv(event.target.value)} placeholder="FF_MCP_TOKEN_DESIGN" /></label>
          <p className="agent-form-help">Allow the server’s origin in <code>FLUTTERFORGE_MCP_ALLOWED_ORIGINS</code> on the engine. Keep bearer tokens in the named environment variable. OAuth and local stdio servers are not supported as external connections yet.</p>
        </>}
        <button className="agent-primary" disabled={busy || !!testing || !name.trim() || !content.trim() || (isSkills ? !editingId && config.skills.length >= 12 : config.servers.length >= 8)}>{busy ? 'Saving…' : isSkills ? editingId ? 'Save changes' : 'Save skill' : 'Save server'}</button>
      </form>
    </>}
    <p className="agent-save-status" role="status">{notice}</p>
    {!isSkills && <details className="agent-expose"><summary>Connect another AI client to FlutterForge</summary><p>Run the included stdio MCP server from your FlutterForge checkout. It exposes project status, planning, and an optional build tool using your existing platform access token.</p><pre>{JSON.stringify({ mcpServers: { flutterforge: { command: 'node', args: ['--import', '/absolute/path/to/flutterforge/node_modules/tsx/dist/esm/index.mjs', '/absolute/path/to/flutterforge/server/mcp.ts'], env: { FLUTTERFORGE_PROJECT_ID: projectId, FLUTTERFORGE_API_URL: 'http://127.0.0.1:8787', FLUTTERFORGE_API_TOKEN: '<your platform access token>' } } } }, null, 2)}</pre><p>Replace the checkout path and token. Build access is off by default; set <code>FLUTTERFORGE_MCP_ALLOW_BUILD=1</code> to expose it. Keep the engine running.</p></details>}
  </section>;
}
