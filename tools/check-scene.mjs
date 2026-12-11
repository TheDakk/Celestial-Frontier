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

const { readSceneKit, CUT_SIZE, SCENE_STAGES, SCENE_WIDTH, STANDS_ON, SLOT_KINDS } = await import('@cf/art-scene');
const { BIOME_PROFILES_V1, BIOME_PROFILE_KEYS_V1 } = await import('@cf/domain-biome-profile');
const { BIOME_SETS } = await import('@cf/domain-strays');
const { landingSceneRoute } = await import('@cf/domain-landing');
const { regionAtmosphere } = await import('../apps/game/src/scenery/profile.ts');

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
 * The places a route needs in each cut, by kind: what the legacy game stands in such a scene. Three creatures and two
 * plants on land (13574, 13589) and one creature on a phone; up to two swimmers (12050, 12310), flyers (12571), two
 * more of the herd (12084), a settlement (11995) with its road (12384), a titan (12610; on a deck 12961); on a deck
 * two flyers (13580), the three plants of the floating garden (12907) and the storm spot (12784). The reef and the
 * deep also hold the sea floor's own life, which this game stands (an improvement: the legacy game drew its corals by
 * code): two creatures' places on the floor and one plant's, and one creature's on a phone.
 */
export const SLOT_NEEDS = Object.freeze({
  land: { wide: { ground: 3, flora: 2, air: 1, herd: 2, settlement: 1, titan: 1, road: 1 }, tall: { ground: 1, flora: 1 } },
  island: { wide: { ground: 3, flora: 1, water: 2, air: 1, settlement: 1, titan: 1 }, tall: { ground: 1 } },
  reef: { wide: { water: 2, ground: 2, flora: 1 }, tall: { water: 1, ground: 1 } },
  abyss: { wide: { water: 2, ground: 2, flora: 1 }, tall: { water: 1, ground: 1 } },
  deck: { wide: { air: 2, flora: 3, titan: 1, spot: 1 }, tall: { air: 1 } },
});
/** The layer that draws each of the legacy game's region effects. */
const EFFECT_LAYER = Object.freeze({ mist: 'mist', ash: 'drift', embers: 'drift', steam: 'steam', 'acid-halo': 'halo', shimmer: 'shimmer' });
/** The side of the square of single pixels, alternating between two values, that is reported as a dot mesh. */
export const DITHER_SIDE = 4;

/** The type of world whose biome set holds the key, or undefined. */
const worldTypeOf = (biome) => Object.keys(BIOME_SETS).find((type) => BIOME_SETS[type].some((row) => row.k === biome));

/** 1 where the alternate draws a canvas pixel, drawn `drift` right of its written place. */
function coverage(layer, alt, drift, height) {
  const mask = new Uint8Array(SCENE_WIDTH * height);
  const left = alt.x + drift;
  const top = layer.line - (alt.h - 1);
  const from = layer.repeat ? 0 : Math.max(0, left);
  const to = layer.repeat ? SCENE_WIDTH : Math.min(SCENE_WIDTH, left + alt.w);
  for (let ay = 0; ay < alt.h; ay++) {
    const y = top + ay;
    if (y < 0 || y >= height) continue;
    for (let x = from; x < to; x++) {
      const ax = (((x - left) % alt.w) + alt.w) % alt.w;
      if (alt.pixels[ay * alt.w + ax] !== 0) mask[y * SCENE_WIDTH + x] = 1;
    }
  }
  return mask;
}
/** 1 where the layer draws a canvas pixel whichever alternate a world picks and wherever it drifts. */
function alwaysDrawn(layer, height) {
  const mask = new Uint8Array(SCENE_WIDTH * height).fill(1);
  for (const alt of layer.alternates) {
    for (let drift = 0; drift <= layer.drift; drift++) {
      const drawn = coverage(layer, alt, drift, height);
      for (let i = 0; i < mask.length; i++) mask[i] &= drawn[i];
    }
  }
  return mask;
}
const inCut = (route, stage, x, y) => {
  const [cx, cy] = route.cuts[stage];
  const [w, h] = CUT_SIZE[stage];
  return x >= cx && x < cx + w && y >= cy && y < cy + h;
};
const inSomeCut = (route, x, y) => SCENE_STAGES.some((stage) => inCut(route, stage, x, y));

/** The first square of DITHER_SIDE by DITHER_SIDE single pixels alternating between two values, as [column, row] of the drawing, or null. */
function ditherAt(layer, alt) {
  const at = (x, y) => alt.pixels[y * alt.w + (layer.repeat ? x % alt.w : x)];
  const across = layer.repeat ? alt.w : alt.w - DITHER_SIDE + 1;
  for (let y = 0; y + DITHER_SIDE <= alt.h; y++) {
    for (let x = 0; x < across; x++) {
      const a = at(x, y);
      const b = at(x + 1, y);
      if (a === b) continue;
      let mesh = true;
      for (let j = 0; j < DITHER_SIDE && mesh; j++) for (let i = 0; i < DITHER_SIDE && mesh; i++) mesh = at(x + i, y + j) === ((i + j) % 2 === 0 ? a : b);
      if (mesh) return [x, y];
    }
  }
  return null;
}

/**
 * The faults of a kit, each as one line that says what is wrong, where, and what is allowed; `ok` only when there is
 * none. A kit that cannot be read has its reading faults (all of them) and nothing else. Otherwise, of the whole kit:
 * a biome the game does not have; no route for the landing the game makes in that biome; a ramp nothing draws in. Of
 * each route: a route the game never lands on in that biome; no horizon where the sky has bodies; fewer places of a kind in a cut than the game stands there; a place
 * neither cut shows; a place that is not on its layer in some alternate; a layer the world's state or the region's air
 * needs and the route lacks; growth drawn in a ramp another layer uses; a ramp shown bare in a ramp growth draws in; an alternate that draws nothing, is never seen, repeats another, or is shaded with a dot
 * mesh; a water band wholly under the ground; a pixel of either cut that some world would leave undrawn (every
 * alternate at every place it can drift to, not a sample).
 * `info` lines are not faults: an air layer the game does not show in that biome, which nothing draws today.
 */
export function checkSceneKit(text) {
  const read = readSceneKit(text);
  if (read.kit === null) return { ok: false, parseErrors: [...read.faults], problems: [], info: [], summary: null };
  const kit = read.kit;
  const problems = [];
  const info = [];
  const known = BIOME_PROFILE_KEYS_V1.includes(kit.biome);
  const type = worldTypeOf(kit.biome);
  if (!known || type === undefined) problems.push(`kit ${kit.biome}: not a biome of the game (the 43 keys: ${BIOME_PROFILE_KEYS_V1.join(', ')})`);
  const held = kit.routes.map((r) => r.route);
  if (known && type !== undefined) {
    const asked = landingSceneRoute(type, kit.biome);
    if (!held.includes(asked)) problems.push(`kit ${kit.biome}: the game lands in ${kit.biome} on the ${asked} route, and the kit has no ${asked} route (it has ${held.join(', ')})`);
    for (const route of held) if (route !== asked) problems.push(`route ${route}: the game never lands in ${kit.biome} on this route (it lands on ${asked}): it would never be shown; a kit holds the one route of its biome`);
  }
  const used = new Set();
  let layers = 0;
  let alternates = 0;
  let slots = 0;
  const routeProblems = [];
  for (const route of kit.routes) {
    const say = (message) => routeProblems.push(`route ${route.route}: ${message}`);
    const every = [...route.layers, ...route.covers, ...route.waterStates, ...route.atmosphere];
    const has = (name) => every.some((layer) => layer.name === name);
    const base = (name) => route.layers.find((layer) => layer.name === name);
    if (route.water !== null) used.add(route.water.ramp);
    slots += route.slots.length;

    // What the route must hold.
    if (route.horizon === null && (route.route === 'land' || route.route === 'island' || route.route === 'deck')) {
      say(`no horizon: write horizon=<row> on the route line, the row where the sky meets the ${route.route === 'deck' ? 'cloud deck' : route.route === 'island' ? 'sea' : 'land'}; the sun, the moons, a ring and an aurora are placed above it`);
    }
    if (route.route === 'island' && route.water === null) say('no water band: the island route is the shore and the sea');
    for (const stage of SCENE_STAGES) {
      const needs = { ...SLOT_NEEDS[route.route][stage], ...(route.route === 'land' && stage === 'wide' && route.water !== null ? { water: 1 } : {}) };
      for (const kind of SLOT_KINDS) {
        const need = needs[kind] ?? 0;
        const got = route.slots.filter((slot) => slot.kind === kind && inCut(route, stage, slot.x, slot.ground)).length;
        if (got < need) say(`${got} ${kind} slot${got === 1 ? ' is' : 's are'} in the ${stage} cut and the game stands ${need} there: add ${need - got}`);
      }
    }
    for (const slot of route.slots) {
      if (!inSomeCut(route, slot.x, slot.ground)) say(`slot ${slot.name} at ${slot.x},${slot.ground} is in neither cut`);
      // On a deck a plant floats: the floating garden stands on no layer.
      const layer = STANDS_ON[slot.kind] === null || (slot.kind === 'flora' && route.route === 'deck') ? undefined : base(STANDS_ON[slot.kind]);
      if (layer === undefined) continue;
      const missing = layer.alternates.findIndex((alt) => {
        for (let drift = 0; drift <= layer.drift; drift++) if (coverage(layer, alt, drift, kit.height)[slot.ground * SCENE_WIDTH + slot.x] === 0) return true;
        return false;
      });
      if (missing >= 0) say(`${slot.kind} slot ${slot.name} at ${slot.x},${slot.ground} is not on the ${layer.name} layer in alternate ${missing + 1}: nothing is drawn there, so what stands there would float; every alternate of ${layer.name} draws that pixel`);
    }
    const shore = route.route === 'land' || route.route === 'island';
    const growths = route.covers;
    // A bare line changes the place only where the ground is drawn in its ramp.
    const bared = Object.keys(kit.bare).some((ramp) => base('ground')?.ramps.includes(ramp));
    if (known && shore && BIOME_PROFILES_V1[kit.biome].flora.length > 0 && growths.length === 0 && !bared) {
      say(`nothing changes on a world with no plant life: ${kit.biome} has plants, and a lifeless world shows the place bare; draw the plants in far-growth, middle-growth, near-growth or frame-growth, or give the ground's grass a bare line (bare <ramp> <ramp>)`);
    }
    // Growth draws in ramps of its own, so the game can turn a world's leaf colour without touching rock or water.
    const others = [...route.layers, ...route.waterStates, ...route.atmosphere];
    for (const growth of growths) {
      for (const ramp of growth.ramps) {
        const sharer = Object.hasOwn(kit.bare, ramp) ? undefined : route.water?.ramp === ramp ? 'the water band' : others.find((layer) => layer.ramps.includes(ramp))?.name;
        if (sharer !== undefined) say(`layer ${growth.name} draws in ramp ${ramp}, which ${sharer === 'the water band' ? sharer : `layer ${sharer}`} also draws in: growth has ramps of its own, so a world's leaf colour can be turned without touching the rest`);
      }
    }
    for (const [from, to] of Object.entries(kit.bare)) {
      const growth = growths.find((layer) => layer.ramps.includes(to));
      if (growth !== undefined) say(`bare ${from} ${to}: layer ${growth.name} draws in ramp ${to}, and a world with no plant life has no growth: show ${from} as a ramp of the bare place`);
    }
    const effects = known ? regionAtmosphere(kit.biome, route.route) : [];
    for (const effect of effects) if (!has(EFFECT_LAYER[effect])) say(`no ${EFFECT_LAYER[effect]} layer: the game shows ${effect} in ${kit.biome}`);
    if (route.route === 'abyss' && !has('shafts')) say('no shafts layer: the deep always has its shafts of light');
    if (known) {
      const shown = new Set([...effects.map((effect) => EFFECT_LAYER[effect]), ...(route.route === 'abyss' ? ['shafts'] : [])]);
      for (const layer of route.atmosphere) if (!shown.has(layer.name)) info.push(`route ${route.route}: layer ${layer.name}: the game does not show it in ${kit.biome} on this route, so nothing draws this layer today`);
    }
    if (route.route === 'land' && route.water !== null) {
      for (const name of ['ice', 'dry']) if (!has(name)) say(`no ${name} layer: the band is ${name === 'ice' ? 'ice on a world whose water is frozen' : 'a dry bed on a world with no water'}`);
    }

    // Each drawing.
    for (const layer of every) {
      layers++;
      for (const ramp of layer.ramps) used.add(ramp);
      const top = (alt) => layer.line - (alt.h - 1);
      layer.alternates.forEach((alt, k) => {
        alternates++;
        const name = `layer ${layer.name} alternate ${k + 1}`;
        if (alt.pixels.every((v) => v === 0)) { say(`${name} draws nothing`); return; }
        const rowsSeen = SCENE_STAGES.filter((stage) => top(alt) < route.cuts[stage][1] + CUT_SIZE[stage][1] && layer.line >= route.cuts[stage][1]);
        let unseenAt = -1;
        for (let drift = 0; drift <= layer.drift && unseenAt < 0 && !layer.repeat; drift++) {
          const left = alt.x + drift;
          if (!rowsSeen.some((stage) => left < route.cuts[stage][0] + CUT_SIZE[stage][0] && left + alt.w > route.cuts[stage][0])) unseenAt = drift;
        }
        if (rowsSeen.length === 0 || unseenAt >= 0) {
          say(`${name} is outside both cuts${unseenAt > 0 ? ` when it drifts ${unseenAt}` : ''} (columns ${alt.x + Math.max(unseenAt, 0)} to ${alt.x + Math.max(unseenAt, 0) + alt.w - 1}, rows ${top(alt)} to ${layer.line}): it is never seen; the wide cut is columns ${route.cuts.wide[0]} to ${route.cuts.wide[0] + CUT_SIZE.wide[0] - 1}, rows ${route.cuts.wide[1]} to ${route.cuts.wide[1] + CUT_SIZE.wide[1] - 1}`);
        }
        const mesh = ditherAt(layer, alt);
        if (mesh !== null) say(`${name}: a mesh of single pixels at column ${mesh[0]}, row ${mesh[1]} of the drawing: shade with solid stepped clusters, never dots or a checker`);
        if (route.layers.includes(layer)) {
          const twin = layer.alternates.findIndex((other, j) => j < k && other.w === alt.w && other.h === alt.h && other.x === alt.x && other.pixels.every((v, i) => v === alt.pixels[i]));
          if (twin >= 0) say(`layer ${layer.name} alternates ${twin + 1} and ${k + 1} are the same drawing: each alternate is a different view`);
        }
      });
    }

    // What every world shows: a pixel some layer draws whichever alternate is picked and wherever it drifts.
    const always = new Map(route.layers.map((layer) => [layer.name, alwaysDrawn(layer, kit.height)]));
    const behind = ['sky', 'far', 'middle', 'near'].map((name) => always.get(name));
    const ground = base('ground');
    const drawnAlways = (i) => [...always.values()].some((mask) => mask !== undefined && mask[i] === 1);
    const band = route.water;
    const mirrored = (x, y) => band !== null && y >= band.y0 && y <= band.y1 && behind.some((mask) => mask !== undefined && mask[(band.y0 - 1 - (y - band.y0)) * SCENE_WIDTH + x] === 1);
    for (const stage of SCENE_STAGES) {
      const [cx, cy] = route.cuts[stage];
      const [w, h] = CUT_SIZE[stage];
      let empty = 0;
      let first = null;
      // The sky is the layer that fills a scene: the first of its alternates that leaves the pixel open is named.
      const open = (x, y) => {
        const sky = base('sky');
        const k = sky === undefined ? -1 : sky.alternates.findIndex((alt) => coverage(sky, alt, 0, kit.height)[y * SCENE_WIDTH + x] === 0);
        return k < 0 ? '' : `; sky alternate ${k + 1} leaves it open`;
      };
      for (let y = cy; y < cy + h; y++) {
        for (let x = cx; x < cx + w; x++) {
          if (drawnAlways(y * SCENE_WIDTH + x) || mirrored(x, y)) continue;
          empty++;
          first ??= [x, y];
        }
      }
      if (empty > 0) say(`${stage} cut: ${empty} pixels that some world would show empty, the first at column ${first[0]}, row ${first[1]} of the canvas${open(first[0], first[1])}: no layer draws it in every alternate and at every drift`);
    }
    if (band !== null && ground !== undefined) {
      ground.alternates.forEach((alt, k) => {
        const drawn = coverage(ground, alt, 0, kit.height);
        let shows = false;
        for (let y = band.y0; y <= band.y1 && !shows; y++) for (let x = 0; x < SCENE_WIDTH && !shows; x++) shows = drawn[y * SCENE_WIDTH + x] === 0 && inSomeCut(route, x, y);
        if (!shows) say(`the water band (rows ${band.y0} to ${band.y1}) is wholly under the ground layer in alternate ${k + 1}: nothing of it shows; leave the water see-through in the ground`);
      });
      const groundAlways = always.get('ground');
      for (const state of route.waterStates) {
        state.alternates.forEach((alt, k) => {
          const drawn = coverage(state, alt, 0, kit.height);
          let open = 0;
          let first = null;
          for (let y = band.y0; y <= band.y1; y++) {
            for (let x = 0; x < SCENE_WIDTH; x++) {
              const i = y * SCENE_WIDTH + x;
              if (drawn[i] === 1 || groundAlways[i] === 1 || !inSomeCut(route, x, y)) continue;
              open++;
              first ??= [x, y];
            }
          }
          if (open > 0) say(`layer ${state.name} alternate ${k + 1} leaves ${open} pixels of the water band undrawn, the first at column ${first[0]}, row ${first[1]} of the canvas: it covers the whole band the cuts show`);
        });
      }
    }
  }
  for (const ramp of kit.ramps) if (!used.has(ramp.name)) problems.push(`ramp ${ramp.name}: no layer and no water band draws in it`);
  problems.push(...routeProblems);
  return {
    ok: problems.length === 0, parseErrors: [], problems, info,
    summary: { biome: kit.biome, height: kit.height, routes: held, layers, alternates, ramps: kit.ramps.length, slots },
  };
}

export function formatSceneReport(report) {
  const lines = [`check-scene: ${report.ok ? 'OK' : 'FAILED'}`];
  for (const fault of report.parseErrors) lines.push(`error: ${fault}`);
  for (const problem of report.problems) lines.push(`error: ${problem}`);
  for (const note of report.info) lines.push(`info: ${note}`);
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
