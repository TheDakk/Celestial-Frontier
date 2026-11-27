import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compose, hashBuffer } from '@cf/art-compose';
import { buildSpeciesRecipe } from '@cf/art-recipe';
import { SCENE_RENDERER_VERSION, SCENE_ROUTES, composeScene, flattenScene, parseSceneKit, standPicture, type SceneRequest, type SceneSlot } from '@cf/art-scene';
import { testSceneKitText, testSpeciesCatalogue } from '@cf/art-testparts';

// The recorded scenes of the five placeholder kits, one a route (fixtures/art/scene-v1.json, written by tools/record-scene-hashes.mjs):
// what the composer drew when they were recorded is what it draws now, pixel for pixel and plane for plane, on every device.
interface Entry extends SceneRequest { label: string; flora: number; hash: string; colours: string; steps: string[]; horizon: number | null; slots: Record<string, SceneSlot[]>; gaps: string[] }
const fixture: { rendererVersion: number; kit: string; entries: Entry[] } = JSON.parse(readFileSync(new URL('../fixtures/art/scene-v1.json', import.meta.url), 'utf8'));
const KITS = Object.fromEntries(SCENE_ROUTES.map((route) => [route, parseSceneKit(testSceneKitText(route))]));
/** The placeholder plant at rest, as the game's own composer draws it: the picture a scene stands on a flora place. */
const plant = (() => {
  const catalogue = testSpeciesCatalogue();
  return compose(buildSpeciesRecipe('testplant', catalogue), 'rest', catalogue).buffer;
})();
const drawn = (entry: Entry) => {
  const scene = composeScene(KITS[entry.route]!, { worldSeed: entry.worldSeed, regionKey: entry.regionKey, route: entry.route, stage: entry.stage, light: entry.light, vegetation: entry.vegetation, water: entry.water });
  const still = flattenScene(scene, (point, picture) => {
    if (point === 'plants') scene.slots.flora.slice(0, entry.flora).forEach((slot, i) => standPicture(picture, plant, slot, i));
  });
  return {
    hash: hashBuffer(still), colours: hashBuffer({ w: scene.colours.length, h: 1, pixels: scene.colours }),
    steps: scene.steps.map((step) => (step.kind === 'plane' ? `${step.name}:${hashBuffer(step.buffer)}` : step.kind === 'water' ? `water:${step.first}-${step.last}` : step.name)),
    horizon: scene.horizon, slots: scene.slots, gaps: scene.gaps,
  };
};

describe('the recorded scenes', () => {
  it('are 30 scenes of the placeholder kits: every route in both stages, every light and state, with and without flora', () => {
    expect(fixture.rendererVersion).toBe(SCENE_RENDERER_VERSION);
    expect(fixture.kit).toBe('art-testparts');
    expect(fixture.entries).toHaveLength(30);
    expect(new Set(fixture.entries.map((e) => e.label)).size).toBe(30);
    expect(new Set(fixture.entries.map((e) => `${e.route} ${e.stage}`)).size).toBe(10);
    expect(new Set(fixture.entries.map((e) => e.light))).toEqual(new Set(['day', 'dusk', 'night', 'storm', 'snow']));
    expect(new Set(fixture.entries.map((e) => e.flora))).toEqual(new Set([0, 1, 2, 3]));
    expect(new Set(fixture.entries.map((e) => e.vegetation))).toEqual(new Set([true, false]));
    expect(new Set(fixture.entries.map((e) => e.water))).toEqual(new Set(['liquid', 'frozen', 'none']));
    expect(new Set(fixture.entries.map((e) => e.worldSeed)).size).toBe(30);
    // The scenes are different pictures, and the four lights four sets of colours.
    expect(new Set(fixture.entries.map((e) => e.hash)).size).toBe(30);
    // The colours differ by the kit, the light and, where a kit has a bare ramp, the world's plant life.
    expect(new Set(fixture.entries.map((e) => e.colours)).size).toBeGreaterThan(10);
    // Each state is seen in a plane or a gap of some scene: ice, a dry bed, and a gap where the kit has no layer for it.
    const steps = fixture.entries.flatMap((e) => e.steps.map((step) => step.split(':')[0]));
    for (const name of ['ice', 'dry', 'water', 'sky-bodies', 'midground', 'residents', 'titan', 'air', 'frame']) expect(steps, name).toContain(name);
    expect(new Set(fixture.entries.flatMap((e) => e.gaps))).toEqual(new Set(['state:ice', 'state:dry']));
  });

  it('each is drawn now as it was recorded: the same still, planes, colours, places and gaps', () => {
    for (const entry of fixture.entries) {
      const { hash, colours, steps, horizon, slots, gaps } = entry;
      expect(drawn(entry), entry.label).toEqual({ hash, colours, steps, horizon, slots, gaps });
    }
  });

  it('the plant in them is a drawn picture, so a scene with flora is not the scene without', () => {
    expect(plant.pixels.some((v) => v !== 0)).toBe(true);
    const withFlora = fixture.entries.find((e) => e.flora > 0 && e.slots['flora']!.length > 0)!;
    expect(drawn({ ...withFlora, flora: 0 }).hash).not.toBe(withFlora.hash);
  });
});
