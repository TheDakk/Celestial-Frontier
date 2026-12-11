// The scene a chosen specimen stands in: the day scene of its home world by the landing's own composer and kit
// choice, one a world, cut about the place the specimen stands on.
import { describe, expect, it } from 'vitest';
import { composeScene, shadowWidth } from '@cf/art-scene';
import { testSceneKitText } from '@cf/art-testparts';
import { earthLandingComposition, landingSceneRoute } from '@cf/domain-landing';
import { biomeOf } from '@cf/domain-strays';
import { landingCard, readSceneKits } from '../src/scenery';
import { homeShare, specimenScene, type SceneWorld } from '../src/screens/compendium-scene';
import { SOL, solWorld, worldFacts } from './landing-support';

const ROUTES = ['land', 'island', 'reef', 'abyss', 'deck'] as const;
const kitsOf = (...routes: Array<(typeof ROUTES)[number]>) => readSceneKits(routes.map((route) => testSceneKitText(route)));
const world = (seed: number, more: Partial<SceneWorld> = {}): SceneWorld => ({ ...worldFacts(solWorld(seed)), name: 'A world', rows: [], ...more });
const EARTH = world(SOL.earth);
const JUPITER = world(SOL.jupiter);
const MARS = world(SOL.mars);
/** The composer, counting its calls and optionally changing what it answers. */
function counted(change: (scene: ReturnType<typeof composeScene>) => ReturnType<typeof composeScene> = (scene) => scene) {
  const calls: string[] = [];
  const compose: typeof composeScene = (kit, request) => { calls.push(`${kit.biome} ${request.regionKey} ${request.route} ${request.light}`); return change(composeScene(kit, request)); };
  return { calls, compose };
}
const SIZE = { w: 340, h: 150 };

describe('the scene of a species\' home world', () => {
  it('is the day scene of the world\'s anchor biome, by the landing\'s route, drawn with the kit the landing would choose', () => {
    const kits = kitsOf(...ROUTES);
    // Jupiter's anchor biome is its banded deck, which has a kit of its own.
    const anchor = biomeOf(JUPITER.planet, JUPITER.band, false)!['k'] as string;
    const { calls, compose } = counted();
    const deck = specimenScene({ kits: () => kits, compose }, JUPITER, SIZE)!;
    expect([JUPITER.planet.type, anchor, landingSceneRoute('gas', anchor)]).toEqual(['gas', 'banded', 'deck']);
    expect([deck.regionKey, deck.route, deck.kit, deck.standIn]).toEqual(['banded', 'deck', 'banded', false]);
    // Asked of the composer once, for the day.
    expect(calls).toEqual(['banded banded deck day']);
    // Mars: its dune sea, by the land route; no kit of its own here, so the landing's stand-in.
    const mars = specimenScene({ kits: () => kits }, MARS, SIZE)!;
    expect([biomeOf(MARS.planet, MARS.band, false)!['k'], mars.regionKey, mars.route, mars.standIn, mars.kit]).toEqual(['dunesea', 'dunesea', 'land', true, kits.kitFor('dunesea', 'land')!.kit.biome]);
  });

  it('a world with no anchor biome (Earth) is shown in the land region its landings most often meet: the largest share among its regions of the land route, whatever kits are loaded', () => {
    const kits = kitsOf(...ROUTES);
    expect(biomeOf(EARTH.planet, EARTH.band, true)).toBeNull();
    // Earth's table: the open sea is far the largest share (58 parts of 99.5), but a landing there is by the island
    // route. Of the regions landed on by the land route the temperate one is the largest: 7 parts of 99.5.
    const shares = earthLandingComposition();
    const routeOf = (key: string) => landingSceneRoute('terran', key);
    const largest = shares.reduce((best, share) => (share.pct > best.pct ? share : best));
    const onLand = shares.filter((share) => routeOf(share.biome.k) === 'land');
    const largestLand = onLand.reduce((best, share) => (share.pct > best.pct ? share : best));
    expect([largest.biome.k, routeOf(largest.biome.k), largestLand.biome.k, Math.round(largestLand.pct * 1000)]).toEqual(['opensea', 'island', 'temperate', 70]);
    const earth = specimenScene({ kits: () => kits }, EARTH, SIZE)!;
    expect([earth.regionKey, earth.route, earth.kit, earth.standIn]).toEqual(['temperate', 'land', 'temperate', false]);
    // The region is the world's, not the kits': with other kits loaded, or in another order, it is the same.
    for (const loaded of [kitsOf('island'), kitsOf('reef', 'island'), kitsOf('island', 'reef', 'deck')]) {
      const one = specimenScene({ kits: () => loaded }, EARTH, SIZE)!;
      expect([one.regionKey, one.route, one.standIn]).toEqual(['temperate', 'land', true]);
    }
    // Of two equal shares the table's first is taken; a table with no region of the land route gives its largest of all.
    const share = (k: string, pct: number) => ({ biome: { k }, pct });
    expect(homeShare([share('sea', 0.5), share('a', 0.2), share('b', 0.2), share('c', 0.1)], (k) => (k === 'sea' ? 'island' : 'land'))).toBe('a');
    expect(homeShare([share('sea', 0.3), share('reef', 0.7)], () => 'island')).toBe('reef');
    expect(homeShare([], () => 'land')).toBeNull();
  });

  it('shows no settlement: a world of cities is drawn without them, as it is drawn without its life and its weather', () => {
    const kits = kitsOf(...ROUTES);
    // The landing draws a settlement in these four shades by day (scene-picture.ts); the kit has none of them.
    const SHADES = [0x3b3f4c, 0x676c7a, 0x9a9faa, 0xc9ccd2];
    const shown = (of: SceneWorld): number[] => {
      const scene = specimenScene({ kits: () => kits }, of, { w: 480, h: 270 })!;
      return [...new Set(Array.from(scene.pixels, (value) => scene.colours[value]!))].filter((colour) => SHADES.includes(colour));
    };
    const cities = world(SOL.earth, { rows: [['Civilization', 'Type I — planetary'], ['Tech era', 'Information']] });
    // The landing itself draws this world's settlement: the scene's own card says so.
    expect(landingCard(cities.rows).era).not.toBe('none');
    expect([shown(cities), shown(EARTH)]).toEqual([[], []]);
  });

  it('a region with no kit of its own is drawn with the stand-in the landing would take; with no kit loaded there is no scene', () => {
    // Only the reef's kit is loaded: Earth's land is shown with it, as a landing there would be.
    const reefOnly = kitsOf('reef');
    const scene = specimenScene({ kits: () => reefOnly }, EARTH, SIZE)!;
    expect([scene.standIn, scene.kit, scene.kit === reefOnly.kitFor(scene.regionKey, 'land')!.kit.biome]).toEqual([true, scene.kit, true]);
    const own = specimenScene({ kits: () => kitsOf(...ROUTES) }, EARTH, SIZE)!;
    expect(own.kit).not.toBe(scene.kit);
    const none = readSceneKits([]);
    expect(specimenScene({ kits: () => none }, EARTH, SIZE)).toBeNull();
  });

  it('a kept scene is one world\'s as its card has it: the same planet with other water on its card is composed for itself, and each is kept', () => {
    const kits = kitsOf(...ROUTES);
    const asked: string[] = [];
    const compose: typeof composeScene = (kit, request) => { asked.push(request.water); return composeScene(kit, request); };
    const deps = { kits: () => kits, compose };
    const wet = world(SOL.earth, { rows: [['Water', 'Liquid oceans']] });
    const frozen = world(SOL.earth, { rows: [['Water', 'Frozen']] });
    for (const one of [wet, frozen, wet, frozen]) specimenScene(deps, one, SIZE);
    expect(asked).toEqual(['liquid', 'frozen']);
    // And another band of the same star is another world.
    specimenScene(deps, { ...wet, band: `${wet.band}-other` }, SIZE);
    expect(asked.length).toBe(3);
  });

  it('each world\'s scene is asked of the composer with that world\'s own seed, and never with another\'s: two worlds that differ only in their seed are two scenes', () => {
    const kits = kitsOf(...ROUTES);
    const asked: number[] = [];
    const compose: typeof composeScene = (kit, request) => { asked.push(request.worldSeed); return composeScene(kit, request); };
    const deps = { kits: () => kits, compose };
    const twin: SceneWorld = { ...MARS, planet: { ...MARS.planet, seed: MARS.planet.seed + 1 } };
    for (const one of [MARS, twin, JUPITER, MARS, twin]) specimenScene(deps, one, SIZE, { wide: 40, kind: 'animal' });
    expect(asked).toEqual([MARS.planet.seed, MARS.planet.seed + 1, JUPITER.planet.seed]);
  });

  it('a world asked twice is composed once; when the kits change it is composed again, from the new kits', () => {
    const first = kitsOf('reef');
    let kits = first;
    const { calls, compose } = counted();
    const deps = { kits: () => kits, compose };
    const a = specimenScene(deps, JUPITER, SIZE)!;
    const b = specimenScene(deps, JUPITER, { w: 200, h: 100 })!;
    specimenScene(deps, JUPITER, SIZE, { wide: 60, kind: 'animal' });
    expect([calls.length, a.kit, a.standIn, b.kit]).toEqual([1, 'coral', true, 'coral']);
    // Another world is another scene.
    specimenScene(deps, EARTH, SIZE);
    expect(calls.length).toBe(2);
    // The packs arrive: the kits are others now, and the deck has its own.
    kits = kitsOf(...ROUTES);
    const after = specimenScene(deps, JUPITER, SIZE)!;
    expect([calls.length, after.kit, after.standIn]).toEqual([3, 'banded', false]);
    specimenScene(deps, JUPITER, SIZE);
    expect(calls.length).toBe(3);
    // The old kits back in use are remembered still.
    kits = first;
    expect([specimenScene(deps, JUPITER, SIZE)!.kit, calls.length]).toEqual(['coral', 3]);
  });

  it('a specimen wider than the room its place leaves at the scene\'s edge stands whole inside the scene: moved along its row, its shadow with it', () => {
    const kits = kitsOf(...ROUTES);
    // The first ground place of this cut is put 10 from the scene's right edge.
    const edge = counted((scene) => ({ ...scene, slots: { ...scene.slots, ground: [{ ...scene.slots.ground[0]!, x: scene.w - 10 }] } }));
    const all = { w: 900, h: 900 };
    const bare = specimenScene({ kits: () => kits, compose: edge.compose }, MARS, all)!;
    expect(bare.stand.x).toBe(470);
    // A specimen 132 wide needs 66 each side, and 2 clear of the frame: its middle is at 480 - 1 - 68 at the most.
    const stood = specimenScene({ kits: () => kits, compose: edge.compose }, MARS, all, { wide: 132, kind: 'animal' })!;
    expect([stood.stand.x, stood.stand.ground, stood.shadow]).toEqual([411, bare.stand.ground, true]);
    const shadowed = [...stood.pixels.keys()].filter((i) => stood.colours[stood.pixels[i]!] !== bare.colours[bare.pixels[i]!]).map((i) => i % 480);
    expect(Math.abs((Math.min(...shadowed) + Math.max(...shadowed)) / 2 - 411)).toBeLessThan(6);
    // A place with room keeps the specimen on it.
    const others = kitsOf(...ROUTES);
    const inner = specimenScene({ kits: () => others }, JUPITER, all, { wide: 40, kind: 'animal' })!;
    expect(inner.stand).toEqual(specimenScene({ kits: () => others }, JUPITER, all)!.stand);
  });

  it('keeps the scenes of the eight worlds last shown, and composes an older one again when it is asked for', () => {
    const kits = kitsOf(...ROUTES);
    const { calls, compose } = counted();
    const deps = { kits: () => kits, compose };
    // Ten worlds that differ by their seed alone.
    const worlds = Array.from({ length: 10 }, (_, i) => ({ ...MARS, planet: { ...MARS.planet, seed: 9000 + i } }));
    for (const one of worlds) specimenScene(deps, one, SIZE);
    expect(calls.length).toBe(10);
    // The last eight are kept; the first two were let go.
    for (const one of worlds.slice(2)) specimenScene(deps, one, SIZE);
    expect(calls.length).toBe(10);
    specimenScene(deps, worlds[0]!, SIZE);
    expect(calls.length).toBe(11);
    // Shown again, a world is among the last shown: world 3, used above, outlives world 2 as others come.
    specimenScene(deps, worlds[3]!, SIZE);
    specimenScene(deps, worlds[1]!, SIZE);
    expect(calls.length).toBe(12);
    specimenScene(deps, worlds[3]!, SIZE);
    expect(calls.length).toBe(12);
  });

  it('is cut to the size asked about the first ground place of the cut, a little ground kept under the feet', () => {
    const kits = kitsOf(...ROUTES);
    let ground = { x: -1, ground: -1 };
    let whole = { w: 0, h: 0 };
    const { compose } = counted((scene) => { ground = scene.slots.ground[0]!; whole = { w: scene.w, h: scene.h }; return scene; });
    const scene = specimenScene({ kits: () => kits, compose }, EARTH, SIZE)!;
    expect([scene.w, scene.h, scene.pixels.length, whole]).toEqual([340, 150, 340 * 150, { w: 480, h: 270 }]);
    // The place is in the middle column where the scene has the room, and 12 rows of ground lie under it (150 / 8 is 18: at most 12).
    const x0 = Math.max(0, Math.min(480 - 340, ground.x - 170));
    expect(scene.stand).toEqual({ x: ground.x - x0, ground: Math.min(150 - 1 - 12, ground.ground) });
    expect(scene.stand.ground).toBe(137);
    // Every pixel has a colour of the scene's own: nothing see-through, nothing out of the table.
    expect(scene.pixels.every((value) => value > 0 && value < scene.colours.length)).toBe(true);
    // A size larger than the scene is the whole scene.
    const all = specimenScene({ kits: () => kits }, EARTH, { w: 900, h: 900 })!;
    expect([all.w, all.h, all.stand]).toEqual([480, 270, { x: ground.x, ground: ground.ground }]);
    // The same asked again is the same picture, pixel for pixel.
    expect(specimenScene({ kits: () => kits }, EARTH, SIZE)!.pixels).toEqual(scene.pixels);
  });

  it('with no ground place it is the first place the route stands its life on; with no place at all, the middle of the bottom third', () => {
    const kits = kitsOf(...ROUTES);
    let places = { air: { x: -1, ground: -1 } };
    const noGround = counted((scene) => { places = { air: scene.slots.air[0]! }; return { ...scene, slots: { ...scene.slots, ground: [] } }; });
    const deck = specimenScene({ kits: () => kits, compose: noGround.compose }, JUPITER, { w: 900, h: 900 })!;
    expect(deck.stand).toEqual({ x: places.air.x, ground: places.air.ground });
    const bare = counted((scene) => ({ ...scene, slots: Object.fromEntries(Object.keys(scene.slots).map((kind) => [kind, []])) as unknown as typeof scene.slots }));
    const nowhere = specimenScene({ kits: () => kits, compose: bare.compose }, EARTH, { w: 900, h: 900 }, { wide: 60, kind: 'animal' })!;
    // 480 by 270: the middle column, and the middle row of the bottom third (270 - 1 - 45). No shadow where the scene marks no place.
    expect([nowhere.stand, nowhere.shadow]).toEqual([{ x: 240, ground: 224 }, false]);
  });

  it('on a land route the contact rule\'s shadow lies under the specimen at its own width; elsewhere, and with no specimen, none', () => {
    const kits = kitsOf(...ROUTES);
    const bare = specimenScene({ kits: () => kits }, EARTH, SIZE)!;
    const shadowed = specimenScene({ kits: () => kits }, EARTH, SIZE, { wide: 132, kind: 'animal' })!;
    expect([bare.shadow, shadowed.shadow]).toEqual([false, true]);
    const changed: Array<[number, number]> = [];
    for (let i = 0; i < bare.pixels.length; i++) if (bare.colours[bare.pixels[i]!] !== shadowed.colours[shadowed.pixels[i]!]) changed.push([i % 340, Math.floor(i / 340)]);
    // A lozenge on the place's row, a row above and three below, no wider than three quarters of the specimen (99 of 132).
    const [xs, ys] = [changed.map(([x]) => x), changed.map(([, y]) => y)];
    expect(shadowWidth(132, 'animal')).toBe(99);
    expect(changed.length).toBeGreaterThan(150);
    expect([Math.min(...ys) >= bare.stand.ground - 1, Math.max(...ys) <= bare.stand.ground + 3, Math.max(...xs) - Math.min(...xs) < 99]).toEqual([true, true, true]);
    // Under the specimen, where it stands (at the scene's edge it stands a little in from its place).
    expect(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - shadowed.stand.x)).toBeLessThan(6);
    // Every shadowed pixel is darker than it was.
    const light = (colour: number): number => ((colour >> 16) & 255) + ((colour >> 8) & 255) + (colour & 255);
    expect(changed.every(([x, y]) => light(shadowed.colours[shadowed.pixels[y * 340 + x]!]!) < light(bare.colours[bare.pixels[y * 340 + x]!]!))).toBe(true);
    // A wider specimen has a wider shadow; a plant's is five eighths of its width.
    const count = (foot: { wide: number; kind: 'animal' | 'plant' }): number => {
      const one = specimenScene({ kits: () => kits }, EARTH, SIZE, foot)!;
      return one.pixels.reduce((sum, value, i) => sum + (one.colours[value] === bare.colours[bare.pixels[i]!] ? 0 : 1), 0);
    };
    expect(count({ wide: 60, kind: 'animal' })).toBeLessThan(changed.length);
    expect(count({ wide: 132, kind: 'plant' })).toBeLessThan(changed.length);
    // On the deck nothing stands on the ground: no shadow.
    const deck = specimenScene({ kits: () => kits }, JUPITER, SIZE, { wide: 132, kind: 'animal' })!;
    expect([deck.shadow, deck.pixels]).toEqual([false, specimenScene({ kits: () => kits }, JUPITER, SIZE)!.pixels]);
  });
});
