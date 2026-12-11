/* The check of the art the game ships with: a manifest, and whatever of it is present and right in a packs folder.
   Each present pack is put through the game's own readers, as a device would read it. tests/art-packs.test.ts runs it
   on the repository's own manifest and packs folder; tests/art-packs-controls.test.ts on small packs built for it, with
   faults planted, so every rule here is proved both ways. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalogueReader } from '@cf/art-format';
import type { Catalogue, Palette, Species } from '@cf/art-format';
import { ICON_NAMES, PIECE_NAMES, parseInterfaceSheet } from '@cf/art-interface';
import { GROWTH_ALTERNATES, GROWTH_FAMILY, GROWTH_FORMS, GROWTH_MARKS, GROWTH_MARK_SITES, GROWTH_TEMPLATE, recipeFor, speciesKeyOf } from '@cf/art-recipe';
import { _EARTH_NAMES, _earthNamePass } from '@cf/domain-descriptors';
import { makeGenome } from '@cf/domain-genome';
import { TEMPLATES } from '@cf/motion';
import { buildCatalogue, createCreaturePictures } from '../../apps/game/src/creature';
import { parseManifest } from '../../apps/game/src/packs/manifest';
import type { PackEntry } from '../../apps/game/src/packs/manifest';
import { readSceneKits } from '../../apps/game/src/scenery/scene-kits';
import { checkInterface } from '../../tools/check-interface.mjs';
import { checkSceneKit } from '../../tools/check-scene.mjs';
import { verifyPacks } from '../../tools/verify-packs.mjs';

type Genome = Record<string, unknown>;

/**
 * What the check found. `state`: `none` when no listed pack is in the folder (a fresh clone: the game draws its
 * stand-ins), `whole` when every listed pack is there and is the listed bytes, `partial` for anything between.
 * `manifest`, `species`, `growth`, `scene` and `sheet` are each one line a fault; `lines` is the report to print.
 */
export interface ArtPacksReport {
  readonly state: 'none' | 'whole' | 'partial';
  readonly listed: readonly PackEntry[];
  readonly present: readonly PackEntry[];
  /** The listed packs that are absent or are not the listed bytes, by name. */
  readonly lacking: readonly string[];
  readonly manifest: readonly string[];
  readonly species: readonly string[];
  readonly growth: readonly string[];
  readonly scene: readonly string[];
  readonly sheet: readonly string[];
  readonly speciesComposed: number;
  readonly lines: readonly string[];
}

const GROWTH_TIERS = ['small', 'medium', 'large'] as const;
/** The most seeds walked for generated plants, fungi and microbes; the walk stops as soon as every growth form has been
 *  met at every tier in each alternate, and every mark site of every support has borne a mark. */
const GROWTH_SEEDS = 4000;
/** The optional poses the game asks for today, and what it shows for one a pack does not draw. `alert`: a landing's
 *  resident plays it (apps/game/src/scenery/residents.ts) and the motion kit shows `rest` in its place, the landing
 *  counting the gap `pose:alert`. The others (cast, dodge, victory, tame, feed) have no caller: there is no battle yet. */
const ASKED_TODAY: Readonly<Record<string, string>> = Object.freeze({ alert: 'asked by landings today, shown as rest' });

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

/** Fault lines grouped by their kind (the word before the first colon after the subject), a count and the first five of each. */
function grouped(faults: readonly string[]): string[] {
  const kinds = new Map<string, string[]>();
  for (const fault of faults) {
    const kind = /(?:^| )([a-z-]+):/.exec(fault)?.[1] ?? 'other';
    kinds.set(kind, [...(kinds.get(kind) ?? []), fault]);
  }
  return [...kinds].map(([kind, all]) => `  ${kind}: ${all.length} (${all.slice(0, 5).join('; ')})`);
}

const coloursOf = (palette: Palette, ramp: string): number[] | undefined =>
  (Object.hasOwn(palette.ramps, ramp) ? palette.ramps[ramp] : undefined)?.map((index) => palette.colours.get(index) ?? 0);
const own = (palette: Palette, name: string, shared: string): string => (Object.hasOwn(palette.ramps, name) ? name : shared);

/**
 * The colours a named species is to be shown in, read from the palette by the names the art format gives a species'
 * ramps: `<key>`, `<key>-accent`, `<key>-under`; its own `<key>-iris` and `<key>-bone` where the palette holds them,
 * else the iris ramp of its line and the shared `bone`; its own eye highlight where its line gives one. Each with the
 * first pixel value it colours. A species has no theme, so these are the colours of its picture's table as they stand.
 */
function speciesColours(key: string, species: Species, palette: Palette): { ramp: string; first: number; colours: number[] | undefined }[] {
  const ramps: [string, number][] = [[key, 1], [`${key}-accent`, 5], [`${key}-under`, 9], [own(palette, `${key}-iris`, `iris${species.iris}`), 17]];
  const bone = own(palette, `${key}-bone`, 'bone');
  // A palette with no bone ramp at all shows bone as nothing: no fault of the species.
  if (Object.hasOwn(palette.ramps, bone)) ramps.push([bone, 21]);
  return [
    ...ramps.map(([ramp, first]) => ({ ramp, first, colours: coloursOf(palette, ramp) })),
    { ramp: 'eyeHighlight', first: 14, colours: [palette.colours.get(species.eyeHighlight ?? palette.eyeHighlight) ?? 0] },
  ];
}

/** The faults of every species of the catalogue, the number composed with none, and the optional poses not drawn, by pose. */
function checkSpecies(catalogue: Catalogue): { faults: string[]; composed: number; poses: number; unpacked: number; undrawn: Map<string, number> } {
  // A species is asked for as the game asks: a genome carrying its Earth name, through recipeFor and the game's picture maker.
  const genomes = earthGenomes();
  const faults: string[] = [];
  const undrawn = new Map<string, number>();
  const pictures = createCreaturePictures(catalogue);
  let composed = 0;
  let poses = 0;
  for (const [key, species] of catalogue.species) {
    const before = faults.length;
    const genome = genomes.get(key);
    const template = (TEMPLATES as Readonly<Record<string, { requiredPoses: readonly string[]; optionalPoses: readonly string[] }>>)[species.template];
    if (genome === undefined) {
      faults.push(`${key} name:no Earth name reaches this species pack`);
      continue;
    }
    if (template === undefined) {
      faults.push(`${key} template:${species.template} is no template of the game`);
      continue;
    }
    const recipe = recipeFor(genome, [], catalogue);
    // Every pose its template requires, and each of the template's further poses that its scaffold draws.
    const scaffold = catalogue.scaffolds.get(recipe.scaffoldId);
    const draws = (pose: string): boolean => scaffold !== undefined && Object.hasOwn(scaffold.poses, pose);
    for (const pose of template.optionalPoses) if (!draws(pose)) undrawn.set(pose, (undrawn.get(pose) ?? 0) + 1);
    for (const pose of [...template.requiredPoses, ...template.optionalPoses.filter(draws)]) {
      poses++;
      for (const gap of pictures.picture(genome, [], pose).gaps) faults.push(`${key} ${pose} ${gap}`);
    }
    // Its colours: each ramp of its own is the one the game's picture is painted in.
    const { table } = pictures.picture(genome, [], 'rest');
    for (const { ramp, first, colours } of speciesColours(key, species, catalogue.palette)) {
      if (colours === undefined) faults.push(`${key} ramp:${ramp} is not in the palette`);
      else if (colours.some((colour, i) => table[first + i] !== colour)) faults.push(`${key} colours:${ramp} is not what its picture is painted in`);
    }
    // Its eyes: its line's count is the number of eye places its head (its torso, with no head part) carries at rest,
    // and a species drawn with an eye of its own does not say it has none.
    const host = recipe.parts.find((part) => part.slot === (species.head ? 'head' : 'torso'));
    const places = host === undefined ? undefined : catalogue.parts.get(host.partId)?.frames['rest']?.attach;
    let eyes = 0;
    while (places !== undefined && Object.hasOwn(places, `eye${eyes}`)) eyes++;
    if (places !== undefined && eyes !== species.eyes) faults.push(`${key} eyes:its line says ${species.eyes} and its ${species.head ? 'head' : 'torso'} has places for ${eyes}`);
    if (species.eyes === 0 && catalogue.parts.has(`${species.family}/eyes/${key}/${species.tier}/v0`)) faults.push(`${key} eyes:its line says 0 and its pack draws an eye of its own`);
    if (faults.length === before) composed++;
  }
  return { faults, composed, poses, unpacked: [...genomes.keys()].filter((key) => !catalogue.species.has(key)).length, undrawn };
}

/** The faults of the growth forms, and how far the walk of generated plants, fungi and microbes went. */
function checkGrowth(catalogue: Catalogue): { faults: string[]; line: string } {
  const wanted = Object.keys(GROWTH_FORMS).flatMap((form) => GROWTH_TIERS.flatMap((tier) => Array.from({ length: GROWTH_ALTERNATES }, (_, v) => `${form}/${tier}/v${v}`)));
  const met = new Set<string>();
  const marks = new Set<string>();
  const sites = new Map<string, number>();
  const borne = new Set<string>();
  let siteCount = 0;
  const faults: string[] = [];
  const pictures = createCreaturePictures(catalogue);
  // Generated life as the game's ecology makes it: a genome of the seed in its kingdom, and a plant of the sea or of
  // the air marked `aq` or `af`.
  const makers: readonly (readonly [string, Genome])[] = [['flora', {}], ['flora', { aq: 1 }], ['flora', { af: 1 }], ['fungi', {}], ['microbe', {}]];
  let walked = 0;
  for (let seed = 1; seed <= GROWTH_SEEDS && (met.size < wanted.length || borne.size < siteCount); seed++) {
    walked = seed;
    for (const [kingdom, mark] of makers) {
      const genome: Genome = { ...(makeGenome(seed, kingdom, 1) as unknown as Genome), ...mark };
      const what = `${kingdom}${Object.keys(mark).map((name) => ` ${name}`).join('')} seed ${seed}`;
      const recipe = recipeFor(genome, [], catalogue);
      const support = recipe.parts.find((part) => part.slot === 'torso')?.partId ?? '';
      if (recipe.template !== GROWTH_TEMPLATE || !recipe.scaffoldId.startsWith(`${GROWTH_FAMILY}/`)) {
        faults.push(`${what} form:${recipe.scaffoldId} is no growth form: its form is not in the pack at its tier`);
        continue;
      }
      met.add(`${recipe.scaffoldId.slice(GROWTH_FAMILY.length + 1)}/${support.slice(support.lastIndexOf('/') + 1)}`);
      if (!sites.has(support)) {
        const places = catalogue.parts.get(support)?.frames['rest']?.attach ?? {};
        let count = 0;
        while (count < GROWTH_MARK_SITES && Object.hasOwn(places, `mark${count}`)) count++;
        sites.set(support, count);
        siteCount += count;
      }
      for (const part of recipe.parts) {
        if (part.slot !== 'back') continue;
        marks.add(part.partId.split('/')[2] ?? '');
        borne.add(`${support} ${part.index}`);
      }
      for (const pose of TEMPLATES[GROWTH_TEMPLATE].requiredPoses) {
        for (const gap of pictures.picture(genome, [], pose).gaps) faults.push(`${what} ${recipe.scaffoldId} ${pose} ${gap}`);
      }
    }
  }
  for (const one of wanted) if (!met.has(one)) faults.push(`${one} unmet:no generated plant, fungus or microbe of ${walked} seeds grew as it`);
  if (borne.size < siteCount) faults.push(`sites:${siteCount - borne.size} of the ${siteCount} mark sites bore no mark in ${walked} seeds`);
  for (const mark of GROWTH_MARKS) if (!marks.has(mark)) faults.push(`${mark} unmet:no generated plant, fungus or microbe of ${walked} seeds bore it`);
  return { faults, line: `art packs: ${met.size} of ${wanted.length} growth forms by tier and alternate met, and ${borne.size} of ${siteCount} mark sites bearing a mark, in ${walked} seeds` };
}

type Provides = NonNullable<PackEntry['provides']>;
const TELL = '\u0000';

/**
 * The faults of what parts packs are said to provide, found without the build tool's code: each pack's own text is
 * read by the game's parser (after the shared packs, as the game reads it), and every kind of part, scaffold,
 * stand-in and species it holds must be provided, by the manifest's words, by that pack and by no other; and nothing
 * is provided that no pack holds. `packs` are the parts packs in the manifest's order. A species' key provides its own
 * scaffold (`<family>/<key>/<tier>`) and its own parts (of its line's family and tier, their kind `<key>` or ending
 * `-<key>`). A pack that cannot be read so is a fault by its name: the game reads a pack by need, after the shared
 * packs alone. With `whole` false (some listed pack is not among `packs`) only what the packs given hold is judged:
 * what is provided and held by none of them may be an absent pack's.
 */
export function providedOnce(packs: ReadonlyArray<{ name: string; text: string; provides?: Provides | undefined }>, whole = true): string[] {
  const faults: string[] = [];
  const holders = new Map<string, Set<string>>();
  const providers = new Map<string, Set<string>>();
  const note = (map: Map<string, Set<string>>, what: string, pack: string): void => { map.set(what, (map.get(what) ?? new Set()).add(pack)); };
  const part = (family: string, slot: string, kind: string, tier: string): string => ['the parts', `${family}/${slot}/${kind}/${tier}`, 'are'].join(TELL);
  const scaffold = (family: string, name: string, tier: string): string => ['the scaffold', `${family}/${name}/${tier}`, 'is'].join(TELL);
  const standIn = (family: string, tier: string): string => ['the stand-in of', `${family} ${tier}`, 'is'].join(TELL);
  const speciesOf = (key: string): string => ['the species', key, 'is'].join(TELL);

  // What each text holds: read after the shared packs before it (a shared pack) or after them all (any other).
  const shared = catalogueReader();
  const sharedTexts: string[] = [];
  const species = new Map<string, Species>();
  const held: { name: string; parts: { family: string; slot: string; kind: string; tier: string }[]; scaffolds: { family: string; name: string; tier: string }[] }[] = [];
  const take = (name: string, before: Catalogue, after: Catalogue): void => {
    const fresh = <T>(now: ReadonlyMap<string, T>, earlier: ReadonlyMap<string, T>): [string, T][] => [...now].filter(([key]) => !earlier.has(key));
    const parts = fresh(after.parts, before.parts).map(([, one]) => one);
    const scaffolds = fresh(after.scaffolds, before.scaffolds).map(([id, one]) => ({ family: one.family, name: id.split('/')[1]!, tier: one.tier }));
    for (const one of parts) note(holders, part(one.family, one.slot, one.kind, one.tier), name);
    for (const one of scaffolds) note(holders, scaffold(one.family, one.name, one.tier), name);
    for (const [key] of fresh(after.fallbacks, before.fallbacks)) note(holders, standIn(key.slice(0, key.lastIndexOf('/')), key.slice(key.lastIndexOf('/') + 1)), name);
    for (const [key, one] of fresh(after.species, before.species)) { note(holders, speciesOf(key), name); species.set(key, one); }
    held.push({ name, parts, scaffolds });
  };
  for (const pack of packs.filter((one) => one.provides?.shared === true)) {
    const before = shared.catalogue();
    try {
      shared.add(pack.text);
    } catch (error) {
      faults.push(`pack ${pack.name}: it is not read after the shared packs before it: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    sharedTexts.push(pack.text);
    take(pack.name, before, shared.catalogue());
  }
  const base = shared.catalogue();
  for (const pack of packs.filter((one) => one.provides?.shared !== true)) {
    const reader = catalogueReader();
    try {
      for (const text of sharedTexts) reader.add(text);
      reader.add(pack.text);
    } catch (error) {
      faults.push(`pack ${pack.name}: it is not read after the shared packs alone: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    take(pack.name, base, reader.catalogue());
  }

  // What each pack provides, by the manifest's words alone.
  for (const pack of packs) {
    for (const key of pack.provides?.species ?? []) note(providers, speciesOf(key), pack.name);
    for (const family of pack.provides?.families ?? []) {
      if (family.fallback === true) note(providers, standIn(family.family, family.tier), pack.name);
      for (const name of family.scaffolds ?? []) note(providers, scaffold(family.family, name, family.tier), pack.name);
      for (const [slot, kinds] of Object.entries(family.slots ?? {})) for (const kind of kinds) note(providers, part(family.family, slot, kind, family.tier), pack.name);
    }
  }
  // A species' key provides what is its own, wherever a text holds it: by the species' line, read from the texts.
  const ownerOf = (family: string, tier: string, word: string): string[] => {
    const one = species.get(word);
    return one === undefined || one.family !== family || one.tier !== tier ? [] : packs.filter((pack) => (pack.provides?.species ?? []).includes(word)).map((pack) => pack.name);
  };
  for (const { parts, scaffolds } of held) {
    for (const one of parts) for (const owner of ownerOf(one.family, one.tier, one.kind.slice(one.kind.lastIndexOf('-') + 1))) note(providers, part(one.family, one.slot, one.kind, one.tier), owner);
    for (const one of scaffolds) for (const owner of ownerOf(one.family, one.tier, one.name)) note(providers, scaffold(one.family, one.name, one.tier), owner);
  }

  const said = (names: Set<string> | undefined): string => (names === undefined ? 'no pack' : [...names].sort().join(' and '));
  for (const what of [...new Set([...holders.keys(), ...providers.keys()])].sort()) {
    const [holds, provides] = [holders.get(what), providers.get(what)];
    const right = holds !== undefined && provides !== undefined && holds.size === 1 && provides.size === 1 && [...holds][0] === [...provides][0];
    if (right || (!whole && holds === undefined)) continue;
    const [noun, id, verb] = what.split(TELL) as [string, string, string];
    faults.push(`${noun} ${id} ${verb} held by ${said(holds)} and provided by ${said(provides)}`);
  }
  return faults;
}

/** Checks the manifest at `manifestPath` and what of it is in `packsDir`. Never throws for a fault of the art. */
export async function checkArtPacks({ manifestPath, packsDir }: { manifestPath: string; packsDir: string }): Promise<ArtPacksReport> {
  const lines: string[] = [];
  const manifest: string[] = [];
  let listed: readonly PackEntry[] = [];
  try {
    listed = parseManifest(JSON.parse(readFileSync(manifestPath, 'utf8'))).packs;
  } catch { /* verifyPacks says why */ }
  const checked = await verifyPacks({ manifestPath, packsDir });
  manifest.push(...checked.problems);
  const present = checked.present as readonly PackEntry[];
  const lacking = listed.filter((pack) => !present.some((held) => held.name === pack.name)).map((pack) => pack.name);
  const anyFile = listed.some((pack) => existsSync(join(packsDir, pack.file)));
  const state = lacking.length === 0 && listed.length > 0 ? 'whole' : anyFile ? 'partial' : 'none';
  // Two packs in one file, on a file system that does not tell case apart, would be one.
  if (new Set(listed.map((pack) => pack.file.toLowerCase())).size !== listed.length) manifest.push('pack manifest: two packs share a file name');
  // The palette is the first pack: every parts pack after it is read with its colours.
  const firstParts = listed.find((pack) => pack.kind === 'parts');
  if (firstParts !== undefined && (firstParts.name !== 'parts-shared' || listed[0] !== firstParts)) manifest.push(`pack manifest: its first pack is ${listed[0]?.name ?? 'none'}, not parts-shared`);

  const textsOf = (kind: PackEntry['kind']): { name: string; text: string; provides: PackEntry['provides'] }[] =>
    present.filter((pack) => pack.kind === kind).map((pack) => ({ name: pack.name, text: readFileSync(join(packsDir, pack.file), 'utf8'), provides: pack.provides }));

  const species: string[] = [];
  const growth: string[] = [];
  let speciesComposed = 0;
  const parts = textsOf('parts');
  // What each present parts pack is said to provide is what its text holds, read after the shared packs alone: the
  // game asks for a pack by what the manifest says of it. Held only while every shared pack is there to read after.
  // By a walk that shares none of the build tool's code (providedOnce): each thing a text holds is provided by the
  // one pack that holds it. The tool's own check ran when the manifest was built.
  const sharedListed = listed.filter((pack) => pack.provides?.shared === true);
  if (sharedListed.every((pack) => present.some((held) => held.name === pack.name))) manifest.push(...providedOnce(parts, lacking.length === 0).map((fault) => `pack manifest: ${fault}`));
  if (parts.length === 0) {
    lines.push('art packs: no parts pack is present: no species and no growth form is composed');
  } else {
    const built = buildCatalogue(parts.map((pack) => pack.text));
    for (const refused of built.problems) species.push(`catalogue refused:${refused}`);
    const found = checkSpecies(built.catalogue);
    species.push(...found.faults);
    speciesComposed = found.composed;
    lines.push(`art packs: ${built.catalogue.species.size} species in the catalogue, ${found.poses} poses composed; ${found.unpacked} Earth names have no species pack and are drawn as generated life`);
    const undrawn = [...found.undrawn];
    const total = undrawn.reduce((sum, [, count]) => sum + count, 0);
    lines.push(`art packs: optional poses not drawn: ${total}${total === 0 ? '' : ` (${undrawn.map(([pose, count]) => `${pose} ${count}: ${ASKED_TODAY[pose] ?? 'no caller yet'}`).join('; ')})`}`);
    if ([...built.catalogue.scaffolds.values()].some((scaffold) => scaffold.family === GROWTH_FAMILY)) {
      const walked = checkGrowth(built.catalogue);
      growth.push(...walked.faults);
      lines.push(walked.line);
    } else {
      lines.push('art packs: no growth form is present: none is composed');
    }
  }

  const scene: string[] = [];
  const kits = textsOf('scene');
  const held = readSceneKits(kits.map((pack) => pack.text));
  for (const pack of kits) {
    // The pack is named for its region, `scene-<region>`: a landing there is shown with it and no stand-in.
    const region = pack.name.replace(/^scene-/, '');
    const kit = held.kitFor(region, 'land');
    if (kit === null || kit.gap !== null || kit.kit.biome !== region) scene.push(`${pack.name} region:it is not read as the kit of ${region}`);
    const report = checkSceneKit(pack.text);
    for (const fault of [...report.parseErrors, ...report.problems]) scene.push(`${pack.name} kit:${fault}`);
  }
  if (kits.length === 0) lines.push('art packs: no scene pack is present: no kit is read');

  const sheet: string[] = [];
  const sheets = textsOf('interface');
  for (const pack of sheets) {
    const report = checkInterface(pack.text);
    if (report.parseError !== null) {
      sheet.push(`${pack.name} sheet:${report.parseError}`);
      continue;
    }
    for (const fault of report.problems) sheet.push(`${pack.name} sheet:${fault}`);
    // The names are the code's own lists: the pieces the app asks the piece drawer for, and the icons a sheet must draw.
    const read = parseInterfaceSheet(pack.text);
    for (const name of PIECE_NAMES) if (!read.pieces.has(name)) sheet.push(`${pack.name} piece:${name} is not drawn`);
    for (const name of ICON_NAMES) if (!read.icons.has(name)) sheet.push(`${pack.name} icon:${name} is not drawn`);
  }
  if (sheets.length === 0) lines.push('art packs: no interface pack is present: no sheet is read');

  if (state === 'partial') {
    lines.push(`art packs: the folder holds some of the listed packs and not others, so what follows is counted and named and the art is not proved\n  absent or not the listed bytes: ${lacking.join(', ')}`);
    for (const [name, faults] of [['species', species], ['growth forms', growth], ['scene', scene], ['interface', sheet]] as const) {
      lines.push(`  ${name}: ${faults.length === 0 ? 'no fault' : `${faults.length} faults`}`, ...grouped(faults).map((line) => `  ${line}`));
    }
  }
  lines.push(`art packs: ${present.length} of ${listed.length} present; species composed ${speciesComposed}; stand-ins ${listed.length - present.length}`);
  return { state, listed, present, lacking, manifest, species, growth, scene, sheet, speciesComposed, lines };
}
