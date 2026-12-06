// Records fixtures/current/worldgen-outcomes.json: what the universe generator decides over a long seeded run, as
// hashes (tests/support/worldgen-outcomes.ts says what is read and how). It was recorded while the generator still
// called the engine's own sin, cos, exp, log, atan2, pow and hypot, so the fixture is the generator before the exact
// maths. Recording again writes what the code gives today: that is an edit of an existing fixture.
// Usage: node tools/record-worldgen-outcomes.mjs [--out <file>]
import { registerHooks } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The game's modules import some .ts files with .js specifiers: retry a failed .js specifier as .ts.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (specifier.endsWith('.js')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
      throw error;
    }
  },
});

const { SIZES, CHUNK, worldgenOutcomes } = await import('../tests/support/worldgen-outcomes.ts');
const at = process.argv.indexOf('--out');
const out = at < 0 ? fileURLToPath(new URL('../fixtures/current/worldgen-outcomes.json', import.meta.url)) : process.argv[at + 1];
const { cases, parts } = worldgenOutcomes();
const head = { recordedBy: 'tools/record-worldgen-outcomes.mjs', sizes: SIZES, chunk: CHUNK, cases };
const body = Object.entries(parts).map(([part, hashes]) => `  ${JSON.stringify(part)}: ${JSON.stringify(hashes.join(' '))}`);
writeFileSync(out, ['{', ...Object.entries(head).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)},`), ' "parts": {', body.join(',\n'), ' }', '}', ''].join('\n'));
console.log(`recorded worldgen-outcomes: ${cases} cases, ${Object.keys(parts).length} parts`);
