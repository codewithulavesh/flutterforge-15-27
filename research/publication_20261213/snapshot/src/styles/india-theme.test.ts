import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const css = readFileSync(resolve(process.cwd(), 'src/styles/forge-brand.css'), 'utf8');
import { describe, expect, it } from 'vitest';

const tokens = Object.fromEntries([...css.matchAll(/--(india-[\w-]+):\s*(#[\da-f]{6})/gi)].map(match => [match[1], match[2]]));
function luminance(hex: string) {
  const channels = hex.slice(1).match(/../g)!.map(part => {
    const value = parseInt(part, 16) / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}
describe('Indian theme readable color pairs', () => {
  it.each([
    ['india-ink', 'india-paper'], ['india-muted', 'india-paper'],
    ['india-ink', 'india-surface'], ['india-muted', 'india-lavender'],
    ['india-indigo', 'india-surface'], ['india-ink', 'india-saffron'],
    ['india-night-text', 'india-night'], ['india-night-muted', 'india-night-surface'],
    ['india-night-muted', 'india-night-raised'], ['india-saffron', 'india-night'],
  ])('%s on %s meets AA normal-text contrast', (foreground, background) => {
    const a = luminance(tokens[foreground]);
    const b = luminance(tokens[background]);
    expect((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toBeGreaterThanOrEqual(4.5);
  });
});
