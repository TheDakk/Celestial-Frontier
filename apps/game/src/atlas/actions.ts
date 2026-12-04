/* A change to the Star Atlas, committed: the rows and the home mark as they then stand and one receipt, in one
   revision or not at all, with no random draw. A press that changes nothing takes no receipt.

   LEGACY celestial-frontier.html, v1.8.9:
   - Add charts the card; a card already charted is left alone (`addToLog` 14405-14406), and charting says
     `atlas-add` (14423);
   - the card's own button of a charted place removes it, and the home mark with it (14346-14350);
   - the card's star charts the place first if it must, flips the favourite, and a place made a favourite there
     unlocks `curator` (14351-14356); the card's home mark charts first too, then sets or clears home (14357-14361);
   - in the Atlas the star flips the favourite (14606-14607); the home mark sets or clears home (14608-14611); the
     cross removes the row and the home mark with it (14620-14631);
   - a removed row comes back whole, home mark included, unless the Atlas holds its id again (`_undoAtlasDel`
     15827-15838); coming back is not charting and says no `atlas-add`;
   - the save's writer keeps the newest 120 rows (16543), so a 121st lets the oldest go at the next load, and its
     home mark with it (the reader, 16895). Here the page shows what is stored, so the oldest goes at the press.

   Ported from the painted port's `arc0-atlas-action.ts`, `arc9-atlas-favorite-action.ts` and
   `arc9-atlas-row-actions.ts`: the preparation before storage, the same preparation again on the receipt's own
   draft, then a check that what was stored is what the change staged.

   A named improvement (Dakk, 2026-12-04): a place made a favourite by the Atlas's own star earns `curator` too. In
   the legacy game only the card's star earned it (14354 against 14607), so an explorer who starred places in the
   Atlas alone never did. A star cleared earns nothing, from either.

   Not carried: their copies and seals of the
   whole state (the save runtime hands the derivation its own draft and the save loop publishes by one rule), the
   world-identity claim Add made (the legacy Atlas charts any card, by the card's id, and proves nothing of a
   world), and the port's rule that only a world could be charted. */
import { canonicalJson, sha256Hex } from '@cf/domain-acquisition';
import {
  prepareArc9EventAchievementJoinV1,
  prepareArc9ProgressionRefreshV1,
  type F4DeterministicProductDeriveInput,
  type F4DeterministicProductTransactionOutcome,
  type F4OutcomeDerivation,
  type SaveStateV2,
} from '@cf/persistence';
import type { Bus } from '../bus';
import type { GameEvents } from '../events';
import { ATLAS_KEPT_ROWS } from './entries';

export const ATLAS_RECEIPT_KIND_V1 = 'atlas-v1' as const;
/** The name the save loop and the bus know this action by. */
export const ATLAS_ACTION = 'atlas' as const;

type Entry = Record<string, unknown>;
/** One press. `entry` is the card's entry, charted first when the Atlas does not hold it; a press in the Atlas
    itself brings none. */
export type AtlasChange =
  | Readonly<{ kind: 'add'; entry: Entry }>
  | Readonly<{ kind: 'remove'; id: string }>
  | Readonly<{ kind: 'favorite'; id: string; entry: Entry | null }>
  | Readonly<{ kind: 'home'; id: string; entry: Entry | null }>
  | Readonly<{ kind: 'restore'; entry: Entry; wasHome: boolean }>;

export interface AtlasFactsV1 {
  readonly kind: AtlasChange['kind'];
  readonly id: string;
  /** The press charted the place. */
  readonly charted: boolean;
  /** The row's favourite mark afterwards; false when the row is gone. */
  readonly fav: boolean;
  readonly homeId: string | null;
  /** The row a removal took, whole, and whether it was home: what an undo puts back. */
  readonly removed: Readonly<{ entry: Entry; wasHome: boolean }> | null;
  readonly addedAchievementIds: readonly string[];
}

class AtlasRefusal extends Error {
  constructor(readonly detail: string) { super(detail); }
}

export type AtlasStageV1 =
  | Readonly<{ kind: 'ready'; state: SaveStateV2; facts: AtlasFactsV1 }>
  /** The press changes nothing: the place is charted already, the row is gone already, or is back already. */
  | Readonly<{ kind: 'current' }>
  | Readonly<{ kind: 'refused'; detail: string }>;

const idOf = (change: AtlasChange): string => (change.kind === 'add' || change.kind === 'restore' ? String(change.entry['id']) : change.id);

/** What this press would leave in the state. Pure: `state` is not touched. */
export function stageAtlasChangeV1(state: SaveStateV2, change: AtlasChange): AtlasStageV1 {
  try {
    const id = idOf(change);
    let rows = state.logMap;
    let homeId = state.homeId;
    let unlocked = state.unlocked;
    let stats = state.stats;
    const held = (): Entry | undefined => rows.find(([key]) => key === id)?.[1];
    let charted = false;
    let removed: AtlasFactsV1['removed'] = null;
    const chart = (entry: Entry): void => { rows = [...rows, [id, { ...entry, id }]]; charted = true; };

    if (change.kind === 'add' || change.kind === 'restore') {
      if (held() !== undefined) return Object.freeze({ kind: 'current' });
      if (change.kind === 'add') chart(change.entry);
      else {
        rows = [...rows, [id, { ...change.entry, id }]];
        if (change.wasHome) homeId = id;
      }
    } else if (change.kind === 'remove') {
      const entry = held();
      if (entry === undefined) return Object.freeze({ kind: 'current' });
      removed = Object.freeze({ entry: { ...entry }, wasHome: homeId === id });
      rows = rows.filter(([key]) => key !== id);
      if (homeId === id) homeId = null;
    } else {
      if (held() === undefined) {
        if (change.entry === null) throw new AtlasRefusal('row:gone');
        chart(change.entry);
      }
      if (change.kind === 'home') homeId = homeId === id ? null : id;
      else {
        const fav = held()!['fav'] !== true;
        rows = rows.map((row) => (row[0] === id ? [id, { ...row[1], fav }] : row));
        // A star that is set earns the achievement, from the card (LEGACY 14354) and from the Atlas alike.
        if (fav) {
          const join = prepareArc9EventAchievementJoinV1({ ...state, unlocked }, 'curator');
          if (join.kind !== 'prepared') throw new AtlasRefusal(`achievement:${join.reason}`);
          if (join.added) unlocked = [...join.nextUnlockedIds];
        }
      }
    }
    // The save keeps the newest rows only: what its writer would let go is let go here, so the page shows what is stored.
    if (rows.length > ATLAS_KEPT_ROWS) {
      const kept = new Set([...rows].sort((a, b) => Number(b[1]['t']) - Number(a[1]['t'])).slice(0, ATLAS_KEPT_ROWS).map(([key]) => key));
      rows = rows.filter(([key]) => kept.has(key));
      if (homeId !== null && !kept.has(homeId)) homeId = null;
    }
    if (unlocked !== state.unlocked) {
      const refresh = prepareArc9ProgressionRefreshV1({ ...state, unlocked });
      if (refresh.kind === 'protected') throw new AtlasRefusal(`progression:${refresh.reason}`);
      if (refresh.kind === 'ready') { unlocked = refresh.successorState.unlocked; stats = refresh.successorState.stats; }
    }
    const was = new Set(state.unlocked);
    return Object.freeze({
      kind: 'ready',
      state: { ...state, logMap: rows, homeId, unlocked, stats },
      facts: Object.freeze({
        kind: change.kind, id, charted, fav: held()?.['fav'] === true, homeId, removed,
        addedAchievementIds: Object.freeze(unlocked.filter((achievement) => !was.has(achievement))),
      }),
    });
  } catch (error) {
    return Object.freeze({ kind: 'refused', detail: error instanceof AtlasRefusal ? error.detail : `staging:${error instanceof Error ? error.message : String(error)}` });
  }
}

/** What the save runtime's action path answers: the stored state rides on a committed outcome. */
export type AtlasTransactionV1 =
  | Exclude<F4DeterministicProductTransactionOutcome, { readonly kind: 'committed' }>
  | (Extract<F4DeterministicProductTransactionOutcome, { readonly kind: 'committed' }> & { readonly state: SaveStateV2 })
  | { readonly kind: 'lease-unavailable' };
type Committed = Extract<AtlasTransactionV1, { readonly kind: 'committed' }>;
/** The one path of the save runtime an Atlas change needs. */
export interface AtlasAuthorityV1 {
  commitAction(input: {
    readonly state: SaveStateV2; readonly operation: string; readonly receiptKind: string; readonly codecNow: number;
    readonly derive: (input: F4DeterministicProductDeriveInput) => F4OutcomeDerivation;
  }): Promise<AtlasTransactionV1>;
}

export type AtlasActionOutcomeV1 =
  /** Nothing to change: nothing written. */
  | Readonly<{ kind: 'current' }>
  | Readonly<{ kind: 'committed'; state: SaveStateV2; facts: AtlasFactsV1; transaction: Committed }>
  /** Stored, but what was stored is not what this press staged: the page should stop writing and reload. */
  | Readonly<{ kind: 'committed-convergence'; mismatch: readonly string[]; transaction: Committed }>
  /** Nothing was written. `transaction` is storage's own answer when the press got that far. */
  | Readonly<{ kind: 'refused'; detail: string; transaction: Exclude<AtlasTransactionV1, { readonly kind: 'committed' }> | null }>;

const atlasOf = (state: SaveStateV2): string => canonicalJson({ logMap: state.logMap, homeId: state.homeId, unlocked: state.unlocked } as never);

/** Commits one press. Everything is decided on the receipt's own draft; the caller's state is not touched. */
export async function commitAtlasChangeV1(input: Readonly<{
  runtime: AtlasAuthorityV1;
  /** The last stored state. */
  state: SaveStateV2;
  change: AtlasChange;
  codecNow: number;
}>): Promise<AtlasActionOutcomeV1> {
  const preflight = stageAtlasChangeV1(input.state, input.change);
  if (preflight.kind === 'current') return preflight;
  if (preflight.kind === 'refused') return Object.freeze({ kind: 'refused', detail: `preflight:${preflight.detail}`, transaction: null });
  const operation = `atlas.${input.change.kind}:${sha256Hex(preflight.facts.id)}`;
  let plan: { facts: AtlasFactsV1; witness: string; expected: string } | null = null;
  const transaction = await input.runtime.commitAction({
    state: input.state, operation, receiptKind: ATLAS_RECEIPT_KIND_V1, codecNow: input.codecNow,
    derive: ({ draft, receiptOrdinal, canonicalizeState }) => {
      const staged = stageAtlasChangeV1(draft, input.change);
      if (staged.kind !== 'ready') throw new Error('the Atlas changed before the receipt');
      const witness = `${ATLAS_RECEIPT_KIND_V1}:${sha256Hex(canonicalJson({ operation, receiptOrdinal, facts: staged.facts } as never))}`;
      plan = { facts: staged.facts, witness, expected: atlasOf(canonicalizeState(staged.state)) };
      return { state: staged.state, witness };
    },
  });
  if (transaction.kind !== 'committed') return Object.freeze({ kind: 'refused', detail: transaction.kind, transaction });
  const staged = plan as { facts: AtlasFactsV1; witness: string; expected: string } | null;
  if (staged === null) return Object.freeze({ kind: 'committed-convergence', mismatch: Object.freeze(['plan']), transaction });
  const mismatch = [
    transaction.receipt.kind !== ATLAS_RECEIPT_KIND_V1 ? 'receipt-kind' : null,
    transaction.receipt.witness !== staged.witness ? 'receipt-witness' : null,
    canonicalJson(transaction.state as never) !== canonicalJson(transaction.saved.canonicalState as never) ? 'state-not-stored' : null,
    atlasOf(transaction.state) !== staged.expected ? 'atlas' : null,
  ].filter((value): value is string => value !== null);
  if (mismatch.length > 0) return Object.freeze({ kind: 'committed-convergence', mismatch: Object.freeze(mismatch), transaction });
  return Object.freeze({ kind: 'committed', state: transaction.state, facts: staged.facts, transaction });
}

/** The save loop's door for a product action, as far as the Atlas uses it. */
export interface AtlasDoorV1 {
  settle(
    kind: string,
    commit: (runtime: AtlasAuthorityV1, durable: SaveStateV2) => Promise<AtlasTransactionV1 | { readonly kind: 'declined'; readonly reason: string }>,
  ): Promise<AtlasTransactionV1 | { readonly kind: 'declined'; readonly reason: string } | { readonly kind: 'refused'; readonly reason: string }>;
}

export interface AtlasSettleDepsV1 {
  readonly door: AtlasDoorV1;
  readonly bus: Bus<GameEvents>;
  /** The state the player sees. */
  live(): SaveStateV2;
  /** Wall ms: the stamp of the save's codec. */
  codecNow(): number;
}

/** One press as the page makes it: one product action at a time, never under a write hold, from the last stored
    state. A committed change is in the live state when this resolves, and a press that charted a place has said
    `atlas:add`. A press that would change nothing does not ask for the door at all. */
export async function settleAtlasChangeV1(deps: AtlasSettleDepsV1, change: AtlasChange): Promise<AtlasActionOutcomeV1> {
  if (stageAtlasChangeV1(deps.live(), change).kind === 'current') return Object.freeze({ kind: 'current' });
  let own: AtlasActionOutcomeV1 | null = null;
  const answer = await deps.door.settle(ATLAS_ACTION, async (runtime, durable) => {
    const outcome = await commitAtlasChangeV1({ runtime, state: durable, change, codecNow: deps.codecNow() });
    own = outcome;
    if (outcome.kind === 'committed' || outcome.kind === 'committed-convergence') return outcome.transaction;
    if (outcome.kind === 'refused' && outcome.transaction !== null) return outcome.transaction;
    return { kind: 'declined', reason: outcome.kind === 'current' ? 'current' : outcome.detail };
  });
  const outcome = own as AtlasActionOutcomeV1 | null;
  if (outcome === null) return Object.freeze({ kind: 'refused', detail: answer.kind === 'refused' ? answer.reason : answer.kind, transaction: null });
  if (outcome.kind === 'committed' && outcome.facts.charted) {
    try { deps.bus.emit('atlas:add', { id: outcome.facts.id }); } catch { /* the listener's own fault: the place is charted */ }
  }
  return outcome;
}
