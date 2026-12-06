import { readFileSync } from 'node:fs';
import { parseCatalogueText } from '@cf/art-format';
import type { Catalogue } from '@cf/art-format';

const read = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8');
/** The placeholder pack's text (quadruped.txt): a palette and its parts, a catalogue alone. */
export const testPartsText = (): string => read('./quadruped.txt');
/** The placeholder species pack's text (species.txt): read after testPartsText, it does not parse alone. */
export const testSpeciesPackText = (): string => read('./species.txt');

let cached: Catalogue | undefined;

/**
 * The placeholder catalogue (plain blocks and bars, test inputs only): a scaffold and the parts buildRecipe asks for,
 * for every family and shape at the medium tier, and a fallback for every family at every tier. Parsed once from
 * quadruped.txt.
 */
export function testCatalogue(): Catalogue {
  cached ??= parseCatalogueText(testPartsText());
  return cached;
}

let cachedSpecies: Catalogue | undefined;

/**
 * The placeholder catalogue with the placeholder named species read after it (species.txt): a bird of family `avian`
 * (template `biped-bird`), a headless urchin of family `radial`, a snail of family `gastropod` with no windup or strike,
 * and a plant of family `flora` (template `plant`), each on its own scaffold at the medium tier. A catalogue of its own:
 * testCatalogue holds none of it.
 */
export function testSpeciesCatalogue(): Catalogue {
  cachedSpecies ??= parseCatalogueText(`${testPartsText()}\n${testSpeciesPackText()}`);
  return cachedSpecies;
}
/** The placeholder growth forms' text (growth.txt): read after testPartsText, whose palette and fallbacks it uses. */
export const testGrowthPackText = (): string => read('./growth.txt');

let cachedGrowth: Catalogue | undefined;

/**
 * The placeholder catalogue with the placeholder growth forms read after it (growth.txt): every growth form a
 * generated plant, fungus or microbe can take, in both alternates, at the small, medium and large tiers, and the three
 * mark stamps. A catalogue of its own: testCatalogue holds none of it, so a plant drawn with that one takes its fallback.
 */
export function testGrowthCatalogue(): Catalogue {
  cachedGrowth ??= parseCatalogueText(`${testPartsText()}\n${testGrowthPackText()}`);
  return cachedGrowth;
}
/**
 * The counts pack's text (counts.txt), a catalogue of its own: one four-legged body and one radial body at the medium
 * tier, drawn so that every eye and every limb can be counted in every pose (the pack checker's counting checks).
 */
export const testCountsPackText = (): string => read('./counts.txt');
export const testInterfaceSheetText = (): string => read('./interface.txt');
/** The placeholder pieces of the interface kit (interface-pieces.txt): one plain cut-corner box for each name of the
 *  shared list, each in colours of its own. Read after testInterfaceSheetText: it is no sheet alone. */
export const testInterfacePiecesText = (): string => read('./interface-pieces.txt');
/**
 * A placeholder scenery kit's text (scene-test-<route>.txt): flat bands and blocks, a kit alone. One kit for each
 * route, each of a biome the game lands on by that route: temperate (land), opensea (island), coral (reef), abyssal
 * (abyss), banded (deck).
 */
export const testSceneKitText = (route: 'land' | 'island' | 'reef' | 'abyss' | 'deck' = 'land'): string => read(`./scene-test-${route}.txt`);
