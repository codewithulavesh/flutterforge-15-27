import { supabase } from './supabase';
type SourceFile = { path: string; content: string };
export async function isLocalDesktopWorkspace() {
  return typeof window !== 'undefined' && window.flutterforgeDesktop && (await window.flutterforgeDesktop.getInfo()).engine === 'hosted';
}
async function workspaceUrl(projectId: string) {
  const { data } = await supabase.auth.getSession();
  if (!data.session?.user.id) throw new Error('Sign in to open your local workspace.');
  return `/api/desktop/workspace/${encodeURIComponent(`${data.session.user.id}_${projectId}`)}`;
}
export async function readDesktopWorkspace(projectId: string): Promise<SourceFile[] | null> {
  const response = await fetch(await workspaceUrl(projectId));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Could not read the local workspace.');
  return (await response.json()).files;
}
export async function writeDesktopWorkspace(projectId: string, files: SourceFile[]) {
  const response = await fetch(await workspaceUrl(projectId), {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files }),
  });
  if (!response.ok) throw new Error('Could not save the local workspace.');
}
