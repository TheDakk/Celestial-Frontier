import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compose, hashBuffer } from '@cf/art-compose';
import { buildSpeciesRecipe } from '@cf/art-recipe';
import { SCENE_RENDERER_VERSION, composeScene, parseSceneKit, type SceneLight, type SceneRoute, type SceneSlot, type SceneStage } from '@cf/art-scene';
import { testSceneKitText, testSpeciesCatalogue } from '@cf/art-testparts';

// The recorded scenes of the placeholder kit (fixtures/art/scene-v1.json, written by tools/record-scene-hashes.mjs):
// what the composer drew when they were recorded is what it draws now, pixel for pixel, on every device.
interface Entry { label: string; worldSeed: number; regionKey: string; route: SceneRoute; stage: SceneStage; light: SceneLight; flora: number; hash: string; colours: string; slots: SceneSlot[]; gaps: string[] }
const fixture: { rendererVersion: number; kit: string; entries: Entry[] } = JSON.parse(readFileSync(new URL('../fixtures/art/scene-v1.json', import.meta.url), 'utf8'));
const KIT = parseSceneKit(testSceneKitText());
/** The placeholder plant at rest, as the game's own composer draws it: the picture a scene stands on a flora place. */
const plant = (() => {
  const catalogue = testSpeciesCatalogue();
  const recipe = buildSpeciesRecipe('testplant', catalogue);
  return compose(recipe, 'rest', catalogue).buffer;
})();
const drawn = (entry: Entry) => {
  const scene = composeScene(KIT, { worldSeed: entry.worldSeed, regionKey: entry.regionKey, route: entry.route, stage: entry.stage, light: entry.light, flora: Array.from({ length: entry.flora }, () => plant) });
  return { hash: hashBuffer(scene.buffer), colours: hashBuffer({ w: scene.colours.length, h: 1, pixels: scene.colours }), slots: scene.slots, gaps: scene.gaps };
};

describe('the recorded scenes', () => {
  it('are 30 scenes of the placeholder kit: every route in both stages, every light, with and without flora', () => {
    expect(fixture.rendererVersion).toBe(SCENE_RENDERER_VERSION);
    expect(fixture.kit).toBe('art-testparts');
    expect(fixture.entries).toHaveLength(30);
    expect(new Set(fixture.entries.map((e) => e.label)).size).toBe(30);
    expect(new Set(fixture.entries.map((e) => `${e.route} ${e.stage}`)).size).toBe(10);
    expect(new Set(fixture.entries.map((e) => e.light))).toEqual(new Set(['day', 'dusk', 'night', 'storm']));
    expect(new Set(fixture.entries.map((e) => e.flora))).toEqual(new Set([0, 1, 2, 3]));
    expect(new Set(fixture.entries.map((e) => e.worldSeed)).size).toBeGreaterThan(10);
    // The scenes are different pictures, and the four lights four sets of colours.
    expect(new Set(fixture.entries.map((e) => e.hash)).size).toBe(30);
    expect(new Set(fixture.entries.map((e) => e.colours)).size).toBe(4);
  });

  it('each is drawn now as it was recorded: the same pixels, colours, places and gaps', () => {
    for (const entry of fixture.entries) {
      expect(drawn(entry), entry.label).toEqual({ hash: entry.hash, colours: entry.colours, slots: entry.slots, gaps: entry.gaps });
    }
  });

  it('the plant in them is a drawn picture, so a scene with flora is not the scene without', () => {
    expect(plant.pixels.some((v) => v !== 0)).toBe(true);
    const withFlora = fixture.entries.find((e) => e.flora > 0 && e.slots.some((s) => s.kind === 'flora'))!;
    expect(drawn({ ...withFlora, flora: 0 }).hash).not.toBe(withFlora.hash);
  });
});
