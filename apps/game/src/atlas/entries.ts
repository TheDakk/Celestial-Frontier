/* The Star Atlas as the save holds it, and what the Atlas shows of it.

   LEGACY celestial-frontier.html, v1.8.9:
   - an entry is the card's id, title, subtitle, badge and place, and the time it was charted; a world charted from
     inside its system is filed under its biome's name (`addToLog` 14405-14425);
   - one entry may be home (`homeId` 14372); an entry may be a favourite (`fav`);
   - the five lenses: all; favourites, with home among them; worlds stood on; worlds settled; entries with a badge
     (`renderLog` 14525-14530);
   - home first, then favourites, then the newest (14531-14535);
   - the count on the favourites lens counts favourites only, though the lens also shows home (14536, 14545);
   - the words of an empty Atlas and of an empty lens (14521, 14560): there the lens of worlds stood on has no words
     of its own and says the favourites' line; here it has its own (`atlasEmptyLens`).

   Ported from the painted port's `star-atlas-panel.ts` (its projection) and `star-atlas-state.ts`. Not carried:
   its seals and detached copies of the state (the save's own reader has already cleaned every row), its route
   sidecar (a row's place is the row's own `where`, as in the legacy game), and its second id scheme for worlds
   (the legacy id is the card's `logId`). */
import { cleanName } from '@cf/domain-naming';
import type { SaveStateV2 } from '@cf/persistence';

/** The rows the save keeps at most: its writer keeps the newest 120 (LEGACY 16543). */
export const ATLAS_KEPT_ROWS = 120;
/** What the save's reader keeps of a title, a line and a badge (LEGACY 16883-16893). */
const ATLAS_TITLE_MAX = 60;
const ATLAS_SUB_MAX = 120;
const ATLAS_BADGE_MAX = 18;

export const ATLAS_FILTERS = Object.freeze(['all', 'fav', 'visited', 'won', 'life'] as const);
export type AtlasFilter = (typeof ATLAS_FILTERS)[number];
export type AtlasView = 'list' | 'chart';

/** Where a row leads: the legacy card's `where`. */
export interface AtlasPlace {
  readonly type: 'galaxy' | 'star' | 'planet';
  readonly gal: Readonly<{ x: number; y: number; seed: number }>;
  readonly star?: Readonly<{ x: number; y: number; seed: number }>;
  readonly pseed?: number;
}

export interface AtlasRow {
  readonly id: string;
  readonly title: string;
  readonly sub: string;
  readonly badge: string;
  readonly fav: boolean;
  readonly home: boolean;
  /** When it was charted, in wall ms. */
  readonly t: number;
  /** Null when the row holds no place to travel to. */
  readonly place: AtlasPlace | null;
}

type AtlasState = Pick<SaveStateV2, 'logMap' | 'homeId' | 'landed' | 'conquered'>;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const point = (value: unknown): { x: number; y: number; seed: number } | null => {
  const at = value as { x?: unknown; y?: unknown; seed?: unknown } | null | undefined;
  return at !== null && typeof at === 'object' && finite(at.x) && finite(at.y) && finite(at.seed) ? { x: at.x, y: at.y, seed: at.seed } : null;
};

/** The place a stored `where` names; null when it names none that can be travelled to. */
export function atlasPlace(where: unknown): AtlasPlace | null {
  const raw = where as { type?: unknown; gal?: unknown; star?: unknown; pseed?: unknown } | null | undefined;
  if (raw === null || typeof raw !== 'object') return null;
  const gal = point(raw.gal);
  if (gal === null) return null;
  if (raw.type === 'galaxy') return Object.freeze({ type: 'galaxy', gal });
  const star = point(raw.star);
  if (star === null) return null;
  if (raw.type === 'star') return Object.freeze({ type: 'star', gal, star });
  return raw.type === 'planet' && finite(raw.pseed) ? Object.freeze({ type: 'planet', gal, star, pseed: raw.pseed }) : null;
}

/** Every row of the Atlas, in the order the save holds them. */
export function atlasRows(state: Pick<SaveStateV2, 'logMap' | 'homeId'>): AtlasRow[] {
  return state.logMap.map(([id, entry]) => Object.freeze({
    id,
    title: typeof entry['title'] === 'string' ? entry['title'] : '',
    sub: typeof entry['sub'] === 'string' ? entry['sub'] : '',
    badge: typeof entry['badge'] === 'string' ? entry['badge'] : '',
    fav: entry['fav'] === true,
    home: state.homeId === id,
    t: finite(entry['t']) ? entry['t'] : 0,
    place: atlasPlace(entry['where']),
  }));
}

/** The seed of the world a row is the bookmark of; null for a row of anything else (LEGACY 14527: `p` and digits). */
export function atlasWorldSeed(id: string): number | null {
  if (id[0] !== 'p') return null;
  const seed = Number(id.slice(1));
  return Number.isFinite(seed) ? seed : null;
}

export interface AtlasList {
  readonly filter: AtlasFilter;
  /** Every row the Atlas holds. */
  readonly total: number;
  /** The favourites among them: the number the favourites lens wears. */
  readonly favourites: number;
  /** The home row, in whatever lens. */
  readonly home: AtlasRow | null;
  /** The rows of this lens, in the order shown. */
  readonly rows: readonly AtlasRow[];
}

/** The Atlas through one lens. */
export function atlasList(state: AtlasState, filter: AtlasFilter): AtlasList {
  const all = atlasRows(state);
  const landed = new Set(state.landed.map(Number));
  const settled = new Set(state.conquered.map(([seed]) => Number(seed)));
  const world = (row: AtlasRow, set: ReadonlySet<number>): boolean => {
    const seed = atlasWorldSeed(row.id);
    return seed !== null && set.has(seed);
  };
  const shown = all.filter((row) => filter === 'all'
    || (filter === 'fav' && (row.fav || row.home))
    || (filter === 'visited' && world(row, landed))
    || (filter === 'won' && world(row, settled))
    || (filter === 'life' && row.badge !== ''));
  const rank = (row: AtlasRow): number => (row.home ? 2 : row.fav ? 1 : 0);
  // The sort keeps the save's order among rows of one rank charted in the same millisecond.
  const rows = shown.map((row, index) => ({ row, index }))
    .sort((a, b) => rank(b.row) - rank(a.row) || b.row.t - a.row.t || a.index - b.index)
    .map(({ row }) => row);
  return Object.freeze({
    filter, total: all.length, favourites: all.filter((row) => row.fav).length,
    home: all.find((row) => row.home) ?? null, rows: Object.freeze(rows),
  });
}

/** What an Atlas with nothing in it says: three lines, the second naming the card's button. */
export const ATLAS_EMPTY = Object.freeze({
  first: 'Nothing saved yet.',
  open: 'Open any survey and press',
  button: '+ Add to Star Atlas',
  last: 'Star your favorites and set a home, then jump between them from here.',
});
/** What a lens with nothing in it says. The line of the worlds stood on is a named improvement (Dakk, 2026-12-04):
 *  the legacy game said the favourites' line there (14560). Its words are new, and are kept here alone. */
export function atlasEmptyLens(filter: AtlasFilter): string {
  return filter === 'won' ? 'No settled worlds bookmarked yet — conquer one and add it here.'
    : filter === 'life' ? 'No living or civilized finds bookmarked yet.'
      : filter === 'visited' ? 'No worlds stood on yet — land on a world and it is listed here.'
        : 'No favorites yet — tap ☆ on any entry to star it.';
}

/** What of a survey card an entry is made from. */
export interface AtlasCard {
  readonly logId?: unknown;
  readonly title?: unknown;
  readonly sub?: unknown;
  readonly badge?: unknown;
  readonly where?: unknown;
  readonly thumbSq?: unknown;
}

/** A text as the save's reader keeps it (its `cleanName`, LEGACY 15732). */
const clean = (value: unknown, max: number): string => cleanName(typeof value === 'string' ? value : '', max);

/** The id a card is charted under; null for a card that cannot be charted (the wormhole has none). */
export function atlasIdOf(card: AtlasCard): string | null {
  return typeof card.logId === 'string' && card.logId !== '' ? card.logId : null;
}

/** The entry a card is charted as. `biome`: the name of the world's biome when the card is of a world of the
    system in view; `now`: wall ms. The row is written as the save's reader would hand it back. */
export function atlasEntryOf(card: AtlasCard, biome: string | null, now: number): Record<string, unknown> | null {
  const id = atlasIdOf(card);
  if (id === null) return null;
  const place = atlasPlace(card.where);
  return {
    id, title: clean(card.title, ATLAS_TITLE_MAX) || 'Charted place', sub: clean(biome ?? card.sub, ATLAS_SUB_MAX),
    thumb: null, sq: card.thumbSq === true, badge: clean(card.badge, ATLAS_BADGE_MAX),
    where: place === null ? null : card.where, fav: false, t: Math.max(0, Math.round(now)),
  };
}
