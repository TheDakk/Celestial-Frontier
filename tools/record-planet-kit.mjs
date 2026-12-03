// Records ONE kit's own plans, which the gate holds the game's planner of that kit to.
// Usage: node tools/record-planet-kit.mjs <gas|terran> <artwork>/targets-pending/planet-kits [re-record]
// gas: into fixtures/art/planet-gas-plans-v1.json, what the kit's generator (plan_for in gas/discovery/zonal.py)
// plans for 31 seeds: 1 to 24, 49 and 96, two seeds past 2^31, and the first two and the last seed past 2^31 that
// open with a rare kind of weather. The game's gasPlan is held to these in the gate
// (packages/art-interface/test/planet-gas-plan.test.ts).
// terran: into fixtures/art/planet-terran-plans-v1.json, what its generator (Landscape in
// terran/sixth/landscape.py) plans for the seeds of TERRAN_PLAN_SEEDS (tools/planet-kit-pack.mjs), the first four
// seeds from 25 on with a rare landmark and the first with no ice at either pole
// (packages/art-interface/test/planet-terran-plan.test.ts).
// Only the named kit's file is ever written: recording one kit cannot move the other's fixture. A file that is
// already as the generator plans is left alone. A file that exists and differs is REFUSED (exit 1) unless the third
// word `re-record` is given: a recorded fixture changes only on Dakk's word.
// A plan is numbers and names: none of the kit's drawings is read or recorded here. The kit is the art agent's, read
// where it lies and never written. Deterministic: running it twice on the same kit writes the same bytes.
// To prove the code on the live kit's drawings, run tools/check-planet-kit.mjs.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatedPlans, generatedTerranPlans } from './planet-kit-pack.mjs';

/** Each kit that is recorded: its fixture's file name, the generator's file the kits folder must hold, and the
 *  generator's plans as the fixture's text. */
const KITS = {
  gas: { file: 'planet-gas-plans-v1.json', needs: ['gas', 'discovery', 'zonal.py'], generated: generatedPlans },
  terran: { file: 'planet-terran-plans-v1.json', needs: ['terran', 'sixth', 'landscape.py'], generated: generatedTerranPlans },
};
const FIXTURES = fileURLToPath(new URL('../fixtures/art', import.meta.url));

/**
 * Records the plans of one kit (`gas` or `terran`) from the kits folder into its own fixture and no other file.
 * Returns a line saying what was done. Throws, with nothing written, when the fixture exists and differs and `again`
 * is not true. `fixtures` (the folder written into) and `generated` (kit name to the function that gives the
 * fixture's text for a kits folder) are the real ones unless given.
 */
export function recordKit(kit, kitsFolder, { again = false, fixtures = FIXTURES, generated = undefined } = {}) {
  if (!Object.hasOwn(KITS, kit)) throw new Error(`the kit to record is gas or terran, not "${kit}"`);
  const text = (generated?.[kit] ?? KITS[kit].generated)(kitsFolder);
  const count = Object.keys(JSON.parse(text).plans).length;
  const path = join(fixtures, KITS[kit].file);
  const name = `fixtures/art/${KITS[kit].file}`;
  if (existsSync(path)) {
    if (readFileSync(path, 'utf8') === text) return `${name} already holds the ${count} ${kit} plans the kit's generator plans now: nothing written`;
    if (!again) throw new Error(`${name} exists and differs from what the kit's generator plans now: nothing written. A recorded fixture changes only on Dakk's word; with it, add the word re-record`);
  }
  writeFileSync(path, text);
  return `recorded ${count} ${kit} plans into ${name}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [kit, kits, word] = process.argv.slice(2);
  const known = Object.hasOwn(KITS, kit ?? '');
  if (process.argv.length < 4 || process.argv.length > 5 || !known || (word !== undefined && word !== 're-record') || !existsSync(join(kits, ...KITS[kit].needs))) {
    console.error(`usage: node tools/record-planet-kit.mjs <gas|terran> <planet-kits-folder> [re-record]   (the folder that holds ${known ? KITS[kit].needs.join('/') : 'gas/discovery/zonal.py and terran/sixth/landscape.py'}; re-record overwrites a fixture that differs, on Dakk's word only)`);
    process.exit(2);
  }
  try {
    console.log(recordKit(kit, kits, { again: word === 're-record' }));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
