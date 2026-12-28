import { sameEngineSource, type EngineSource } from '@/agent/pythonEngineClient';
import { supabase } from '@/services/supabase';
import type { ProjectFile } from '@/types';

const conflict = 'Studio source has changed. Review the verified ZIP before merging.';

export function planVerifiedImport(base: EngineSource, target: EngineSource, current: EngineSource) {
  // Allow retries of a partially finished import, but never overwrite a third value.
  for (const path of Object.keys(base)) {
    if (!Object.hasOwn(target, path)) throw new Error('Applying deletions requires the Studio Supabase migration.');
    if (!Object.hasOwn(current, path)) throw new Error(conflict);
  }
  for (const [path, value] of Object.entries(current)) {
    if (!Object.hasOwn(target, path) || (value !== target[path] && value !== base[path])) throw new Error(conflict);
  }
  return Object.keys(target).filter(path => current[path] !== target[path]);
}

// Older Studio databases lack the atomic import RPC. Restrict this fallback to
// additive imports and compare each existing row against its original timestamp.
export async function importVerifiedFiles(projectId: string, base: EngineSource, target: EngineSource,
  checkpoint: () => Promise<boolean>) {
  const read = async () => {
    const { data, error } = await supabase.from('project_files').select('*').eq('project_id', projectId);
    if (error) throw new Error(error.message);
    const rows = (data as ProjectFile[]).filter(row => !row.is_directory);
    return { rows, source: Object.fromEntries(rows.map(row => [row.path, row.content])) };
  };
  const { rows, source } = await read();
  const paths = planVerifiedImport(base, target, source);
  if (!paths.length) return;
  if (sameEngineSource(base, source) && !await checkpoint()) throw new Error('Could not back up the current Code files.');
  const additions = paths.filter(path => !Object.hasOwn(base, path));
  if (additions.length) {
    const { error } = await supabase.from('project_files').insert(additions.map(path => ({
      project_id: projectId, path, content: target[path], is_directory: false, file_type: path.split('.').pop(),
    })));
    if (error) throw new Error(error.message);
  }
  for (const row of rows) {
    if (!paths.includes(row.path)) continue;
    const { data, error } = await supabase.from('project_files')
      .update({ content: target[row.path], updated_at: new Date().toISOString() })
      .eq('project_id', projectId).eq('id', row.id).eq('path', row.path).eq('updated_at', row.updated_at)
      .select('id');
    if (error || data?.length !== 1) throw new Error(error?.message || conflict);
  }
  if (!sameEngineSource((await read()).source, target)) throw new Error(conflict);
}
