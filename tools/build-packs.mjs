// Writes the art packs and packs/manifest.json from one commit of the artwork repository, by rule, the same bytes
// on every run. It reads the commit with git (never the artwork folder's working files) and changes nothing there.
// Usage: node tools/build-packs.mjs --art <artwork folder> [--commit <rev>] [--kits a,b] [--out <folder>] [--manifest <file>]
// Prints one line a pack (name, bytes, sha256) and the commit it read. Exit code 1, with the reason, on any refusal:
// a refused run leaves the manifest and the packs folder as they were. A commit with no parts/palette.txt is refused:
// no art was found there. The only files it ever removes are packs the manifest it replaces lists and the new one
// does not (a manifest of format 1 is read for its file names alone, and the run says what it removed); no other file
// of the packs folder is touched.
//
// The rule, in the manifest's order (names within a row sorted by code unit):
//   parts-shared                    parts/palette.txt
//   parts-<family>-<tier>           parts/<family>/<tier>.txt, each family's small, medium, large in that order, when
//                                   the file is no larger than SPLIT_OVER_BYTES. A larger one is packed by what its
//                                   blocks hold, in packs of about PIECE_MAX_BYTES at most:
//     parts-<family>-<tier>-base        every block that is not a part (scaffolds, the stand-in line) and the part a
//                                       stand-in line of the file names: what every creature of the family and tier needs
//     parts-<family>-<tier>-<slot>      the parts of one slot, in the file's order
//     parts-<family>-<tier>-<slot>-<kind>   one kind of a slot whose parts together are over that size, every variant:
//                                       a kind is one pack whatever its size, so one pack alone provides it
//   parts-growth-<name>             parts/growth/<name>.txt, one pack a file (a growth form, or the stamps all share)
//   species-<family>-<key>          parts/<family>/<key>-<tier>.txt, one pack a species file, whatever tier it names
//   scene-<region>                  kits/<region>/kit.txt (only the regions of --kits when it is given)
//   interface                       interface/interface.txt
// No pack is larger than the manifest's PACK_MAX_BYTES: a growth or species file over it is split into <name>-1,
// <name>-2, ... at the start of a block (see splitAtBlocks); a kind, a tier file's base, a kit or the sheet over it is
// refused by name.
// Each parts pack's entry says what it provides (PackProvides of the game's manifest.ts), read from the pack's own
// text and never typed. The tool reads it twice, by the block lines (providesOfText) and by the game's parser on the
// pack read after the shared packs alone (providesOfCatalogue), and refuses a build where the two differ.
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
/** The size tiers of the art format, in order: what a species file's name may end in, and the order tiers are listed in. */
const FORMAT_TIERS = [...TIERS, 'guardian'];
const GROWTH = 'growth';
/** The words that open a top-level block of the part text: at each, parseCatalogueText closes every block still open. */
const BLOCK_WORDS = new Set(['palette', 'part', 'scaffold', 'fallback', 'species']);
const LINE_END = 10;
const PALETTE = 'parts/palette.txt';
/** A family's tier file larger than this is packed by what its blocks hold. */
export const SPLIT_OVER_BYTES = 2 * 1024 * 1024;
/** The size the packs of a tier file packed that way are kept to where they can be: past it a slot is packed a kind a
 *  pack. A target, not a law: one kind is one pack, however large (up to the manifest's PACK_MAX_BYTES). */
export const PIECE_MAX_BYTES = 1024 * 1024;
/** What git reads from its environment in place of the folder it is run in: none of it may reach the artwork's git. */
const GIT_REDIRECTS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_PREFIX', 'GIT_GRAFT_FILE', 'GIT_SHALLOW_FILE', 'GIT_CEILING_DIRECTORIES'];
const isBlank = (byte) => byte === 32 || (byte >= 9 && byte <= 13);
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (values) => [...new Set(values)].sort(byCodeUnit);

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

/**
 * What the line that opens a block says it holds: a part's family, slot, kind and tier; a scaffold's family, name and
 * tier; a stand-in line's family, tier and the part it names; a species' key, family and tier; a palette. `other` for
 * anything else (a note before the first block, or a line the parser will refuse in its own words).
 */
function headOf(bytes) {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = buffer.indexOf(LINE_END);
  const tok = buffer.toString('utf8', 0, end < 0 ? buffer.length : end).trim().split(/\s+/);
  const seg = (id, count) => {
    const bits = typeof id === 'string' ? id.split('/') : [];
    return bits.length === count && bits.every((bit) => bit !== '') ? bits : undefined;
  };
  if (tok[0] === 'palette') return { word: 'palette' };
  if (tok[0] === 'part') {
    const id = seg(tok[1], 5);
    if (id) return { word: 'part', id: tok[1], family: id[0], slot: id[1], kind: id[2], tier: id[3] };
  } else if (tok[0] === 'scaffold') {
    const id = seg(tok[1], 3);
    if (id) return { word: 'scaffold', family: id[0], name: id[1], tier: id[2] };
  } else if (tok[0] === 'fallback') {
    const id = seg(tok[2], 5);
    if (id && tok[1]) return { word: 'fallback', family: tok[1], tier: id[3], target: tok[2] };
  } else if (tok[0] === 'species' && tok[1] && tok[2] && tok[3]) {
    return { word: 'species', key: tok[1], family: tok[2], tier: tok[3] };
  }
  return { word: 'other' };
}

/** The top-level blocks of a text, in its order: each from the line that opens it to the line before the next, with
 *  what its first line says (headOf). Whatever stands before the first block is a block of its own. */
function blocksOf(bytes) {
  const cuts = [0, ...blockStarts(bytes), bytes.byteLength];
  const blocks = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    if (cuts[i + 1] > cuts[i]) blocks.push({ bytes: bytes.subarray(cuts[i], cuts[i + 1]), head: headOf(bytes.subarray(cuts[i], cuts[i + 1])) });
  }
  return blocks;
}

/** Blocks of one text, in its order, as one text: each but the last of the text ends with a line end of its own. */
function joinBlocks(blocks) {
  return new Uint8Array(Buffer.concat(blocks.map((block) => block.bytes)));
}

/**
 * What a parts pack provides (PackProvides of the game's manifest.ts), from what it holds: `held.palette` whether it
 * brings colours or ramps, and its species ({ key, family, tier }), parts ({ family, slot, kind, tier }), scaffolds
 * ({ family, name, tier }) and stand-in lines ({ family, tier }).
 *   shared    it brings colours and no species: every other parts pack is read after it.
 *   species   the keys of its species lines. A species' own scaffold (`<family>/<key>/<tier>`) and own parts (of its
 *             family and tier, their kind `<key>` or ending `-<key>`) come with its line and are not listed again.
 *   families  everything else, by family and tier: whether the stand-in line is held, the scaffolds by the middle
 *             word of their id, and the kinds of the parts by slot (a kind is listed once, whatever its variants).
 * Every list is sorted by code unit, the families by name and then by tier in the format's order.
 */
export function providesOf(held) {
  const ownOf = (family, tier, name) => held.species.some((s) => s.family === family && s.tier === tier && s.key === name);
  const groups = new Map();
  const group = (family, tier) => {
    const key = `${family}/${tier}`;
    if (!groups.has(key)) groups.set(key, { family, tier, fallback: false, scaffolds: [], slots: new Map() });
    return groups.get(key);
  };
  for (const { family, tier } of held.fallbacks) group(family, tier).fallback = true;
  for (const { family, name, tier } of held.scaffolds) if (!ownOf(family, tier, name)) group(family, tier).scaffolds.push(name);
  for (const { family, slot, kind, tier } of held.parts) {
    if (ownOf(family, tier, kind.slice(kind.lastIndexOf('-') + 1))) continue;
    const slots = group(family, tier).slots;
    slots.set(slot, [...(slots.get(slot) ?? []), kind]);
  }
  const tierAt = (tier) => (FORMAT_TIERS.includes(tier) ? FORMAT_TIERS.indexOf(tier) : FORMAT_TIERS.length);
  const families = [...groups.values()]
    .sort((x, y) => byCodeUnit(x.family, y.family) || tierAt(x.tier) - tierAt(y.tier) || byCodeUnit(x.tier, y.tier))
    .map(({ family, tier, fallback, scaffolds, slots }) => ({
      family, tier,
      ...(fallback ? { fallback: true } : {}),
      ...(scaffolds.length > 0 ? { scaffolds: sorted(scaffolds) } : {}),
      ...(slots.size > 0 ? { slots: Object.fromEntries(sorted(slots.keys()).map((slot) => [slot, sorted(slots.get(slot))])) } : {}),
    }));
  return {
    ...(held.palette && held.species.length === 0 ? { shared: true } : {}),
    ...(held.species.length > 0 ? { species: sorted(held.species.map((s) => s.key)) } : {}),
    ...(families.length > 0 ? { families } : {}),
  };
}

/** What a parts pack's text provides, by the lines that open its blocks. */
export function providesOfText(bytes) {
  const heads = blocksOf(bytes).map((block) => block.head);
  const of = (word) => heads.filter((head) => head.word === word);
  return providesOf({ palette: of('palette').length > 0, species: of('species'), parts: of('part'), scaffolds: of('scaffold'), fallbacks: of('fallback') });
}

/** What a catalogue holds beyond `before` (a catalogue read earlier; none without it), as providesOf reads it. */
function providesOfCatalogue(catalogue, before) {
  const fresh = (map, earlier) => [...map].filter(([key]) => earlier === undefined || !earlier.has(key));
  const rampCount = (palette) => Object.keys(palette.ramps).length;
  return providesOf({
    palette: catalogue.palette.colours.size > (before?.palette.colours.size ?? 0) || rampCount(catalogue.palette) > (before === undefined ? 0 : rampCount(before.palette)),
    species: fresh(catalogue.species, before?.species).map(([, species]) => species),
    parts: fresh(catalogue.parts, before?.parts).map(([, part]) => part),
    scaffolds: fresh(catalogue.scaffolds, before?.scaffolds).map(([id, scaffold]) => ({ family: scaffold.family, name: id.split('/')[1], tier: scaffold.tier })),
    fallbacks: fresh(catalogue.fallbacks, before?.fallbacks).map(([key]) => ({ family: key.slice(0, key.lastIndexOf('/')), tier: key.slice(key.lastIndexOf('/') + 1) })),
  });
}

/**
 * The faults of what parts packs are said to provide, one line each; none when every pack's `provides` is what its
 * text holds. `packs` are the parts packs in the manifest's order ({ name, text, provides }) and `catalogueReader`
 * the art format's. Each shared pack is read after the shared packs before it, and every other pack after the shared
 * packs alone, by the game's own parser: a pack that cannot be read so (it needs something of a pack that is not
 * shared) is a fault, and so is a pack whose text holds other than its `provides` says, or a species, a stand-in, a
 * scaffold or a kind of part that two packs both say they provide (a species asked for must be in one place).
 */
export function providesFaults(packs, catalogueReader) {
  const faults = [];
  const said = (provides) => JSON.stringify(provides ?? null);
  const shared = catalogueReader();
  const sharedTexts = [];
  for (const pack of packs.filter((one) => one.provides?.shared === true)) {
    const before = shared.catalogue();
    try {
      shared.add(pack.text);
      sharedTexts.push(pack.text);
    } catch (error) {
      faults.push(`pack ${pack.name}: it is not read after the shared packs before it: ${error.message}`);
      continue;
    }
    const holds = providesOfCatalogue(shared.catalogue(), before);
    if (said(holds) !== said(pack.provides)) faults.push(`pack ${pack.name}: it is said to provide ${said(pack.provides)} and its text holds ${said(holds)}`);
  }
  const before = shared.catalogue();
  for (const pack of packs.filter((one) => one.provides?.shared !== true)) {
    const reader = catalogueReader();
    let holds;
    try {
      for (const text of sharedTexts) reader.add(text);
      reader.add(pack.text);
      holds = providesOfCatalogue(reader.catalogue(), before);
    } catch (error) {
      faults.push(`pack ${pack.name}: it is not read after the shared packs alone: ${error.message}`);
      continue;
    }
    if (said(holds) !== said(pack.provides)) faults.push(`pack ${pack.name}: it is said to provide ${said(pack.provides)} and its text holds ${said(holds)}`);
  }
  const holders = new Map();
  const note = (what, name) => { holders.set(what, [...(holders.get(what) ?? []), name]); };
  for (const pack of packs) {
    for (const key of pack.provides?.species ?? []) note(`the species ${key}`, pack.name);
    for (const { family, tier, fallback, scaffolds, slots } of pack.provides?.families ?? []) {
      if (fallback) note(`the stand-in of ${family} ${tier}`, pack.name);
      for (const name of scaffolds ?? []) note(`the scaffold ${family}/${name}/${tier}`, pack.name);
      for (const [slot, kinds] of Object.entries(slots ?? {})) for (const kind of kinds) note(`the parts ${family}/${slot}/${kind}/${tier}`, pack.name);
    }
  }
  for (const [what, names] of holders) if (names.length > 1) faults.push(`${what} is said to be provided by ${names.join(' and ')}: by one pack alone`);
  return faults;
}

/**
 * A family's tier file as packs by what its blocks hold, each [name, bytes, what it is in words]: `<name>-base` (every
 * block that is not a part, and each part a stand-in line of the file names, in the file's order), then for each slot,
 * by code unit, `<name>-<slot>` (its parts in the file's order) or, where those are over `target` bytes together,
 * `<name>-<slot>-<kind>` for each kind by code unit, every variant of the kind together. The target only chooses between
 * a pack a slot and a pack a kind: a kind is always one pack, whole, whatever its size, so that one pack alone provides
 * it. Each block of the file is in exactly one pack.
 */
function packByHeld(name, file, target) {
  const blocks = blocksOf(file.bytes);
  const targets = new Set(blocks.filter((block) => block.head.word === 'fallback').map((block) => block.head.target));
  const isBase = (block) => block.head.word !== 'part' || targets.has(block.head.id);
  const groups = [[`${name}-base`, blocks.filter(isBase), 'the scaffolds and stand-in']];
  const parts = blocks.filter((block) => !isBase(block));
  for (const slot of sorted(parts.map((block) => block.head.slot))) {
    const ofSlot = parts.filter((block) => block.head.slot === slot);
    if (ofSlot.reduce((sum, block) => sum + block.bytes.byteLength, 0) <= target) {
      groups.push([`${name}-${slot}`, ofSlot, `the parts of the slot ${slot}`]);
      continue;
    }
    for (const kind of sorted(ofSlot.map((block) => block.head.kind))) {
      const ofKind = ofSlot.filter((block) => block.head.kind === kind);
      const { family, tier, id } = ofKind[0].head;
      groups.push([`${name}-${slot}-${kind}`, ofKind, ofKind.length === 1 ? `the part ${id}` : `the ${ofKind.length} parts ${family}/${slot}/${kind}/${tier}`]);
    }
  }
  return groups.filter(([, held]) => held.length > 0).map(([group, held, what]) => [group, joinBlocks(held), `${what} of ${file.path} ${held.length === 1 ? 'holds' : 'hold'}`, held.length]);
}

/** A plain file name, as the game's manifest takes one (FILE of manifest.ts). */
const PLAIN_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/**
 * The packs of a set of artwork files (`path` relative to the artwork root), in the manifest's order (the rule at the
 * head of this file). Pure. Each parts pack carries what it provides (providesOfText). `kits` names the regions whose
 * scenery kit is packed (every region without it); `limit` is the most bytes of one pack (PACK_MAX_BYTES without it);
 * `splitOver` and `pieceMax` (a target: see packByHeld) are SPLIT_OVER_BYTES and PIECE_MAX_BYTES without them, and
 * neither is ever over `limit`.
 * A file whose name begins with a dot is no art and is passed over. Throws, naming the file, on a file under parts/
 * that fits no row of the rule, on a packed file that is not UTF-8 (the game refuses such a pack), on a pack over its
 * size that cannot be split, on a region of `kits` that has no kit, on a pack whose name is no plain file name, and
 * on two packs whose names or file names are the same when case is not told apart (both sources named).
 */
export function planPacks(files, { kits, limit = PACK_MAX_BYTES, splitOver = SPLIT_OVER_BYTES, pieceMax = PIECE_MAX_BYTES } = {}) {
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
      else if (seg[1] === GROWTH) growth.push([base, file]);
      else if (TIERS.includes(base)) tiers.set(`${seg[1]}-${base}`, file);
      else add(species, seg[1], [base, file]);
    } else if (seg[0] === 'kits' && seg.length === 3 && seg[2] === 'kit.txt') {
      scenes.set(seg[1], file);
    } else if (file.path === 'interface/interface.txt') {
      sheet = file;
    }
  }
  for (const region of kits ?? []) if (!scenes.has(region)) throw new Error(`kits/${region}/kit.txt is not in the artwork: no kit of the region ${region}`);

  // Each row: the pack's name, its kind, its file, and whether it is a tier file (packed by what it holds when large).
  const families = [...new Set([...tiers.keys()].map((key) => key.slice(0, key.lastIndexOf('-'))))].sort(byCodeUnit);
  const rows = [];
  if (shared) rows.push(['parts-shared', 'parts', shared, false]);
  for (const family of families) for (const tier of TIERS) if (tiers.has(`${family}-${tier}`)) rows.push([`parts-${family}-${tier}`, 'parts', tiers.get(`${family}-${tier}`), true]);
  for (const [base, file] of growth) rows.push([`parts-${GROWTH}-${base}`, 'parts', file, false]);
  // A species file is named for its species and the tier it is drawn at: the pack is named for the species.
  const keyOf = (base) => {
    const tier = FORMAT_TIERS.find((one) => base.endsWith(`-${one}`));
    return tier === undefined ? base : base.slice(0, -tier.length - 1);
  };
  for (const family of [...species.keys()].sort(byCodeUnit)) for (const [base, file] of species.get(family)) rows.push([`species-${family}-${keyOf(base)}`, 'parts', file, false]);
  for (const region of [...scenes.keys()].sort(byCodeUnit)) if (!kits || kits.includes(region)) rows.push([`scene-${region}`, 'scene', scenes.get(region), false]);
  if (sheet) rows.push(['interface', 'interface', sheet, false]);

  const packs = [];
  const from = new Map();
  const push = (name, kind, bytes, source) => {
    if (!PLAIN_NAME.test(`${name}.txt`)) throw new Error(`pack ${name}: ${source} would be a pack whose name is no plain file name`);
    const key = name.toLowerCase();
    if (from.has(key)) throw new Error(`pack ${name}: ${from.get(key)} and ${source} would be one pack or one file; rename one of them`);
    from.set(key, source);
    packs.push({ name, kind, file: `${name}.txt`, bytes, ...(kind === 'parts' ? { provides: providesOfText(bytes) } : {}) });
  };
  const strict = new TextDecoder('utf-8', { fatal: true });
  for (const [name, kind, source, tierFile] of rows) {
    try {
      strict.decode(source.bytes);
    } catch {
      throw new Error(`pack ${name}: ${source.path} is not UTF-8 text`);
    }
    const { bytes } = source;
    try {
      if (tierFile && bytes.byteLength > Math.min(splitOver, limit)) {
        for (const [piece, held, what, count] of packByHeld(name, source, Math.min(pieceMax, limit))) {
          // A kind is one pack and the base is one pack: past the most a pack may hold there is nothing to do but say which.
          if (held.byteLength > limit) throw new Error(`pack ${piece}: ${what} more than ${limit} bytes${count === 1 ? '' : ' together'}, the most a pack may hold${what.startsWith('the scaffolds') || count === 1 ? '' : ', and a kind is one pack'}`);
          push(piece, kind, held, source.path);
        }
      } else if (bytes.byteLength <= limit) {
        push(name, kind, bytes, source.path);
      } else if (kind !== 'parts') {
        // An interface sheet and a scenery kit are each read whole by the game: neither can be two packs.
        throw new Error(`${source.path} holds more than ${limit} bytes and only a parts pack can be split`);
      } else {
        splitAtBlocks(bytes, limit, () => source.path).forEach((piece, i) => push(`${name}-${i + 1}`, kind, piece, source.path));
      }
    } catch (error) {
      throw new Error(error.message.startsWith('pack ') ? error.message : `pack ${name}: ${error.message}`);
    }
  }
  return packs;
}

/** Whether something is at the path and, if so, whether it is a plain file (a link is not: writing would follow it). */
function plainFile(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  return stat === undefined ? undefined : stat.isFile();
}

/**
 * The pack files the manifest at the path lists, and its format: none, and no format, when there is no manifest there
 * or it cannot be read. A manifest of format 1 is no longer read by the game, and its folder is still the tool's to
 * tidy: for this one purpose its entries are read for their file names alone, each taken only when it is a plain file
 * name (it is joined to the packs folder).
 */
function listedFiles(manifestPath) {
  let json;
  try {
    json = JSON.parse(readFileSync(manifestPath, 'utf8'));
    return { format: 2, files: parseManifest(json).packs.map((pack) => pack.file) };
  } catch {
    if (json?.format !== 1 || !Array.isArray(json.packs)) return { format: null, files: [] };
    return { format: 1, files: json.packs.map((pack) => pack?.file).filter((file) => typeof file === 'string' && PLAIN_NAME.test(file)) };
  }
}

/** The manifest's text: format 2, one line a pack, the same bytes for the same packs. */
export function manifestText(packs) {
  return `{\n  "format": 2,\n  "packs": [${packs.map((pack) => `\n    ${JSON.stringify(pack)}`).join(',')}\n  ]\n}\n`;
}

/**
 * Reads the artwork folder's commit, plans its packs and, when the game's own parsers take them (parseManifest on the
 * manifest text; parseCatalogueText on the parts packs joined in order by one line end, as the game joins them; and
 * each parts pack read after the shared packs alone, where it must hold what its entry says it provides:
 * providesFaults), writes each pack into `out` and then the manifest. It removes from `out` the pack files that the
 * manifest it replaces lists and the new one does not, and no other file. Refused, before anything is written or
 * removed: a commit with no parts/palette.txt (no art was found), and a pack or manifest path that holds something
 * other than a plain file. Resolves to the commit read (its full name), the manifest's entries, and the files it
 * removed with the format of the manifest that listed them (listedFiles).
 */
export async function buildPacks({ art, commit = 'HEAD', out = PACKS_DIR, manifestPath = MANIFEST_PATH, kits, limit, splitOver, pieceMax } = {}) {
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

  const given = Object.fromEntries(Object.entries({ limit, splitOver, pieceMax }).filter(([, value]) => value !== undefined));
  const planned = planPacks(files, { kits, ...given });
  const packs = planned.map(({ name, kind, file, bytes, provides }) => ({
    name, kind, file, bytes: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex'), ...(provides === undefined ? {} : { provides }),
  }));
  const text = manifestText(packs);
  parseManifest(JSON.parse(text));
  const { catalogueReader, parseCatalogueText } = await import('@cf/art-format');
  // Each pack decoded as the game's loader decodes it.
  const parts = planned.filter((pack) => pack.kind === 'parts').map((pack) => ({ name: pack.name, provides: pack.provides, text: new TextDecoder('utf-8', { fatal: true }).decode(pack.bytes) }));
  try {
    parseCatalogueText(parts.map((pack) => pack.text).join('\n'));
  } catch (error) {
    throw new Error(`the parts packs joined in order are refused: ${error.message}`);
  }
  const faults = providesFaults(parts, catalogueReader);
  if (faults.length > 0) throw new Error(`the parts packs do not hold what they are said to provide: ${faults.slice(0, 5).join('; ')}${faults.length > 5 ? `; and ${faults.length - 5} more` : ''}`);
  for (const path of [...planned.map((pack) => join(out, pack.file)), manifestPath]) {
    if (plainFile(path) === false) throw new Error(`${path} is there and is not a plain file: it is not written over`);
  }

  // Names are compared without their case: where the file system does not tell it apart, a pack renamed only in case is the new file.
  const written = new Set(planned.map((pack) => pack.file.toLowerCase()));
  const replaced = listedFiles(manifestPath);
  const dropped = replaced.files.filter((file) => !written.has(file.toLowerCase()));
  mkdirSync(out, { recursive: true });
  for (const pack of planned) writeFileSync(join(out, pack.file), pack.bytes);
  const removed = dropped.filter((file) => plainFile(join(out, file)) === true);
  for (const file of removed) rmSync(join(out, file));
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, text);
  return { commit: resolved, packs, removed: { format: replaced.format, files: removed } };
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
    const { commit, packs, removed } = await buildPacks({
      art: args.art, commit: args.commit, out: args.out, manifestPath: args.manifest,
      kits: args.kits === undefined ? undefined : args.kits.split(',').filter((region) => region !== ''),
    });
    for (const pack of packs) console.log(`${pack.name} ${pack.bytes} ${pack.sha256}`);
    if (removed.format === 1) console.log(`build-packs: the manifest replaced was format 1: the ${removed.files.length} pack files it listed that are not written now were removed${removed.files.length === 0 ? '' : ` (${removed.files.join(', ')})`}`);
    console.log(`build-packs: ${packs.length} packs, ${packs.reduce((sum, pack) => sum + pack.bytes, 0)} bytes, from artwork commit ${commit}`);
  } catch (error) {
    console.error(`build-packs: ${error.message}`);
    process.exit(1);
  }
}
