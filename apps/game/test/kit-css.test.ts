import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PIECE_NAMES } from '@cf/art-interface';
import { piecesStyleText, placeholderSheet } from '../src/ui';

describe('the kit stylesheet and the pieces', () => {
  const css = readFileSync(new URL('../src/kit.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const given = new Set([...piecesStyleText(placeholderSheet(), []).matchAll(/--kp-([a-z0-9-]+):/g)].map((match) => match[1]!));
  const worn = new Set([...css.matchAll(/var\(--kp-([a-z0-9-]+)\)/g)].map((match) => match[1]!));
  it('every property the stylesheet reads is one the pieces give', () => {
    expect([...worn].filter((name) => !given.has(name))).toEqual([]);
    expect(worn.size).toBeGreaterThan(PIECE_NAMES.length);
  });
  it('every piece of the shared list is worn somewhere: by the stylesheet, or laid over by a helper', () => {
    const laidOver = ['tile-brackets'];
    const unworn = PIECE_NAMES.filter((name) => !worn.has(name) && !worn.has(`${name}-track`) && !laidOver.includes(name));
    expect(unworn).toEqual([]);
    expect(readFileSync(new URL('../src/screens/kit.ts', import.meta.url), 'utf8')).toContain("skin('tile-brackets')");
  });
});
