import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('./supabase', () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: { user: { id: 'user-1' } } } })) } } }));
import { readDesktopWorkspace, writeDesktopWorkspace } from './desktopWorkspace';
import { supabase } from './supabase';
beforeEach(() => { vi.restoreAllMocks(); });
it('loads files from account-scoped local storage', async () => {
  const files = [{ path: 'lib/main.dart', content: 'hello' }];
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ files })));
  expect(await readDesktopWorkspace('project-1')).toEqual(files);
  expect(fetchMock).toHaveBeenCalledWith('/api/desktop/workspace/user-1_project-1');
});
it('does not report failed local writes as saved', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 500 }));
  await expect(writeDesktopWorkspace('project-1', [])).rejects.toThrow('Could not save');
});
it('distinguishes a new workspace from a failed read', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(new Response('', { status: 500 }));
  expect(await readDesktopWorkspace('project-1')).toBeNull();
  await expect(readDesktopWorkspace('project-1')).rejects.toThrow('Could not read');
});
it('requires an account before accessing a workspace', async () => {
  vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({ data: { session: null }, error: null });
  await expect(readDesktopWorkspace('project-1')).rejects.toThrow('Sign in');
});
