/* The Compendium's join: the pictures of its species, the mark of a page seen, the pages the layout check draws,
   and the dock button's flash on a catch.

   LEGACY celestial-frontier.html, v1.8.9:
   - a species enters the Compendium by a catch that hits, and a Paragon by the survey of its home world; both are
     the capture's and the scan's own work (`discoverSpecies` 14924-14946, 14904-14917), stored before this file
     hears of them;
   - a catch is said by its notice, "Species Catalogued … view it in your Compendium" (14941-14943), its page waits
     on its shelf with its dot, and the dock's button is lit for a moment (`flashOnCatch`). No card opens itself for
     a catch, a Paragon or any other entry (Dakk, 2026-12-04: as the legacy game); the one card the legacy game opens
     by itself is a bred hybrid's (19172), which is breeding's. */
import type { Catalogue } from '@cf/art-format';
import { classifyRealm, describeSpecies, sapienceTier, type Genome } from '@cf/domain-genome';
import { HOME_GAL_SEED, HOME_POS, SOL_POS, SOL_SEED } from '@cf/domain-worldconfig';
import type { CodexEntry, SaveStateV2 } from '@cf/persistence';
import { resolveCF1WorldAddress, type CanonicalCF1WorldAddress } from '@cf/scene';
import type { Bus } from '../bus';
import { restingPreview, settleCompendiumSeenV1, type CompendiumSeenDoorV1, type CompendiumSeenOutcomeV1 } from '../compendium';
import type { CreaturePictures } from '../creature';
import type { GameEvents } from '../events';
import { paintPixels } from '../platform/canvas';
import type { SceneKits } from '../scenery';
import { canonicalWorldRoster } from '../world';
import type { CompendiumPorts } from './compendium';
import { specimenScene, type SceneWorld } from './compendium-scene';
import { el } from './dom';

/** Earth's seed (LEGACY 133) and the tier the cradle's species are held to (the Cradle Law, 14697-14699). */
const EARTH_SEED = 133;
const CRADLE_TIER = 2;

/** How long the dock's button stays lit after a catch (LEGACY 15219). */
export const DOCK_FLASH_MS = 450;

/** The dock's Compendium button is lit for a moment when a catch stores a page (LEGACY `flashCodex` 15216-15220,
 *  called by `discoverSpecies` 14928). A page stored any other way lights nothing: a Paragon's, stored by the survey
 *  of its home world, has its own announcement (14904-14917). Returns the function that stops it. */
export function flashOnCatch(deps: {
  bus: Bus<GameEvents>;
  live(): Pick<SaveStateV2, 'codex'>;
  /** The dock's button, where the page has one. */
  button(): HTMLElement | null;
  /** Calls `run` once, `ms` from now. */
  later(run: () => void, ms: number): void;
}): () => void {
  let pages = deps.live().codex.length;
  /** The stored change now being told of added a page. */
  let grew = false;
  let lit = 0;
  const stops = [
    deps.bus.on('save:committed', () => {
      const now = deps.live().codex.length;
      grew = now > pages;
      pages = now;
    }),
    deps.bus.on('outcome:committed', ({ kind }) => {
      if (!grew || !kind.startsWith('capture.')) return;
      grew = false;
      const button = deps.button();
      if (button === null) return;
      const mine = ++lit;
      button.dataset.flash = 'true';
      // A second catch inside the moment keeps the light for its own moment.
      deps.later(() => { if (mine === lit) delete button.dataset.flash; }, DOCK_FLASH_MS);
    }),
  ];
  return () => { for (const stop of stops) stop(); };
}

export interface CompendiumJoin {
  /** The pictures of the loaded parts packs, and their catalogue: both change when the packs arrive. */
  pictures(): CreaturePictures;
  catalogue(): Catalogue;
  reducedMotion(): boolean;
  readOnly(): boolean;
  live(): SaveStateV2;
  door: CompendiumSeenDoorV1;
  /** Given the answer of the action settled here: it stops the page on one stored otherwise than it was staged. */
  settled<O extends { readonly kind: string }>(action: string, outcome: O): O;
  /** Wall ms. */
  wallNow(): number;
  /** The scenery kits loaded, and a world as the landing reads it (the landing's own ports): what a species' home
   *  scene is drawn from. */
  kits(): SceneKits;
  world(address: CanonicalCF1WorldAddress): SceneWorld | null;
}

/** What the Compendium screen takes from the creature pictures and the save. */
/** The world a page was first catalogued on, as an address: its stored place read strictly; null where it names no world. */
function addressOf(where: Readonly<Record<string, unknown>> | null): CanonicalCF1WorldAddress | null {
  const part = (value: unknown): { seed: number; x: number; y: number } | null => {
    const one = value as { seed?: unknown; x?: unknown; y?: unknown } | null;
    return typeof one === 'object' && one !== null && typeof one.seed === 'number' && typeof one.x === 'number' && typeof one.y === 'number' ? { seed: one.seed, x: one.x, y: one.y } : null;
  };
  if (where === null || where['type'] !== 'planet' || typeof where['pseed'] !== 'number') return null;
  const [galaxy, star] = [part(where['gal']), part(where['star'])];
  if (galaxy === null || star === null) return null;
  const found = resolveCF1WorldAddress({ galaxy, star, planet: { seed: where['pseed'] } });
  return found.ok ? found.address : null;
}

export function compendiumPictures(join: CompendiumJoin): Pick<CompendiumPorts, 'picture' | 'scene' | 'seen' | 'sample'> {
  /** The species at rest: the first frame of its resting loop, painted one screen pixel to the art pixel. */
  const picture = (genome: Readonly<Record<string, unknown>>): HTMLCanvasElement => {
    const frame = restingPreview(genome, [], join.catalogue(), join.reducedMotion()).frames[0]!;
    const drawn = join.pictures().picture(genome, [], frame.pose);
    const canvas = el('canvas', { class: 'creature', 'aria-hidden': 'true' });
    paintPixels(canvas, drawn.shown, drawn.shown.colours);
    Object.assign(canvas.style, { width: `${drawn.shown.w}px`, height: `${drawn.shown.h}px`, transform: frame.mirrored ? 'scaleX(-1)' : '' });
    return canvas;
  };
  return {
    picture,
    scene(page, size, foot) {
      const address = page.hybrid ? null : addressOf(page.where);
      const world = address === null ? null : join.world(address);
      return world === null ? null : specimenScene({ kits: join.kits }, world, size, foot);
    },
    seen(id) {
      // A page that cannot store shows every card and marks none: looking changes nothing the player asked for.
      if (join.readOnly()) return;
      void settleCompendiumSeenV1({ door: join.door, live: join.live, codecNow: join.wallNow }, id).then((outcome: CompendiumSeenOutcomeV1) => join.settled('compendium-seen', outcome));
    },
    sample: earthSample,
  };
}

/** Earth's species as pages, in the roster's order: what the layout check draws as a filled Compendium. */
function earthSample(): readonly [string, CodexEntry][] {
  const galaxy = { seed: HOME_GAL_SEED, x: HOME_POS.x, y: HOME_POS.y };
  const star = { seed: SOL_SEED, x: SOL_POS.x, y: SOL_POS.y };
  const earth = resolveCF1WorldAddress({ galaxy, star, planet: { seed: EARTH_SEED } });
  const built = earth.ok ? canonicalWorldRoster(earth.address, 0, null) : null;
  if (built === null || !built.ok) return [];
  return built.roster.view.all.map((row): [string, CodexEntry] => {
    const genome = row as unknown as Genome;
    const said = describeSpecies(genome);
    const id = `s${String(genome.seed)}`;
    return [id, {
      id, name: typeof row['_earthName'] === 'string' ? row['_earthName'] : said.name, kind: said.kind, tier: Math.min(CRADLE_TIER, said.grade.tier),
      realm: classifyRealm(genome), sapient: sapienceTier(genome), from: 'Earth', hybrid: false, g: { ...row }, where: { type: 'planet', gal: galaxy, star, pseed: EARTH_SEED },
    }];
  });
}
