/* The scene a chosen specimen stands in, in the Compendium's window: the day scene of its home world, by the
   landing's own composer and kit choice, with no creature, no plant, no weather and no settlement in it, cut to the
   window about the place the specimen stands on.

   One scene a world: the region is the world's anchor biome (`biomeOf`), and its route the landing's
   (`landingSceneRoute`). A world with no anchor biome (Earth, to which the legacy game gives none) is shown in the
   land region its landings most often meet: the largest share, among the regions of its own table landed on by the
   land route (`earthLandingComposition`, or `biomeComposition`), the table's first of equals; the largest of all
   where the table has no such region. A scene by the species' own setting (a fish in the sea) is owed with the
   scene-life work. Never the world's bare type, and never by which kits loaded. A page records the world a species was first catalogued on and no region of it. A scene by
   the species' own realm is a possible later improvement, not built. A named improvement: the legacy game's
   Compendium shows no scene.

   Where it stands: the first ground place of the cut; with none (a deck, a reef, the deep), the first place of the
   kind that route stands its life on; with none at all, the middle of the bottom third. It stands as on the land
   whatever it is: a swimmer in the water comes with the scene-life work (owed).

   The planes of a world's scene are composed once for a set of kits and kept; when the kits change they are composed
   again. No clock and no random value: the same on every device. */
import { composeScene, shadowWidth, type SceneKit, type SceneRoute } from '@cf/art-scene';
import { biomeComposition, earthLandingComposition, landingSceneRoute } from '@cf/domain-landing';
import { biomeOf } from '@cf/domain-strays';
import { landingCard, landingScene, lifePlaces, paintScene, sceneLayers, sceneTint, type SceneKits, type SceneLayers } from '../scenery';

/** What the scene needs of a world: what the landing reads of it. */
export interface SceneWorld {
  readonly planet: { readonly seed: number; readonly type: string; readonly earth: boolean };
  readonly band: string;
  readonly name: string | null;
  readonly rows: ReadonlyArray<readonly string[]>;
}
export interface SpecimenSceneDeps {
  /** The scenery kits loaded: another object when they change. */
  kits(): SceneKits;
  /** The composer; the scene package's own when not given. */
  compose?: typeof composeScene;
}
/** The specimen's own size as drawn, in scene pixels, and whether it is an animal or grows: its shadow is measured from them. */
export interface SpecimenFoot { readonly wide: number; readonly kind: 'animal' | 'plant' }
export interface SpecimenScene {
  readonly w: number;
  readonly h: number;
  readonly pixels: Uint16Array;
  /** The colour (0xRRGGBB) of each pixel value. */
  readonly colours: readonly number[];
  /** Where the specimen's feet stand, in this picture: its middle column, and the row of its lowest pixels. */
  readonly stand: { readonly x: number; readonly ground: number };
  readonly regionKey: string;
  readonly route: SceneRoute;
  /** The biome of the kit drawn, and whether it stands in for the region's own. */
  readonly kit: string;
  readonly standIn: boolean;
  /** Whether a shadow was laid under the specimen. */
  readonly shadow: boolean;
}

interface Composed {
  readonly kit: SceneKit; readonly standIn: boolean; readonly regionKey: string; readonly route: SceneRoute; readonly layers: SceneLayers;
  readonly place: { readonly x: number; readonly ground: number } | null;
}
/** The region a table of shares is shown in: the largest share among the regions landed on by the land route (a
 *  specimen stands on the ground); where the table has none, the largest share of all. Of equal shares, the first in
 *  the order given. Null for no shares. */
export function homeShare(shares: ReadonlyArray<{ readonly biome: { readonly k: string }; readonly pct: number }>, routeOf: (regionKey: string) => SceneRoute): string | null {
  const largest = (of: typeof shares): string | null => {
    let best: (typeof shares)[number] | null = null;
    for (const share of of) if (best === null || share.pct > best.pct) best = share;
    return best?.biome.k ?? null;
  };
  return largest(shares.filter((share) => routeOf(share.biome.k) === 'land')) ?? largest(shares);
}
/** The region a world is shown in: its anchor biome; where it has none, by `homeShare` of its own table of regions. */
function homeRegion(world: SceneWorld): string | null {
  const anchor = biomeOf(world.planet, world.band, world.planet.earth);
  if (typeof anchor?.['k'] === 'string') return anchor['k'];
  return homeShare((world.planet.earth ? earthLandingComposition() : biomeComposition(world.planet, world.band)) ?? [], (key) => landingSceneRoute(world.planet.type, key));
}

/** How many worlds' scenes are kept for a set of kits: three planes of 480 by 270 each. */
export const KEPT_WORLDS = 8;
const kept = new WeakMap<SceneKits, Map<string, Composed | null>>();

function composed(deps: SpecimenSceneDeps, world: SceneWorld): Composed | null {
  const kits = deps.kits();
  let ofKits = kept.get(kits);
  if (ofKits === undefined) kept.set(kits, ofKits = new Map());
  const regionKey = homeRegion(world);
  const route = landingSceneRoute(world.planet.type, regionKey);
  const card = landingCard(world.rows);
  const key = JSON.stringify([world.planet, world.band, regionKey, route, card]);
  const held = ofKits.get(key);
  if (held !== undefined) {
    // Shown again: it is the last shown.
    ofKits.delete(key);
    ofKits.set(key, held);
    return held;
  }
  // The landing's own scene of this world, asked for the day and for the water its card says, whatever the hour.
  const scene = landingScene({ planet: world.planet, band: world.band, regionKey, route, worldName: world.name, rows: world.rows, seconds: 0, stage: 'wide' });
  const request = { ...scene.request, light: 'day' as const, water: card.water };
  const found = kits.kitFor(request.regionKey, route);
  let made: Composed | null = null;
  if (found !== null) {
    const cut = (deps.compose ?? composeScene)(found.kit, request);
    // No settlement: the landing's is a stand-in drawn by rule, and a specimen's picture is of the specimen in its land.
    const layers = sceneLayers(cut, { seed: world.planet.seed, light: 'day', aurora: false, era: 'none', tint: sceneTint(request.regionKey) });
    const first = cut.slots.ground[0] ?? cut.slots[lifePlaces(route)]?.[0] ?? null;
    made = { kit: found.kit, standIn: found.gap !== null, regionKey: request.regionKey, route, layers, place: first === null ? null : { x: first.x, ground: first.ground } };
  }
  ofKits.set(key, made);
  // The scenes of the worlds last shown are kept, and no more: the oldest is let go.
  if (ofKits.size > KEPT_WORLDS) ofKits.delete(ofKits.keys().next().value!);
  return made;
}

const within = (value: number, least: number, most: number): number => Math.max(least, Math.min(most, value));

/**
 * The scene of a world, at most `size` large, cut about the place the specimen stands on, a little ground kept under
 * its feet. With `foot`, on a land route, on a place of the scene, the contact rule's shadow lies under the specimen
 * at the specimen's own width, and a specimen its place would leave partly outside the scene is moved along its row
 * until it is whole inside. Null with no kit loaded.
 */
export function specimenScene(deps: SpecimenSceneDeps, world: SceneWorld, size: { readonly w: number; readonly h: number }, foot?: SpecimenFoot): SpecimenScene | null {
  const scene = composed(deps, world);
  if (scene === null) return null;
  const { layers } = scene;
  const marked = scene.place ?? { x: layers.w >> 1, ground: layers.h - 1 - Math.floor(layers.h / 6) };
  // A specimen stands whole inside the scene: at the scene's edge it is moved along its row, 2 clear of the frame.
  const half = foot === undefined ? 0 : Math.ceil(foot.wide / 2) + 2;
  const place = { x: 2 * half >= layers.w ? layers.w >> 1 : within(marked.x, half, layers.w - 1 - half), ground: marked.ground };
  const shadow = foot !== undefined && foot.wide > 0 && scene.place !== null && (scene.route === 'land' || scene.route === 'island');
  const frame = paintScene(layers, scene.kit, 'day', scene.route, {
    swimmers: [], stood: [], falling: null, seed: world.planet.seed, ms: 0,
    shadows: shadow ? [{ ...place, across: shadowWidth(foot.wide, foot.kind) }] : [],
  });
  const [w, h] = [within(Math.floor(size.w), 1, frame.w), within(Math.floor(size.h), 1, frame.h)];
  const x0 = within(place.x - (w >> 1), 0, frame.w - w);
  const y0 = within(place.ground + 1 + Math.min(12, h >> 3) - h, 0, frame.h - h);
  const pixels = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) pixels.set(frame.pixels.subarray((y0 + y) * frame.w + x0, (y0 + y) * frame.w + x0 + w), y * w);
  return {
    w, h, pixels, colours: frame.colours, stand: { x: place.x - x0, ground: place.ground - y0 },
    regionKey: scene.regionKey, route: scene.route, kit: scene.kit.biome, standIn: scene.standIn, shadow,
  };
}
