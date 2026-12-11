import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { testGrowthPackText, testInterfaceSheetText, testPartsText, testSceneKitText, testSpeciesPackText } from '@cf/art-testparts';
import { checkPackBytes, parseManifest, PACK_MAX_BYTES } from '../apps/game/src/packs/manifest';
import { buildPacks, planPacks } from '../tools/build-packs.mjs';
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

/** An artwork repository of one commit holding `set`, made in a scratch folder. */
function artRepo(set: Record<string, string>): string {
  const dir = scratch();
  for (const [path, t] of Object.entries(set)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), t);
  }
  const git = (...args: string[]): void => { execFileSync('git', ['-C', dir, '-c', 'user.name=test', '-c', 'user.email=test', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' }); };
  git('init', '--quiet');
  git('add', '--all');
  git('commit', '--quiet', '--message', 'art');
  return dir;
}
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
    mkdirSync(at.out, { recursive: true });
    writeFileSync(join(at.out, 'species-gone.txt'), 'an old pack\n');
    writeFileSync(join(at.out, 'keep.json'), '{}\n');
    await buildPacks({ art: artRepo(REAL()), ...at });
    expect(existsSync(join(at.out, 'species-gone.txt'))).toBe(false);
    expect(readFileSync(join(at.out, 'keep.json'), 'utf8')).toBe('{}\n');
    expect(existsSync(join(at.out, 'parts-shared.txt'))).toBe(true);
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
