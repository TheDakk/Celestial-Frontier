// Proves the game's planet composers on the art agent's LIVE kits, by hand. The kits' drawings are never on this
// branch, so the gate proves each composer on a test kit only: this is the one proof on the real drawings. Run it
// before any merge that touches a composer and after every redraw of a kit.
// Usage: node tools/check-planet-kit.mjs <artwork>/targets-pending/planet-kits
// It reads the gas kit as it lies and checks, in order:
//   1. every row of the port-check table in the kit's own rules (gas/discovery/zonal.md), at both sizes, and that
//      the table has four rows or more;
//   2. every finished map of a seeded world in the manifest of the kit's own painter (linked from gas/kit.md), by
//      its whole hash;
//   3. the plans: the kit's own generator, run now, still plans what fixtures/art/planet-gas-plans-v1.json records
//      (the gate holds the code to that file), and the code plans each of those seeds as the generator does now;
//   4. the two-pixel rule on the composed maps of seeds 1 to 24, with the measure before the mend, and each tier's
//      drawings' thin pixels (a report for the art agent, never a failure);
//   5. no flicker over a full turn of the composed maps of seeds 1 to 8, at 65 and 129 wide, upright and leaning.
// Then the terran kit, as it lies:
//   6. its drawings are read as its own loader resolves them (the last drawing of a name winning);
//   7. the plans: its generator, run now, still plans what fixtures/art/planet-terran-plans-v1.json records, and the
//      code plans seeds 1 to 60 as the generator does now, every part in full;
//   8. the maps: the surface and the cloud deck of seeds 1 to 12, at both sizes, against the kit's own painter run
//      now, by whole hash;
//   9. the two-pixel rule on those maps, and no flicker over a full turn with the clouds riding and falling behind;
//  10. the kit's published layer hashes (terran/kinds/map-hashes.tsv): these are of its catalogue of kinds and of its
//      hand-assembled reference world, which the game does not compose yet. They are counted and named as NOT
//      COMPOSED, loudly, every run; they do not change the exit.
// Prints a line a check. A check that cannot be made (a file that will not read, a drawing that is missing, an ink
// with no colour) is a difference like any other, and the checks after it are still made. Everything that differs
// is printed again at the end between lines of `!`, and the exit is 1.
// Exit 0: every check was made and holds. Exit 2: usage. Reads only; writes nothing.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatedPlans, generatedTerranMaps, generatedTerranPlans, packGasKit, packTerranKit, planAsGenerated, readPortChecks, readZonalMaps, terranPlanAsGenerated, terranPlanAsRecorded } from './planet-kit-pack.mjs';

// The packages import sibling .ts files without an extension: retry a failed specifier with .ts and /index.ts.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith('.')) throw error;
      for (const candidate of [specifier + '.ts', specifier + '/index.ts']) {
        try { return nextResolve(candidate, context); } catch { /* try the next candidate */ }
      }
      throw error;
    }
  },
});

const kits = process.argv[2];
if (process.argv.length !== 3 || !existsSync(join(kits, 'gas', 'discovery', 'zonal.md'))) {
  console.error('usage: node tools/check-planet-kit.mjs <artwork>/targets-pending/planet-kits   (the kits\' own folder, which holds gas/discovery/zonal.md; not the artwork folder\'s root)');
  process.exit(2);
}
const art = await import('../packages/art-interface/src/index.ts');
const { flicker } = await import('../packages/art-interface/test/planet-support.ts');
const long = (bytes) => createHash('sha256').update(bytes).digest('hex');
const faults = [];
const compared = [];
const say = (line) => console.log(line);
const fault = (line) => { faults.push(line); console.log(`DIFFERENT: ${line}`); };
/** One numbered check: what it throws is a difference, and the checks after it are still made. */
function check(title, body) {
  say(title);
  try {
    const done = body();
    if (done !== undefined) compared.push(done);
  } catch (error) {
    fault(`${title}: could not be checked: ${String(error?.message ?? error).split('\n')[0]}`);
  }
}

let kit;
check('0. the gas kit is read', () => { kit = art.parsePlanetKit(packGasKit(kits)); });
const composed = (seed, width) => art.gasMap(art.gasPlan(seed, kit), kit, width);

check('1. the port-check table of the kit\'s rules', () => {
  const rows = readPortChecks(kits);
  if (rows.length < 4) fault(`the kit's port-check table holds ${rows.length} rows: four or more are expected`);
  for (const row of rows) {
    for (const [width, want] of [[384, row.wide], [192, row.narrow]]) {
      let made;
      try { made = long(composed(row.seed, width).values).slice(0, 16); } catch (error) { made = `nothing (${String(error.message).split('\n')[0]})`; }
      const line = `seed ${row.seed}, ${width} wide: the kit says ${want}, the code composes ${made}`;
      if (made === want) say(`   ${line}: equal`);
      else fault(line);
    }
  }
  return `${rows.length} port-check rows at both sizes`;
});

check('2. the finished maps of the kit\'s own painter', () => {
  const maps = readZonalMaps(kits);
  let equal = 0;
  for (const map of maps) {
    let made;
    try { made = long(composed(map.seed, map.width).values); } catch (error) { made = `nothing (${String(error.message).split('\n')[0]})`; }
    if (made === map.hash) equal++;
    else fault(`seed ${map.seed}, ${map.width} wide: the kit's own painter made ${map.hash}, the code composes ${made}`);
  }
  say(`   ${equal} of ${maps.length} maps equal by whole hash (${new Set(maps.map((map) => map.seed)).size} seeds, both sizes)`);
  if (maps.length < 192) fault(`the painter's manifest holds ${maps.length} maps of seeded worlds: 192 or more are expected`);
  return `${maps.length} painter maps by whole hash`;
});

check('3. the plans', () => {
  const recorded = readFileSync(fileURLToPath(new URL('../fixtures/art/planet-gas-plans-v1.json', import.meta.url)), 'utf8');
  const generated = generatedPlans(kits);
  const [now, then] = [JSON.parse(generated).plans, JSON.parse(recorded).plans];
  const moved = Object.keys(then).filter((seed) => JSON.stringify(now[seed]) !== JSON.stringify(then[seed]));
  if (generated === recorded) say(`   the kit's generator plans all ${Object.keys(then).length} recorded seeds as recorded, byte for byte`);
  else fault(`the kit's generator no longer plans what fixtures/art/planet-gas-plans-v1.json records (${moved.length} of ${Object.keys(then).length} seeds differ${moved.length > 0 ? `: ${moved.slice(0, 8).join(', ')}` : ', or the seeds themselves'}): the gate is holding the code to an older kit`);
  // The kit's generator mixes colour in binary fractions and the code in exact ones: a channel an exact half apart
  // from a byte may differ by one. None of the recorded seeds has such a channel, so here they are held equal.
  const apart = Object.keys(now).filter((seed) => JSON.stringify(planAsGenerated(art.gasPlan(Number(seed), kit), kit)) !== JSON.stringify(now[seed]));
  if (apart.length === 0) say(`   the code plans all ${Object.keys(now).length} of those seeds as the kit's generator does now: colours, ribbons, winds and weather`);
  else fault(`the code's plan differs from the kit's generator on ${apart.length} of ${Object.keys(now).length} seeds: ${apart.slice(0, 8).join(', ')}`);
  return `${Object.keys(now).length} plans, the generator against the record and the code against the generator`;
});

check('4. the two-pixel rule', () => {
  for (const [width, tier] of kit.tiers) {
    const thin = [...tier.values()].filter((grid) => grid.thin > 0);
    say(`   tier ${width}: ${thin.length} of ${tier.size} drawings hold pixels in no like 2 by 2 square (${thin.reduce((sum, grid) => sum + grid.thin, 0)} pixels): a report, not a failure`);
  }
  const sum = { thin: 0, wide: 0, tall: 0, mended: 0, after: 0 };
  for (let seed = 1; seed <= 24; seed++) {
    const plan = art.gasPlan(seed, kit);
    const brush = art.gasBrush(plan, kit, 384);
    sum.thin += art.thinPixels(brush.values, 384, 128, true);
    sum.wide += art.loneRuns(brush.values, 384, 128);
    sum.tall += art.loneRises(brush.values, 384, 128);
    for (const [w, h] of [[384, 128], [192, 64]]) {
      const map = art.gasMap(plan, kit, w);
      if (w === 384) sum.mended += map.mended;
      const left = art.thinPixels(map.values, w, h, true) + art.loneRuns(map.values, w, h) + art.loneRises(map.values, w, h);
      sum.after += left;
      if (left > 0) fault(`seed ${seed}, ${w} wide: the finished map holds ${left} thin pixels or one-pixel runs`);
      if (map.values.some((ink) => ink < 1 || ink > 16)) fault(`seed ${seed}, ${w} wide: the finished map holds an ink that is not 1 to 16`);
    }
  }
  say(`   seeds 1 to 24, 384 by 128, before the mend: ${sum.thin} pixels in no like square, ${sum.wide} one-pixel runs in rows, ${sum.tall} in columns; the mend rewrote ${sum.mended}; after, at both sizes: ${sum.after}`);
  return 'the two-pixel rule on the maps of seeds 1 to 24';
});

check('5. flicker over a full turn', () => {
  for (const [side, width] of [[65, 192], [129, 384]]) {
    let flickers = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const plan = art.gasPlan(seed, kit);
      const layer = { ...art.gasMap(plan, kit, width), colours: plan.swatches };
      for (const tilt of seed <= 2 ? [0, 14, -67] : [[23, 0, 9, -40, 90, 5][seed - 3]]) flickers += flicker(side, layer.w, layer.h, tilt, layer, undefined).flickers;
    }
    if (flickers === 0) say(`   ${side} wide, seeds 1 to 8, upright and leaning: flicker 0`);
    else fault(`${side} wide, seeds 1 to 8: ${flickers} flickers over a full turn`);
  }
  return 'flicker on the maps of seeds 1 to 8 at 65 and 129 wide';
});

let terran;
check('6. the terran kit is read', () => {
  terran = art.parsePlanetKit(packTerranKit(kits));
  for (const [width, tier] of terran.tiers) {
    const thin = [...tier.values()].filter((grid) => grid.thin > 0);
    say(`   tier ${width}: ${tier.size} drawings; ${thin.length} hold pixels in no like 2 by 2 square (${thin.reduce((sum, grid) => sum + grid.thin, 0)} pixels): a report, not a failure`);
  }
  return `the terran kit's ${[...terran.tiers.values()].reduce((sum, tier) => sum + tier.size, 0)} drawings read`;
});

check('7. the terran plans', () => {
  const recorded = readFileSync(fileURLToPath(new URL('../fixtures/art/planet-terran-plans-v1.json', import.meta.url)), 'utf8');
  const generated = generatedTerranPlans(kits);
  const [now, then] = [JSON.parse(generated).plans, JSON.parse(recorded).plans];
  const moved = Object.keys(then).filter((seed) => JSON.stringify(now[seed]) !== JSON.stringify(then[seed]));
  if (generated === recorded) say(`   the kit's generator plans all ${Object.keys(then).length} recorded seeds as recorded, byte for byte`);
  else fault(`the terran kit's generator no longer plans what fixtures/art/planet-terran-plans-v1.json records (${moved.length} of ${Object.keys(then).length} seeds differ${moved.length > 0 ? `: ${moved.slice(0, 8).join(', ')}` : ', or the seeds themselves'}): the gate is holding the code to an older kit`);
  const apart = Object.keys(now).filter((seed) => JSON.stringify(terranPlanAsRecorded(art.terranPlan(Number(seed), terran))) !== JSON.stringify(now[seed]));
  if (apart.length > 0) fault(`the code's terran plan differs from the kit's generator on ${apart.length} of ${Object.keys(now).length} recorded seeds: ${apart.slice(0, 8).join(', ')}`);
  const seeds = Array.from({ length: 60 }, (_, i) => i + 1);
  const whole = JSON.parse(generatedTerranPlans(kits, seeds)).plans;
  const parts = [];
  for (const seed of seeds) {
    const mine = terranPlanAsGenerated(art.terranPlan(seed, terran));
    for (const part of Object.keys(whole[seed])) if (JSON.stringify(mine[part]) !== JSON.stringify(whole[seed][part])) parts.push(`seed ${seed} ${part}`);
  }
  if (parts.length === 0) say(`   the code plans seeds 1 to 60 as the kit's generator does now, every part in full: opening, waterline, chart, shore, strips, drawings and colours`);
  else fault(`the code's terran plan differs from the kit's generator in ${parts.length} parts: ${parts.slice(0, 8).join(', ')}`);
  return `${Object.keys(now).length} recorded terran plans and the plans of seeds 1 to 60 in full`;
});

const terranSeeds = Array.from({ length: 12 }, (_, i) => i + 1);
const terranMapsOf = new Map();
check('8. the terran maps against the kit\'s own painter', () => {
  const want = generatedTerranMaps(kits, terranSeeds);
  const keys = (values) => Buffer.from(Array.from(values, (v) => terran.keys.charCodeAt(v)));
  let [equal, total] = [0, 0];
  for (const seed of terranSeeds) {
    const plan = art.terranPlan(seed, terran);
    for (const width of [384, 192]) {
      let maps;
      try { maps = art.terranMaps(plan, terran, width); } catch (error) { fault(`seed ${seed}, ${width} wide: could not be composed: ${String(error.message).split('\n')[0]}`); total += 2; continue; }
      terranMapsOf.set(`${seed} ${width}`, { maps, plan });
      for (const [layer, values] of [['surface', maps.surface], ['clouds', maps.clouds]]) {
        total++;
        const made = long(keys(values));
        if (made === want[`${seed} ${width} ${layer}`]) equal++;
        else fault(`seed ${seed}, ${width} wide, ${layer}: the kit's own painter makes ${want[`${seed} ${width} ${layer}`]}, the code composes ${made}`);
      }
    }
  }
  say(`   ${equal} of ${total} maps equal by whole hash (seeds 1 to ${terranSeeds.length}, surface and clouds, both sizes)`);
  return `${total} terran maps by whole hash against the kit's painter run now`;
});

check('9. the two-pixel rule and the flicker on the terran maps', () => {
  let all = 0;
  for (const [name, { maps }] of terranMapsOf) {
    // Counted a world: a fault names only the seed and width whose own maps hold it.
    let left = 0;
    for (const layer of [maps.surface, maps.clouds]) left += art.thinPixels(layer, maps.w, maps.h, true) + art.loneRuns(layer, maps.w, maps.h) + art.loneRises(layer, maps.w, maps.h);
    if (left > 0) fault(`terran seed and width ${name}: the finished maps hold ${left} thin pixels or one-pixel runs`);
    all += left;
  }
  say(`   thin pixels and one-pixel runs in the ${2 * terranMapsOf.size} finished maps: ${all}`);
  for (const [side, width] of [[65, 192], [129, 384]]) {
    let flickers = 0;
    for (const [seed, tilt, lag] of [[1, 0, 0], [1, 14, 8], [2, -67, 8], [3, 23, 3], [4, 0, 8]]) {
      const made = terranMapsOf.get(`${seed} ${width}`);
      if (made === undefined) continue;
      const colours = art.terranColours(made.plan, terran);
      flickers += flicker(side, width, made.maps.h, tilt, { w: width, h: made.maps.h, values: made.maps.surface, colours }, { w: width, h: made.maps.h, values: made.maps.clouds, colours }, lag).flickers;
    }
    if (flickers === 0) say(`   ${side} wide, seeds 1 to 4, the clouds riding and falling behind, upright and leaning: flicker 0`);
    else fault(`terran, ${side} wide: ${flickers} flickers over a full turn`);
  }
  return 'the two-pixel rule and the flicker on the terran maps';
});

const notComposed = [];
check('10. the terran kit\'s published layer hashes', () => {
  const lines = readFileSync(join(kits, 'terran', 'kinds', 'map-hashes.tsv'), 'utf8').split('\n').slice(1).filter((line) => line !== '');
  const reference = lines.filter((line) => line.startsWith('reference\t')).length;
  notComposed.push(`${lines.length} published terran layer hashes are NOT COMPOSED by the game: ${reference} of the kit's hand-assembled reference world and ${lines.length - reference} of its catalogue of kinds (${new Set(lines.map((line) => line.split('\t')[0])).size - 1} worlds). The game composes the seeded world of the kit's sixth rules only; the kinds and the reference replay are not built`);
  say(`   ${notComposed[0]}`);
});

if (notComposed.length > 0) console.error(`${'#'.repeat(100)}\n## NOT COMPOSED: ${notComposed.join('; ')}\n${'#'.repeat(100)}`);
if (faults.length > 0) {
  const bar = '!'.repeat(100);
  console.error(`${bar}\n${faults.map((line) => `!! ${line}`).join('\n')}\n${bar}\n${faults.length} checks differ or could not be made: the code does not compose the live kits as the kits say`);
  process.exit(1);
}
say(`every check made holds on the live kits. Compared: ${compared.join('; ')}. Not compared here: the terran kit's published layer hashes (see NOT COMPOSED), the colours of gas seeds beyond those plans, the turning frame's colours, the kit reader's refusals (the gate holds the last three).`);
