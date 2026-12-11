import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { testGrowthPackText, testInterfaceSheetText, testPartsText, testSceneKitText, testSpeciesPackText } from '@cf/art-testparts';
import { checkPackBytes, parseManifest, PACK_MAX_BYTES } from '../apps/game/src/packs/manifest';
import { buildPacks, planPacks } from '../tools/build-packs.mjs';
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

/** A file set of every row of the packing rule, given out of order; plain words, which planPacks does not read. */
const PLAIN: Record<string, string> = {
  'interface/interface.txt': 'the interface\n',
  'kits/temperate/kit.txt': 'kit temperate\n',
  'kits/coral/kit.txt': 'kit coral\n',
  'parts/zed/wolf-medium.txt': 'zed wolf\n',
  'parts/zed/ant-medium.txt': 'zed ant\n',
  'parts/zed/small.txt': 'zed small\n',
  'parts/zed/large.txt': 'zed large\n',
  'parts/zed/medium.txt': 'zed medium\n',
  'parts/growth/tree.txt': 'growth tree\n',
  'parts/growth/bush.txt': 'growth bush\n',
  'parts/alpha/medium.txt': 'alpha medium\n',
  'parts/alpha/bee-medium.txt': 'alpha bee\n',
  'parts/palette.txt': 'the palette\n',
  'parts/.gitkeep': '',
};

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

describe('planPacks', () => {
  it('the parts packs joined in order equal the source files joined palette first then in the table\'s order', () => {
    const packs = planPacks(files(PLAIN));
    expect(packs.map((p) => `${p.kind} ${p.name} ${p.file}`)).toEqual([
      'parts parts-shared parts-shared.txt',
      'parts parts-alpha-medium parts-alpha-medium.txt',
      'parts parts-zed-small parts-zed-small.txt',
      'parts parts-zed-medium parts-zed-medium.txt',
      'parts parts-zed-large parts-zed-large.txt',
      'parts parts-growth parts-growth.txt',
      'parts species-alpha species-alpha.txt',
      'parts species-zed species-zed.txt',
      'scene scene-coral scene-coral.txt',
      'scene scene-temperate scene-temperate.txt',
      'interface interface interface.txt',
    ]);
    const joined = packs.filter((p) => p.kind === 'parts').map((p) => text(p.bytes)).join('\n');
    const order = ['parts/palette.txt', 'parts/alpha/medium.txt', 'parts/zed/small.txt', 'parts/zed/medium.txt', 'parts/zed/large.txt',
      'parts/growth/bush.txt', 'parts/growth/tree.txt', 'parts/alpha/bee-medium.txt', 'parts/zed/ant-medium.txt', 'parts/zed/wolf-medium.txt'];
    expect(joined).toBe(order.map((path) => PLAIN[path]).join('\n'));
  });

  it('a pack over the limit is split before a top-level line and its parts joined equal the whole', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) => `zed/torso/${k}/large/v0`);
    // Rows of pixels begin at the first column, as in the real art: only a line that opens a block is a place to cut.
    const whole = ids.map((id) => `part ${id}\nframe rest anchor=0,0\n${'1'.repeat(10)}\n${'2'.repeat(10)}\n`).join('');
    const packs = planPacks(files({ 'parts/palette.txt': 'palette\ncolour 0 000000\n', 'parts/zed/large.txt': whole }), { limit: 200 });
    const pieces = packs.filter((p) => p.name.startsWith('parts-zed-large'));
    expect(pieces.map((p) => p.name)).toEqual(['parts-zed-large-1', 'parts-zed-large-2', 'parts-zed-large-3', 'parts-zed-large-4']);
    expect(pieces.map((p) => p.file)).toEqual(pieces.map((p) => `${p.name}.txt`));
    expect(pieces.map((p) => text(p.bytes)).join('\n')).toBe(whole);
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
    const rows = `part zed/torso/a/large/v0\nframe rest anchor=0,0\n${`${'1'.repeat(30)}\n`.repeat(12)}`;
    expect(() => planPacks(files({ 'parts/palette.txt': 'palette\n', 'parts/zed/small.txt': partText('zed/torso/a/small/v0'), 'parts/zed/large.txt': rows }), { limit: 200 }))
      .toThrow(/parts\/zed\/large\.txt/);
    expect(() => planPacks(files({ 'parts/palette.txt': 'palette\n', 'kits/coral/kit.txt': 'k'.repeat(300) }), { limit: 200 })).toThrow(/kits\/coral\/kit\.txt/);
  });

  it('a parts file outside a family folder is refused by name', () => {
    expect(() => planPacks(files({ ...PLAIN, 'parts/stray.txt': 'stray\n' }))).toThrow(/parts\/stray\.txt/);
    expect(() => planPacks(files({ ...PLAIN, 'parts/zed/deep/wolf.txt': 'deep\n' }))).toThrow(/parts\/zed\/deep\/wolf\.txt/);
    expect(() => planPacks(files({ ...PLAIN, 'parts/zed/notes.md': 'notes\n' }))).toThrow(/parts\/zed\/notes\.md/);
  });

  it('kits: [\'temperate\'] packs that kit and no other', () => {
    const scenes = (opts?: { kits?: readonly string[] }): string[] => planPacks(files(PLAIN), opts).filter((p) => p.kind === 'scene').map((p) => p.name);
    expect(scenes({ kits: ['temperate'] })).toEqual(['scene-temperate']);
    expect(scenes()).toEqual(['scene-coral', 'scene-temperate']);
    expect(scenes({ kits: [] })).toEqual([]);
    expect(() => planPacks(files(PLAIN), { kits: ['desert'] })).toThrow(/desert/);
  });

  it('a pack of exactly the limit is one pack, one byte more is split, and no piece is ever over the limit', () => {
    const block = (kind: string): string => `part zed/torso/${kind}/large/v0\nframe rest anchor=0,0\n1111\n`;
    const a = block('a');
    const size = utf8(a).byteLength;
    const plan = (whole: string, limit: number): string[] => planPacks(files({ 'parts/zed/large.txt': whole }), { limit }).map((p) => text(p.bytes));
    // Two blocks: at their own size one pack; one byte under it, two, the joint's line end in neither.
    const two = a + block('b');
    expect(plan(two, 2 * size)).toEqual([two]);
    expect(planPacks(files({ 'parts/zed/large.txt': two }), { limit: 2 * size }).map((p) => p.name)).toEqual(['parts-zed-large']);
    expect(planPacks(files({ 'parts/zed/large.txt': two }), { limit: 2 * size - 1 }).map((p) => p.name)).toEqual(['parts-zed-large-1', 'parts-zed-large-2']);
    expect(plan(two, 2 * size - 1)).toEqual([a.slice(0, -1), block('b')]);
    // A first piece that is the limit to the byte is taken; the rest, over the limit too, is split again.
    const three = a + block('b') + block('c').slice(0, -1);
    expect(plan(three, size - 1)).toEqual([a.slice(0, -1), block('b').slice(0, -1), block('c').slice(0, -1)]);
    expect(plan(three, 2 * size - 1)).toEqual([(a + block('b')).slice(0, -1), block('c').slice(0, -1)]);
    // One byte less and the first block has no place to end: refused, never a piece over the limit.
    expect(() => plan(three, size - 2)).toThrow(/parts\/zed\/large\.txt/);
    for (let limit = size - 1; limit <= 3 * size; limit++) for (const piece of plan(three, limit)) expect(utf8(piece).byteLength).toBeLessThanOrEqual(limit);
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
    const pieces = planPacks(files({ 'parts/zed/large.txt': whole }), { limit: longest }).map((p) => text(p.bytes));
    expect(pieces.join('\n')).toBe(whole);
    // The comment above the species line stays with the block before it: the cut is at the word itself.
    expect(pieces.map((p) => p.trimStart().split(/\s/)[0])).toEqual(['palette', 'part', 'scaffold', 'fallback', 'species', 'part', 'palette']);
  });

  it('a scene or interface pack over the limit is refused, never split', () => {
    const splittable = `${partText('zed/torso/a/large/v0')}${partText('zed/torso/b/large/v0')}${partText('zed/torso/c/large/v0')}`;
    const limit = utf8(partText('zed/torso/a/large/v0')).byteLength + 5;
    expect(planPacks(files({ 'parts/zed/large.txt': splittable }), { limit }).length).toBe(3);
    expect(() => planPacks(files({ 'kits/coral/kit.txt': splittable }), { limit })).toThrow(/kits\/coral\/kit\.txt.*only a parts pack can be split/);
    expect(() => planPacks(files({ 'interface/interface.txt': splittable }), { limit })).toThrow(/interface\/interface\.txt.*only a parts pack can be split/);
  });

  it('names are ordered by code unit, not by a language\'s rules', () => {
    const set: Record<string, string> = { 'parts/palette.txt': 'p\n' };
    const families = ['a_b', 'alpha', 'Zed', 'a1', 'a-b'];
    for (const family of families) {
      set[`parts/${family}/small.txt`] = `${family} small\n`;
      set[`parts/${family}/b_x-medium.txt`] = `${family} b_x\n`;
      set[`parts/${family}/b-x-medium.txt`] = `${family} b-x\n`;
      set[`parts/${family}/B-medium.txt`] = `${family} B\n`;
      set[`parts/${family}/b1-medium.txt`] = `${family} b1\n`;
      set[`kits/${family}/kit.txt`] = `${family} kit\n`;
    }
    const sorted = ['Zed', 'a-b', 'a1', 'a_b', 'alpha'];
    expect([...families].sort((x, y) => x.localeCompare(y))).not.toEqual(sorted);
    const packs = planPacks(files(set));
    expect(packs.map((p) => p.name)).toEqual(['parts-shared', ...sorted.map((f) => `parts-${f}-small`), ...sorted.map((f) => `species-${f}`), ...sorted.map((f) => `scene-${f}`)]);
    expect(text((packs.find((p) => p.name === 'species-a1') as { bytes: Uint8Array }).bytes)).toBe('a1 B\n\na1 b-x\n\na1 b1\n\na1 b_x\n');
  });

  it('bytes that are not UTF-8 are refused by the name of their file', () => {
    const bad = Uint8Array.of(0x6b, 0x69, 0x74, 0xff, 0xfe, 0x0a);
    expect(() => planPacks([...files(PLAIN), { path: 'kits/marsh/kit.txt', bytes: bad }])).toThrow(/kits\/marsh\/kit\.txt.*UTF-8/);
    expect(() => planPacks([...files(PLAIN), { path: 'parts/zed/eel-medium.txt', bytes: bad }])).toThrow(/parts\/zed\/eel-medium\.txt.*UTF-8/);
    expect(() => planPacks([...files(PLAIN).filter((f) => f.path !== 'interface/interface.txt'), { path: 'interface/interface.txt', bytes: bad }])).toThrow(/interface\/interface\.txt.*UTF-8/);
    // A kit that is not packed is not read.
    expect(planPacks([...files(PLAIN), { path: 'kits/marsh/kit.txt', bytes: bad }], { kits: ['coral'] }).filter((p) => p.kind === 'scene').map((p) => p.name)).toEqual(['scene-coral']);
  });

  it('two sources that would be one pack name or one file name are refused, both named', () => {
    // On a file system that does not tell case apart the two would be one file.
    expect(() => planPacks(files({ 'parts/palette.txt': 'p\n', 'parts/Zed/small.txt': 'Z\n', 'parts/zed/small.txt': 'z\n' })))
      .toThrow(/parts\/Zed\/small\.txt.*parts\/zed\/small\.txt/);
    expect(() => planPacks(files({ 'parts/palette.txt': 'p\n', 'kits/Coral/kit.txt': 'C\n', 'kits/coral/kit.txt': 'c\n' })))
      .toThrow(/kits\/Coral\/kit\.txt.*kits\/coral\/kit\.txt/);
    // A split family's second piece and a family named for it: species-a-1 twice.
    const big = `${partText('a/torso/a/medium/v0')}${partText('a/torso/b/medium/v0')}`;
    expect(() => planPacks(files({ 'parts/palette.txt': 'p\n', 'parts/a/ant-medium.txt': big, 'parts/a-1/bee-medium.txt': 'b\n' }), { limit: utf8(big).byteLength - 1 }))
      .toThrow(/species-a-1.*parts\/a-1\/bee-medium\.txt.*parts\/a\/ant-medium\.txt|species-a-1.*parts\/a\/ant-medium\.txt.*parts\/a-1\/bee-medium\.txt/);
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
    expect(manifest.toString('utf8')).toBe(`${JSON.stringify({ format: 1, packs: built.packs }, null, 2)}\n`);
    expect(Object.keys(built.packs[0] as object)).toEqual(['name', 'kind', 'file', 'bytes', 'sha256']);
    expect(built.commit).toBe(execFileSync('git', ['-C', art, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
    for (const file of readdirSync(first.out)) expect(readFileSync(join(first.out, file)).equals(readFileSync(join(second.out, file)))).toBe(true);
  });

  it('every entry passes parseManifest and checkPackBytes on the bytes written', async () => {
    const at = target();
    const built = await buildPacks({ art: artRepo(REAL()), ...at });
    const manifest = parseManifest(JSON.parse(readFileSync(at.manifestPath, 'utf8')));
    expect(manifest.packs).toEqual(built.packs);
    expect(manifest.packs.map((p) => p.name)).toEqual(['parts-shared', 'parts-zed-small', 'parts-zed-medium', 'parts-zed-large', 'parts-growth', 'species-avian', 'scene-coral', 'scene-temperate', 'interface']);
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
    expect(first.packs.map((p) => p.name)).toContain('species-avian');
    // Files the old manifest does not list are not the tool's to remove, whatever they are called.
    writeFileSync(join(at.out, 'diary.txt'), 'a diary\n');
    writeFileSync(join(at.out, 'parts-x.txt'), 'an old pack by its look\n');
    writeFileSync(join(at.out, 'keep.json'), '{}\n');
    gitIn(art, 'rm', '--quiet', 'parts/avian/testbird-medium.txt');
    commitAll(art);
    const second = await buildPacks({ art, ...at });
    expect(second.packs.map((p) => p.name)).not.toContain('species-avian');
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
    mkdirSync(join(asFolder.out, 'species-avian.txt'), { recursive: true });
    await expect(buildPacks({ art, ...asFolder })).rejects.toThrow(/species-avian\.txt/);
    expect(readdirSync(asFolder.out)).toEqual(['species-avian.txt']);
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
    rmSync(join(at.out, 'species-avian.txt'));
    mkdirSync(join(at.out, 'species-avian.txt'));
    writeFileSync(join(at.out, 'species-avian.txt', 'inside.txt'), 'kept\n');
    gitIn(art, 'rm', '--quiet', 'parts/avian/testbird-medium.txt');
    commitAll(art);
    await buildPacks({ art, ...at });
    expect(readFileSync(join(at.out, 'species-avian.txt', 'inside.txt'), 'utf8')).toBe('kept\n');
  });

  it('verifyPacks on the out folder is clean after a build, and names the pack when one byte of it is changed', async () => {
    const at = target();
    const built = await buildPacks({ art: artRepo(REAL()), ...at });
    const clean = await verifyPacks({ manifestPath: at.manifestPath, packsDir: at.out });
    expect(clean.problems).toEqual([]);
    expect(clean.present.map((p) => p.name)).toEqual(built.packs.map((p) => p.name));
    // The artwork changed since the build: the file on disk is no longer the bytes the manifest lists.
    const path = join(at.out, 'species-avian.txt');
    const bytes = readFileSync(path);
    bytes[bytes.length - 2] = (bytes[bytes.length - 2] as number) ^ 1;
    writeFileSync(path, bytes);
    const stale = await verifyPacks({ manifestPath: at.manifestPath, packsDir: at.out });
    expect(stale.problems).toEqual(['pack species-avian: species-avian.txt is present with the wrong hash']);
    expect(stale.present.map((p) => p.name)).toEqual(built.packs.map((p) => p.name).filter((name) => name !== 'species-avian'));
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
