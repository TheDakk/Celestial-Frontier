// Records the kits' own plans, which the gate holds the game's planners to.
// The gas kit's, into fixtures/art/planet-gas-plans-v1.json: what the kit's generator (plan_for in
// gas/discovery/zonal.py) plans for 31 seeds: 1 to 24, 49 and 96, two seeds past 2^31, and the first two and the
// last seed past 2^31 that open with a rare kind of weather. The game's gasPlan is held to these in the gate
// (packages/art-interface/test/planet-gas-plan.test.ts).
// The terran kit's, into fixtures/art/planet-terran-plans-v1.json: what its generator (Landscape in
// terran/sixth/landscape.py) plans for 1 to 24, two seeds past 2^31, the first four seeds from 25 on with a rare
// landmark and the first with no ice at either pole (packages/art-interface/test/planet-terran-plan.test.ts).
// Usage: node tools/record-planet-kit.mjs <artwork>/targets-pending/planet-kits
// A plan is numbers and names: none of the kit's drawings is read or recorded here. The kit is the art agent's, read
// where it lies and never written.
// Re-record only on Dakk's word once merged. Deterministic: running it twice on the same kit writes the same bytes.
// To prove the code on the live kit's drawings, run tools/check-planet-kit.mjs.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatedPlans, generatedTerranPlans } from './planet-kit-pack.mjs';

const kits = process.argv[2];
if (process.argv.length !== 3 || !existsSync(join(kits, 'gas', 'discovery', 'zonal.py'))) {
  console.error('usage: node tools/record-planet-kit.mjs <planet-kits-folder>   (the folder that holds gas/discovery/zonal.py)');
  process.exit(2);
}
let plans;
let terran;
try {
  plans = generatedPlans(kits);
  terran = generatedTerranPlans(kits);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
writeFileSync(fileURLToPath(new URL('../fixtures/art/planet-gas-plans-v1.json', import.meta.url)), plans);
writeFileSync(fileURLToPath(new URL('../fixtures/art/planet-terran-plans-v1.json', import.meta.url)), terran);
console.log(`recorded ${Object.keys(JSON.parse(plans).plans).length} gas plans into fixtures/art/planet-gas-plans-v1.json and ${Object.keys(JSON.parse(terran).plans).length} terran plans into fixtures/art/planet-terran-plans-v1.json`);
