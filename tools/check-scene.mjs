// Checks a scenery kit (ramps, routes, layers, cuts, water, slots in the scenery kit format) the way the renderer
// will use it. check-pack.mjs runs this on a file whose first directive is `scene`; it can also be run alone.
// Usage: node tools/check-scene.mjs <kit.txt> [more.txt ...]   (each file is one kit, checked on its own)
// Reads only the files given and writes nothing. Exit code 0 only when no kit has an error.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The art packages import sibling .ts files without an extension: retry a failed specifier with .ts and /index.ts.
// (The same hook as tools/check-pack.mjs; it only acts when plain resolution fails.)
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

const { parseSceneKit, composeScene, CUT_SIZE, SCENE_STAGES, SCENE_WIDTH } = await import('@cf/art-scene');
const { BIOME_PROFILE_KEYS_V1 } = await import('@cf/domain-biome-profile');

/** The world seeds each route is composed for, in both stages, to look for a pixel no layer draws. */
export const HOLE_SEEDS = Object.freeze({ first: 1, last: 12 });

/** Whether a text is a scenery kit: its first line that is neither blank nor a comment starts with the word `scene`. */
export function isSceneKitText(text) {
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    return trimmed.split(/\s+/)[0] === 'scene';
  }
  return false;
}

/**
 * The faults of a kit, each as one line; `ok` only when there is none. A kit that does not parse has only its parse
 * error. Otherwise: a biome the game does not have; a ramp no layer and no water band draws in; a place (slot) that
 * neither cut shows; an alternate with no drawn pixel; a route whose scene, composed for the worlds of HOLE_SEEDS in
 * either stage, has a pixel no layer draws.
 */
export function checkSceneKit(text) {
  let kit;
  try {
    kit = parseSceneKit(text);
  } catch (error) {
    return { ok: false, parseError: error instanceof Error ? error.message : String(error), problems: [], summary: null };
  }
  const problems = [];
  if (!BIOME_PROFILE_KEYS_V1.includes(kit.biome)) problems.push(`kit ${kit.biome}: not a biome of the game`);
  const used = new Set();
  let layers = 0;
  let alternates = 0;
  let slots = 0;
  const routeProblems = [];
  for (const route of kit.routes) {
    if (route.water !== null) used.add(route.water.ramp);
    for (const slot of route.slots) {
      slots++;
      const shown = SCENE_STAGES.some((stage) => {
        const [x, y] = route.cuts[stage];
        const [w, h] = CUT_SIZE[stage];
        return slot.x >= x && slot.x < x + w && slot.ground >= y && slot.ground < y + h;
      });
      if (!shown) routeProblems.push(`route ${route.route}: slot ${slot.name} at ${slot.x},${slot.ground} is in neither cut`);
    }
    for (const layer of [...route.layers, ...route.atmosphere]) {
      layers++;
      for (const ramp of layer.ramps) used.add(ramp);
      layer.alternates.forEach((alternate, k) => {
        alternates++;
        if (alternate.pixels.every((v) => v === 0)) routeProblems.push(`route ${route.route}: layer ${layer.name} alternate ${k + 1} draws nothing`);
      });
    }
  }
  for (const ramp of kit.ramps) if (!used.has(ramp.name)) problems.push(`ramp ${ramp.name}: no layer and no water band draws in it`);
  problems.push(...routeProblems);
  // Composed as the game composes it, for the worlds of HOLE_SEEDS: the first world whose scene has an undrawn pixel is named.
  for (const route of kit.routes) {
    for (const stage of SCENE_STAGES) {
      for (let worldSeed = HOLE_SEEDS.first; worldSeed <= HOLE_SEEDS.last; worldSeed++) {
        const { buffer } = composeScene(kit, { worldSeed, regionKey: kit.biome, route: route.route, stage, light: 'day', flora: [] });
        const empty = buffer.pixels.reduce((count, v) => count + (v === 0 ? 1 : 0), 0);
        if (empty === 0) continue;
        problems.push(`route ${route.route} ${stage}: ${empty} empty pixels (world seed ${worldSeed})`);
        break;
      }
    }
  }
  return {
    ok: problems.length === 0, parseError: null, problems,
    summary: { biome: kit.biome, height: kit.height, routes: kit.routes.map((r) => r.route), layers, alternates, ramps: kit.ramps.length, slots },
  };
}

export function formatSceneReport(report) {
  const lines = [`check-scene: ${report.ok ? 'OK' : 'FAILED'}`];
  if (report.parseError !== null) lines.push(`error: ${report.parseError}`);
  for (const problem of report.problems) lines.push(`error: ${problem}`);
  if (report.summary !== null) {
    const s = report.summary;
    lines.push(`summary: kit ${s.biome}, canvas ${SCENE_WIDTH}x${s.height}, routes ${s.routes.join(' ')}, ${s.layers} layers, ${s.alternates} alternates, ${s.ramps} ramps, ${s.slots} slots`);
  }
  return lines.join('\n') + '\n';
}

/** Checks each kit text and prints its report; true when every kit is OK. */
export function runSceneChecks(texts) {
  let ok = true;
  for (const text of texts) {
    const report = checkSceneKit(text);
    process.stdout.write(formatSceneReport(report));
    ok = ok && report.ok;
  }
  return ok;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error('usage: node tools/check-scene.mjs <kit.txt> [more.txt ...]');
    process.exit(2);
  }
  let texts;
  try {
    texts = files.map((f) => readFileSync(f, 'utf8'));
  } catch (error) {
    console.error(`check-scene: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
  process.exit(runSceneChecks(texts) ? 0 : 1);
}
