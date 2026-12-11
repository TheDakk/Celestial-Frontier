import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { testGrowthPackText, testInterfaceSheetText, testPartsText, testSceneKitText, testSpeciesPackText } from '@cf/art-testparts';
import { catalogueReader, parseCatalogueText } from '@cf/art-format';
import { checkPackBytes, parseManifest, PACK_MAX_BYTES } from '../apps/game/src/packs/manifest';
import { buildPacks, manifestText, planPacks, providesFaults } from '../tools/build-packs.mjs';
import { REPO_ROOT } from '../tools/tracked-files.mjs';
import { verifyPacks } from '../tools/verify-packs.mjs';

const made: string[] = [];
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'build-packs-'));
  made.push(dir);
  return dir;
};

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const files = (set: Record<string, string>): { path: string; bytes: Uint8Array }[] => Object.entries(set).map(([path, t]) => ({ path, bytes: utf8(t) }));

/** A part of two rows: real syntax, a top-level block of its own. */
const partText = (id: string): string => `part ${id}\nframe rest anchor=0,0\n11\n11\n`;

const gitIn = (dir: string, ...args: string[]): string =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=test', '-c', 'user.email=test', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe', encoding: 'utf8' }).trim();
function put(dir: string, set: Record<string, string | Uint8Array>): void {
  for (const [path, t] of Object.entries(set)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), t);
  }
}
/** Commits everything in the folder as it stands; the new commit's name. */
function commitAll(dir: string): string {
  gitIn(dir, 'add', '--all');
  gitIn(dir, 'commit', '--quiet', '--message', 'art');
  return gitIn(dir, 'rev-parse', 'HEAD');
}
/** An artwork repository of one commit holding `set`, made in a scratch folder. */
function artRepo(set: Record<string, string>): string {
  const dir = scratch();
  put(dir, set);
  gitIn(dir, 'init', '--quiet');
  commitAll(dir);
  return dir;
}
/** Every file of a folder by name, as hex: what a build left there. */
const gitInPlain = (dir: string, ...args: string[]): string => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  return execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe', encoding: 'utf8', env }).trim();
};
const folder = (dir: string): Record<string, string> => Object.fromEntries(readdirSync(dir).sort().map((name) => [name, readFileSync(join(dir, name)).toString('hex')]));
/** Art in the real text formats: the placeholder texts, and three small tier files of a family of their own. */
const REAL = (): Record<string, string> => ({
  'parts/palette.txt': testPartsText(),
  'parts/zed/small.txt': partText('zed/torso/body/small/v0'),
  'parts/zed/medium.txt': partText('zed/torso/body/medium/v0'),
  'parts/zed/large.txt': partText('zed/torso/body/large/v0'),
  'parts/avian/testbird-medium.txt': testSpeciesPackText(),
  'parts/growth/forms.txt': testGrowthPackText(),
  'kits/temperate/kit.txt': testSceneKitText('land'),
  'kits/coral/kit.txt': testSceneKitText('reef'),
  'interface/interface.txt': testInterfaceSheetText(),
});
function target(): { out: string; manifestPath: string } {
  const dir = scratch();
  return { out: join(dir, 'art-packs'), manifestPath: join(dir, 'manifest.json') };
}

/** A part of `rows` rows of ten pixels: a block of a known size. */
const rowsPart = (id: string, rows: number): string => `part ${id}\nframe rest anchor=0,0\n${`${'1'.repeat(10)}\n`.repeat(rows)}`;
const SCAFFOLD = (id: string): string => `scaffold ${id} origin=0,0\npose rest\nentry torso 0 rest 0 0\n`;
/** A species file in the real syntax: its own colours, its line, its scaffold and its own parts. */
const speciesText = (key: string, family: string, tier: string, extra = ''): string => [
  `palette\ncolour ${key.length * 1000 + key.charCodeAt(0)} 102030\nramp ${key} 0 0 0 0\n`,
  `species ${key} ${family} ${tier} legs=4 eyes=1 iris=0 tail=0\n`,
  SCAFFOLD(`${family}/${key}/${tier}`),
  partText(`${family}/torso/${key}/${tier}/v0`),
  partText(`${family}/farLimbs/fore-${key}/${tier}/v0`),
  extra,
].join('');
/** A tier file as the real ones are: its slots mixed through it, a note before a block, a scaffold and a stand-in. */
const TIER_BLOCKS: readonly string[] = [
  rowsPart('zed/torso/a/large/v0', 2),
  rowsPart('zed/head/h0/large/v0', 6),
  rowsPart('zed/torso/a/large/v1', 2),
  rowsPart('zed/head/h1/large/v0', 6),
  rowsPart('zed/head/h0/large/v1', 6),
  rowsPart('zed/tail/t0/large/v0', 2),
  SCAFFOLD('zed/a/large'),
  'fallback zed zed/torso/fallback/large/v0\n',
  rowsPart('zed/torso/fallback/large/v0', 2),
  rowsPart('zed/tail/t1/large/v0', 2),
  rowsPart('zed/eyes/eye/large/v0', 2),
  SCAFFOLD('zed/b/large'),
];
const TIER = TIER_BLOCKS.join('');
const size = (t: string): number => utf8(t).byteLength;
/** Sizes under which TIER is packed by what it holds: its torso and its tail parts each fit one pack, its head parts do not. */
const HELD = { splitOver: size(TIER) - 1, pieceMax: 2 * size(rowsPart('zed/head/h0/large/v0', 6)) + 10 };
const SET: Record<string, string> = {
  'interface/interface.txt': 'the interface\n',
  'kits/temperate/kit.txt': 'kit temperate\n',
  'kits/coral/kit.txt': 'kit coral\n',
  'parts/zed/wolf-medium.txt': speciesText('wolf', 'zed', 'medium'),
  'parts/zed/ant-large.txt': speciesText('ant', 'zed', 'large'),
  'parts/zed/small.txt': partText('zed/torso/a/small/v0') + SCAFFOLD('zed/a/small'),
  'parts/zed/large.txt': TIER,
  'parts/zed/medium.txt': partText('zed/torso/a/medium/v0'),
  'parts/growth/tree.txt': partText('growth/torso/tree/small/v0') + SCAFFOLD('growth/tree/small') + partText('growth/torso/tree/large/v0'),
  'parts/growth/bush.txt': partText('growth/torso/bush/small/v0') + partText('growth/bodyFeature/bush/small/v0'),
  'parts/growth/stamps.txt': partText('growth/back/fruit/small/v0'),
  'parts/alpha/medium.txt': partText('alpha/torso/a/medium/v0'),
  'parts/alpha/bee-medium.txt': speciesText('bee', 'earth-alpha', 'medium', 'fallback earth-alpha earth-alpha/torso/fallback/medium/v0\n' + partText('earth-alpha/torso/fallback/medium/v0')
    // A part of another family whose kind ends in the species' key: not the species' own, so it is listed.
    + partText('zed/back/crest-bee/medium/v0')),
  'parts/palette.txt': 'palette\ncolour 0 000000\noutline 0\neye 0\neyeHighlight 0\nglow 0\n',
  'parts/.gitkeep': '',
};
/** The files' texts joined in the order the rule before this one packed them: palette, tier files, growth, species. */
const OLD_ORDER = ['parts/palette.txt', 'parts/alpha/medium.txt', 'parts/zed/small.txt', 'parts/zed/medium.txt', 'parts/zed/large.txt',
  'parts/growth/bush.txt', 'parts/growth/stamps.txt', 'parts/growth/tree.txt', 'parts/alpha/bee-medium.txt', 'parts/zed/ant-large.txt', 'parts/zed/wolf-medium.txt'];
type Planned = ReturnType<typeof planPacks>[number];
const partsOf = (packs: readonly Planned[]): Planned[] => packs.filter((p) => p.kind === 'parts');
const named = (packs: readonly Planned[], name: string): Planned => {
  const pack = packs.find((p) => p.name === name);
  if (pack === undefined) throw new Error(`no pack ${name}`);
  return pack;
};
/** The block lines of a text: what it holds, as written. */
const blockLines = (t: string): string[] => t.split('\n').filter((line) => /^(palette|part|scaffold|fallback|species)\b/.test(line));

describe('planPacks', () => {
  it('names the packs by the rule, in its order, and with none over a size the parts packs joined are the source files joined', () => {
    const packs = planPacks(files(SET));
    expect(packs.map((p) => `${p.kind} ${p.name} ${p.file}`)).toEqual([
      'parts parts-shared parts-shared.txt',
      'parts parts-alpha-medium parts-alpha-medium.txt',
      'parts parts-zed-small parts-zed-small.txt',
      'parts parts-zed-medium parts-zed-medium.txt',
      'parts parts-zed-large parts-zed-large.txt',
      'parts parts-growth-bush parts-growth-bush.txt',
      'parts parts-growth-stamps parts-growth-stamps.txt',
      'parts parts-growth-tree parts-growth-tree.txt',
      'parts species-alpha-bee species-alpha-bee.txt',
      'parts species-zed-ant species-zed-ant.txt',
      'parts species-zed-wolf species-zed-wolf.txt',
      'scene scene-coral scene-coral.txt',
      'scene scene-temperate scene-temperate.txt',
      'interface interface interface.txt',
    ]);
    expect(partsOf(packs).map((p) => text(p.bytes)).join('\n')).toBe(OLD_ORDER.map((path) => SET[path]).join('\n'));
  });

  it('one pack a species file, named for the species whatever tier the file names, and one a growth file', () => {
    const set = {
      'parts/palette.txt': SET['parts/palette.txt'] as string,
      'parts/zed/ant-large.txt': speciesText('ant', 'zed', 'large'),
      'parts/zed/eel-guardian.txt': speciesText('eel', 'zed', 'guardian'),
      'parts/zed/newt-small.txt': speciesText('newt', 'zed', 'small'),
      'parts/zed/wolf-medium.txt': speciesText('wolf', 'zed', 'medium'),
      'parts/zed/pair.txt': speciesText('yak', 'zed', 'medium') + speciesText('zebu', 'zed', 'large'),
      'parts/growth/bush.txt': SET['parts/growth/bush.txt'] as string,
      'parts/growth/tree.txt': SET['parts/growth/tree.txt'] as string,
    };
    const packs = planPacks(files(set));
    expect(packs.map((p) => p.name)).toEqual(['parts-shared', 'parts-growth-bush', 'parts-growth-tree', 'species-zed-ant', 'species-zed-eel', 'species-zed-newt', 'species-zed-pair', 'species-zed-wolf']);
    for (const [path, t] of Object.entries(set)) expect(packs.filter((p) => text(p.bytes) === t).length, path).toBe(1);
    // What a pack provides is read from its text, never from its file's name.
    expect(packs.map((p) => p.provides?.species ?? [])).toEqual([[], [], [], ['ant'], ['eel'], ['newt'], ['yak', 'zebu'], ['wolf']]);
    // Two files that would be one species' pack are refused, both named.
    expect(() => planPacks(files({ ...set, 'parts/zed/ant-medium.txt': speciesText('ant2', 'zed', 'medium') }))).toThrow(/species-zed-ant.*parts\/zed\/ant-large\.txt.*parts\/zed\/ant-medium\.txt/);
  });

  it('a tier file no larger than the size is one pack, its bytes as they are; one byte more and it is packed by what it holds', () => {
    const one = planPacks(files({ 'parts/zed/large.txt': TIER }), { splitOver: size(TIER), pieceMax: 50 });
    expect(one.map((p) => [p.name, text(p.bytes)])).toEqual([['parts-zed-large', TIER]]);
    expect(planPacks(files({ 'parts/zed/large.txt': TIER }), { splitOver: size(TIER) - 1 }).map((p) => p.name)).toEqual(
      ['parts-zed-large-base', 'parts-zed-large-eyes', 'parts-zed-large-head', 'parts-zed-large-tail', 'parts-zed-large-torso']);
  });

  it('a tier file over the size is packed by slot, a slot over a pack\'s size by kind, and every block in one pack', () => {
    const packs = planPacks(files({ 'parts/zed/large.txt': TIER }), HELD);
    expect(packs.map((p) => p.name)).toEqual(['parts-zed-large-base', 'parts-zed-large-eyes', 'parts-zed-large-head-h0', 'parts-zed-large-head-h1', 'parts-zed-large-tail', 'parts-zed-large-torso']);
    // The base is one pack whatever it holds; each kind here is within the size.
    for (const pack of packs.slice(1)) expect(pack.bytes.byteLength, pack.name).toBeLessThanOrEqual(HELD.pieceMax);
    // The base: every block that is no part, and the part the stand-in line names. Each other pack: its slot's (its kind's) parts, in the file's order.
    expect(packs.map((p) => blockLines(text(p.bytes)))).toEqual([
      ['scaffold zed/a/large origin=0,0', 'fallback zed zed/torso/fallback/large/v0', 'part zed/torso/fallback/large/v0', 'scaffold zed/b/large origin=0,0'],
      ['part zed/eyes/eye/large/v0'],
      ['part zed/head/h0/large/v0', 'part zed/head/h0/large/v1'],
      ['part zed/head/h1/large/v0'],
      ['part zed/tail/t0/large/v0', 'part zed/tail/t1/large/v0'],
      ['part zed/torso/a/large/v0', 'part zed/torso/a/large/v1'],
    ]);
    // Every block of the file is in exactly one pack, whole.
    for (const block of TIER_BLOCKS) expect(packs.filter((p) => text(p.bytes).includes(block)).length, block.split('\n')[0]).toBe(1);
    expect(packs.reduce((sum, p) => sum + p.bytes.byteLength, 0)).toBe(size(TIER));
  });

  it('a pack\'s size is a target, not a law: a kind over it, or one part over it, is still one pack, whole, and the one pack that provides it', () => {
    const tier = [SCAFFOLD('zed/a/large'), rowsPart('zed/torso/a/large/v0', 2), rowsPart('zed/head/h0/large/v0', 20), rowsPart('zed/head/h0/large/v1', 20), rowsPart('zed/head/h1/large/v0', 2)].join('');
    const one = size(rowsPart('zed/head/h0/large/v0', 20));
    // A target one part fits and its kind's two variants do not; and a target the part alone is over.
    for (const pieceMax of [one + 5, one - 10]) {
      const packs = planPacks(files({ 'parts/zed/large.txt': tier }), { splitOver: 1, pieceMax });
      expect(packs.map((p) => p.name), String(pieceMax)).toEqual(['parts-zed-large-base', 'parts-zed-large-head-h0', 'parts-zed-large-head-h1', 'parts-zed-large-torso']);
      const h0 = named(packs, 'parts-zed-large-head-h0');
      expect(text(h0.bytes)).toBe(rowsPart('zed/head/h0/large/v0', 20) + rowsPart('zed/head/h0/large/v1', 20));
      expect(h0.bytes.byteLength).toBeGreaterThan(pieceMax);
      expect(packs.filter((p) => (p.provides?.families ?? []).some((f) => (f.slots?.['head'] ?? []).includes('h0'))).map((p) => p.name)).toEqual(['parts-zed-large-head-h0']);
      expect(providesFaults(packs.map((p) => ({ name: p.name, text: text(p.bytes), provides: p.provides })), catalogueReader)).toEqual([]);
    }
    // A kind drawn in one variant, a little under the target, gains a second: the same packs, the kind's the larger.
    const before = planPacks(files({ 'parts/zed/large.txt': tier.replace(rowsPart('zed/head/h0/large/v1', 20), '') }), { splitOver: 1, pieceMax: one + 5 });
    const after = planPacks(files({ 'parts/zed/large.txt': tier }), { splitOver: 1, pieceMax: one + 5 });
    expect(after.map((p) => p.name)).toEqual(before.map((p) => p.name));
    expect(named(after, 'parts-zed-large-head-h0').bytes.byteLength).toBe(2 * named(before, 'parts-zed-large-head-h0').bytes.byteLength);
  });

  it('only past the most a pack may hold is a tier file refused, by the name of the kind or of the part that is too large', () => {
    const tier = [SCAFFOLD('zed/a/large'), rowsPart('zed/torso/a/large/v0', 2), rowsPart('zed/head/h0/large/v0', 20), rowsPart('zed/head/h0/large/v1', 20), rowsPart('zed/head/h1/large/v0', 2)].join('');
    const one = size(rowsPart('zed/head/h0/large/v0', 20));
    const plan = (set: string, limit: number): string[] => planPacks(files({ 'parts/zed/large.txt': set }), { splitOver: 1, pieceMax: one - 10, limit }).map((p) => p.name);
    expect(plan(tier, 2 * one)).toEqual(['parts-zed-large-base', 'parts-zed-large-head-h0', 'parts-zed-large-head-h1', 'parts-zed-large-torso']);
    expect(() => plan(tier, 2 * one - 1)).toThrow(`pack parts-zed-large-head-h0: the 2 parts zed/head/h0/large of parts/zed/large.txt hold more than ${2 * one - 1} bytes together, the most a pack may hold, and a kind is one pack`);
    const single = tier.replace(rowsPart('zed/head/h0/large/v1', 20), '');
    expect(plan(single, one)).toEqual(['parts-zed-large-base', 'parts-zed-large-head-h0', 'parts-zed-large-head-h1', 'parts-zed-large-torso']);
    expect(() => plan(single, one - 1)).toThrow(`pack parts-zed-large-head-h0: the part zed/head/h0/large/v0 of parts/zed/large.txt holds more than ${one - 1} bytes, the most a pack may hold`);
    // The base is one pack too: what every creature of the family and tier needs.
    const scaffolds = Array.from({ length: 6 }, (_, i) => SCAFFOLD(`zed/s${i}/large`)).join('');
    expect(() => planPacks(files({ 'parts/zed/large.txt': scaffolds + rowsPart('zed/torso/a/large/v0', 2) }), { splitOver: 1, limit: size(scaffolds) - 1 }))
      .toThrow(`pack parts-zed-large-base: the scaffolds and stand-in of parts/zed/large.txt hold more than ${size(scaffolds) - 1} bytes together, the most a pack may hold`);
  });

  it('a note before the first block of a tier file goes with its base, and a file that ends without a line end is still whole', () => {
    const noted = `# drawn by hand\n${TIER.slice(0, -1)}`;
    const packs = planPacks(files({ 'parts/zed/large.txt': noted }), HELD);
    expect(text(named(packs, 'parts-zed-large-base').bytes).startsWith('# drawn by hand\nscaffold zed/a/large')).toBe(true);
    // The file's last block is the last of its pack, as it is the last of the file: nothing is added to it.
    expect(text(named(packs, 'parts-zed-large-base').bytes).endsWith(TIER_BLOCKS.at(-1)!.slice(0, -1))).toBe(true);
    expect(text(named(packs, 'parts-zed-large-tail').bytes)).toBe(`${TIER_BLOCKS[5]}${TIER_BLOCKS[9]}`);
    expect(packs.reduce((sum, p) => sum + p.bytes.byteLength, 0)).toBe(size(noted));
  });

  it('what each parts pack provides is exactly what its text holds: every species, stand-in, scaffold and kind of part, in the one pack that holds it', () => {
    const packs = partsOf(planPacks(files(SET), HELD));
    expect(named(packs, 'parts-shared').provides).toEqual({ shared: true });
    expect(named(packs, 'parts-zed-small').provides).toEqual({ families: [{ family: 'zed', tier: 'small', scaffolds: ['a'], slots: { torso: ['a'] } }] });
    expect(named(packs, 'parts-zed-large-base').provides).toEqual({ families: [{ family: 'zed', tier: 'large', fallback: true, scaffolds: ['a', 'b'], slots: { torso: ['fallback'] } }] });
    expect(named(packs, 'parts-zed-large-eyes').provides).toEqual({ families: [{ family: 'zed', tier: 'large', slots: { eyes: ['eye'] } }] });
    expect(named(packs, 'parts-zed-large-head-h0').provides).toEqual({ families: [{ family: 'zed', tier: 'large', slots: { head: ['h0'] } }] });
    expect(named(packs, 'parts-zed-large-tail').provides).toEqual({ families: [{ family: 'zed', tier: 'large', slots: { tail: ['t0', 't1'] } }] });
    // A growth file: its forms by tier, small before large; the stamps are the growth family's back parts.
    expect(named(packs, 'parts-growth-tree').provides).toEqual({ families: [
      { family: 'growth', tier: 'small', scaffolds: ['tree'], slots: { torso: ['tree'] } }, { family: 'growth', tier: 'large', slots: { torso: ['tree'] } }] });
    expect(named(packs, 'parts-growth-bush').provides).toEqual({ families: [{ family: 'growth', tier: 'small', slots: { bodyFeature: ['bush'], torso: ['bush'] } }] });
    expect(named(packs, 'parts-growth-stamps').provides).toEqual({ families: [{ family: 'growth', tier: 'small', slots: { back: ['fruit'] } }] });
    // A species' own scaffold, parts and colours come with its key; a stand-in its file also holds is listed.
    expect(named(packs, 'species-zed-wolf').provides).toEqual({ species: ['wolf'] });
    expect(named(packs, 'species-alpha-bee').provides).toEqual({ species: ['bee'], families: [
      { family: 'earth-alpha', tier: 'medium', fallback: true, slots: { torso: ['fallback'] } }, { family: 'zed', tier: 'medium', slots: { back: ['crest-bee'] } }] });

    // Proved by reading the packs back with the game's parser: each thing the whole catalogue holds is provided by
    // the pack whose text defines it, and by no other.
    const whole = parseCatalogueText(packs.map((p) => text(p.bytes)).join('\n'));
    const holder = (line: string): string => {
      const holders = packs.filter((p) => text(p.bytes).split('\n').some((one) => one === line || one.startsWith(`${line} `)));
      expect(holders.length, line).toBe(1);
      return holders[0]!.name;
    };
    const lists = (pack: Planned, what: (family: NonNullable<NonNullable<Planned['provides']>['families']>[number]) => boolean): boolean => (pack.provides?.families ?? []).some(what);
    const providers = (test: (pack: Planned) => boolean): string[] => packs.filter(test).map((p) => p.name);
    const ownTo = (pack: Planned, family: string, tier: string, name: string): boolean =>
      (pack.provides?.species ?? []).some((key) => key === name && whole.species.get(key)?.family === family && whole.species.get(key)?.tier === tier);
    let counted = 0;
    for (const [key] of whole.species) {
      expect(providers((p) => (p.provides?.species ?? []).includes(key)), key).toEqual([holder(`species ${key}`)]);
      counted++;
    }
    for (const part of whole.parts.values()) {
      const listed = providers((p) => lists(p, (f) => f.family === part.family && f.tier === part.tier && (f.slots?.[part.slot] ?? []).includes(part.kind)));
      const own = providers((p) => ownTo(p, part.family, part.tier, part.kind.slice(part.kind.lastIndexOf('-') + 1)));
      expect([...listed, ...own], part.id).toEqual([holder(`part ${part.id}`)]);
      counted++;
    }
    for (const [id, scaffold] of whole.scaffolds) {
      const name = id.split('/')[1]!;
      const listed = providers((p) => lists(p, (f) => f.family === scaffold.family && f.tier === scaffold.tier && (f.scaffolds ?? []).includes(name)));
      expect([...listed, ...providers((p) => ownTo(p, scaffold.family, scaffold.tier, name))], id).toEqual([holder(`scaffold ${id}`)]);
      counted++;
    }
    for (const [key, target] of whole.fallbacks) {
      const [family, tier] = key.split('/') as [string, string];
      expect(providers((p) => lists(p, (f) => f.family === family && f.tier === tier && f.fallback === true)), key).toEqual([holder(`fallback ${family} ${target}`)]);
      counted++;
    }
    expect(counted).toBe(3 + 25 + 7 + 2);
    // And nothing is provided that the catalogue does not hold.
    for (const pack of packs) {
      for (const key of pack.provides?.species ?? []) expect(whole.species.has(key), `${pack.name} ${key}`).toBe(true);
      for (const f of pack.provides?.families ?? []) {
        if (f.fallback) expect(whole.fallbacks.has(`${f.family}/${f.tier}`), `${pack.name} stand-in`).toBe(true);
        for (const name of f.scaffolds ?? []) expect(whole.scaffolds.has(`${f.family}/${name}/${f.tier}`), `${pack.name} ${name}`).toBe(true);
        for (const [slot, kinds] of Object.entries(f.slots ?? {})) for (const kind of kinds) {
          expect([...whole.parts.values()].some((part) => part.family === f.family && part.tier === f.tier && part.slot === slot && part.kind === kind), `${pack.name} ${slot} ${kind}`).toBe(true);
        }
      }
    }
    // The check the build runs agrees, and a pack that provides nothing says so with an empty list.
    expect(providesFaults(packs.map((p) => ({ name: p.name, text: text(p.bytes), provides: p.provides })), catalogueReader)).toEqual([]);
    expect(planPacks(files({ 'parts/zed/small.txt': '# nothing drawn yet\n' }))[0]!.provides).toEqual({});
  });

  it('the parts packs joined in the manifest\'s order read as the catalogue of the source files joined in the order before, entry for entry', () => {
    const packs = partsOf(planPacks(files(SET), HELD));
    expect(packs.some((p) => p.name === 'parts-zed-large-head-h0')).toBe(true);
    const now = parseCatalogueText(packs.map((p) => text(p.bytes)).join('\n'));
    const before = parseCatalogueText(OLD_ORDER.map((path) => SET[path]).join('\n'));
    expect(now).toEqual(before);
    // Read one pack at a time, as the game will add them, it is the same catalogue again.
    const reader = catalogueReader();
    for (const pack of packs) reader.add(text(pack.bytes));
    expect(reader.catalogue()).toEqual(before);
    // The same entries, each the same; only the order of the parts and scaffolds of the tier file packed by what it
    // holds differs, and nothing reads a catalogue by its order.
    for (const of of ['parts', 'scaffolds', 'fallbacks', 'species'] as const) {
      expect([...now[of].keys()].sort(), of).toEqual([...before[of].keys()].sort());
      for (const [key, value] of before[of]) expect(now[of].get(key), key).toEqual(value);
    }
    const apart = (keys: Iterable<string>): string[] => [...keys].filter((id) => !id.startsWith('zed/') || !id.includes('/large'));
    expect(apart(now.parts.keys())).toEqual(apart(before.parts.keys()));
    expect([...now.species.keys()]).toEqual([...before.species.keys()]);
    expect([...now.parts.keys()]).not.toEqual([...before.parts.keys()]);
    expect(now.palette).toEqual(before.palette);
  });

  it('the same files in any order give the same packs, byte for byte, providing the same', () => {
    const plan = (set: [string, string][]): unknown[] => planPacks(files(Object.fromEntries(set)), HELD).map((p) => [p.name, p.kind, p.file, text(p.bytes), JSON.stringify(p.provides)]);
    const entries = Object.entries(SET);
    const first = plan(entries);
    expect(plan([...entries].reverse())).toEqual(first);
    expect(plan([...entries].sort(([a], [b]) => (a.length - b.length) || (a < b ? 1 : -1)))).toEqual(first);
    expect(plan(entries)).toEqual(first);
  });

  it('a pack said to provide what its text does not hold, or that cannot be read after the shared packs alone, is named', () => {
    const packs = partsOf(planPacks(files(SET), HELD)).map((p) => ({ name: p.name, text: text(p.bytes), provides: p.provides }));
    const withProvides = (name: string, provides: Planned['provides']): typeof packs => packs.map((p) => (p.name === name ? { ...p, provides } : p));
    const faults = (set: typeof packs): string[] => providesFaults(set, catalogueReader);
    expect(faults(packs)).toEqual([]);
    // A species it does not hold; a kind left out; a stand-in it does not hold; a shared pack that is not one.
    expect(faults(withProvides('species-zed-wolf', { species: ['wolf', 'fox'] }))).toEqual([
      'pack species-zed-wolf: it is said to provide {"species":["wolf","fox"]} and its text holds {"species":["wolf"]}']);
    expect(faults(withProvides('parts-zed-large-tail', { families: [{ family: 'zed', tier: 'large', slots: { tail: ['t0'] } }] }))).toEqual([
      'pack parts-zed-large-tail: it is said to provide {"families":[{"family":"zed","tier":"large","slots":{"tail":["t0"]}}]} and its text holds {"families":[{"family":"zed","tier":"large","slots":{"tail":["t0","t1"]}}]}']);
    expect(faults(withProvides('parts-zed-medium', { families: [{ family: 'zed', tier: 'medium', fallback: true, slots: { torso: ['a'] } }] }))[0]).toMatch(/^pack parts-zed-medium: it is said to provide .*"fallback":true.* and its text holds /);
    expect(faults(withProvides('parts-zed-medium', {}))[0]).toMatch(/^pack parts-zed-medium: it is said to provide \{\} and its text holds /);
    // What two packs both say they provide is in neither's text twice: said of both.
    const twice = faults(withProvides('species-zed-ant', { species: ['ant', 'wolf'] }));
    expect(twice).toContain('the species wolf is said to be provided by species-zed-ant and species-zed-wolf: by one pack alone');
    // A stand-in line whose part is in another pack: the two read joined, and neither is read by need.
    const apart = planPacks(files({ ...SET, 'parts/zed/medium.txt': `${SET['parts/zed/medium.txt']}fallback zed zed/torso/a/small/v0\n` }), HELD);
    expect(() => parseCatalogueText(partsOf(apart).map((p) => text(p.bytes)).join('\n'))).not.toThrow();
    expect(faults(partsOf(apart).map((p) => ({ name: p.name, text: text(p.bytes), provides: p.provides })))).toEqual([
      'pack parts-zed-medium: it is not read after the shared packs alone: fallback zed small: part zed/torso/a/small/v0 missing or has no rest frame']);
    // A species whose colours are another species' pack's.
    const borrowed = planPacks(files({ ...SET, 'parts/zed/wolf-medium.txt': speciesText('wolf', 'zed', 'medium').replace('ramp wolf 0 0 0 0', 'ramp wolf 3097 0 0 0') }), HELD);
    expect(faults(partsOf(borrowed).map((p) => ({ name: p.name, text: text(p.bytes), provides: p.provides })))[0]).toMatch(/^pack species-zed-wolf: it is not read after the shared packs alone: palette: colour 3097 used but not defined/);
  });

  it('a parts file that is no tier file is split at its blocks when over the limit, and its pieces joined are the whole', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) => `growth/torso/${k}/large/v0`);
    // Rows of pixels begin at the first column, as in the real art: only a line that opens a block is a place to cut.
    const whole = ids.map((id) => `part ${id}\nframe rest anchor=0,0\n${'1'.repeat(10)}\n${'2'.repeat(10)}\n`).join('');
    const packs = planPacks(files({ 'parts/palette.txt': 'palette\ncolour 0 000000\n', 'parts/growth/tree.txt': whole }), { limit: 200 });
    const pieces = packs.filter((p) => p.name.startsWith('parts-growth-tree'));
    expect(pieces.map((p) => p.name)).toEqual(['parts-growth-tree-1', 'parts-growth-tree-2', 'parts-growth-tree-3', 'parts-growth-tree-4']);
    expect(pieces.map((p) => p.file)).toEqual(pieces.map((p) => `${p.name}.txt`));
    expect(pieces.map((p) => text(p.bytes)).join('\n')).toBe(whole);
    expect(pieces.flatMap((p) => p.provides?.families?.[0]?.slots?.['torso'] ?? [])).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    for (const piece of pieces) {
      expect(piece.bytes.byteLength).toBeLessThanOrEqual(200);
      expect(text(piece.bytes).startsWith('part ')).toBe(true);
    }
    // The longest run under the limit: no piece but the last could have taken the block after it.
    pieces.slice(0, -1).forEach((piece, i) => {
      const next = text((pieces[i + 1] as { bytes: Uint8Array }).bytes);
      const block = next.slice(0, next.indexOf('\npart ', 1) < 0 ? next.length : next.indexOf('\npart ', 1));
      expect(piece.bytes.byteLength + 1 + utf8(block).byteLength).toBeGreaterThan(200);
    });
  });

  it('a file over the limit with no top-level line to split at is refused by name', () => {
    const rows = `part growth/torso/a/large/v0\nframe rest anchor=0,0\n${`${'1'.repeat(30)}\n`.repeat(12)}`;
    expect(() => planPacks(files({ 'parts/palette.txt': 'palette\n', 'parts/zed/small.txt': partText('zed/torso/a/small/v0'), 'parts/growth/tree.txt': rows }), { limit: 200 }))
      .toThrow(/parts\/growth\/tree\.txt/);
    expect(() => planPacks(files({ 'parts/palette.txt': 'palette\n', 'parts/zed/large.txt': rows.replaceAll('growth', 'zed') }), { limit: 200 })).toThrow(/parts\/zed\/large\.txt/);
    expect(() => planPacks(files({ 'parts/palette.txt': 'palette\n', 'kits/coral/kit.txt': 'k'.repeat(300) }), { limit: 200 })).toThrow(/kits\/coral\/kit\.txt/);
  });

  it('a parts file outside a family folder is refused by name', () => {
    expect(() => planPacks(files({ ...SET, 'parts/stray.txt': 'stray\n' }))).toThrow(/parts\/stray\.txt/);
    expect(() => planPacks(files({ ...SET, 'parts/zed/deep/wolf.txt': 'deep\n' }))).toThrow(/parts\/zed\/deep\/wolf\.txt/);
    expect(() => planPacks(files({ ...SET, 'parts/zed/notes.md': 'notes\n' }))).toThrow(/parts\/zed\/notes\.md/);
  });

  it('kits: [\'temperate\'] packs that kit and no other', () => {
    const scenes = (opts?: { kits?: readonly string[] }): string[] => planPacks(files(SET), opts).filter((p) => p.kind === 'scene').map((p) => p.name);
    expect(scenes({ kits: ['temperate'] })).toEqual(['scene-temperate']);
    expect(scenes()).toEqual(['scene-coral', 'scene-temperate']);
    expect(scenes({ kits: [] })).toEqual([]);
    expect(() => planPacks(files(SET), { kits: ['desert'] })).toThrow(/desert/);
  });

  it('a pack of exactly the limit is one pack, one byte more is split, and no piece is ever over the limit', () => {
    const block = (kind: string): string => `part growth/torso/${kind}/large/v0\nframe rest anchor=0,0\n1111\n`;
    const a = block('a');
    const one = utf8(a).byteLength;
    const plan = (whole: string, limit: number): string[] => planPacks(files({ 'parts/growth/tree.txt': whole }), { limit }).map((p) => text(p.bytes));
    // Two blocks: at their own size one pack; one byte under it, two, the joint's line end in neither.
    const two = a + block('b');
    expect(plan(two, 2 * one)).toEqual([two]);
    expect(planPacks(files({ 'parts/growth/tree.txt': two }), { limit: 2 * one }).map((p) => p.name)).toEqual(['parts-growth-tree']);
    expect(planPacks(files({ 'parts/growth/tree.txt': two }), { limit: 2 * one - 1 }).map((p) => p.name)).toEqual(['parts-growth-tree-1', 'parts-growth-tree-2']);
    expect(plan(two, 2 * one - 1)).toEqual([a.slice(0, -1), block('b')]);
    // A first piece that is the limit to the byte is taken; the rest, over the limit too, is split again.
    const three = a + block('b') + block('c').slice(0, -1);
    expect(plan(three, one - 1)).toEqual([a.slice(0, -1), block('b').slice(0, -1), block('c').slice(0, -1)]);
    expect(plan(three, 2 * one - 1)).toEqual([(a + block('b')).slice(0, -1), block('c').slice(0, -1)]);
    // One byte less and the first block has no place to end: refused, never a piece over the limit.
    expect(() => plan(three, one - 2)).toThrow(/parts\/growth\/tree\.txt/);
    for (let limit = one - 1; limit <= 3 * one; limit++) for (const piece of plan(three, limit)) expect(utf8(piece).byteLength).toBeLessThanOrEqual(limit);
  });

  it('each of the five words that open a block is a place to split, and no other line is', () => {
    const blocks = [
      'palette\ncolour 0 000000\nramp c0 0 0 0 0\noutline 0\neye 0\neyeHighlight 0\nglow 0\n',
      'part zed/torso/a/large/v0\nframe rest anchor=0,0\n11\nlayer flow\n11\n',
      'scaffold zed/body/large origin=0,0\npose rest\nentry torso 0 rest 0 0\n',
      'fallback zed zed/torso/a/large/v0\n',
      '# a note\n  species zedkey zed large legs=4 eyes=2 iris=0 tail=1\n',
      'part zed/torso/b/large/v0\nframe rest anchor=0,0\n11\n',
      'palette\ncolour 1 ffffff\ncolour 2 ffffff\ncolour 3 ffffff\n',
    ];
    const whole = blocks.join('');
    const longest = Math.max(...blocks.map((b) => utf8(b).byteLength));
    const pieces = planPacks(files({ 'parts/growth/tree.txt': whole }), { limit: longest }).map((p) => text(p.bytes));
    expect(pieces.join('\n')).toBe(whole);
    // The comment above the species line stays with the block before it: the cut is at the word itself.
    expect(pieces.map((p) => p.trimStart().split(/\s/)[0])).toEqual(['palette', 'part', 'scaffold', 'fallback', 'species', 'part', 'palette']);
  });

  it('a scene or interface pack over the limit is refused, never split', () => {
    const splittable = `${partText('zed/torso/a/large/v0')}${partText('zed/torso/b/large/v0')}${partText('zed/torso/c/large/v0')}`;
    const limit = utf8(partText('zed/torso/a/large/v0')).byteLength + 5;
    expect(planPacks(files({ 'parts/growth/tree.txt': splittable }), { limit }).length).toBe(3);
    expect(() => planPacks(files({ 'kits/coral/kit.txt': splittable }), { limit })).toThrow(/kits\/coral\/kit\.txt.*only a parts pack can be split/);
    expect(() => planPacks(files({ 'interface/interface.txt': splittable }), { limit })).toThrow(/interface\/interface\.txt.*only a parts pack can be split/);
  });

  it('names are ordered by code unit, not by a language\'s rules', () => {
    const set: Record<string, string> = { 'parts/palette.txt': 'p\n' };
    const families = ['a_b', 'alpha', 'Zed', 'a1', 'a-b'];
    const keys = ['b_x', 'b-x', 'B', 'b1'];
    for (const family of families) {
      set[`parts/${family}/small.txt`] = `${family} small\n`;
      for (const key of keys) set[`parts/${family}/${key}-medium.txt`] = `${family} ${key}\n`;
      set[`kits/${family}/kit.txt`] = `${family} kit\n`;
    }
    const sorted = ['Zed', 'a-b', 'a1', 'a_b', 'alpha'];
    const sortedKeys = ['B', 'b-x', 'b1', 'b_x'];
    expect([...families].sort((x, y) => x.localeCompare(y))).not.toEqual(sorted);
    const packs = planPacks(files(set));
    expect(packs.map((p) => p.name)).toEqual(['parts-shared', ...sorted.map((f) => `parts-${f}-small`), ...sorted.flatMap((f) => sortedKeys.map((key) => `species-${f}-${key}`)), ...sorted.map((f) => `scene-${f}`)]);
    expect(text(named(packs, 'species-a1-b-x').bytes)).toBe('a1 b-x\n');
  });

  it('bytes that are not UTF-8 are refused by the name of their file', () => {
    const bad = Uint8Array.of(0x6b, 0x69, 0x74, 0xff, 0xfe, 0x0a);
    expect(() => planPacks([...files(SET), { path: 'kits/marsh/kit.txt', bytes: bad }])).toThrow(/kits\/marsh\/kit\.txt.*UTF-8/);
    expect(() => planPacks([...files(SET), { path: 'parts/zed/eel-medium.txt', bytes: bad }])).toThrow(/parts\/zed\/eel-medium\.txt.*UTF-8/);
    expect(() => planPacks([...files(SET).filter((f) => f.path !== 'interface/interface.txt'), { path: 'interface/interface.txt', bytes: bad }])).toThrow(/interface\/interface\.txt.*UTF-8/);
    // A kit that is not packed is not read.
    expect(planPacks([...files(SET), { path: 'kits/marsh/kit.txt', bytes: bad }], { kits: ['coral'] }).filter((p) => p.kind === 'scene').map((p) => p.name)).toEqual(['scene-coral']);
  });

  it('two sources that would be one pack name or one file name are refused, both named', () => {
    // On a file system that does not tell case apart the two would be one file.
    expect(() => planPacks(files({ 'parts/palette.txt': 'p\n', 'parts/Zed/small.txt': 'Z\n', 'parts/zed/small.txt': 'z\n' })))
      .toThrow(/parts\/Zed\/small\.txt.*parts\/zed\/small\.txt/);
    expect(() => planPacks(files({ 'parts/palette.txt': 'p\n', 'kits/Coral/kit.txt': 'C\n', 'kits/coral/kit.txt': 'c\n' })))
      .toThrow(/kits\/Coral\/kit\.txt.*kits\/coral\/kit\.txt/);
    // A split species file's first piece and a species named for it: species-a-ant-1 twice.
    const big = `${partText('a/torso/a/medium/v0')}${partText('a/torso/b/medium/v0')}`;
    expect(() => planPacks(files({ 'parts/palette.txt': 'p\n', 'parts/a/ant-medium.txt': big, 'parts/a/ant-1-medium.txt': 'b\n' }), { limit: utf8(big).byteLength - 1 }))
      .toThrow(/species-a-ant-1.*parts\/a\/ant-1-medium\.txt.*parts\/a\/ant-medium\.txt|species-a-ant-1.*parts\/a\/ant-medium\.txt.*parts\/a\/ant-1-medium\.txt/);
    // A kind whose name cannot be part of a file's is refused, never written under another name.
    expect(() => planPacks(files({ 'parts/zed/large.txt': TIER.replaceAll('/h0/', '/h%0/') }), HELD)).toThrow(/parts-zed-large-head-h%0.*parts\/zed\/large\.txt.*no plain file name/);
  });
});

describe('buildPacks', () => {
  it('two runs on the same files give the same manifest bytes', async () => {
    const art = artRepo(REAL());
    const first = target();
    const second = target();
    const built = await buildPacks({ art, ...first });
    await buildPacks({ art, ...second });
    const manifest = readFileSync(first.manifestPath);
    expect(manifest.equals(readFileSync(second.manifestPath))).toBe(true);
    // Format 2, one line a pack; a parts pack says what it provides and no other pack does.
    expect(manifest.toString('utf8')).toBe(manifestText(built.packs));
    expect(JSON.parse(manifest.toString('utf8'))).toEqual({ format: 2, packs: built.packs });
    expect(manifest.toString('utf8').split('\n').length).toBe(built.packs.length + 6);
    expect(built.packs.map((pack) => Object.keys(pack).join(' '))).toEqual(built.packs.map((pack) => (pack.kind === 'parts' ? 'name kind file bytes sha256 provides' : 'name kind file bytes sha256')));
    expect(built.packs.find((pack) => pack.name === 'species-avian-testbird')?.provides?.species).toEqual(['testbird', 'testplant', 'testsnail', 'testurchin']);
    expect(built.commit).toBe(execFileSync('git', ['-C', art, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
    for (const file of readdirSync(first.out)) expect(readFileSync(join(first.out, file)).equals(readFileSync(join(second.out, file)))).toBe(true);
  });

  it('every entry passes parseManifest and checkPackBytes on the bytes written', async () => {
    const at = target();
    const built = await buildPacks({ art: artRepo(REAL()), ...at });
    const manifest = parseManifest(JSON.parse(readFileSync(at.manifestPath, 'utf8')));
    expect(manifest.packs).toEqual(built.packs);
    expect(manifest.packs.map((p) => p.name)).toEqual(['parts-shared', 'parts-zed-small', 'parts-zed-medium', 'parts-zed-large', 'parts-growth-forms', 'species-avian-testbird', 'scene-coral', 'scene-temperate', 'interface']);
    for (const entry of manifest.packs) {
      expect(entry.bytes).toBeLessThanOrEqual(PACK_MAX_BYTES);
      expect(checkPackBytes(entry, new Uint8Array(readFileSync(join(at.out, entry.file))))).toEqual({ ok: true });
    }
    expect(readdirSync(at.out).sort()).toEqual(manifest.packs.map((p) => p.file).sort());
  });

  it('a stale pack file in the out folder is removed, another file there is left', async () => {
    const at = target();
    const art = artRepo(REAL());
    const first = await buildPacks({ art, ...at });
    expect(first.packs.map((p) => p.name)).toContain('species-avian-testbird');
    // Files the old manifest does not list are not the tool's to remove, whatever they are called.
    writeFileSync(join(at.out, 'diary.txt'), 'a diary\n');
    writeFileSync(join(at.out, 'parts-x.txt'), 'an old pack by its look\n');
    writeFileSync(join(at.out, 'keep.json'), '{}\n');
    gitIn(art, 'rm', '--quiet', 'parts/avian/testbird-medium.txt');
    commitAll(art);
    const second = await buildPacks({ art, ...at });
    expect(second.packs.map((p) => p.name)).not.toContain('species-avian-testbird');
    expect(readdirSync(at.out).sort()).toEqual([...second.packs.map((p) => p.file), 'diary.txt', 'keep.json', 'parts-x.txt'].sort());
    expect(readFileSync(join(at.out, 'diary.txt'), 'utf8')).toBe('a diary\n');
    expect(readFileSync(join(at.out, 'parts-x.txt'), 'utf8')).toBe('an old pack by its look\n');
    expect((await verifyPacks({ manifestPath: at.manifestPath, packsDir: at.out })).problems).toEqual([]);
  });

  it('an existing manifest is rewritten: a second build of changed art leaves what a first build of it would', async () => {
    const at = target();
    const art = artRepo(REAL());
    await buildPacks({ art, ...at });
    const before = readFileSync(at.manifestPath, 'utf8');
    put(art, { 'parts/zed/large.txt': partText('zed/torso/other/large/v0') });
    commitAll(art);
    const fresh = target();
    await buildPacks({ art, ...fresh });
    await buildPacks({ art, ...at });
    expect(readFileSync(at.manifestPath, 'utf8')).toBe(readFileSync(fresh.manifestPath, 'utf8'));
    expect(readFileSync(at.manifestPath, 'utf8')).not.toBe(before);
    expect(folder(at.out)).toEqual(folder(fresh.out));
  });

  it('the commit is read, never the working files: changed, staged and new files there change nothing', async () => {
    const art = artRepo(REAL());
    const clean = target();
    await buildPacks({ art, ...clean });
    put(art, {
      'parts/zed/small.txt': partText('zed/torso/changed/small/v0'),
      'parts/zed/staged-medium.txt': partText('zed/torso/staged/medium/v0'),
      'kits/marsh/kit.txt': testSceneKitText('island'),
      'parts/stray.txt': 'a file the rule refuses\n',
    });
    gitIn(art, 'add', 'parts/zed/staged-medium.txt');
    rmSync(join(art, 'parts/palette.txt'));
    const dirty = target();
    await buildPacks({ art, ...dirty });
    expect(readFileSync(dirty.manifestPath, 'utf8')).toBe(readFileSync(clean.manifestPath, 'utf8'));
    expect(folder(dirty.out)).toEqual(folder(clean.out));
  });

  it('commit names the commit read: an older one gives the older art', async () => {
    const art = artRepo(REAL());
    const older = gitIn(art, 'rev-parse', 'HEAD');
    const first = target();
    await buildPacks({ art, ...first });
    put(art, { 'parts/zed/small.txt': partText('zed/torso/newer/small/v0') });
    const newer = commitAll(art);
    const head = target();
    const back = target();
    expect((await buildPacks({ art, ...head })).commit).toBe(newer);
    expect((await buildPacks({ art, commit: older, ...back })).commit).toBe(older);
    expect(folder(back.out)).toEqual(folder(first.out));
    expect(readFileSync(back.manifestPath, 'utf8')).toBe(readFileSync(first.manifestPath, 'utf8'));
    expect(readFileSync(join(head.out, 'parts-zed-small.txt'), 'utf8')).toBe(partText('zed/torso/newer/small/v0'));
    expect(readFileSync(join(back.out, 'parts-zed-small.txt'), 'utf8')).toBe(partText('zed/torso/body/small/v0'));
    await expect(buildPacks({ art, commit: '--all', ...target() })).rejects.toThrow(/not a commit/);
  });

  it('a commit with no art is refused and nothing is written or removed', async () => {
    const art = artRepo(REAL());
    const at = target();
    await buildPacks({ art, ...at });
    const manifest = readFileSync(at.manifestPath, 'utf8');
    const packs = folder(at.out);
    // A folder inside the artwork repository, an easy slip: git reads the same commit and finds no art under it.
    await expect(buildPacks({ art: join(art, 'parts'), ...at })).rejects.toThrow(/no parts\/palette\.txt/);
    await expect(buildPacks({ art: artRepo({ 'readme.txt': 'no art here\n' }), ...at })).rejects.toThrow(/no parts\/palette\.txt/);
    await expect(buildPacks({ art: artRepo({ 'kits/temperate/kit.txt': testSceneKitText('land') }), ...at })).rejects.toThrow(/no parts\/palette\.txt/);
    expect(readFileSync(at.manifestPath, 'utf8')).toBe(manifest);
    expect(folder(at.out)).toEqual(packs);
    const empty = target();
    await expect(buildPacks({ art: join(art, 'parts'), ...empty })).rejects.toThrow();
    expect(existsSync(empty.manifestPath)).toBe(false);
    expect(existsSync(empty.out)).toBe(false);
  });

  it('git reads the artwork folder given, whatever the environment says of another repository', async () => {
    const art = artRepo(REAL());
    const other = artRepo({ 'parts/palette.txt': 'palette\ncolour 0 000000\n' });
    const plain = target();
    await buildPacks({ art, ...plain });
    const names = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR'] as const;
    const kept = names.map((name) => process.env[name]);
    const led = target();
    try {
      process.env.GIT_DIR = join(other, '.git');
      process.env.GIT_WORK_TREE = other;
      process.env.GIT_INDEX_FILE = join(other, '.git', 'index');
      process.env.GIT_OBJECT_DIRECTORY = join(other, '.git', 'objects');
      process.env.GIT_COMMON_DIR = join(other, '.git');
      const built = await buildPacks({ art, ...led });
      expect(built.commit).toBe(gitInPlain(art, 'rev-parse', 'HEAD'));
    } finally {
      names.forEach((name, i) => { if (kept[i] === undefined) delete process.env[name]; else process.env[name] = kept[i]; });
    }
    expect(readFileSync(led.manifestPath, 'utf8')).toBe(readFileSync(plain.manifestPath, 'utf8'));
    expect(folder(led.out)).toEqual(folder(plain.out));
  });

  it('a file to be written that is there and is no plain file is refused before anything is written', async () => {
    const art = artRepo(REAL());
    const asFolder = target();
    mkdirSync(join(asFolder.out, 'species-avian-testbird.txt'), { recursive: true });
    await expect(buildPacks({ art, ...asFolder })).rejects.toThrow(/species-avian-testbird\.txt/);
    expect(readdirSync(asFolder.out)).toEqual(['species-avian-testbird.txt']);
    expect(existsSync(asFolder.manifestPath)).toBe(false);
    const asLink = target();
    mkdirSync(asLink.out, { recursive: true });
    const elsewhere = join(scratch(), 'elsewhere.txt');
    writeFileSync(elsewhere, 'not a pack\n');
    symlinkSync(elsewhere, join(asLink.out, 'interface.txt'));
    await expect(buildPacks({ art, ...asLink })).rejects.toThrow(/interface\.txt/);
    expect(readFileSync(elsewhere, 'utf8')).toBe('not a pack\n');
    expect(readdirSync(asLink.out)).toEqual(['interface.txt']);
    expect(existsSync(asLink.manifestPath)).toBe(false);
  });

  it('a pack renamed only in the case of its letters is written, not removed as the old one', async () => {
    const at = target();
    const set = (family: string): Record<string, string> => ({ 'parts/palette.txt': testPartsText(), [`parts/${family}/small.txt`]: partText('zed/torso/body/small/v0') });
    await buildPacks({ art: artRepo(set('Zed')), ...at });
    const built = await buildPacks({ art: artRepo(set('zed')), ...at });
    expect(built.packs.map((p) => p.name)).toEqual(['parts-shared', 'parts-zed-small']);
    const check = await verifyPacks({ manifestPath: at.manifestPath, packsDir: at.out });
    expect(check.problems).toEqual([]);
    expect(check.present.map((p) => p.name)).toEqual(['parts-shared', 'parts-zed-small']);
  });

  it('a pack the old manifest lists that is a folder now is left, not removed', async () => {
    const at = target();
    const art = artRepo(REAL());
    await buildPacks({ art, ...at });
    rmSync(join(at.out, 'species-avian-testbird.txt'));
    mkdirSync(join(at.out, 'species-avian-testbird.txt'));
    writeFileSync(join(at.out, 'species-avian-testbird.txt', 'inside.txt'), 'kept\n');
    gitIn(art, 'rm', '--quiet', 'parts/avian/testbird-medium.txt');
    commitAll(art);
    await buildPacks({ art, ...at });
    expect(readFileSync(join(at.out, 'species-avian-testbird.txt', 'inside.txt'), 'utf8')).toBe('kept\n');
  });

  it('verifyPacks on the out folder is clean after a build, and names the pack when one byte of it is changed', async () => {
    const at = target();
    const built = await buildPacks({ art: artRepo(REAL()), ...at });
    const clean = await verifyPacks({ manifestPath: at.manifestPath, packsDir: at.out });
    expect(clean.problems).toEqual([]);
    expect(clean.present.map((p) => p.name)).toEqual(built.packs.map((p) => p.name));
    // The artwork changed since the build: the file on disk is no longer the bytes the manifest lists.
    const path = join(at.out, 'species-avian-testbird.txt');
    const bytes = readFileSync(path);
    bytes[bytes.length - 2] = (bytes[bytes.length - 2] as number) ^ 1;
    writeFileSync(path, bytes);
    const stale = await verifyPacks({ manifestPath: at.manifestPath, packsDir: at.out });
    expect(stale.problems).toEqual(['pack species-avian-testbird: species-avian-testbird.txt is present with the wrong hash']);
    expect(stale.present.map((p) => p.name)).toEqual(built.packs.map((p) => p.name).filter((name) => name !== 'species-avian-testbird'));
  });

  it('a build the game\'s parser refuses fails and leaves the manifest and the out folder as they were', async () => {
    const at = target();
    await buildPacks({ art: artRepo(REAL()), ...at });
    const before = readFileSync(at.manifestPath, 'utf8');
    const listed = readdirSync(at.out).sort();
    // The same part twice: the catalogue of the parts packs joined in order does not parse.
    const twice = artRepo({ ...REAL(), 'parts/zed/medium.txt': partText('zed/torso/body/small/v0') });
    await expect(buildPacks({ art: twice, ...at })).rejects.toThrow(/duplicate id zed\/torso\/body\/small\/v0/);
    expect(readFileSync(at.manifestPath, 'utf8')).toBe(before);
    expect(readdirSync(at.out).sort()).toEqual(listed);
  });
});

describe('buildPacks over the folder of a manifest of the format before', () => {
  it('removes exactly the files that manifest lists and the new one does not, and says so', async () => {
    const dir = scratch();
    const at = { out: join(dir, 'art-packs'), manifestPath: join(dir, 'manifest.json') };
    mkdirSync(at.out);
    const old = (file: unknown): Record<string, unknown> => ({ name: String(file), kind: 'parts', file, bytes: 4, sha256: 'a'.repeat(64) });
    // Format 1 said nothing of what a pack provides: the parser refuses it, and its file names are read all the same.
    writeFileSync(at.manifestPath, JSON.stringify({ format: 1, packs: [old('parts-shared.txt'), old('parts-growth.txt'), old('species-avian.txt'), old('gone-already.txt'), old('../outside.txt'), old(7), 'not an entry'] }));
    expect(() => parseManifest(JSON.parse(readFileSync(at.manifestPath, 'utf8')))).toThrow(/format 1 is no longer read/);
    for (const file of ['parts-shared.txt', 'parts-growth.txt', 'species-avian.txt', 'diary.txt']) writeFileSync(join(at.out, file), 'old\n');
    writeFileSync(join(dir, 'outside.txt'), 'not a pack\n');
    const built = await buildPacks({ art: artRepo(REAL()), ...at });
    expect(built.removed).toEqual({ format: 1, files: ['parts-growth.txt', 'species-avian.txt'] });
    expect(readdirSync(at.out).sort()).toEqual([...built.packs.map((pack) => pack.file), 'diary.txt'].sort());
    expect(readFileSync(join(at.out, 'parts-shared.txt'), 'utf8')).not.toBe('old\n');
    expect(readFileSync(join(dir, 'outside.txt'), 'utf8')).toBe('not a pack\n');
    expect((await verifyPacks({ manifestPath: at.manifestPath, packsDir: at.out })).problems).toEqual([]);
    // Built again over its own manifest it removes nothing, and a manifest of no format it knows is not read for names.
    expect((await buildPacks({ art: artRepo(REAL()), ...at })).removed).toEqual({ format: 2, files: [] });
    writeFileSync(at.manifestPath, JSON.stringify({ format: 3, packs: [old('diary.txt')] }));
    expect((await buildPacks({ art: artRepo(REAL()), ...at })).removed).toEqual({ format: null, files: [] });
    expect(readFileSync(join(at.out, 'diary.txt'), 'utf8')).toBe('old\n');
  });

  it('the command line says what it removed of a format 1 folder, on a line of its own', async () => {
    const dir = scratch();
    const at = { out: join(dir, 'art-packs'), manifestPath: join(dir, 'manifest.json') };
    mkdirSync(at.out);
    writeFileSync(at.manifestPath, JSON.stringify({ format: 1, packs: [{ file: 'parts-growth.txt' }, { file: 'species-avian.txt' }] }));
    for (const file of ['parts-growth.txt', 'species-avian.txt']) writeFileSync(join(at.out, file), 'old\n');
    const r = spawnSync(process.execPath, ['tools/build-packs.mjs', '--art', artRepo(REAL()), '--out', at.out, '--manifest', at.manifestPath], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(r.stdout.split('\n').at(-3)).toBe('build-packs: the manifest replaced was format 1: the 2 pack files it listed that are not written now were removed (parts-growth.txt, species-avian.txt)');
    expect(readdirSync(at.out)).not.toContain('parts-growth.txt');
  }, 60_000);
});

describe('buildPacks and what the packs provide', () => {
  it('a set in which a pack cannot be read after the shared packs alone is refused, and nothing is written', async () => {
    const at = target();
    await buildPacks({ art: artRepo(REAL()), ...at });
    const before = readFileSync(at.manifestPath, 'utf8');
    const listed = folder(at.out);
    // The medium tier's stand-in is a part of the small tier's file: the two read joined, and neither by need.
    const apart = artRepo({ ...REAL(), 'parts/zed/medium.txt': `${partText('zed/torso/body/medium/v0')}fallback zed zed/torso/body/small/v0\n` });
    await expect(buildPacks({ art: apart, ...at })).rejects.toThrow(/do not hold what they are said to provide: pack parts-zed-medium: it is not read after the shared packs alone: fallback zed small/);
    expect(readFileSync(at.manifestPath, 'utf8')).toBe(before);
    expect(folder(at.out)).toEqual(listed);
  });

  it('a large tier file is written as the packs of what it holds, each listed with what it provides', async () => {
    const at = target();
    const large = [partText('zed/torso/body/large/v0'), partText('zed/head/h0/large/v0'), partText('zed/head/h1/large/v0'), 'scaffold zed/body/large origin=0,0\npose rest\nentry torso 0 rest 0 0\n'].join('');
    const one = utf8(partText('zed/head/h0/large/v0')).byteLength;
    const built = await buildPacks({ art: artRepo({ ...REAL(), 'parts/zed/large.txt': large }), ...at, splitOver: 3 * one, pieceMax: 2 * one - 1 });
    const held = built.packs.filter((pack) => pack.name.startsWith('parts-zed-large'));
    expect(held.map((pack) => [pack.name, pack.provides])).toEqual([
      ['parts-zed-large-base', { families: [{ family: 'zed', tier: 'large', scaffolds: ['body'] }] }],
      ['parts-zed-large-head-h0', { families: [{ family: 'zed', tier: 'large', slots: { head: ['h0'] } }] }],
      ['parts-zed-large-head-h1', { families: [{ family: 'zed', tier: 'large', slots: { head: ['h1'] } }] }],
      ['parts-zed-large-torso', { families: [{ family: 'zed', tier: 'large', slots: { torso: ['body'] } }] }],
    ]);
    expect(parseManifest(JSON.parse(readFileSync(at.manifestPath, 'utf8'))).packs).toEqual(built.packs);
    expect((await verifyPacks({ manifestPath: at.manifestPath, packsDir: at.out })).problems).toEqual([]);
    // The small tier files, under the size, are each one pack still.
    expect(built.packs.map((pack) => pack.name)).toContain('parts-zed-small');
  });
});

describe('the command line', () => {
  const run = (...args: string[]): { status: number | null; stdout: string; stderr: string } => {
    const r = spawnSync(process.execPath, ['tools/build-packs.mjs', ...args], { cwd: REPO_ROOT, encoding: 'utf8' });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  };

  it('prints a line a pack and the commit, and passes --kits, --commit, --out and --manifest through', async () => {
    const art = artRepo(REAL());
    const older = gitIn(art, 'rev-parse', 'HEAD');
    put(art, { 'parts/zed/small.txt': partText('zed/torso/newer/small/v0') });
    commitAll(art);
    const at = target();
    const r = run('--art', art, '--commit', older, '--kits', 'temperate', '--out', at.out, '--manifest', at.manifestPath);
    expect(r).toMatchObject({ status: 0, stderr: '' });
    const manifest = parseManifest(JSON.parse(readFileSync(at.manifestPath, 'utf8')));
    expect(manifest.packs.filter((p) => p.kind === 'scene').map((p) => p.name)).toEqual(['scene-temperate']);
    const total = manifest.packs.reduce((sum, p) => sum + p.bytes, 0);
    expect(r.stdout).toBe(`${manifest.packs.map((p) => `${p.name} ${p.bytes} ${p.sha256}\n`).join('')}build-packs: ${manifest.packs.length} packs, ${total} bytes, from artwork commit ${older}\n`);
    expect(readFileSync(join(at.out, 'parts-zed-small.txt'), 'utf8')).toBe(partText('zed/torso/body/small/v0'));
    const both = target();
    expect(run('--art', art, '--kits', 'coral,temperate', '--out', both.out, '--manifest', both.manifestPath).status).toBe(0);
    expect(readdirSync(both.out).filter((name) => name.startsWith('scene-'))).toEqual(['scene-coral.txt', 'scene-temperate.txt']);
  }, 60_000);

  it('exits 1 with the reason on a refusal, and writes nothing', () => {
    const at = target();
    const r = run('--art', join(artRepo(REAL()), 'parts'), '--out', at.out, '--manifest', at.manifestPath);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/^build-packs: .*no parts\/palette\.txt/);
    expect(existsSync(at.out)).toBe(false);
    expect(existsSync(at.manifestPath)).toBe(false);
    expect(run('--out', at.out).status).toBe(1);
  }, 60_000);
});
