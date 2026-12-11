// Writes the art packs and packs/manifest.json from one commit of the artwork repository, by rule, the same bytes
// on every run. It reads the commit with git (never the artwork folder's working files) and changes nothing there.
// Usage: node tools/build-packs.mjs --art <artwork folder> [--commit <rev>] [--kits a,b] [--out <folder>] [--manifest <file>]
// Prints one line a pack (name, bytes, sha256) and the commit it read. Exit code 1, with the reason, on any refusal:
// a refused run leaves the manifest and the packs folder as they were. A commit with no parts/palette.txt is refused:
// no art was found there. The only files it ever removes are packs the manifest it replaces lists and the new one
// does not; no other file of the packs folder is touched.
//
// The rule, in the manifest's order (names within a row sorted by code unit; the files of one pack joined by one line end):
//   parts-shared            parts/palette.txt
//   parts-<family>-<tier>   parts/<family>/<tier>.txt, each family's small, medium, large in that order
//   parts-growth            every parts/growth/*.txt
//   species-<family>        every other parts/<family>/*.txt
//   scene-<region>          kits/<region>/kit.txt (only the regions of --kits when it is given)
//   interface               interface/interface.txt
// A parts pack over the size limit is split into <name>-1, <name>-2, ... at the start of a block (see splitAtBlocks).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANIFEST_PATH, PACKS_DIR } from './verify-packs.mjs';

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
// The game's and the art packages' modules import each other without a file extension, which their bundler resolves.
// Run by node alone, a relative specifier that fails is tried again as .ts and as /index.ts (the hook of tools/check-pack.mjs).
if (isMain) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context);
      } catch (error) {
        if (!specifier.startsWith('.')) throw error;
        for (const candidate of [`${specifier}.ts`, `${specifier}/index.ts`]) {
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
}
const { parseManifest, PACK_MAX_BYTES } = await import('../apps/game/src/packs/manifest.ts');

const TIERS = ['small', 'medium', 'large'];
const GROWTH = 'growth';
/** The words that open a top-level block of the part text: at each, parseCatalogueText closes every block still open. */
const BLOCK_WORDS = new Set(['palette', 'part', 'scaffold', 'fallback', 'species']);
const LINE_END = 10;
const PALETTE = 'parts/palette.txt';
/** What git reads from its environment in place of the folder it is run in: none of it may reach the artwork's git. */
const GIT_REDIRECTS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_PREFIX', 'GIT_GRAFT_FILE', 'GIT_SHALLOW_FILE', 'GIT_CEILING_DIRECTORIES'];
const isBlank = (byte) => byte === 32 || (byte >= 9 && byte <= 13);
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The offsets, after the first byte, of each line that opens a top-level block: its first word is one of BLOCK_WORDS.
 *  (A row of pixels, a frame, a layer, a pose, an entry and a colour all begin at the first column too, inside a block.) */
function blockStarts(bytes) {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const starts = [];
  for (let line = 0; line < buffer.length;) {
    const next = buffer.indexOf(LINE_END, line);
    const end = next < 0 ? buffer.length : next;
    let from = line;
    while (from < end && isBlank(buffer[from])) from++;
    let to = from;
    while (to < end && !isBlank(buffer[to]) && to - from < 16) to++;
    if (line > 0 && BLOCK_WORDS.has(buffer.latin1Slice(from, to))) starts.push(line);
    line = end + 1;
  }
  return starts;
}

/**
 * `bytes` as pieces of at most `limit` bytes, which joined by one line end are `bytes` again. Each piece but the last
 * is the longest run of whole lines within the limit that ends just before a line opening a top-level block, so every
 * piece holds whole blocks. Throws, naming the source file (by `fileAt`, an offset's file), when no such line is in reach.
 */
function splitAtBlocks(bytes, limit, fileAt) {
  const starts = blockStarts(bytes);
  const pieces = [];
  let from = 0;
  let k = 0;
  while (bytes.byteLength - from > limit) {
    let cut = -1;
    // The line end before the cut is the joint: it belongs to neither piece.
    for (; k < starts.length && starts[k] - 1 - from <= limit; k++) if (starts[k] - 1 > from) cut = starts[k];
    if (cut < 0) throw new Error(`${fileAt(from)} holds more than ${limit} bytes with no start of a block to split at`);
    pieces.push(bytes.subarray(from, cut - 1));
    from = cut;
  }
  pieces.push(bytes.subarray(from));
  return pieces;
}

/** The files joined by one line end, and the file an offset of the joined bytes lies in. */
function joinFiles(files) {
  const chunks = [];
  const ends = [];
  let length = 0;
  files.forEach((file, i) => {
    if (i > 0) { chunks.push(Uint8Array.of(LINE_END)); length += 1; }
    chunks.push(file.bytes);
    length += file.bytes.byteLength;
    ends.push(length);
  });
  const bytes = new Uint8Array(Buffer.concat(chunks, length));
  const fileAt = (offset) => files[Math.max(0, ends.findIndex((end) => offset < end))].path;
  return { bytes, fileAt };
}

/**
 * The packs of a set of artwork files (`path` relative to the artwork root), in the manifest's order. Pure.
 * `kits` names the regions whose scenery kit is packed (every region without it); `limit` is the most bytes of one
 * pack (PACK_MAX_BYTES without it). A file whose name begins with a dot is no art and is passed over. Throws, naming
 * the file, on a file under parts/ that fits no row of the rule, on a packed file that is not UTF-8 (the game refuses
 * such a pack), on a pack over the limit that cannot be split, on a region of `kits` that has no kit, and on two
 * packs whose names or file names are the same when case is not told apart (both sources named).
 */
export function planPacks(files, { kits, limit = PACK_MAX_BYTES } = {}) {
  let shared;
  const tiers = new Map();
  const growth = [];
  const species = new Map();
  const scenes = new Map();
  let sheet;
  const add = (map, key, file) => { map.set(key, [...(map.get(key) ?? []), file]); };
  for (const file of [...files].sort((a, b) => byCodeUnit(a.path, b.path))) {
    const seg = file.path.split('/');
    if (seg[seg.length - 1].startsWith('.')) continue;
    if (seg[0] === 'parts') {
      const base = seg.length === 3 && seg[2].endsWith('.txt') ? seg[2].slice(0, -4) : undefined;
      if (file.path === PALETTE) shared = file;
      else if (base === undefined) throw new Error(`${file.path} fits no pack: a parts file is parts/palette.txt or parts/<family>/<name>.txt`);
      else if (seg[1] === GROWTH) growth.push(file);
      else if (TIERS.includes(base)) tiers.set(`${seg[1]}-${base}`, file);
      else add(species, seg[1], file);
    } else if (seg[0] === 'kits' && seg.length === 3 && seg[2] === 'kit.txt') {
      scenes.set(seg[1], file);
    } else if (file.path === 'interface/interface.txt') {
      sheet = file;
    }
  }
  for (const region of kits ?? []) if (!scenes.has(region)) throw new Error(`kits/${region}/kit.txt is not in the artwork: no kit of the region ${region}`);

  const families = [...new Set([...tiers.keys()].map((key) => key.slice(0, key.lastIndexOf('-'))))].sort(byCodeUnit);
  const rows = [];
  if (shared) rows.push(['parts-shared', 'parts', [shared]]);
  for (const family of families) for (const tier of TIERS) if (tiers.has(`${family}-${tier}`)) rows.push([`parts-${family}-${tier}`, 'parts', [tiers.get(`${family}-${tier}`)]]);
  if (growth.length > 0) rows.push(['parts-growth', 'parts', growth]);
  for (const family of [...species.keys()].sort(byCodeUnit)) rows.push([`species-${family}`, 'parts', species.get(family)]);
  for (const region of [...scenes.keys()].sort(byCodeUnit)) if (!kits || kits.includes(region)) rows.push([`scene-${region}`, 'scene', [scenes.get(region)]]);
  if (sheet) rows.push(['interface', 'interface', [sheet]]);

  const packs = [];
  const from = new Map();
  const push = (name, kind, bytes, sources) => {
    const source = sources.length === 1 ? sources[0].path : `${sources[0].path} and ${sources.length - 1} more of its folder`;
    const key = name.toLowerCase();
    if (from.has(key)) throw new Error(`pack ${name}: ${from.get(key)} and ${source} would be one pack or one file; rename one of them`);
    from.set(key, source);
    packs.push({ name, kind, file: `${name}.txt`, bytes });
  };
  const strict = new TextDecoder('utf-8', { fatal: true });
  for (const [name, kind, sources] of rows) {
    for (const source of sources) {
      try {
        strict.decode(source.bytes);
      } catch {
        throw new Error(`pack ${name}: ${source.path} is not UTF-8 text`);
      }
    }
    const { bytes, fileAt } = joinFiles(sources);
    if (bytes.byteLength <= limit) {
      push(name, kind, bytes, sources);
    } else if (kind !== 'parts') {
      // An interface sheet and a scenery kit are each read whole by the game: neither can be two packs.
      throw new Error(`pack ${name}: ${fileAt(0)} holds more than ${limit} bytes and only a parts pack can be split`);
    } else {
      let pieces;
      try {
        pieces = splitAtBlocks(bytes, limit, fileAt);
      } catch (error) {
        throw new Error(`pack ${name}: ${error.message}`);
      }
      pieces.forEach((piece, i) => push(`${name}-${i + 1}`, kind, piece, sources));
    }
  }
  return packs;
}

/** Whether something is at the path and, if so, whether it is a plain file (a link is not: writing would follow it). */
function plainFile(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  return stat === undefined ? undefined : stat.isFile();
}

/** The pack files the manifest at the path lists; none when there is no manifest there or it cannot be read. */
function listedFiles(manifestPath) {
  try {
    return parseManifest(JSON.parse(readFileSync(manifestPath, 'utf8'))).packs.map((pack) => pack.file);
  } catch {
    return [];
  }
}

/**
 * Reads the artwork folder's commit, plans its packs and, when the game's own parsers take them (parseManifest on the
 * manifest text; parseCatalogueText on the parts packs joined in order by one line end, as the game joins them), writes
 * each pack into `out` and then the manifest. It removes from `out` the pack files that the manifest it replaces lists
 * and the new one does not, and no other file. Refused, before anything is written or removed: a commit with no
 * parts/palette.txt (no art was found), and a pack or manifest path that holds something other than a plain file.
 * Resolves to the commit read (its full name) and the manifest's entries.
 */
export async function buildPacks({ art, commit = 'HEAD', out = PACKS_DIR, manifestPath = MANIFEST_PATH, kits, limit } = {}) {
  if (typeof art !== 'string' || art === '') throw new Error('no artwork folder given');
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIT_REDIRECTS.includes(name)));
  const git = (...args) => execFileSync('git', ['-C', art, ...args], { env, maxBuffer: 2 ** 31 - 1, stdio: ['ignore', 'pipe', 'pipe'] });
  let resolved;
  try {
    resolved = git('rev-parse', '--verify', '--quiet', '--end-of-options', `${commit}^{commit}`).toString('utf8').trim();
  } catch {
    throw new Error(`${commit} is not a commit of the artwork folder`);
  }
  const paths = git('ls-tree', '-r', '-z', '--name-only', '--end-of-options', resolved, '--', 'parts', 'kits', 'interface').toString('utf8').split('\0').filter((path) => path !== '');
  // Without the palette nothing was found (the folder given is not the artwork's root, or the commit holds no art):
  // a build of nothing would empty the manifest.
  if (!paths.includes(PALETTE)) throw new Error(`commit ${resolved} has no ${PALETTE} under the folder given: --art is the root folder of the artwork repository`);
  const files = paths.map((path) => ({ path, bytes: new Uint8Array(git('show', '--end-of-options', `${resolved}:${path}`)) }));

  const planned = planPacks(files, { kits, ...(limit === undefined ? {} : { limit }) });
  const packs = planned.map(({ name, kind, file, bytes }) => ({ name, kind, file, bytes: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') }));
  const manifestText = `${JSON.stringify({ format: 1, packs }, null, 2)}\n`;
  parseManifest(JSON.parse(manifestText));
  const { parseCatalogueText } = await import('@cf/art-format');
  try {
    // Each pack decoded as the game's loader decodes it.
    parseCatalogueText(planned.filter((pack) => pack.kind === 'parts').map((pack) => new TextDecoder('utf-8', { fatal: true }).decode(pack.bytes)).join('\n'));
  } catch (error) {
    throw new Error(`the parts packs joined in order are refused: ${error.message}`);
  }
  for (const path of [...planned.map((pack) => join(out, pack.file)), manifestPath]) {
    if (plainFile(path) === false) throw new Error(`${path} is there and is not a plain file: it is not written over`);
  }

  // Names are compared without their case: where the file system does not tell it apart, a pack renamed only in case is the new file.
  const written = new Set(planned.map((pack) => pack.file.toLowerCase()));
  const dropped = listedFiles(manifestPath).filter((file) => !written.has(file.toLowerCase()));
  mkdirSync(out, { recursive: true });
  for (const pack of planned) writeFileSync(join(out, pack.file), pack.bytes);
  for (const file of dropped) if (plainFile(join(out, file)) === true) rmSync(join(out, file));
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, manifestText);
  return { commit: resolved, packs };
}

if (isMain) {
  const USAGE = 'usage: node tools/build-packs.mjs --art <artwork folder> [--commit <rev>] [--kits a,b] [--out <folder>] [--manifest <file>]';
  const args = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i].replace(/^--/, '');
    if (!['art', 'commit', 'kits', 'out', 'manifest'].includes(name) || !argv[i].startsWith('--') || argv[i + 1] === undefined) {
      console.error(USAGE);
      process.exit(1);
    }
    args[name] = argv[i + 1];
  }
  if (args.art === undefined) {
    console.error(USAGE);
    process.exit(1);
  }
  try {
    const { commit, packs } = await buildPacks({
      art: args.art, commit: args.commit, out: args.out, manifestPath: args.manifest,
      kits: args.kits === undefined ? undefined : args.kits.split(',').filter((region) => region !== ''),
    });
    for (const pack of packs) console.log(`${pack.name} ${pack.bytes} ${pack.sha256}`);
    console.log(`build-packs: ${packs.length} packs, ${packs.reduce((sum, pack) => sum + pack.bytes, 0)} bytes, from artwork commit ${commit}`);
  } catch (error) {
    console.error(`build-packs: ${error.message}`);
    process.exit(1);
  }
}
