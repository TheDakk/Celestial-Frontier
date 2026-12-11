// The check of the shipped art (tests/support/art-packs.ts), proved both ways on small packs built by the build tool
// from the placeholder art: whole and right it finds no fault; with a fault planted it names it; with a pack missing it
// says the folder is partial. tests/art-packs.test.ts runs the same check on the repository's own packs.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { testGrowthPackText, testInterfacePiecesText, testInterfaceSheetText, testPartsText, testSceneKitText, testSpeciesPackText } from '@cf/art-testparts';
import { buildPacks } from '../tools/build-packs.mjs';
import { checkArtPacks, providedOnce } from './support/art-packs';
import type { ArtPacksReport } from './support/art-packs';
import { poseSweepBudget } from './support/budget';

poseSweepBudget();
const made: string[] = [];
afterAll(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const scratch = (): string => { const dir = mkdtempSync(join(tmpdir(), 'art-packs-')); made.push(dir); return dir; };

// The placeholder species under four names of the game's Earth lists: a species is asked for by its Earth name.
const SPECIES = testSpeciesPackText().replaceAll('testbird', 'albatross').replaceAll('testurchin', 'seaurchin').replaceAll('testsnail', 'snail').replaceAll('testplant', 'aloe');
/** The placeholder art, without its growth forms: walking those takes seconds, and one test below does. */
const ART = (): Record<string, string> => ({
  'parts/palette.txt': testPartsText(),
  'parts/avian/albatross-medium.txt': SPECIES,
  'kits/temperate/kit.txt': testSceneKitText('land'),
  'interface/interface.txt': `${testInterfaceSheetText()}\n${testInterfacePiecesText()}`,
});
async function built(set: Record<string, string>): Promise<{ manifestPath: string; packsDir: string }> {
  const art = scratch();
  for (const [path, text] of Object.entries(set)) { mkdirSync(dirname(join(art, path)), { recursive: true }); writeFileSync(join(art, path), text); }
  const git = (...args: string[]): void => { execFileSync('git', ['-C', art, '-c', 'user.name=test', '-c', 'user.email=test', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' }); };
  git('init', '--quiet'); git('add', '--all'); git('commit', '--quiet', '--message', 'art');
  const dir = scratch();
  const at = { manifestPath: join(dir, 'manifest.json'), packsDir: join(dir, 'art-packs') };
  await buildPacks({ art, out: at.packsDir, manifestPath: at.manifestPath });
  return at;
}
const faults = (r: ArtPacksReport): string[] => [...r.manifest, ...r.species, ...r.growth, ...r.scene, ...r.sheet];

/** The text without the block that starts at the line `start` and ends before the next line that begins with one of `ends`. */
function without(text: string, start: string, ends: readonly string[]): string {
  const lines = text.split('\n');
  const from = lines.indexOf(start);
  if (from < 0) throw new Error(`no line ${start}`);
  let to = from + 1;
  while (to < lines.length && !ends.some((word) => (lines[to] as string).startsWith(word))) to++;
  lines.splice(from, to - from);
  return lines.join('\n');
}
/** The art with one text changed; throws when the change changes nothing, so no fault is planted in name only. */
function planted(path: string, change: (text: string) => string): Record<string, string> {
  const art = ART();
  const after = change(art[path] as string);
  if (after === art[path]) throw new Error(`nothing planted in ${path}`);
  return { ...art, [path]: after };
}
const BLOCKS = ['part ', 'scaffold ', 'palette', 'fallback ', 'species '];

describe('the check of the art packs, on packs built from the placeholder art', () => {
  it('whole and right: no fault, and the last line counts them', async () => {
    const r = await checkArtPacks(await built(ART()));
    expect(faults(r)).toEqual([]);
    expect([r.state, r.speciesComposed, r.lacking]).toEqual(['whole', 4, []]);
    expect(r.lines.at(-1)).toBe('art packs: 4 of 4 present; species composed 4; stand-ins 0');
    expect(r.lines.some((line) => line.startsWith('art packs: optional poses not drawn: 18 (alert 3: asked by landings today, shown as rest; cast 3: no caller yet;'))).toBe(true);
  });

  it('no pack in the folder: no fault, and every listed pack is a stand-in', async () => {
    const at = await built(ART());
    rmSync(at.packsDir, { recursive: true });
    const r = await checkArtPacks(at);
    expect(faults(r)).toEqual([]);
    expect([r.state, r.speciesComposed]).toEqual(['none', 0]);
    expect(r.lines.at(-1)).toBe('art packs: 0 of 4 present; species composed 0; stand-ins 4');
  });

  it('one pack absent and a fault in another: the folder is partial, the absent pack and the fault are both named', async () => {
    const at = await built(planted('parts/avian/albatross-medium.txt', (text) => text.replace('ramp albatross-accent 5 6 7 8\n', '')));
    rmSync(join(at.packsDir, 'scene-temperate.txt'));
    const r = await checkArtPacks(at);
    expect([r.state, r.lacking]).toEqual(['partial', ['scene-temperate']]);
    expect(r.species).toContain('albatross ramp:albatross-accent is not in the palette');
    const said = r.lines.join('\n');
    expect(said).toContain('absent or not the listed bytes: scene-temperate');
    expect(said).toContain('albatross ramp:albatross-accent is not in the palette');
    expect(r.lines.at(-1)).toBe('art packs: 3 of 4 present; species composed 3; stand-ins 1');
  });

  it('one byte of a pack changed: the pack is named and the folder is partial', async () => {
    const at = await built(ART());
    const path = join(at.packsDir, 'interface.txt');
    const bytes = readFileSync(path);
    bytes[100] = (bytes[100] as number) ^ 1;
    writeFileSync(path, bytes);
    const r = await checkArtPacks(at);
    expect(r.manifest).toEqual(['pack interface: interface.txt is present with the wrong hash']);
    expect([r.state, r.lacking]).toEqual(['partial', ['interface']]);
  });

  it('the palette not the first pack of the manifest is a fault', async () => {
    const at = await built(ART());
    const manifest = JSON.parse(readFileSync(at.manifestPath, 'utf8')) as { format: 2; packs: { name: string }[] };
    manifest.packs.push(manifest.packs.shift() as { name: string });
    writeFileSync(at.manifestPath, JSON.stringify(manifest));
    const r = await checkArtPacks(at);
    expect(r.manifest).toEqual(['pack manifest: its first pack is species-avian-albatross, not parts-shared']);
  });

  it('a manifest that says a pack provides what its text does not hold is a fault, by the pack\'s name', async () => {
    type Listed = { name: string; provides?: { species?: string[]; families?: { family: string; tier: string; slots?: Record<string, string[]> }[] } };
    const lied = async (change: (packs: Listed[]) => void): Promise<readonly string[]> => {
      const at = await built(ART());
      const manifest = JSON.parse(readFileSync(at.manifestPath, 'utf8')) as { format: 2; packs: Listed[] };
      const before = JSON.stringify(manifest);
      change(manifest.packs);
      if (JSON.stringify(manifest) === before) throw new Error('nothing planted in the manifest');
      writeFileSync(at.manifestPath, JSON.stringify(manifest));
      return (await checkArtPacks(at)).manifest;
    };
    const species = (packs: Listed[]): Listed => packs.find((pack) => pack.name === 'species-avian-albatross')!;
    // As built it says the four species of the file, and the check has no fault (the first test of this file).
    expect((JSON.parse(readFileSync((await built(ART())).manifestPath, 'utf8')) as { packs: Listed[] }).packs.map((pack) => pack.provides?.species ?? [])).toEqual([[], ['albatross', 'aloe', 'seaurchin', 'snail'], [], []]);
    // A species left out: the game would never ask this pack for the snail.
    const left = await lied((packs) => { species(packs).provides!.species = ['albatross', 'aloe', 'seaurchin']; });
    // The snail and what is its own are provided by no pack.
    expect(left).toContain('pack manifest: the species snail is held by species-avian-albatross and provided by no pack');
    expect(left).toContain('pack manifest: the scaffold gastropod/snail/medium is held by species-avian-albatross and provided by no pack');
    // A species it does not hold: the game would ask it for a wolf it cannot give.
    expect(await lied((packs) => { species(packs).provides!.species!.push('wolf'); })).toEqual(['pack manifest: the species wolf is held by no pack and provided by species-avian-albatross']);
    // A kind of part moved to another pack's entry: said of both packs, and of the two that now provide it.
    const moved = await lied((packs) => {
      const from = packs[0]!.provides!.families![0]!;
      const slot = Object.keys(from.slots!)[0]!;
      species(packs).provides!.families = [...(species(packs).provides!.families ?? []), { family: from.family, tier: from.tier, slots: { [slot]: [from.slots![slot]![0]!] } }];
    });
    expect(moved.length).toBe(1);
    expect(moved[0]).toMatch(/^pack manifest: the parts \S+ are held by parts-shared and provided by parts-shared and species-avian-albatross$/);
    // A pack that needs what another pack that is not shared brings cannot be read by need: named.
    const apart = await built(ART());
    const texts = (JSON.parse(readFileSync(apart.manifestPath, 'utf8')) as { packs: (Listed & { kind: string; file: string })[] }).packs.filter((pack) => pack.kind === 'parts')
      .map((pack) => ({ name: pack.name, provides: pack.provides, text: readFileSync(join(apart.packsDir, pack.file), 'utf8') }));
    expect(providedOnce(texts)).toEqual([]);
    expect(providedOnce(texts.map((pack) => (pack.name === 'species-avian-albatross' ? { ...pack, text: pack.text.replace('ramp albatross-accent 5 6 7 8', 'ramp albatross-accent 5 6 7 99999') } : pack)))[0])
      .toBe('pack species-avian-albatross: it is not read after the shared packs alone: palette: colour 99999 used but not defined');
  });

  it('each thing the packs hold is provided by the one pack whose text holds it: read from the texts by the game\'s parser, with none of the tool\'s code', async () => {
    type Provides = { shared?: true; species?: string[]; families?: { family: string; tier: string; fallback?: true; scaffolds?: string[]; slots?: Record<string, string[]> }[] };
    const at = await built({ ...ART(), 'parts/growth/forms.txt': testGrowthPackText() });
    const listed = (JSON.parse(readFileSync(at.manifestPath, 'utf8')) as { packs: { name: string; kind: string; file: string; provides?: Provides }[] }).packs.filter((pack) => pack.kind === 'parts');
    const packs = (change: (provides: Record<string, Provides>) => void = () => {}): { name: string; text: string; provides: Provides }[] => {
      const copy = listed.map((pack) => ({ name: pack.name, text: readFileSync(join(at.packsDir, pack.file), 'utf8'), provides: structuredClone(pack.provides ?? {}) }));
      const before = JSON.stringify(copy.map((pack) => pack.provides));
      change(Object.fromEntries(copy.map((pack) => [pack.name, pack.provides])));
      if (before !== '' && change.length > 0 && JSON.stringify(copy.map((pack) => pack.provides)) === before) throw new Error('nothing planted');
      return copy;
    };
    expect(providedOnce(packs())).toEqual([]);
    // The fixture has what the planted faults need: a pack with several scaffolds of one family and tier.
    const growth = (provides: Record<string, Provides>): NonNullable<Provides['families']>[number] => provides['parts-growth-forms']!.families!.find((family) => (family.scaffolds ?? []).length > 1)!;
    expect(growth(Object.fromEntries(packs().map((pack) => [pack.name, pack.provides]))).scaffolds!.length).toBeGreaterThan(1);
    // The last scaffold of a list dropped: nothing provides it.
    let dropped = '';
    const lost = providedOnce(packs((provides) => { const family = growth(provides); dropped = `growth/${family.scaffolds!.pop()!}/${family.tier}`; }));
    expect(lost).toEqual([`the scaffold ${dropped} is held by parts-growth-forms and provided by no pack`]);
    // A kind listed by a pack that does not hold it; a kind no pack holds; a stand-in claimed; a species moved.
    expect(providedOnce(packs((provides) => { provides['species-avian-albatross']!.families!.push({ family: 'growth', tier: 'small', slots: { torso: ['broad-tree'] } }); })))
      .toEqual(['the parts growth/torso/broad-tree/small are held by parts-growth-forms and provided by parts-growth-forms and species-avian-albatross']);
    expect(providedOnce(packs((provides) => { growth(provides).slots!['torso']!.push('oak'); }))[0]).toMatch(/^the parts growth\/torso\/oak\/\w+ are held by no pack and provided by parts-growth-forms$/);
    expect(providedOnce(packs((provides) => { growth(provides).fallback = true; }))[0]).toMatch(/^the stand-in of growth \w+ is held by no pack and provided by parts-growth-forms$/);
    expect(providedOnce(packs((provides) => { provides['parts-growth-forms']!.species = [provides['species-avian-albatross']!.species!.pop()!]; })))
      .toContain('the species snail is held by species-avian-albatross and provided by parts-growth-forms');
    // A species' own parts are provided by its key, and only where the family and the tier are its own: with the
    // species' key gone its parts and its scaffold are provided by no pack.
    const orphaned = providedOnce(packs((provides) => { provides['species-avian-albatross']!.species = provides['species-avian-albatross']!.species!.filter((key) => key !== 'albatross'); }));
    expect(orphaned).toContain('the species albatross is held by species-avian-albatross and provided by no pack');
    expect(orphaned).toContain('the scaffold avian/albatross/medium is held by species-avian-albatross and provided by no pack');
    expect(orphaned.some((fault) => /^the parts avian\/torso\/albatross\/medium are held by species-avian-albatross and provided by no pack$/.test(fault))).toBe(true);
  });

  it('a species without a pose its template requires, without a ramp of its own, or with another eye count than its head has places for, is named', async () => {
    const species = async (change: (text: string) => string): Promise<readonly string[]> => (await checkArtPacks(await built(planted('parts/avian/albatross-medium.txt', change)))).species;
    expect(await species((text) => {
      const at = text.indexOf('scaffold avian/albatross/medium');
      return text.slice(0, at) + without(text.slice(at), 'pose faint', ['pose ', ...BLOCKS]);
    })).toEqual(['albatross faint pose:faint']);
    expect(await species((text) => text.replace('ramp albatross-under 9 10 11 12\n', ''))).toEqual(['albatross ramp:albatross-under is not in the palette']);
    expect(await species((text) => text.replace('species albatross avian medium legs=2 eyes=1', 'species albatross avian medium legs=2 eyes=0')))
      .toEqual(['albatross eyes:its line says 0 and its head has places for 1', 'albatross eyes:its line says 0 and its pack draws an eye of its own']);
    // A species no Earth name reaches can never be asked for by the game.
    expect(await species((text) => text.replaceAll('snail', 'testsnail'))).toEqual(['testsnail name:no Earth name reaches this species pack']);
  });

  it('a species with a bone ramp or an iris ramp of its own is held to it, and the game paints it so', async () => {
    // Own ramps in colours no shared ramp has: the check reads them from the palette and the game's picture agrees.
    const own = 'palette\ncolour 300 a00001\ncolour 301 b00002\ncolour 302 c00003\ncolour 303 d00004\nramp bone 1 2 3 4\nramp albatross-bone 300 301 302 303\nramp albatross-iris 303 302 301 300\n';
    const r = await checkArtPacks(await built(planted('parts/avian/albatross-medium.txt', (text) => `${own}${text}`)));
    expect(faults(r)).toEqual([]);
    expect(r.speciesComposed).toBe(4);
  });

  it('a kit under another region\'s name, and a kit without the places the game stands its life on, are named', async () => {
    const { 'kits/temperate/kit.txt': kit, ...rest } = ART();
    const moved = await checkArtPacks(await built({ ...rest, 'kits/coral/kit.txt': kit as string }));
    expect(moved.scene[0]).toBe('scene-coral region:it is not read as the kit of coral');
    const bare = await checkArtPacks(await built(planted('kits/temperate/kit.txt', (text) => text.replace(/^slot ground\d .*\n/gm, ''))));
    expect(bare.scene.length).toBeGreaterThan(0);
    expect(bare.scene.every((fault) => fault.startsWith('scene-temperate kit:') && fault.includes('ground'))).toBe(true);
  });

  it('a sheet without one of the pieces, or without an icon it must draw, is named', async () => {
    const piece = await checkArtPacks(await built(planted('interface/interface.txt', (text) => text.replace('\npiece slider ', '\npiece sliderx '))));
    expect(piece.sheet).toContain('interface piece:slider is not drawn');
    const icon = await checkArtPacks(await built(planted('interface/interface.txt', (text) => text.replace('\nicon search ', '\nicon searchx '))));
    expect(icon.sheet).toContain('interface icon:search is not drawn');
  });

  it('a growth form without its foliage in one alternate is named, and the forms beside it are walked whole', async () => {
    const r = await checkArtPacks(await built({ ...ART(), 'parts/growth/forms.txt': without(testGrowthPackText(), 'part growth/bodyFeature/broad-tree/small/v1', BLOCKS) }));
    expect(r.growth.length).toBeGreaterThan(0);
    expect(r.growth.every((fault) => fault.includes('growth/broad-tree/small') && fault.endsWith('missing:growth/bodyFeature/broad-tree/small/v1'))).toBe(true);
    expect(r.lines.some((line) => /^art packs: 114 of 114 growth forms by tier and alternate met, and (\d+) of \1 mark sites bearing a mark, in \d+ seeds$/.test(line))).toBe(true);
    expect([...r.manifest, ...r.species, ...r.scene, ...r.sheet]).toEqual([]);
  });
});
