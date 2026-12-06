// Records what a long run of plain consecutive seeds drew before growth forms (the everything-by-rule stream, step 1)
// into fixtures/art/rule-plants-before-v1.json: for each kingdom, seeds 1 to its count as the game makes them
// (makeGenome(seed, kingdom, 1)), each one's whole recipe and its composed rest pose (and, for fauna, strike) with the
// placeholder catalogue, hashed and rolled up a hundred seeds to a block.
// The file is the "before" of the proof that no animal's recipe or picture changed, and that a plant whose form is
// not loaded is drawn as it was: its hashes were first recorded before any growth form code existed (the commit that
// added the file says at which commit), and the file itself names none, so a re-record carries no false one.
// Usage: node tools/record-rule-plants-hashes.mjs   (no arguments; reads and writes only inside this repository)
// Re-record only on Dakk's word. Deterministic: running it twice writes a byte-identical file.
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { writeFileSync } from 'node:fs';

// The art packages import sibling .ts files without an extension: retry a failed specifier with .ts and /index.ts.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith('.')) throw error;
      const base = specifier.endsWith('.js') ? specifier.slice(0, -3) : specifier;
      for (const candidate of [base + '.ts', base + '/index.ts']) {
        try {
          return nextResolve(candidate, context);
        } catch {
          // try the next candidate
        }
      }
      throw error;
    }
  },
});

const { makeGenome } = await import('@cf/domain-genome');
const { buildRecipe, RENDERER_VERSION } = await import('@cf/art-recipe');
const { compose } = await import('@cf/art-compose');
const { testCatalogue } = await import('@cf/art-testparts');

/** Seeds 1 to this count for each kingdom, and the poses composed for each. */
const RUNS = [
  ['fauna', 20000, ['rest', 'strike']],
  ['flora', 5000, ['rest']],
  ['fungi', 5000, ['rest']],
  ['microbe', 5000, ['rest']],
];
const BLOCK = 100;

const catalogue = testCatalogue();
const runs = [];
for (const [kingdom, seeds, poses] of RUNS) {
  const blocks = [];
  let block = createHash('sha256');
  for (let seed = 1; seed <= seeds; seed++) {
    const recipe = buildRecipe(makeGenome(seed, kingdom, 1), [], catalogue);
    const pictures = poses.map((pose) => {
      const { hash, gaps, contact } = compose(recipe, pose, catalogue);
      return [pose, hash, gaps, contact];
    });
    // One line a seed: the seed, the whole recipe, then each pose's picture hash, gaps and contact point.
    block.update(JSON.stringify([seed, recipe, pictures]) + '\n');
    if (seed % BLOCK === 0 || seed === seeds) {
      blocks.push(block.digest('hex'));
      block = createHash('sha256');
    }
  }
  runs.push({ kingdom, seeds, poses, blocks });
}

const lines = runs.map((r) => `    { "kingdom": ${JSON.stringify(r.kingdom)}, "seeds": ${r.seeds}, "poses": ${JSON.stringify(r.poses)}, "blocks": [\n${r.blocks.map((b) => `      "${b}"`).join(',\n')}\n    ] }`);
const text = `{\n  "rendererVersion": ${RENDERER_VERSION},\n  "catalogue": "art-testparts",\n  "block": ${BLOCK},\n  "runs": [\n${lines.join(',\n')}\n  ]\n}\n`;
writeFileSync(new URL('../fixtures/art/rule-plants-before-v1.json', import.meta.url), text);
console.log(runs.map((r) => `${r.kingdom}: ${r.seeds} seeds, ${r.blocks.length} blocks`).join('; '));
