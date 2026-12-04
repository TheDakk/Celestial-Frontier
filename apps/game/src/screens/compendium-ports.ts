/* The Compendium's join: the pictures of its species, the mark of a page seen, the pages the layout check draws,
   and the reveal of a new page.

   LEGACY celestial-frontier.html, v1.8.9:
   - a species enters the Compendium by a catch that hits, and a Paragon by the survey of its home world; both are
     the capture's and the scan's own work (`discoverSpecies` 14924-14946, 14904-14917), stored before this file
     hears of them;
   - a catch is said by its notice, "Species Catalogued … view it in your Compendium" (14941-14943), and its page
     waits on its shelf with its dot: no card opens itself. The legacy card opens itself only for a bred hybrid
     (19172), and queues behind an open box (`_revealBlocked` 14979-14988);
   - the plan of this milestone, written from the painted port (`compendiumRevealPages` of its `main.ts`), reveals
     every newly stored page after its commit. That is built here behind one switch, `REVEALS_A_NEW_PAGE`, which
     stands as the legacy game has it: off.
   A reveal never stands over training or another modal (`revealBlocked`). What a catch does show of the Compendium
   is the dock button's flash (`flashOnCatch`). */
import type { Catalogue } from '@cf/art-format';
import { classifyRealm, describeSpecies, sapienceTier, type Genome } from '@cf/domain-genome';
import { HOME_GAL_SEED, HOME_POS, SOL_POS, SOL_SEED } from '@cf/domain-worldconfig';
import type { CodexEntry, SaveStateV2 } from '@cf/persistence';
import { resolveCF1WorldAddress } from '@cf/scene';
import type { Bus } from '../bus';
import { anotherModalOpen, restingPreview, settleCompendiumSeenV1, type CompendiumSeenDoorV1, type CompendiumSeenOutcomeV1, type RevealArtPortV1, type RevealEntryV1 } from '../compendium';
import type { CreaturePictures } from '../creature';
import type { GameEvents } from '../events';
import { paintPixels } from '../platform/canvas';
import { canonicalWorldRoster } from '../world';
import type { CompendiumPorts } from './compendium';
import { el } from './dom';

/** Whether a page newly stored in the Compendium is revealed as a card. The legacy game reveals none; the
 *  milestone's plan reveals each. One switch, for Dakk's word. */
export const REVEALS_A_NEW_PAGE = false;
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

/** A reveal waits while training runs or another modal owns the screen. */
export function revealBlocked(doc: Document, state: Pick<SaveStateV2, 'tutDone'>): boolean {
  return !state.tutDone || anotherModalOpen(doc);
}

/** Reveals each page the Compendium did not hold at the last stored change. Returns the function that stops it. */
export function watchNewPages(deps: {
  bus: Bus<GameEvents>;
  live(): Pick<SaveStateV2, 'codex'>;
  reveal: { enqueue(entry: RevealEntryV1): void };
  enabled: boolean;
}): () => void {
  let known = new Set(deps.live().codex.map(([id]) => id));
  return deps.bus.on('save:committed', () => {
    const now = deps.live().codex;
    const fresh = now.filter(([id]) => !known.has(id));
    known = new Set(now.map(([id]) => id));
    if (!deps.enabled) return;
    for (const [id, entry] of fresh) {
      deps.reveal.enqueue({
        logicalId: id, name: entry.name, kind: entry.kind, realm: entry.realm, from: entry.from, gen: Number(entry.g['gen']) || 0, hybrid: entry.hybrid, genome: entry.g,
      });
    }
  });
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
}

/** What the Compendium screen takes from the creature pictures and the save. */
export function compendiumPictures(join: CompendiumJoin): Pick<CompendiumPorts, 'picture' | 'seen' | 'sample'> & { art: RevealArtPortV1 } {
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
    seen(id) {
      // A page that cannot store shows every card and marks none: looking changes nothing the player asked for.
      if (join.readOnly()) return;
      void settleCompendiumSeenV1({ door: join.door, live: join.live, codecNow: join.wallNow }, id).then((outcome: CompendiumSeenOutcomeV1) => join.settled('compendium-seen', outcome));
    },
    sample: earthSample,
    art: {
      requestPortrait(_owner, genome, _listener) {
        return { current: { url: picture(genome).toDataURL('image/png') }, cancel() {} };
      },
    },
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
