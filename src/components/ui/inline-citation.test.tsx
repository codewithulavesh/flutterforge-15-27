// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { InlineCitation, splitReplySources } from './inline-citation';

afterEach(cleanup);

describe('splitReplySources', () => {
  it('lifts the engine Sources footer out of the reply', () => {
    const reply = 'Use the image directory.\n\nSources:\n1. Image component — https://nextjs.org/docs/image\n2. Build cache - https://vercel.com/docs/cache';
    expect(splitReplySources(reply)).toEqual({
      text: 'Use the image directory.',
      sources: [
        { kind: 'web', title: 'Image component', url: 'https://nextjs.org/docs/image' },
        { kind: 'web', title: 'Build cache', url: 'https://vercel.com/docs/cache' },
      ],
    });
  });

  it('keeps a reply without a footer untouched', () => {
    expect(splitReplySources('Just prose.')).toEqual({ text: 'Just prose.', sources: [] });
  });

  it('does not strip an incomplete footer while it streams', () => {
    const partial = 'Answer\n\nSources:\n1. Still strea';
    expect(splitReplySources(partial).text).toBe(partial);
  });

  it('deduplicates repeated URLs', () => {
    const { sources } = splitReplySources(
      'Answer\n\nSources:\n1. First — https://example.com/a\n2. Again — https://example.com/a'
    );
    expect(sources).toHaveLength(1);
  });
});

describe('InlineCitation', () => {
  it('labels web sources by hostname and local files by basename', () => {
    render(
      <>
        <InlineCitation source={{ kind: 'web', title: 'Docs', url: 'https://www.nextjs.org/docs' }} />
        <InlineCitation source={{ kind: 'file', path: 'lib/widgets/home_page.dart' }} />
      </>
    );
    expect(screen.getByRole('button', { name: /nextjs\.org/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /home_page\.dart/ })).toBeTruthy();
  });
});
