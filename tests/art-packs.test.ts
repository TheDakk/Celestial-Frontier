import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { colourTable } from '@cf/art-format';
import type { Catalogue } from '@cf/art-format';
import { ICON_NAMES, PIECE_NAMES, parseInterfaceSheet } from '@cf/art-interface';
import { GROWTH_ALTERNATES, GROWTH_FAMILY, GROWTH_FORMS, GROWTH_MARKS, GROWTH_TEMPLATE, recipeFor, speciesKeyOf } from '@cf/art-recipe';
import { _EARTH_NAMES, _earthNamePass } from '@cf/domain-descriptors';
import { makeGenome } from '@cf/domain-genome';
import { TEMPLATES } from '@cf/motion';
import { buildCatalogue, createCreaturePictures } from '../apps/game/src/creature';
import { parseManifest } from '../apps/game/src/packs/manifest';
import type { PackEntry } from '../apps/game/src/packs/manifest';
import { readSceneKits } from '../apps/game/src/scenery/scene-kits';
import { checkInterface } from '../tools/check-interface.mjs';
import { MANIFEST_PATH, PACKS_DIR, verifyPacks } from '../tools/verify-packs.mjs';
import { poseSweepBudget } from './support/budget';

// The art the game ships with: packs/manifest.json, and whatever of it is present and right in the ignored art-packs/
// folder. Each present pack is put through the game's own readers, as a device would read it. A pack that is absent
// is no fault (a fresh clone has none, and the game then draws its stand-ins): the tests pass and the last line says
// how many there are. What is present is held to the whole rule only when every listed parts pack is present, since a
// species is drawn from its family's parts and its own: with some absent, what cannot be drawn is counted and named.
// A pose-sweep file when the packs are present: it composes every packed species in every pose.
poseSweepBudget();

type Genome = Record<string, unknown>;
const GROWTH_TIERS = ['small', 'medium', 'large'] as const;
/** The seeds walked for generated plants, fungi and microbes: the walk stops as soon as every growth form has been met at every tier in each alternate. */
const GROWTH_SEEDS = 2000;

/** A line of the report. Written to the output itself: the test runner shows a passing test's console lines only on a terminal, and the gate's log must hold these. */
const say = (line: string): void => { process.stdout.write(`${line}\n`); };

let listed: readonly PackEntry[] = [];
let present: readonly PackEntry[] = [];
let problems: readonly string[] = [];
let wholeParts = false;
let refused: readonly string[] = [];
let speciesComposed = 0;

const textsOf = (kind: PackEntry['kind']): { name: string; text: string }[] =>
  present.filter((pack) => pack.kind === kind).map((pack) => ({ name: pack.name, text: readFileSync(join(PACKS_DIR, pack.file), 'utf8') }));
/** Lines grouped by the kind of gap (the gap's words before its colon), with a count and the first five of each: what is printed when art is only partly present. */
function grouped(lines: readonly { what: string; gap: string }[]): string {
  const kinds = new Map<string, string[]>();
  for (const { what, gap } of lines) {
    const kind = gap.includes(':') ? gap.slice(0, gap.indexOf(':')) : gap;
    kinds.set(kind, [...(kinds.get(kind) ?? []), `${what} ${gap}`]);
  }
  return [...kinds].map(([kind, all]) => `${kind}: ${all.length} (${all.slice(0, 5).join('; ')})`).join('\n  ');
}

beforeAll(async () => {
  listed = parseManifest(JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))).packs;
  const checked = await verifyPacks();
  problems = checked.problems;
  present = checked.present as readonly PackEntry[];
  const parts = listed.filter((pack) => pack.kind === 'parts');
  wholeParts = parts.length > 0 && parts.every((pack) => present.some((held) => held.name === pack.name));
});

let built: Catalogue | null | undefined;
/** The catalogue of the present parts packs, joined as the game joins them and built once; null when none is present. */
function loadedCatalogue(): Catalogue | null {
  if (built === undefined) {
    const texts = textsOf('parts');
    const made = texts.length === 0 ? null : buildCatalogue(texts.map((pack) => pack.text));
    built = made === null ? null : made.catalogue;
    refused = made === null ? [] : made.problems;
  }
  return built;
}

afterAll(() => {
  say(`art packs: ${present.length} of ${listed.length} present; species composed ${speciesComposed}; stand-ins ${listed.length - present.length}`);
});

/**
 * A genome for every name of the game's Earth lists, by its species key, named as the game names Earth's life: a
 * genome of each kingdom for each place of its list (makeGenome), then the game's own name pass over them all
 * (_earthNamePass gives a row the name at its seed's place in its kingdom's list).
 */
function earthGenomes(): Map<string, Genome> {
  const rows: Genome[] = Object.entries(_EARTH_NAMES).flatMap(([kingdom, names]) => names.map((_, place) => makeGenome(place, kingdom, 1) as unknown as Genome));
  _earthNamePass(rows);
  const byKey = new Map<string, Genome>();
  for (const row of rows) {
    const key = speciesKeyOf(row);
    if (key !== null) byKey.set(key, row);
  }
  return byKey;
}

describe('the art packs of the manifest, as far as they are present', () => {
  it('the manifest lists no pack twice and every present pack is the listed bytes', () => {
    expect(problems).toEqual([]);
    expect(new Set(listed.map((pack) => pack.name)).size).toBe(listed.length);
    // Two packs in one file, on a file system that does not tell case apart, would be one.
    expect(new Set(listed.map((pack) => pack.file.toLowerCase())).size).toBe(listed.length);
  });

  it('every species of the loaded catalogue composes in every pose of its template at its tier with no gap', () => {
    const catalogue = loadedCatalogue();
    if (catalogue === null) {
      say('art packs: no parts pack is present: no species is composed');
      return;
    }
    const held = catalogue;
    // A species is asked for as the game asks: a genome carrying its Earth name, through recipeFor and the game's
    // picture maker.
    const genomes = earthGenomes();

    const told: string[] = [];
    const pictures = createCreaturePictures(held, undefined, (event) => { told.push(`${event.key} ${event.gap}`); });
    const failures: { what: string; gap: string }[] = [];
    let poses = 0;
    for (const [key, species] of held.species) {
      const genome = genomes.get(key);
      if (genome === undefined) {
        failures.push({ what: key, gap: 'name:no Earth name reaches this species pack' });
        continue;
      }
      const template = (TEMPLATES as Readonly<Record<string, { requiredPoses: readonly string[]; optionalPoses: readonly string[] }>>)[species.template];
      if (template === undefined) {
        failures.push({ what: key, gap: `template:${species.template} is no template of the game` });
        continue;
      }
      const recipe = recipeFor(genome, [], held);
      for (const ramp of colourTable(held.palette, recipe.ramps).unknown) failures.push({ what: key, gap: `ramp:${ramp}` });
      // Every pose its template requires, and each of the template's further poses that its scaffold draws.
      const scaffold = held.scaffolds.get(recipe.scaffoldId);
      const further = template.optionalPoses.filter((pose) => scaffold !== undefined && Object.hasOwn(scaffold.poses, pose));
      const before = failures.length;
      for (const pose of [...template.requiredPoses, ...further]) {
        poses++;
        for (const gap of pictures.picture(genome, [], pose).gaps) failures.push({ what: `${key} ${pose}`, gap });
      }
      if (failures.length === before) speciesComposed++;
    }
    const unpacked = [...genomes.keys()].filter((key) => !held.species.has(key)).length;
    say(`art packs: ${held.species.size} species in the catalogue, ${poses} poses composed; ${unpacked} Earth names have no species pack and are drawn as generated life`);
    if (!wholeParts) {
      // Some listed parts pack is absent: what cannot be drawn in full is counted and named, and nothing has thrown.
      say(`art packs: not every listed parts pack is present, so the species are not held to the whole rule\n  refused by the catalogue: ${refused.length === 0 ? 'none' : refused.join('; ')}\n  ${failures.length === 0 ? 'no gap' : grouped(failures)}`);
      return;
    }
    expect(refused).toEqual([]);
    expect(failures.map(({ what, gap }) => `${what} ${gap}`)).toEqual([]);
    expect(told).toEqual([]);
    expect(speciesComposed).toBe(held.species.size);
  });

  it('every growth form composes in each of its tiers, poses and alternates with no gap', () => {
    const catalogue = loadedCatalogue();
    if (catalogue === null || ![...catalogue.scaffolds.values()].some((scaffold) => scaffold.family === GROWTH_FAMILY)) {
      say('art packs: no growth form is present: none is composed');
      return;
    }
    const held = catalogue;
    const wanted = Object.keys(GROWTH_FORMS).flatMap((form) => GROWTH_TIERS.flatMap((tier) => Array.from({ length: GROWTH_ALTERNATES }, (_, v) => `${form}/${tier}/v${v}`)));
    const met = new Set<string>();
    const marks = new Set<string>();
    const failures: { what: string; gap: string }[] = [];
    const pictures = createCreaturePictures(held);
    // Generated life as the game's ecology makes it: a genome of the seed in its kingdom, and a plant of the sea or of
    // the air marked `aq` or `af`.
    const makers: readonly (readonly [string, Genome])[] = [['flora', {}], ['flora', { aq: 1 }], ['flora', { af: 1 }], ['fungi', {}], ['microbe', {}]];
    let walked = 0;
    for (let seed = 1; seed <= GROWTH_SEEDS && met.size < wanted.length; seed++) {
      walked = seed;
      for (const [kingdom, mark] of makers) {
        const genome: Genome = { ...(makeGenome(seed, kingdom, 1) as unknown as Genome), ...mark };
        const what = `${kingdom}${Object.keys(mark).map((name) => ` ${name}`).join('')} seed ${seed}`;
        const recipe = recipeFor(genome, [], held);
        const support = recipe.parts.find((part) => part.slot === 'torso')?.partId ?? '';
        if (recipe.template !== GROWTH_TEMPLATE || !recipe.scaffoldId.startsWith(`${GROWTH_FAMILY}/`)) {
          failures.push({ what, gap: `form:${recipe.scaffoldId} is no growth form: its form is not in the pack at its tier` });
          continue;
        }
        met.add(`${recipe.scaffoldId.slice(GROWTH_FAMILY.length + 1)}/${support.slice(support.lastIndexOf('/') + 1)}`);
        for (const part of recipe.parts) if (part.slot === 'back') marks.add(part.partId.split('/')[2] ?? '');
        for (const ramp of colourTable(held.palette, recipe.ramps).unknown) failures.push({ what, gap: `ramp:${ramp}` });
        for (const pose of TEMPLATES[GROWTH_TEMPLATE].requiredPoses) {
          for (const gap of pictures.picture(genome, [], pose).gaps) failures.push({ what: `${what} ${recipe.scaffoldId} ${pose}`, gap });
        }
      }
    }
    const unmet = wanted.filter((one) => !met.has(one));
    say(`art packs: ${met.size} of ${wanted.length} growth forms by tier and alternate met in ${walked} seeds`);
    if (!wholeParts) {
      say(`art packs: not every listed parts pack is present, so the growth forms are not held to the whole rule\n  ${failures.length === 0 ? 'no gap' : grouped(failures)}`);
      return;
    }
    expect(failures.map(({ what, gap }) => `${what} ${gap}`)).toEqual([]);
    expect(unmet).toEqual([]);
    expect([...marks].sort()).toEqual([...GROWTH_MARKS].sort());
  });

  it('every present scene pack is read as a kit of its own region', () => {
    const packs = textsOf('scene');
    const kits = readSceneKits(packs.map((pack) => pack.text));
    for (const pack of packs) {
      // The pack is named for its region: `scene-<region>`.
      const region = pack.name.replace(/^scene-/, '');
      const own = readSceneKits([pack.text]).kitFor(region, 'land');
      expect(own, `${pack.name} is not read as a kit`).not.toBeNull();
      expect(own?.kit.biome, pack.name).toBe(region);
      for (const { route } of own?.kit.routes ?? []) expect(kits.kitFor(region, route), `${pack.name} ${route}`).toMatchObject({ gap: null, kit: { biome: region } });
    }
    if (packs.length === 0) say('art packs: no scene pack is present: no kit is read');
  });

  it('the present interface pack parses and holds the kit\'s 24 pieces', () => {
    const packs = textsOf('interface');
    for (const pack of packs) {
      const sheet = parseInterfaceSheet(pack.text);
      // The names are the code's own lists: the pieces the app asks the piece drawer for, and the icons a sheet must draw.
      expect(PIECE_NAMES.filter((name) => !sheet.pieces.has(name)), `${pack.name}: pieces not drawn`).toEqual([]);
      expect(ICON_NAMES.filter((name) => !sheet.icons.has(name)), `${pack.name}: icons not drawn`).toEqual([]);
      const report = checkInterface(pack.text);
      expect({ parseError: report.parseError, problems: report.problems, undrawnPieces: report.undrawnPieces }, pack.name).toEqual({ parseError: null, problems: [], undrawnPieces: [] });
    }
    if (packs.length === 0) say('art packs: no interface pack is present: no sheet is read');
  });
});
