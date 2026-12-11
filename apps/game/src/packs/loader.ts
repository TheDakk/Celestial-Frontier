import { parseInterfaceSheet } from '@cf/art-interface';
import { parseSceneKit } from '@cf/art-scene';
import type { GameEvents } from '../events';
import { useSheet } from '../ui/sheet-source';
import type { PackCache } from './cache';
import { checkPackBytes } from './manifest';
import type { PackEntry, PackManifest } from './manifest';
import type { PackSource } from './sources';

export type PackResult =
  | { state: 'ready'; text: string }
  | { state: 'standin'; reason: 'offline' | 'absent' }
  | { state: 'refused'; reason: 'wrong-hash' | 'wrong-size' | 'unreadable' };

function textOf(bytes: Uint8Array): PackResult {
  try {
    return { state: 'ready', text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { state: 'refused', reason: 'unreadable' };
  }
}

/** A cache that fails costs only the offline copy, never the pack: a failed read is a miss. */
async function quietly<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch {
    return null;
  }
}

/**
 * One pack of the manifest: from the cache by hash, else from the first source that holds the right bytes.
 * Bytes are checked against the manifest entry before they are used or cached, cached ones too; a cached
 * entry that fails is deleted. Wrong bytes at one source do not stop a later source. With no right bytes
 * anywhere the pack is refused if some source held wrong ones, else a stand-in: `offline` if a source could
 * not be reached, `absent` if every source answered that it has no such pack.
 */
export async function loadPack(entry: PackEntry, deps: { cache: PackCache; sources: readonly PackSource[] }): Promise<PackResult> {
  const cached = await quietly(() => deps.cache.get(entry.sha256));
  if (cached !== null) {
    if (checkPackBytes(entry, cached).ok) return textOf(cached);
    await quietly(() => deps.cache.delete(entry.sha256));
  }
  let refused: 'wrong-hash' | 'wrong-size' | null = null;
  let unreachable = false;
  for (const source of deps.sources) {
    let bytes: Uint8Array | null;
    try {
      bytes = await source.fetch(entry);
    } catch {
      unreachable = true;
      continue;
    }
    if (bytes === null) continue;
    const check = checkPackBytes(entry, bytes);
    if (!check.ok) {
      refused ??= check.reason;
      continue;
    }
    const result = textOf(bytes);
    if (result.state === 'ready') {
      const right = bytes;
      await quietly(() => deps.cache.put(entry.sha256, right));
    }
    return result;
  }
  if (refused !== null) return { state: 'refused', reason: refused };
  return { state: 'standin', reason: unreachable ? 'offline' : 'absent' };
}

/** The cache's own note of which packs the last two manifests listed. No pack has this key: a pack's is its hash. */
const MANIFESTS_KEY = 'manifests';
const HASH = /^[0-9a-f]{64}$/;
const hashList = (value: unknown): string[] | null =>
  (Array.isArray(value) && value.every((hash) => typeof hash === 'string' && HASH.test(hash)) ? value as string[] : null);

/** The hashes of the manifest loaded before a different one was; none when the note is absent or unreadable. */
async function notedManifests(cache: PackCache): Promise<{ current: string[]; prior: string[] }> {
  const bytes = await quietly(() => cache.get(MANIFESTS_KEY));
  try {
    const note = JSON.parse(new TextDecoder().decode(bytes ?? new Uint8Array())) as { current?: unknown; prior?: unknown } | null;
    const current = hashList(note?.current);
    const prior = hashList(note?.prior);
    if (current !== null && prior !== null) return { current, prior };
  } catch { /* no note */ }
  return { current: [], prior: [] };
}

/** Keeps the packs this manifest lists and those the manifest before it listed, so the build before this one
 *  still has its packs offline after a rollback. Every other cached pack is removed. */
export async function prunePackCache(cache: PackCache, manifest: PackManifest): Promise<void> {
  const listed = manifest.packs.map((entry) => entry.sha256).sort();
  const noted = await notedManifests(cache);
  const same = noted.current.length === listed.length && noted.current.every((hash, i) => hash === listed[i]);
  const note = same ? noted : { current: listed, prior: noted.current };
  if (!same) await quietly(() => cache.put(MANIFESTS_KEY, new TextEncoder().encode(JSON.stringify(note))));
  const kept = new Set([MANIFESTS_KEY, ...note.current, ...note.prior]);
  for (const key of (await quietly(() => cache.keys())) ?? []) {
    if (!kept.has(key)) await quietly(() => cache.delete(key));
  }
}

export interface PackLoadDeps {
  readonly cache: PackCache;
  readonly sources: readonly PackSource[];
  /** Told the outcome of each pack as it is known: the payload of `pack:status`. */
  status(status: GameEvents['pack:status']): void;
}
export interface PackReport {
  readonly results: ReadonlyArray<{ readonly entry: PackEntry; readonly result: PackResult }>;
  /** How many packs of the manifest the game is drawing stand-ins for. */
  readonly standIns: number;
  /** The verified text of each `parts` pack that is ready, in the manifest's order: what the creature catalogue is built from. */
  readonly partsTexts: readonly string[];
  /** The manifest's name of each of those packs, in the same order: what a text the catalogue leaves out is called. */
  readonly partsNames: readonly string[];
  /** The verified text of each `scene` pack that is ready, in the manifest's order: the scenery kits a landing is drawn from. */
  readonly sceneTexts: readonly string[];
}

/** How many packs are being fetched at any one time. */
export const PACK_FETCHES = 6;

/**
 * The outcome of `work` for each item, as promises in the items' order; at most `width` are at work at once, begun in
 * the items' order. A piece of work that throws is that item's rejection alone.
 */
function pooled<T, R>(items: readonly T[], width: number, work: (item: T) => Promise<R>): Promise<R>[] {
  const settle: Array<{ resolve(value: R): void; reject(reason: unknown): void }> = [];
  const outcomes = items.map(() => new Promise<R>((resolve, reject) => { settle.push({ resolve, reject }); }));
  let next = 0;
  const run = async (): Promise<void> => {
    while (next < items.length) {
      const at = next++;
      try {
        settle[at]!.resolve(await work(items[at]!));
      } catch (error) {
        settle[at]!.reject(error);
      }
    }
  };
  // An outcome may fail before its turn to be awaited comes: it is still that item's failure, met at its turn.
  for (const outcome of outcomes) outcome.catch(() => undefined);
  for (let i = 0; i < Math.min(width, items.length); i++) void run();
  return outcomes;
}

/**
 * Loads every pack of the manifest. The packs are fetched PACK_FETCHES at a time, begun in the manifest's order;
 * whatever order they arrive in, each is taken up in the manifest's order: its outcome told, a sheet put in use, its
 * text handed on. A ready `interface` pack that parses becomes the sheet in use; one that does not parse is refused
 * and the sheet in use stays. The cache is pruned only once every pack is ready, and then to this manifest and the
 * one before it.
 */
export async function loadPacks(manifest: PackManifest, deps: PackLoadDeps): Promise<PackReport> {
  const results: Array<{ entry: PackEntry; result: PackResult }> = [];
  const loads = pooled(manifest.packs, PACK_FETCHES, (entry) => loadPack(entry, deps));
  for (const [at, entry] of manifest.packs.entries()) {
    let result = await loads[at]!;
    if (entry.kind === 'interface' && result.state === 'ready') {
      try {
        useSheet(parseInterfaceSheet(result.text));
      } catch {
        result = { state: 'refused', reason: 'unreadable' };
      }
    }
    if (entry.kind === 'scene' && result.state === 'ready') {
      // A kit that cannot be read is refused and said so, like a sheet: the landing never meets it.
      try {
        parseSceneKit(result.text);
      } catch {
        result = { state: 'refused', reason: 'unreadable' };
      }
    }
    results.push({ entry, result });
    deps.status({ name: entry.name, state: result.state, detail: result.state === 'ready' ? null : result.reason });
  }
  const standIns = results.filter(({ result }) => result.state !== 'ready').length;
  if (standIns === 0) await prunePackCache(deps.cache, manifest);
  const parts = results.flatMap(({ entry, result }) => (entry.kind === 'parts' && result.state === 'ready' ? [{ name: entry.name, text: result.text }] : []));
  const [partsTexts, partsNames] = [parts.map((one) => one.text), parts.map((one) => one.name)];
  const sceneTexts = results.flatMap(({ entry, result }) => (entry.kind === 'scene' && result.state === 'ready' ? [result.text] : []));
  return { results, standIns, partsTexts, partsNames, sceneTexts };
}
