import { expect, it } from 'vitest';
import { planVerifiedImport } from './verifiedImport';

it('can resume a partial verified import and protects unrelated edits', () => {
  const base = { a: 'draft', b: 'draft' };
  const next = { a: 'ready', b: 'ready', c: 'new' };
  expect(planVerifiedImport(base, next, base)).toEqual(['a','b','c']);
  expect(planVerifiedImport(base, next, { ...base, a: 'ready', c: 'new' })).toEqual(['b']);
  expect(planVerifiedImport(base, next, next)).toEqual([]);
  for (const current of [{ a: 'draft' }, { ...base, b: 'edited' }, { ...base, d: 'mine' }]) {
    expect(() => planVerifiedImport(base, next, current)).toThrow('source has changed');
  }
  expect(() => planVerifiedImport(base, { a: 'ready' }, base)).toThrow('deletions');
});
