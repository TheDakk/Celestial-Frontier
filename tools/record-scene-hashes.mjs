// Records the golden hashes of composed scenes of the five placeholder scenery kits into fixtures/art/scene-v1.json.
// Usage: node tools/record-scene-hashes.mjs   (no arguments; reads and writes only inside this repository)
// Re-record only on Dakk's word: the file is the promise that every device draws each scene the same.
// Deterministic: running it twice writes a byte-identical file.
import { registerHooks } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The art packages import sibling .ts files without an extension: retry a failed specifier with .ts and /index.ts.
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

const { compose, hashBuffer } = await import('@cf/art-compose');
const { buildSpeciesRecipe } = await import('@cf/art-recipe');
const { SCENE_LIGHTS, SCENE_RENDERER_VERSION, SCENE_ROUTES, SCENE_STAGES, composeScene, flattenScene, parseSceneKit, standPicture } = await import('@cf/art-scene');
const { testSceneKitText, testSpeciesCatalogue } = await import('@cf/art-testparts');

// One placeholder kit a route, each of a biome the game lands on by that route.
const kits = Object.fromEntries(SCENE_ROUTES.map((route) => [route, parseSceneKit(testSceneKitText(route))]));
const catalogue = testSpeciesCatalogue();
// The placeholder plant at rest, as the game's own composer draws it.
const plant = compose(buildSpeciesRecipe('testplant', catalogue), 'rest', catalogue).buffer;
const REGIONS = ['temperate', 'opensea', 'coral', 'abyssal', 'banded', 'jungle', 'tundra'];
const WATERS = ['liquid', 'frozen', 'none'];

// Every route in both stages, three worlds each: 30 scenes. The light, the number of plants, the region and the
// world's state (plant life, water) go round with the scene's number, so each is recorded several times.
// `hash` is the still with the plants stood at the plants point, each on the place the world gives it; `steps` names
// each step in order with each plane's own hash.
const lines = [];
let n = 0;
for (const route of SCENE_ROUTES) {
  for (const stage of SCENE_STAGES) {
    for (let k = 0; k < 3; k++) {
      const request = {
        worldSeed: 101 + 37 * n, regionKey: REGIONS[n % REGIONS.length], route, stage, light: SCENE_LIGHTS[n % SCENE_LIGHTS.length],
        vegetation: n % 2 === 0, water: WATERS[n % WATERS.length],
      };
      const flora = n % 4;
      const scene = composeScene(kits[route], request);
      const still = flattenScene(scene, (point, picture) => {
        if (point === 'plants') scene.slots.flora.slice(0, flora).forEach((slot, i) => standPicture(picture, plant, slot, i));
      });
      lines.push('    ' + JSON.stringify({
        label: `${route}, ${stage}, world ${request.worldSeed} in ${request.regionKey}, ${request.light}, ${flora} flora${request.vegetation ? ', plant life' : ''}, water ${request.water}`,
        ...request, flora,
        hash: hashBuffer(still), colours: hashBuffer({ w: scene.colours.length, h: 1, pixels: scene.colours }),
        steps: scene.steps.map((step) => (step.kind === 'plane' ? `${step.name}:${hashBuffer(step.buffer)}` : step.kind === 'water' ? `water:${step.first}-${step.last}` : step.name)),
        horizon: scene.horizon, slots: scene.slots, gaps: scene.gaps,
      }));
      n++;
    }
  }
}
const out = fileURLToPath(new URL('../fixtures/art/scene-v1.json', import.meta.url));
mkdirSync(fileURLToPath(new URL('../fixtures/art/', import.meta.url)), { recursive: true });
writeFileSync(out, `{\n  "rendererVersion": ${SCENE_RENDERER_VERSION},\n  "kit": "art-testparts",\n  "entries": [\n${lines.join(',\n')}\n  ]\n}\n`);
console.log(`recorded ${lines.length} scenes in scene-v1.json`);
