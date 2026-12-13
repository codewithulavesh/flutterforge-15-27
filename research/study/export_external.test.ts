import { it, vi } from 'vitest';
import { buildProjectZip } from '../../src/utils/exportProject';
import JSZip from 'jszip';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
vi.mock('../../src/services/supabase', () => ({ supabase: null, isSupabaseConfigured: false }));

// Writes the archives produced by the production export builder so that an
// independent extractor (Python zipfile / Info-ZIP) can read them back.
it('writes export archives for independent readback', async () => {
  const out = 'research/study/external_zips';
  mkdirSync(out, { recursive: true });
  for (const id of ['B001', 'I001', 'A001', 'agent']) {
    const root = id === 'agent'
      ? 'research/agent_runs/smoke_b001/sources/B001'
      : 'research/study/samples/' + id;
    const files = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter(f => f.isFile())
      .map(f => ({
        path: f.parentPath.slice(root.length + 1) + (f.parentPath === root ? '' : '/') + f.name,
        content: readFileSync(f.parentPath + '/' + f.name, 'utf8'),
        is_directory: false,
      }));
    const project = { id, name: id, platform: 'web' } as any;
    for (let i = 0; i < 6; i++) {
      const built = await buildProjectZip(project, files as any);
      const buffer = await new Promise<Buffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(Buffer.from(reader.result as ArrayBuffer));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(built.blob);
      });
      writeFileSync(`${out}/${id}-${i}.zip`, buffer);
    }
  }
}, 60000);
