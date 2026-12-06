import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { importedSpecifiers, scanCode } from '../tools/scan-code.mjs';

/*
 * The game's own page ships only what the game needs. The layout check's page has things of its own (planted faults,
 * the proof of the interface kit with its word list): none of them may be reached from the game's entry, or the
 * bundler carries them into the game's script (a module that makes a catalogue as it loads cannot be shaken out).
 *
 * What is checked: every file reached from an entry by relative imports inside apps/game/src, followed through
 * re-exports. What it cannot see: an import whose specifier is built at run time.
 */
const SRC = fileURLToPath(new URL('../apps/game/src/', import.meta.url));

function reached(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [join(SRC, entry)];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(?:ts|mts|mjs|js)$/.test(file)) continue;
    for (const specifier of importedSpecifiers(scanCode(readFileSync(file, 'utf8')).kept)) {
      if (!specifier.startsWith('.')) continue;
      const base = resolve(dirname(file), specifier.replace(/\?.*$/, ''));
      const found = [base, `${base}.ts`, join(base, 'index.ts')].find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
      if (found !== undefined && found.startsWith(SRC)) queue.push(found);
    }
  }
  return [...seen].map((file) => relative(SRC, file).split('\\').join('/')).sort();
}

describe('what the game\'s entry reaches', () => {
  const game = reached('main.ts');
  const layout = reached('layout-main.ts');
  it('the walk follows the game\'s imports: it reaches the shell, the kit\'s helpers and the stylesheets', () => {
    expect(game).toEqual(expect.arrayContaining(['main.ts', 'screens/shell.ts', 'ui/index.ts', 'ui/kit.ts', 'ui/piece.ts', 'kit.css']));
    expect(game.length).toBeGreaterThan(100);
  });
  it('the game reaches nothing of the layout check: not its faults, not the proof of the kit and its words', () => {
    expect(game.filter((file) => file.startsWith('layoutcheck/') || file.includes('kit-proof') || file === 'layout-main.ts')).toEqual([]);
  });
  it('the layout check\'s page does reach them, so the walk would have seen them', () => {
    expect(layout).toEqual(expect.arrayContaining(['layoutcheck/kit-proof.ts', 'layoutcheck/kit-check.ts', 'layoutcheck/faults.ts']));
  });
  it('the proof\'s words are written in the proof alone', () => {
    const holders = [...new Set([...game, ...layout])].filter((file) => /\.ts$/.test(file) && readFileSync(join(SRC, file), 'utf8').includes('Interface kit proof'));
    expect(holders).toEqual(['layoutcheck/kit-proof.ts']);
  });
});
