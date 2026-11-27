/*
 * The scenery kit text format. One kit a file; a line is a directive or a row of pixels; `#` starts a comment line; a
 * blank line ends an alternate.
 *
 *   scene <biome> height=<canvas rows, 400 to 1024>
 *   ramp <name> <day|dusk|night|storm> <RRGGBB> <RRGGBB> <RRGGBB> <RRGGBB>     dark to light; every ramp needs all four lights
 *   route <land|island|reef|abyss|deck> wide=<x>,<y> tall=<x>,<y>               the top left of the 480x270 and 292x400 cuts
 *   water <y0> <y1> <ramp>                                                      at most one a route
 *   slot <name> <flora|resident> <x> <ground>
 *   layer <sky|far|middle|near|ground|frame|mist|shafts|weather> line=<y> repeat=<0|1> ramps=<name>[,<name>...] [drift=<pixels>]
 *   alt [x=<column>]
 *   <rows of pixels, one character each as in the part format: . is 0, 1-9 then a-s are 10-28>
 *
 * Ramps come before the first route. A pixel value 1-4 is the first ramp the layer names, 5-8 the second, and so on.
 */
import { PIXEL_CHARS } from '@cf/art-format';
import {
  ATMOSPHERE_LAYERS, CUT_SIZE, MAX_LAYER_RAMPS, MIN_ALTERNATES, SCENE_LAYERS, SCENE_LIGHTS, SCENE_MAX_HEIGHT, SCENE_MIN_HEIGHT, SCENE_ROUTES, SCENE_STAGES, SCENE_WIDTH,
} from './types';
import type { SceneAlternate, SceneKit, SceneLayer, SceneLayerName, SceneLight, SceneRamp, SceneRoute, SceneRouteKit, SceneSlot, SceneStage, SceneWater } from './types';

const DIRECTIVES = new Set(['scene', 'ramp', 'route', 'water', 'slot', 'layer', 'alt']);
const NAME = /^[A-Za-z0-9_-]+$/;
const RESERVED_NAMES: readonly string[] = ['__proto__', 'constructor', 'prototype'];
const LAYER_NAMES: readonly string[] = [...SCENE_LAYERS, ...ATMOSPHERE_LAYERS];
const isScene = (name: string): boolean => (SCENE_LAYERS as readonly string[]).includes(name);

function checkName(name: string | undefined, line: number): string {
  if (name === undefined || !NAME.test(name) || RESERVED_NAMES.includes(name)) throw new Error(`line ${line}: bad name ${String(name)}`);
  return name;
}
function int(s: string | undefined, line: number, what: string): number {
  if (s === undefined || !/^-?\d{1,6}$/.test(s)) throw new Error(`line ${line}: bad ${what} ${String(s)}`);
  return parseInt(s, 10);
}
/** `key=value` tokens as a map: only the allowed keys, each at most once, and every required key. */
function options(tokens: readonly string[], line: number, word: string, required: readonly string[], optional: readonly string[] = []): Map<string, string> {
  const m = new Map<string, string>();
  for (const t of tokens) {
    const eq = t.indexOf('=');
    const key = eq <= 0 ? t : t.slice(0, eq);
    if (eq <= 0 || !(required.includes(key) || optional.includes(key)) || m.has(key)) throw new Error(`line ${line}: bad option ${key}`);
    m.set(key, t.slice(eq + 1));
  }
  for (const key of required) if (!m.has(key)) throw new Error(`line ${line}: ${word} needs ${key}`);
  return m;
}

interface OpenAlternate { line: number; x: number; w: number; h: number; data: number[] }
interface OpenLayer { name: SceneLayerName; line: number; at: number; repeat: boolean; drift: number; ramps: string[]; alternates: SceneAlternate[] }
interface OpenRoute { route: SceneRoute; cuts: Record<SceneStage, readonly [number, number]>; water: SceneWater | null; slots: SceneSlot[]; layers: Map<string, SceneLayer> }

/** Reads a kit's text. Throws an Error that names the line, or the route and layer, of the first thing wrong. */
export function parseSceneKit(text: string): SceneKit {
  let head: { biome: string; height: number } | undefined;
  const rampOrder: string[] = [];
  const rampLights = new Map<string, Partial<Record<SceneLight, readonly [number, number, number, number]>>>();
  const routes: SceneRouteKit[] = [];
  let route: OpenRoute | undefined;
  let layer: OpenLayer | undefined;
  let alt: OpenAlternate | undefined;

  const where = (): string => `route ${route?.route} layer ${layer?.name} alternate ${(layer?.alternates.length ?? 0) + 1}`;
  const closeAlt = (): void => {
    if (layer && alt) {
      if (alt.h === 0) throw new Error(`${where()} line ${alt.line}: alternate has no rows`);
      layer.alternates.push({ w: alt.w, h: alt.h, x: alt.x, pixels: Uint8Array.from(alt.data) });
    }
    alt = undefined;
  };
  const closeLayer = (): void => {
    closeAlt();
    if (route && layer) {
      const needs = isScene(layer.name) ? MIN_ALTERNATES : 1;
      if (layer.alternates.length < needs) throw new Error(`route ${route.route}: layer ${layer.name} has ${layer.alternates.length} alternates, needs ${needs}`);
      route.layers.set(layer.name, { name: layer.name, line: layer.at, repeat: layer.repeat, drift: layer.drift, ramps: layer.ramps, alternates: layer.alternates });
    }
    layer = undefined;
  };
  const closeRoute = (): void => {
    closeLayer();
    if (route) {
      const held = route.layers;
      for (const name of SCENE_LAYERS) if (!held.has(name)) throw new Error(`route ${route.route}: no layer ${name}`);
      const pickLayers = (names: readonly string[]): SceneLayer[] => names.flatMap((name) => { const l = held.get(name); return l ? [l] : []; });
      routes.push({ route: route.route, cuts: route.cuts, water: route.water, slots: route.slots, layers: pickLayers(SCENE_LAYERS), atmosphere: pickLayers(ATMOSPHERE_LAYERS) });
    }
    route = undefined;
  };
  const knownRamp = (name: string, line: number): string => {
    if (!rampLights.has(name)) throw new Error(`line ${line}: unknown ramp ${name}`);
    return name;
  };

  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    const trimmed = (lines[i] as string).trim();
    if (trimmed.startsWith('#')) continue;
    if (trimmed === '') { closeAlt(); continue; }
    const tok = trimmed.split(/\s+/);
    const word = tok[0] as string;
    const args = tok.slice(1);

    if (!DIRECTIVES.has(word)) {
      const pixels = [...trimmed].every((c) => PIXEL_CHARS.includes(c));
      if (!alt || !layer) {
        if (pixels) throw new Error(`line ${n}: pixel row outside an alternate`);
        throw new Error(`line ${n}: unknown directive '${word}'`);
      }
      const row: number[] = [];
      for (const c of trimmed) {
        const v = PIXEL_CHARS.indexOf(c);
        if (v < 0) throw new Error(`${where()} line ${n}: unknown pixel character '${c}'`);
        if (v > layer.ramps.length * 4) throw new Error(`${where()} line ${n}: value '${c}' needs ramp ${((v - 1) >> 2) + 1} and the layer names ${layer.ramps.length}`);
        row.push(v);
      }
      if (row.length > SCENE_WIDTH) throw new Error(`${where()} line ${n}: row of ${row.length} is wider than the canvas`);
      if (alt.h === 0) alt.w = row.length;
      else if (row.length !== alt.w) throw new Error(`${where()} line ${n}: row width ${row.length} differs from ${alt.w}`);
      alt.data.push(...row);
      alt.h++;
      continue;
    }
    if (word !== 'scene' && !head) throw new Error(`line ${n}: ${word} before the scene line`);
    const height = head?.height ?? 0;

    if (word === 'alt') {
      if (!layer) throw new Error(`line ${n}: alt outside a layer`);
      closeAlt();
      const x = options(args, n, word, [], ['x']).get('x');
      const at = x === undefined ? 0 : int(x, n, 'x');
      if (at < 0 || at >= SCENE_WIDTH) throw new Error(`${where()} line ${n}: bad x ${at}`);
      alt = { line: n, x: at, w: 0, h: 0, data: [] };
      continue;
    }
    closeLayer();

    switch (word) {
      case 'scene': {
        if (head) throw new Error(`line ${n}: only one scene line`);
        const biome = checkName(args[0], n);
        const rows = int(options(args.slice(1), n, word, ['height']).get('height'), n, 'height');
        if (rows < SCENE_MIN_HEIGHT || rows > SCENE_MAX_HEIGHT) throw new Error(`line ${n}: height ${rows} is outside ${SCENE_MIN_HEIGHT} to ${SCENE_MAX_HEIGHT}`);
        head = { biome, height: rows };
        break;
      }
      case 'ramp': {
        if (route || routes.length > 0) throw new Error(`line ${n}: ramp after a route`);
        if (args.length !== 6) throw new Error(`line ${n}: bad ramp`);
        const name = checkName(args[0], n);
        const light = args[1] as SceneLight;
        if (!(SCENE_LIGHTS as readonly string[]).includes(light)) throw new Error(`line ${n}: unknown light '${light}'`);
        const colours = args.slice(2).map((c) => {
          if (!/^[0-9a-fA-F]{6}$/.test(c)) throw new Error(`line ${n}: bad colour`);
          return parseInt(c, 16);
        }) as [number, number, number, number];
        let lights = rampLights.get(name);
        if (!lights) {
          lights = {};
          rampLights.set(name, lights);
          rampOrder.push(name);
        }
        if (lights[light]) throw new Error(`line ${n}: duplicate ramp ${name} ${light}`);
        lights[light] = colours;
        break;
      }
      case 'route': {
        closeRoute();
        const name = args[0] as SceneRoute;
        if (!(SCENE_ROUTES as readonly string[]).includes(name)) throw new Error(`line ${n}: unknown route '${String(name)}'`);
        if (routes.some((r) => r.route === name)) throw new Error(`line ${n}: duplicate route ${name}`);
        const opts = options(args.slice(1), n, word, SCENE_STAGES);
        const cut = (stage: SceneStage): readonly [number, number] => {
          const bits = (opts.get(stage) as string).split(',');
          if (bits.length !== 2) throw new Error(`line ${n}: bad cut ${stage}`);
          const x = int(bits[0], n, 'cut');
          const y = int(bits[1], n, 'cut');
          const [w, h] = CUT_SIZE[stage];
          if (x < 0 || y < 0 || x + w > SCENE_WIDTH || y + h > height) throw new Error(`line ${n}: cut ${stage} ${x},${y} is outside the canvas ${SCENE_WIDTH}x${height}`);
          return [x, y];
        };
        route = { route: name, cuts: { wide: cut('wide'), tall: cut('tall') }, water: null, slots: [], layers: new Map() };
        break;
      }
      case 'water': {
        if (!route) throw new Error(`line ${n}: water outside a route`);
        if (route.water) throw new Error(`line ${n}: duplicate water`);
        if (args.length !== 3) throw new Error(`line ${n}: bad water`);
        const y0 = int(args[0], n, 'water');
        const y1 = int(args[1], n, 'water');
        // Each row of the band shows a row above it: the band is no taller than what is above its first row.
        if (y0 < 1 || y1 < y0 || y1 >= height || y1 - y0 + 1 > y0) throw new Error(`line ${n}: bad water band`);
        route.water = { y0, y1, ramp: knownRamp(checkName(args[2], n), n) };
        break;
      }
      case 'slot': {
        if (!route) throw new Error(`line ${n}: slot outside a route`);
        if (args.length !== 4) throw new Error(`line ${n}: bad slot`);
        const name = checkName(args[0], n);
        if (route.slots.some((s) => s.name === name)) throw new Error(`line ${n}: duplicate slot ${name}`);
        const kind = args[1];
        if (kind !== 'flora' && kind !== 'resident') throw new Error(`line ${n}: unknown slot kind '${String(kind)}'`);
        const x = int(args[2], n, 'slot');
        const ground = int(args[3], n, 'slot');
        if (x < 0 || x >= SCENE_WIDTH || ground < 0 || ground >= height) throw new Error(`line ${n}: slot ${name} is outside the canvas`);
        route.slots.push({ name, kind, x, ground });
        break;
      }
      default: { // layer
        if (!route) throw new Error(`line ${n}: layer outside a route`);
        const name = args[0] as SceneLayerName;
        if (!LAYER_NAMES.includes(name)) throw new Error(`line ${n}: unknown layer '${String(name)}'`);
        if (route.layers.has(name)) throw new Error(`route ${route.route} line ${n}: duplicate layer ${name}`);
        const opts = options(args.slice(1), n, word, ['line', 'repeat', 'ramps'], ['drift']);
        const at = int(opts.get('line'), n, 'line');
        if (at < 0 || at >= height) throw new Error(`line ${n}: bad line ${at}`);
        const repeat = opts.get('repeat');
        if (repeat !== '0' && repeat !== '1') throw new Error(`line ${n}: bad repeat`);
        const drift = opts.has('drift') ? int(opts.get('drift'), n, 'drift') : 0;
        if (drift < 0 || drift >= SCENE_WIDTH) throw new Error(`line ${n}: bad drift ${drift}`);
        const ramps = (opts.get('ramps') as string).split(',');
        if (ramps.length > MAX_LAYER_RAMPS || ramps.includes('')) throw new Error(`line ${n}: a layer names 1 to ${MAX_LAYER_RAMPS} ramps`);
        for (const [k, ramp] of ramps.entries()) {
          knownRamp(ramp, n);
          if (ramps.indexOf(ramp) !== k) throw new Error(`line ${n}: duplicate ramp ${ramp}`);
        }
        layer = { name, line: n, at, repeat: repeat === '1', drift, ramps, alternates: [] };
      }
    }
  }
  closeRoute();
  if (!head) throw new Error('no scene line');
  const ramps: SceneRamp[] = rampOrder.map((name) => {
    const lights = rampLights.get(name) ?? {};
    for (const light of SCENE_LIGHTS) if (!lights[light]) throw new Error(`ramp ${name}: no ${light} ramp`);
    return { name, lights: lights as SceneRamp['lights'] };
  });
  if (routes.length === 0) throw new Error(`kit ${head.biome}: no route`);
  return { biome: head.biome, height: head.height, ramps, routes };
}

const hex = (colour: number): string => colour.toString(16).padStart(6, '0');

/** A kit as text that parseSceneKit reads back equal. */
export function serialiseSceneKit(kit: SceneKit): string {
  const out: string[] = [`scene ${kit.biome} height=${kit.height}`];
  for (const ramp of kit.ramps) for (const light of SCENE_LIGHTS) out.push(`ramp ${ramp.name} ${light} ${ramp.lights[light].map(hex).join(' ')}`);
  for (const route of kit.routes) {
    out.push('', `route ${route.route} wide=${route.cuts.wide.join(',')} tall=${route.cuts.tall.join(',')}`);
    if (route.water) out.push(`water ${route.water.y0} ${route.water.y1} ${route.water.ramp}`);
    for (const slot of route.slots) out.push(`slot ${slot.name} ${slot.kind} ${slot.x} ${slot.ground}`);
    for (const layer of [...route.layers, ...route.atmosphere]) {
      out.push(`layer ${layer.name} line=${layer.line} repeat=${layer.repeat ? 1 : 0} ramps=${layer.ramps.join(',')}${layer.drift > 0 ? ` drift=${layer.drift}` : ''}`);
      for (const alt of layer.alternates) {
        out.push(alt.x > 0 ? `alt x=${alt.x}` : 'alt');
        for (let y = 0; y < alt.h; y++) {
          let row = '';
          for (let x = 0; x < alt.w; x++) row += PIXEL_CHARS[alt.pixels[y * alt.w + x] ?? 0];
          out.push(row);
        }
        out.push('');
      }
      out.pop();
    }
  }
  return `${out.join('\n')}\n`;
}
