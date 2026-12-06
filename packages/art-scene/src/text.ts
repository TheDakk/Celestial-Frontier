/*
 * The scenery kit text format, version 3. One kit a file; a line is a directive or a row of pixels; `#` starts a
 * comment line; a blank line ends an alternate.
 *
 *   scene <biome> height=<canvas rows, 400 to 1024>
 *   ramp <name> <day|dusk|night|storm|snow> <RRGGBB> <RRGGBB> <RRGGBB> <RRGGBB> dark to light; every ramp needs all five lights
 *   bare <ramp> <ramp>                                                          on a world with no plant life the first is shown as the second, but for the snow light
 *   route <land|island|reef|abyss|deck> wide=<x>,<y> tall=<x>,<y> [horizon=<row>]
 *   water <first row> <last row> <ramp>                                         at most one a route
 *   slot <name> <flora|ground|water|air|herd|settlement|titan|road|spot|shore> <x> <ground>
 *   layer <name> line=<y> repeat=<0|1> ramps=<name>[,<name>...] [drift=<pixels>]
 *   alt [x=<column>]
 *   <rows of pixels, one character each as in the part format: . is 0, 1-9 then a-s are 10-28>
 *
 * A `shore` slot is of the land and the island routes: a place on the near bank's waterline, inside the water band.
 * An `air` slot is above the horizon, or inside the water band: a flyer low over the water.
 *
 * Ramps and bare lines come before the first route. A pixel value 1-4 is the first ramp the layer names, 5-8 the
 * second, and so on. Every fault of a kit is found in one reading, each with its line, what is wrong and what is allowed.
 */
import { PIXEL_CHARS } from '@cf/art-format';
import {
  ATMOSPHERE_LAYERS, CUT_SIZE, GROWTH_LAYERS, MAX_LAYER_RAMPS, MAX_SCENE_RAMPS, MIN_ALTERNATES, SCENE_LAYERS, SCENE_LIGHTS, SCENE_MAX_HEIGHT,
  SCENE_MIN_HEIGHT, SCENE_ROUTES, SCENE_STAGES, SCENE_WIDTH, SLOT_KINDS, WATER_STATE_LAYERS,
} from './types';
import type {
  SceneAlternate, SceneKit, SceneLayer, SceneLayerName, SceneLight, SceneRamp, SceneRoute, SceneRouteKit, SceneSlot, SceneStage, SceneWater, SlotKind,
} from './types';

const DIRECTIVES = new Set(['scene', 'ramp', 'bare', 'route', 'water', 'slot', 'layer', 'alt']);
const NAME = /^[A-Za-z0-9_-]+$/;
const RESERVED_NAMES: readonly string[] = ['__proto__', 'constructor', 'prototype'];
const COVER_LAYERS: readonly string[] = [...GROWTH_LAYERS];
const LAYER_NAMES: readonly string[] = [...SCENE_LAYERS, ...COVER_LAYERS, ...WATER_STATE_LAYERS, ...ATMOSPHERE_LAYERS];
const isBase = (name: string): boolean => (SCENE_LAYERS as readonly string[]).includes(name);
/** The base layer a growth layer lies on. */
const baseOf = (cover: string): string => cover.slice(0, cover.lastIndexOf('-'));
const hex = (colour: number): string => colour.toString(16).padStart(6, '0');
/** How light a colour is, in whole numbers: the usual weights of red, green and blue. */
const lightness = (c: number): number => 299 * ((c >>> 16) & 255) + 587 * ((c >>> 8) & 255) + 114 * (c & 255);

/** Every fault of a kit that could not be read, one a line of the message and one an entry of `faults`. */
export class SceneKitError extends Error {
  readonly faults: readonly string[];
  constructor(faults: readonly string[]) {
    super(faults.join('\n'));
    this.name = 'SceneKitError';
    this.faults = faults;
  }
}

function checkName(name: string | undefined, line: number, what: string): string {
  if (name === undefined || !NAME.test(name) || RESERVED_NAMES.includes(name)) {
    throw new Error(`line ${line}: '${String(name)}' is not a ${what} name: use letters, digits, _ and -`);
  }
  return name;
}
function int(s: string | undefined, line: number, what: string): number {
  if (s === undefined || !/^-?\d{1,6}$/.test(s)) throw new Error(`line ${line}: ${what} is '${String(s)}': write a whole number`);
  return parseInt(s, 10);
}
function colour(s: string | undefined, line: number): number {
  if (s === undefined || !/^[0-9a-fA-F]{6}$/.test(s)) throw new Error(`line ${line}: '${String(s)}' is not a colour: write six hex digits, as in 3c6eaa`);
  return parseInt(s, 16);
}
function light(s: string | undefined, line: number): SceneLight {
  if (!(SCENE_LIGHTS as readonly string[]).includes(s as string)) throw new Error(`line ${line}: unknown light '${String(s)}': the lights are ${SCENE_LIGHTS.join(', ')}`);
  return s as SceneLight;
}
/** `key=value` tokens as a map: only the allowed keys, each at most once, and every required key. */
function options(tokens: readonly string[], line: number, word: string, required: readonly string[], optional: readonly string[] = []): Map<string, string> {
  const m = new Map<string, string>();
  const takes = [...required, ...optional].join(', ');
  for (const t of tokens) {
    const eq = t.indexOf('=');
    const key = eq <= 0 ? t : t.slice(0, eq);
    if (eq <= 0 || !(required.includes(key) || optional.includes(key))) throw new Error(`line ${line}: ${word} does not take '${key}': it takes ${takes}`);
    if (m.has(key)) throw new Error(`line ${line}: ${word} has ${key} twice`);
    m.set(key, t.slice(eq + 1));
  }
  for (const key of required) if (!m.has(key)) throw new Error(`line ${line}: ${word} needs ${key}= (it takes ${takes})`);
  return m;
}

interface OpenAlternate { line: number; x: number; w: number; h: number; data: number[] }
interface OpenLayer { name: SceneLayerName; line: number; at: number; repeat: boolean; drift: number; ramps: string[]; alternates: SceneAlternate[] }
interface OpenRoute {
  route: SceneRoute; line: number; cuts: Record<SceneStage, readonly [number, number]>; horizon: number | null; water: SceneWater | null;
  slots: SceneSlot[]; slotLines: number[]; layers: Map<string, SceneLayer>; layerLines: Map<string, number>;
}

/** Reads a kit's text: the kit, or every fault found in it. A line whose route or layer line was faulty is not read. */
export function readSceneKit(text: string): { kit: SceneKit; faults: readonly [] } | { kit: null; faults: readonly string[] } {
  const faults: string[] = [];
  let head: { biome: string; height: number } | undefined;
  let headFaulted = false;
  const rampOrder: string[] = [];
  /** `tried`: the lights a line was written for, read or not, so a faulty line is one fault and not also a missing light. */
  const rampLights = new Map<string, { line: number; tried: Set<string>; lights: Partial<Record<SceneLight, readonly [number, number, number, number]>> }>();
  const bare: Record<string, string> = Object.create(null) as Record<string, string>;
  const bareLines: [string, string, number][] = [];
  const routes: SceneRouteKit[] = [];
  const seenRoutes = new Set<string>();
  let route: OpenRoute | undefined;
  let layer: OpenLayer | undefined;
  let alt: OpenAlternate | undefined;
  /** Lines are passed over until the next line of this kind: after a faulty route line, a faulty layer line or a faulty alt line. */
  let skip: 'route' | 'layer' | 'alt' | null = null;

  const where = (): string => `route ${route?.route} layer ${layer?.name} alternate ${(layer?.alternates.length ?? 0) + 1}`;
  const height = (): number => head?.height ?? SCENE_MIN_HEIGHT;

  const closeAlt = (): void => {
    if (route && layer && alt) {
      const at = `${where()} line ${alt.line}`;
      if (alt.h === 0) faults.push(`${at}: the alternate has no rows of pixels`);
      else {
        const reach = alt.x + layer.drift + alt.w;
        if (!layer.repeat && reach > SCENE_WIDTH) {
          faults.push(`${at}: it starts at column ${alt.x}, is ${alt.w} wide${layer.drift > 0 ? ` and drifts up to ${layer.drift}` : ''}: it would end at column ${reach - 1}, past the canvas (columns 0 to ${SCENE_WIDTH - 1})`);
        }
        if (alt.h > layer.at + 1) faults.push(`${at}: it is ${alt.h} rows tall and its last row lands on row ${layer.at}: ${alt.h - layer.at - 1} rows would be above the canvas`);
      }
      layer.alternates.push({ w: Math.max(alt.w, 1), h: Math.max(alt.h, 1), x: alt.x, pixels: alt.h === 0 ? new Uint8Array(1) : Uint8Array.from(alt.data) });
    }
    alt = undefined;
  };
  const closeLayer = (): void => {
    closeAlt();
    if (route && layer) {
      const needs = isBase(layer.name) ? MIN_ALTERNATES : 1;
      if (layer.alternates.length < needs) faults.push(`route ${route.route}: layer ${layer.name} has ${layer.alternates.length} alternates, needs ${needs}`);
      route.layers.set(layer.name, { name: layer.name, line: layer.at, repeat: layer.repeat, drift: layer.drift, ramps: layer.ramps, alternates: layer.alternates });
      route.layerLines.set(layer.name, layer.line);
    }
    layer = undefined;
  };
  const closeRoute = (): void => {
    closeLayer();
    if (route) {
      const held = route.layers;
      const r = route;
      for (const name of SCENE_LAYERS) if (!held.has(name)) faults.push(`route ${r.route}: no layer ${name} (every route has ${SCENE_LAYERS.join(', ')})`);
      for (const name of COVER_LAYERS) {
        const cover = held.get(name);
        const base = held.get(baseOf(name));
        if (!cover || !base) continue;
        if (cover.alternates.length !== base.alternates.length) {
          faults.push(`route ${r.route} line ${r.layerLines.get(name)}: layer ${name} has ${cover.alternates.length} alternates and ${base.name} has ${base.alternates.length}: alternate n of ${name} is drawn over alternate n of ${base.name}, so there is one for each`);
        }
        if (cover.drift !== 0) faults.push(`route ${r.route} line ${r.layerLines.get(name)}: layer ${name} has a drift of its own: it moves with ${base.name}, so leave drift= out`);
      }
      const ground = held.get('ground');
      if (ground && ground.drift !== 0) faults.push(`route ${r.route} line ${r.layerLines.get('ground')}: the ground layer drifts: plants and creatures stand on it at fixed places, so leave drift= out`);
      const banked = r.route === 'land' || r.route === 'island';
      r.slots.forEach((slot, i) => {
        if (slot.kind === 'shore' && !banked) faults.push(`line ${r.slotLines[i]}: shore slot ${slot.name} is on route ${r.route}: a shore place is on a bank, and only the land and the island routes have one`);
      });
      if (r.water) {
        const { y0, y1 } = r.water;
        r.slots.forEach((slot, i) => {
          const inBand = slot.ground >= y0 && slot.ground <= y1;
          if (slot.kind !== 'water' && slot.kind !== 'air' && slot.kind !== 'shore' && inBand) faults.push(`line ${r.slotLines[i]}: ${slot.kind} slot ${slot.name} stands on row ${slot.ground}, inside the water band (rows ${y0} to ${y1}): only a water slot, a shore slot or an air slot low over the water is in the band`);
          if ((slot.kind === 'water' || slot.kind === 'shore') && !inBand && banked) faults.push(`line ${r.slotLines[i]}: ${slot.kind} slot ${slot.name} is on row ${slot.ground}, outside the water band (rows ${y0} to ${y1}): ${slot.kind === 'water' ? 'a swimmer of this route is in the band' : 'a shore place is on the waterline, in the band'}`);
        });
      } else {
        r.slots.forEach((slot, i) => {
          if ((slot.kind === 'water' || slot.kind === 'shore') && banked) faults.push(`line ${r.slotLines[i]}: ${slot.kind} slot ${slot.name} needs a water band, and route ${r.route} has none`);
        });
        for (const name of WATER_STATE_LAYERS) if (held.has(name)) faults.push(`route ${r.route} line ${r.layerLines.get(name)}: layer ${name} is drawn in place of the water band, and the route has none`);
      }
      if (r.horizon !== null) {
        const row = r.horizon;
        const band = r.water;
        r.slots.forEach((slot, i) => {
          // Below the horizon a flyer has the land behind it, but for one low over the water: inside the band.
          const overWater = band !== null && slot.ground >= band.y0 && slot.ground <= band.y1;
          if (slot.kind === 'air' && slot.ground >= row && !overWater) faults.push(`line ${r.slotLines[i]}: air slot ${slot.name} is on row ${slot.ground}, at or below the horizon (row ${row})${band === null ? '' : ` and outside the water band (rows ${band.y0} to ${band.y1})`}: a flyer is in the sky${band === null ? '' : ', or low over the water'}`);
        });
      }
      const pickLayers = (names: readonly string[]): SceneLayer[] => names.flatMap((name) => { const l = held.get(name); return l ? [l] : []; });
      routes.push({
        route: r.route, cuts: r.cuts, horizon: r.horizon, water: r.water, slots: r.slots,
        layers: pickLayers(SCENE_LAYERS), covers: pickLayers(COVER_LAYERS), waterStates: pickLayers(WATER_STATE_LAYERS), atmosphere: pickLayers(ATMOSPHERE_LAYERS),
      });
    }
    route = undefined;
  };
  const knownRamp = (name: string, line: number): string => {
    if (!rampLights.has(name)) throw new Error(`line ${line}: unknown ramp ${name}: a ramp is written, with its five lights, before the first route`);
    return name;
  };

  const handle = (word: string, args: readonly string[], n: number): void => {
    if (word === 'alt') {
      if (!layer) throw new Error(`line ${n}: alt outside a layer: an alternate follows a layer line`);
      closeAlt();
      const x = options(args, n, word, [], ['x']).get('x');
      const at = x === undefined ? 0 : int(x, n, 'x');
      if (at < 0 || at >= SCENE_WIDTH) throw new Error(`${where()} line ${n}: x=${at} is off the canvas (columns 0 to ${SCENE_WIDTH - 1})`);
      alt = { line: n, x: at, w: 0, h: 0, data: [] };
      return;
    }
    closeLayer();
    switch (word) {
      case 'scene': {
        if (head || headFaulted) throw new Error(`line ${n}: only one scene line: a file is one kit`);
        headFaulted = true;
        const biome = checkName(args[0], n, 'biome');
        const rows = int(options(args.slice(1), n, word, ['height']).get('height'), n, 'height');
        if (rows < SCENE_MIN_HEIGHT || rows > SCENE_MAX_HEIGHT) throw new Error(`line ${n}: height ${rows} is outside ${SCENE_MIN_HEIGHT} to ${SCENE_MAX_HEIGHT}`);
        head = { biome, height: rows };
        return;
      }
      case 'ramp': {
        if (route || routes.length > 0 || seenRoutes.size > 0) throw new Error(`line ${n}: ramp after a route: write every ramp before the first route`);
        const name = checkName(args[0], n, 'ramp');
        const of = light(args[1], n);
        let entry = rampLights.get(name);
        if (!entry) {
          entry = { line: n, tried: new Set(), lights: {} };
          rampLights.set(name, entry);
          rampOrder.push(name);
        }
        if (entry.tried.has(of)) throw new Error(`line ${n}: duplicate ramp ${name} ${of}`);
        entry.tried.add(of);
        if (args.length !== 6) throw new Error(`line ${n}: ramp ${name} ${of} has ${args.length - 2} colours: a ramp is four, dark to light`);
        const colours = args.slice(2).map((c) => colour(c, n)) as [number, number, number, number];
        entry.lights[of] = colours;
        for (let i = 1; i < 4; i++) {
          if (lightness(colours[i]!) < lightness(colours[i - 1]!)) {
            throw new Error(`line ${n}: ramp ${name} ${of} is not dark to light: ${hex(colours[i]!)} is darker than ${hex(colours[i - 1]!)} before it`);
          }
        }
        return;
      }
      case 'bare': {
        if (route || routes.length > 0 || seenRoutes.size > 0) throw new Error(`line ${n}: bare after a route: write every bare line before the first route`);
        if (args.length !== 2) throw new Error(`line ${n}: bare needs <ramp> <ramp shown in its place on a world with no plant life>`);
        const from = checkName(args[0], n, 'ramp');
        const to = checkName(args[1], n, 'ramp');
        if (from === to) throw new Error(`line ${n}: bare ${from} ${to}: a ramp is not shown as itself`);
        if (Object.hasOwn(bare, from)) throw new Error(`line ${n}: duplicate bare ${from}`);
        bare[from] = to;
        bareLines.push([from, to, n]);
        return;
      }
      case 'route': {
        closeRoute();
        const name = args[0] as SceneRoute;
        if (!(SCENE_ROUTES as readonly string[]).includes(name)) throw new Error(`line ${n}: unknown route '${String(name)}': the routes are ${SCENE_ROUTES.join(', ')}`);
        if (seenRoutes.has(name)) throw new Error(`line ${n}: duplicate route ${name}`);
        seenRoutes.add(name);
        const opts = options(args.slice(1), n, word, SCENE_STAGES, ['horizon']);
        const cut = (stage: SceneStage): readonly [number, number] => {
          const bits = (opts.get(stage) as string).split(',');
          if (bits.length !== 2) throw new Error(`line ${n}: ${stage}= is the cut's top left corner: write ${stage}=<x>,<y>`);
          const x = int(bits[0], n, `${stage}=`);
          const y = int(bits[1], n, `${stage}=`);
          const [w, h] = CUT_SIZE[stage];
          if (x < 0 || y < 0 || x + w > SCENE_WIDTH || y + h > height()) throw new Error(`line ${n}: cut ${stage} ${x},${y} is outside the canvas ${SCENE_WIDTH}x${height()} (the cut is ${w}x${h})`);
          return [x, y];
        };
        const cuts = { wide: cut('wide'), tall: cut('tall') };
        let horizon: number | null = null;
        if (opts.has('horizon')) {
          horizon = int(opts.get('horizon'), n, 'horizon=');
          for (const stage of SCENE_STAGES) {
            const top = cuts[stage][1];
            if (horizon <= top || horizon >= top + CUT_SIZE[stage][1]) throw new Error(`line ${n}: horizon row ${horizon} is not inside the ${stage} cut (rows ${top + 1} to ${top + CUT_SIZE[stage][1] - 1}): both cuts show sky above it`);
          }
        }
        route = { route: name, line: n, cuts, horizon, water: null, slots: [], slotLines: [], layers: new Map(), layerLines: new Map() };
        return;
      }
      case 'water': {
        if (!route) throw new Error(`line ${n}: water outside a route`);
        if (route.water) throw new Error(`line ${n}: duplicate water: a route has one band`);
        if (args.length !== 3) throw new Error(`line ${n}: water needs <first row> <last row> <ramp>`);
        const y0 = int(args[0], n, 'the band\'s first row');
        const y1 = int(args[1], n, 'the band\'s last row');
        const ramp = knownRamp(checkName(args[2], n, 'ramp'), n);
        if (y1 < y0) throw new Error(`line ${n}: water band ${y0} to ${y1}: the first row is below the last`);
        if (y0 < 1 || y1 >= height()) throw new Error(`line ${n}: water band ${y0} to ${y1} is not on the canvas below its top row (rows 1 to ${height() - 1})`);
        route.water = { y0, y1, ramp };
        return;
      }
      case 'slot': {
        if (!route) throw new Error(`line ${n}: slot outside a route`);
        if (args.length !== 4) throw new Error(`line ${n}: slot needs <name> <kind> <x> <ground>; it has ${args.length} values`);
        const name = checkName(args[0], n, 'slot');
        if (route.slots.some((s) => s.name === name)) throw new Error(`line ${n}: duplicate slot ${name}`);
        const kind = args[1] as SlotKind;
        if (!(SLOT_KINDS as readonly string[]).includes(kind)) throw new Error(`line ${n}: unknown slot kind '${String(kind)}': the kinds are ${SLOT_KINDS.join(', ')}`);
        const x = int(args[2], n, 'the slot\'s column');
        const ground = int(args[3], n, 'the slot\'s row');
        if (x < 0 || x >= SCENE_WIDTH || ground < 0 || ground >= height()) throw new Error(`line ${n}: slot ${name} at ${x},${ground} is outside the canvas ${SCENE_WIDTH}x${height()}`);
        route.slots.push({ name, kind, x, ground });
        route.slotLines.push(n);
        return;
      }
      default: { // layer
        if (!route) throw new Error(`line ${n}: layer outside a route`);
        const name = args[0] as SceneLayerName;
        if (!LAYER_NAMES.includes(name)) throw new Error(`line ${n}: unknown layer '${String(name)}': the layers are ${LAYER_NAMES.join(', ')}`);
        if (route.layers.has(name)) throw new Error(`route ${route.route} line ${n}: duplicate layer ${name}`);
        const opts = options(args.slice(1), n, word, ['line', 'repeat', 'ramps'], ['drift']);
        const at = int(opts.get('line'), n, 'line=');
        if (at < 0 || at >= height()) throw new Error(`line ${n}: line=${at} is off the canvas (rows 0 to ${height() - 1})`);
        const repeat = opts.get('repeat');
        if (repeat !== '0' && repeat !== '1') throw new Error(`line ${n}: repeat=${String(repeat)}: write repeat=1 (tiled across the canvas) or repeat=0 (drawn once)`);
        const drift = opts.has('drift') ? int(opts.get('drift'), n, 'drift=') : 0;
        if (drift < 0 || drift >= SCENE_WIDTH) throw new Error(`line ${n}: drift=${drift}: write 0 to ${SCENE_WIDTH - 1}`);
        const ramps = (opts.get('ramps') as string).split(',');
        if (ramps.length > MAX_LAYER_RAMPS || ramps.includes('')) throw new Error(`line ${n}: a layer names 1 to ${MAX_LAYER_RAMPS} ramps; this names ${ramps.filter((r) => r !== '').length}`);
        for (const [k, ramp] of ramps.entries()) {
          knownRamp(ramp, n);
          if (ramps.indexOf(ramp) !== k) throw new Error(`line ${n}: duplicate ramp ${ramp}`);
        }
        layer = { name, line: n, at, repeat: repeat === '1', drift, ramps, alternates: [] };
      }
    }
  };

  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    const trimmed = (lines[i] as string).trim();
    if (trimmed.startsWith('#')) continue;
    if (trimmed === '') { closeAlt(); if (skip === 'alt') skip = null; continue; }
    const tok = trimmed.split(/\s+/);
    const word = tok[0] as string;

    if (!DIRECTIVES.has(word)) {
      if (skip !== null) continue;
      const pixels = [...trimmed].every((c) => PIXEL_CHARS.includes(c));
      if (!alt || !layer) {
        faults.push(pixels ? `line ${n}: pixel row outside an alternate: rows follow an alt line` : `line ${n}: unknown directive '${word}'`);
        continue;
      }
      const row: number[] = [];
      let fault: string | null = null;
      for (const c of trimmed) {
        const v = PIXEL_CHARS.indexOf(c);
        if (v < 0) fault ??= `${where()} line ${n}: unknown pixel character '${c}': the characters are . 1-9 a-s`;
        else if (v > layer.ramps.length * 4) fault ??= `${where()} line ${n}: value '${c}' needs ramp ${((v - 1) >> 2) + 1} and the layer names ${layer.ramps.length}`;
        row.push(v < 0 ? 0 : v);
      }
      if (row.length > SCENE_WIDTH) fault ??= `${where()} line ${n}: row of ${row.length} is wider than the canvas (${SCENE_WIDTH})`;
      if (alt.h === 0) alt.w = row.length;
      else if (row.length !== alt.w) fault ??= `${where()} line ${n}: row width ${row.length} differs from ${alt.w}`;
      if (fault !== null) {
        faults.push(fault);
        // The rest of this alternate is passed over: one fault an alternate, not one a row.
        alt.h = Math.max(alt.h, 1);
        alt.data = new Array<number>(alt.w * alt.h).fill(0);
        closeAlt();
        skip = 'alt';
        continue;
      }
      alt.data.push(...row);
      alt.h++;
      continue;
    }
    if (skip === 'route' && word !== 'route') continue;
    if (skip === 'layer' && word === 'alt') continue;
    skip = null;
    if (word !== 'scene' && !head && !headFaulted) {
      faults.push(`line ${n}: ${word} before the scene line: a kit starts with scene <biome> height=<rows>`);
      headFaulted = true;
    }
    try {
      handle(word, tok.slice(1), n);
    } catch (error) {
      faults.push(error instanceof Error ? error.message : String(error));
      if (word === 'route') { route = undefined; skip = 'route'; } else if (word === 'layer') skip = 'layer'; else if (word === 'alt') skip = 'alt';
    }
  }
  closeRoute();
  if (!head && !headFaulted) faults.push('no scene line: a kit starts with scene <biome> height=<rows>');
  if (rampOrder.length > MAX_SCENE_RAMPS) faults.push(`the kit has ${rampOrder.length} ramps: a scene holds at most ${MAX_SCENE_RAMPS}`);
  const ramps: SceneRamp[] = rampOrder.map((name) => {
    const entry = rampLights.get(name)!;
    for (const of of SCENE_LIGHTS) if (!entry.tried.has(of)) faults.push(`line ${entry.line}: ramp ${name} has no ${of} colours: every ramp is written for ${SCENE_LIGHTS.join(', ')}`);
    return { name, lights: entry.lights as SceneRamp['lights'] };
  });
  for (const [from, to, n] of bareLines) for (const name of [from, to]) if (!rampLights.has(name)) faults.push(`line ${n}: bare names ramp ${name}, which the kit does not have`);
  for (const [from, to, n] of bareLines) if (Object.hasOwn(bare, to)) faults.push(`line ${n}: bare ${from} ${to}: ${to} has a bare line of its own (bare ${to} ${bare[to]}): a ramp is shown as one that is itself on every world`);
  if (head && routes.length === 0 && seenRoutes.size === 0) faults.push(`kit ${head.biome}: no route`);
  if (faults.length > 0 || !head) return { kit: null, faults };
  return { kit: { biome: head.biome, height: head.height, ramps, bare, routes }, faults: [] };
}

/** Reads a kit's text. Throws a SceneKitError holding every fault found. */
export function parseSceneKit(text: string): SceneKit {
  const read = readSceneKit(text);
  if (read.kit === null) throw new SceneKitError(read.faults);
  return read.kit;
}
