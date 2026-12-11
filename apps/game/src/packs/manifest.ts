import { sha256Hex } from './sha256';

export const PACK_MAX_BYTES = 15_728_640;
/**
 * What a parts pack holds of one family at one size tier, beside the species it lists.
 * `fallback`: the pack holds the family's stand-in at the tier (its `fallback` line and the part that line names).
 * `scaffolds`: the scaffolds held, each by the middle word of its id `<family>/<name>/<tier>`: a generated animal's
 * torso kind (`body` where its family has none), a growth form.
 * `slots`: the kinds of the parts held, by slot: a part is `<family>/<slot>/<kind>/<tier>/v<n>`, and every variant of
 * a kind is in the one pack that lists the kind.
 */
export interface FamilyProvides {
  readonly family: string;
  readonly tier: string;
  readonly fallback?: true;
  readonly scaffolds?: readonly string[];
  readonly slots?: Readonly<Record<string, readonly string[]>>;
}
/**
 * What a parts pack provides, so that the packs a picture needs are known from the manifest alone, with no pack read.
 * `tools/build-packs.mjs` reads it from the pack's own text and refuses a pack that holds anything else.
 * `shared`: the pack brings colours and no species: every other parts pack is read after the shared packs, and
 *   after them alone, so every picture needs them.
 * `species`: the keys of the species lines it holds (a recipe's species key). A species' own scaffold
 *   (`<family>/<key>/<tier>`) and own parts (of its line's family and tier, their kind `<key>` or ending `-<key>`)
 *   and own colours come with it and are not listed again.
 * `families`: everything else it holds. A recipe names its scaffold (`scaffoldId`) and each part (`partId`) by
 *   family, slot, kind and tier: the pack that provides one is the pack whose entry of that family and tier lists
 *   that scaffold or that slot's kind. A generated plant's are of the family `growth`, whatever its kingdom.
 * A species key, a stand-in, a scaffold and a kind of part of a family and tier are each provided by one pack alone.
 */
export interface PackProvides {
  readonly shared?: true;
  readonly species?: readonly string[];
  readonly families?: readonly FamilyProvides[];
}
/** One art pack: a UTF-8 text file in an existing text format (a part catalogue, an interface sheet or a scenery kit).
 *  A `parts` pack says what it provides; no other pack does. */
export interface PackEntry { readonly name: string; readonly kind: 'parts' | 'interface' | 'scene'; readonly file: string; readonly bytes: number; readonly sha256: string; readonly provides?: PackProvides }
export interface PackManifest { readonly format: 2; readonly packs: readonly PackEntry[] }
export type PackCheck = { ok: true } | { ok: false; reason: 'wrong-hash' | 'wrong-size' };

const HASH = /^[0-9a-f]{64}$/;
// A plain file name: it is joined to a folder and to an address, so it may not climb out of either.
const FILE = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isWord = (value: unknown): value is string => typeof value === 'string' && value !== '';
/** A list of words, none empty and none twice. */
const isWords = (value: unknown): value is string[] => Array.isArray(value) && value.every(isWord) && new Set(value).size === value.length;
const onlyKeys = (value: Record<string, unknown>, allowed: readonly string[]): boolean => Object.keys(value).every((key) => allowed.includes(key));

function parseFamily(value: unknown, pack: string): FamilyProvides {
  const bad = (): never => { throw new Error(`pack manifest: pack ${pack} provides a family that is not read`); };
  if (!isObject(value) || !onlyKeys(value, ['family', 'tier', 'fallback', 'scaffolds', 'slots'])) return bad();
  const { family, tier, fallback, scaffolds, slots } = value;
  if (!isWord(family) || !isWord(tier)) return bad();
  if (fallback !== undefined && fallback !== true) return bad();
  if (scaffolds !== undefined && !isWords(scaffolds)) return bad();
  if (slots !== undefined && (!isObject(slots) || !Object.entries(slots).every(([slot, kinds]) => slot !== '' && isWords(kinds) && kinds.length > 0))) return bad();
  return {
    family, tier,
    ...(fallback === true ? { fallback } : {}),
    ...(scaffolds === undefined ? {} : { scaffolds }),
    ...(slots === undefined ? {} : { slots: slots as Record<string, string[]> }),
  };
}

function parseProvides(value: unknown, pack: string): PackProvides {
  const bad = (): never => { throw new Error(`pack manifest: pack ${pack} does not say what it provides in words that are read`); };
  if (!isObject(value) || !onlyKeys(value, ['shared', 'species', 'families'])) return bad();
  const { shared, species, families } = value;
  if (shared !== undefined && shared !== true) return bad();
  if (species !== undefined && !isWords(species)) return bad();
  if (families !== undefined && !Array.isArray(families)) return bad();
  return {
    ...(shared === true ? { shared } : {}),
    ...(species === undefined ? {} : { species }),
    ...(families === undefined ? {} : { families: (families as unknown[]).map((family) => parseFamily(family, pack)) }),
  };
}

function parseEntry(value: unknown, index: number): PackEntry {
  if (typeof value !== 'object' || value === null) throw new Error(`pack manifest: pack ${index} is not an object`);
  const { name, kind, file, bytes, sha256, provides } = value as Record<string, unknown>;
  if (typeof name !== 'string' || name === '') throw new Error(`pack manifest: pack ${index} has no name`);
  if (kind !== 'parts' && kind !== 'interface' && kind !== 'scene') throw new Error(`pack manifest: pack ${name} has an unknown kind`);
  if (typeof file !== 'string' || !FILE.test(file)) throw new Error(`pack manifest: pack ${name} needs a plain file name`);
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 1 || bytes > PACK_MAX_BYTES) {
    throw new Error(`pack manifest: pack ${name} has a size outside 1 to ${PACK_MAX_BYTES} bytes`);
  }
  if (typeof sha256 !== 'string' || !HASH.test(sha256)) throw new Error(`pack manifest: pack ${name} needs a hash of 64 lower-case hex characters`);
  if (kind !== 'parts') {
    if (provides !== undefined) throw new Error(`pack manifest: pack ${name} says what it provides and is no parts pack`);
    return { name, kind, file, bytes, sha256 };
  }
  if (provides === undefined) throw new Error(`pack manifest: parts pack ${name} does not say what it provides`);
  return { name, kind, file, bytes, sha256, provides: parseProvides(provides, name) };
}

/** The format before this one listed packs without what each provides: nothing reads it now. */
const FORMAT_BEFORE = 1;

/** Throws on a format that is not 2 (format 1 by name: it is no longer read), a repeated name, a hash that is not 64
 *  hex characters, a size outside 1 to PACK_MAX_BYTES, a file that is not a plain file name, a parts pack that does
 *  not say what it provides, or says it in words that are not read, and any other pack that says it. */
export function parseManifest(json: unknown): PackManifest {
  const { format, packs } = (typeof json === 'object' && json !== null ? json : {}) as Record<string, unknown>;
  if (format === FORMAT_BEFORE) throw new Error('pack manifest: format 1 is no longer read: it does not say what each pack provides. Rebuild the manifest with tools/build-packs.mjs');
  if (format !== 2) throw new Error('pack manifest: unknown format');
  if (!Array.isArray(packs)) throw new Error('pack manifest: packs is not a list');
  const entries = packs.map(parseEntry);
  const names = new Set<string>();
  for (const { name } of entries) {
    if (names.has(name)) throw new Error(`pack manifest: repeated name ${name}`);
    names.add(name);
  }
  return { format: 2, packs: entries };
}

/** Whether `bytes` are the pack the manifest entry names. */
export function checkPackBytes(entry: PackEntry, bytes: Uint8Array): PackCheck {
  if (bytes.byteLength !== entry.bytes) return { ok: false, reason: 'wrong-size' };
  if (sha256Hex(bytes) !== entry.sha256) return { ok: false, reason: 'wrong-hash' };
  return { ok: true };
}
