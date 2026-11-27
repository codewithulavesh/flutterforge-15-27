import { expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { buildProjectZip } from './exportProject';
import type { Project, ProjectFile } from '../types';

vi.mock('../services/supabase', () => ({ supabase: null, isSupabaseConfigured: false }));

it('keeps empty assets and custom platform helpers in the downloadable archive', async () => {
  const project = { id: 'example', name: 'A & B <studio>', platform: 'web' } as Project;
  const files = Object.entries({
    'pubspec.yaml': 'name: example',
    'assets/empty.txt': '',
    'tool/create_platforms.ps1': '# custom',
  }).map(([path, content]) => ({ path, content, is_directory: false }) as ProjectFile);
  const built = await buildProjectZip(project, files);
  const zip = await JSZip.loadAsync(built.blob);
  expect(await zip.file('assets/empty.txt')?.async('string')).toBe('');
  expect(await zip.file('tool/create_platforms.ps1')?.async('string')).toBe('# custom');
  expect(zip.file('tool/create_platforms.sh')).toBeTruthy();
  expect(await zip.file('web/index.html')?.async('string')).toContain('A &amp; B &lt;studio&gt;');
});
