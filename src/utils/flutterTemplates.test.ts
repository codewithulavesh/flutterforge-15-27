import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME,
  generateFlutterProjectFiles,
  generateMinimalStarterFiles,
  generateProjectSkillsManifest,
  PROJECT_RECIPES,
} from './flutterTemplates';

const allowedOperations = new Set(['required_paths', 'search', 'index']);

describe('project recipe starter manifest', () => {
  it.each([
    ['minimal starter', generateMinimalStarterFiles('Shop', 'seed', DEFAULT_THEME)],
    ['full project template', generateFlutterProjectFiles('Shop', 'ecommerce', [], DEFAULT_THEME, 'seed')],
  ])('includes a valid flutterforge.skills.json in the %s', (_label, files) => {
    expect(files.find(file => file.path === 'pubspec.yaml')?.content).toContain("flutter_lints: '>=5.0.0 <7.0.0'");
    const manifestFile = files.find(file => file.path === 'flutterforge.skills.json');
    expect(manifestFile?.content).toBe(generateProjectSkillsManifest());
    const manifest = JSON.parse(manifestFile?.content ?? '[]') as typeof PROJECT_RECIPES[number][];
    expect(manifest.length).toBe(3);
    expect(new Set(manifest.map(recipe => recipe.id)).size).toBe(manifest.length);
    expect(new Set(manifest.map(recipe => recipe.operation))).toEqual(allowedOperations);
    for (const recipe of manifest) {
      expect(recipe.id).toMatch(/^[a-zA-Z0-9_-]{1,80}$/);
      expect(recipe.description.length).toBeGreaterThan(0);
      expect(recipe.roles.length).toBeGreaterThan(0);
      if (recipe.operation === 'required_paths') {
        expect(recipe.paths?.length).toBeGreaterThan(0);
        for (const path of recipe.paths ?? []) {
          expect(files.some(file => file.path === path)).toBe(true);
        }
      }
      if (recipe.operation === 'search') expect(recipe.query?.length).toBeGreaterThan(0);
    }
  });
});
