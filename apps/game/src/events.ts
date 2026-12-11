import type { SceneRoute } from '@cf/domain-landing';
import type { CanonicalCF1StarAddress, CanonicalCF1WorldAddress, NavState, ZoomMode } from '@cf/scene';

export type SizeClass = 'compact' | 'medium' | 'wide';
export type InputMode = 'touch' | 'mouse';
export type BootKind = 'fresh' | 'current' | 'recovered-protected' | 'future-protected'
  | 'corrupt-protected' | 'revision-exhausted-protected' | 'transient-protected';
export type WriteHold = false | 'transient-read' | 'protected-payload';
export type PersistState = 'kept' | 'not-kept' | 'unsupported' | 'unknown';

/** Every event the systems of the app send each other, by name, with its payload. */
export interface GameEvents {
  'save:boot': { kind: BootKind; hold: WriteHold; detail: string | null };
  'save:committed': { revision: number };
  'save:reload-required': { reason: string };
  /** Whether this page may store the expedition changed: it took the save, or no longer has it. */
  'save:authority': { writable: boolean };
  /** The page came under a write hold after its boot. */
  'save:held': { detail: string };
  /** A product action was stored with its receipt: `kind` names the action, `receiptOrdinal` its receipt. */
  'outcome:committed': { kind: string; receiptOrdinal: number };
  /** A product action was not stored: the page is held, owes a reload, is busy with another action, has no
   *  lease, or storage or the action's own rule refused it (`reason` is then the refusal's kind, followed by a
   *  colon and its own reason where it has one: `pre-draw-refused:capacity`, `declined:current`). */
  'outcome:refused': { kind: string; reason: string };
  /** A landing is stored: the explorer stands on the world, in the region this landing rolled, shown by `route`.
   *  `salt` is the landing view's own, the one its region was rolled by: who stands in the scene is drawn by it.
   *  `firstLanding`: the world was never stood on before. A wave-off says nothing here. */
  'landing:arrived': { address: CanonicalCF1WorldAddress; regionKey: string | null; route: SceneRoute; salt: number; firstLanding: boolean };
  /** A star or a world was surveyed (its card locked, or stood on), whether or not that showed anything new. */
  'survey:done': { address: CanonicalCF1StarAddress | CanonicalCF1WorldAddress };
  /** A place was charted in the Star Atlas: `id` is the id of its card (`p133` is Earth). The legacy game's
   *  `atlas-add`. Said by a press of Add, of the card's star or home mark on a place not yet charted, and by the
   *  first landing that charts a world; never by an undo. */
  'atlas:add': { id: string };
  /** The Star Atlas was opened or closed. The legacy game's `atlas-open`. */
  'atlas:open': { open: boolean };
  /** The Compendium was opened or closed by its dock button. The legacy game's `codex-open`. */
  'compendium:open': { open: boolean };
  /** A page's specimen card was opened: `id` is the page's. The legacy game's `specimen`. */
  'compendium:specimen': { id: string };
  /** The creature pictures were made again from the parts packs that loaded: `packs` is how many, and `refused` a
   *  line for each of them the catalogue left out, none when every one was taken: `<the pack's name>: <the parser's
   *  words>`, or `pack <n> of <count>: <the parser's words>` on a page that has no names for its packs. */
  'creature:catalogue': { packs: number; refused: readonly string[] };
  /** The objective chip was pressed. `opens` is null while it shows an objective: the chip is then the quest log's
   *  handle. While it shows a suggestion, `opens` names where the suggestion leads. */
  'guidance:quest-log': { opens: 'charters' | 'engineering' | 'atlas' | 'map' | null };
  /** A product carrier of the save could not be read or made at boot; said at every boot while it is so. */
  'save:carrier-refused': { carrier: string; reason: string };
  'settings:changed': { field: string };
  'nav:changed': { from: ZoomMode; to: ZoomMode; nav: NavState };
  'nav:refused': { reason: 'prime-reach' | 'charter-reach' | 'not-proven'; hint: string };
  'layout:size-class': { sizeClass: SizeClass; width: number; height: number };
  'input:mode': { mode: InputMode };
  'pack:status': { name: string; state: 'ready' | 'standin' | 'refused'; detail: string | null };
  /** A creature's picture showed a gap no picture had shown before: `key` is that creature's, `gap` the gap's words. */
  'creature:gap': { key: string; gap: string };
  /** A landing's scene showed a gap its view had not shown before: a stand-in kit (`kit:<region>`), a route the kit
   *  lacks, too few places, a pose a pack lacks, or no kit at all (`scene:no-kit`). */
  'scene:gap': { gap: string };
  /** The scenery kits were read from the packs that loaded: `kits` is how many texts there were. What shows a scene
   *  draws it again. */
  'scene:kits': { kits: number };
  'protect:persist': { state: PersistState };
  'protect:backup': { at: number };
}
