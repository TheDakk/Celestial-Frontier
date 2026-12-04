/* A Compendium page opened for the first time, committed: the page joins the pages seen, with one receipt, in one
   revision or not at all, with no random draw.

   LEGACY celestial-frontier.html, v1.8.9: a page keeps a dot in the list until its card is opened (15010-15012,
   15270); opening the card adds it to the pages seen and asks for a save (15020), and the dot is gone the next
   time the list is drawn. A card opened again changes nothing.

   The save's ordinary checkpoint does not carry the pages seen, so the mark is stored as the other changes of the
   expedition are: staged before storage, staged again on the receipt's own draft, then checked against what was
   stored (the shape of `atlas/actions.ts`). */
import { canonicalJson, sha256Hex } from '@cf/domain-acquisition';
import type { F4DeterministicProductDeriveInput, F4DeterministicProductTransactionOutcome, F4OutcomeDerivation, SaveStateV2 } from '@cf/persistence';

export const COMPENDIUM_SEEN_RECEIPT_KIND_V1 = 'compendium-seen-v1' as const;
/** The name the save loop and the bus know this action by. */
export const COMPENDIUM_SEEN_ACTION = 'compendium-seen' as const;

/** The state with this page among the pages seen; null when it is seen already or the Compendium does not hold it. */
export function stageCompendiumSeenV1(state: SaveStateV2, id: string): SaveStateV2 | null {
  if (state.seenSp.includes(id) || !state.codex.some(([held]) => held === id)) return null;
  return { ...state, seenSp: [...state.seenSp, id] };
}

/** What the save runtime's action path answers: the stored state rides on a committed outcome. */
export type CompendiumSeenTransactionV1 =
  | Exclude<F4DeterministicProductTransactionOutcome, { readonly kind: 'committed' }>
  | (Extract<F4DeterministicProductTransactionOutcome, { readonly kind: 'committed' }> & { readonly state: SaveStateV2 })
  | { readonly kind: 'lease-unavailable' };
type Committed = Extract<CompendiumSeenTransactionV1, { readonly kind: 'committed' }>;
export interface CompendiumSeenAuthorityV1 {
  commitAction(input: {
    readonly state: SaveStateV2; readonly operation: string; readonly receiptKind: string; readonly codecNow: number;
    readonly derive: (input: F4DeterministicProductDeriveInput) => F4OutcomeDerivation;
  }): Promise<CompendiumSeenTransactionV1>;
}

export type CompendiumSeenOutcomeV1 =
  /** Nothing to change: nothing written. */
  | Readonly<{ kind: 'current' }>
  | Readonly<{ kind: 'committed'; state: SaveStateV2; transaction: Committed }>
  /** Stored, but what was stored is not what this press staged: the page should stop writing and reload. */
  | Readonly<{ kind: 'committed-convergence'; mismatch: readonly string[]; transaction: Committed }>
  /** Nothing was written. `transaction` is storage's own answer when the press got that far. */
  | Readonly<{ kind: 'refused'; detail: string; transaction: Exclude<CompendiumSeenTransactionV1, { readonly kind: 'committed' }> | null }>;

/** Commits the mark. Everything is decided on the receipt's own draft; the caller's state is not touched. */
export async function commitCompendiumSeenV1(input: Readonly<{
  runtime: CompendiumSeenAuthorityV1;
  /** The last stored state. */
  state: SaveStateV2;
  id: string;
  codecNow: number;
}>): Promise<CompendiumSeenOutcomeV1> {
  if (stageCompendiumSeenV1(input.state, input.id) === null) return Object.freeze({ kind: 'current' });
  const operation = `compendium.seen:${sha256Hex(input.id)}`;
  let witnessed: string | null = null;
  const transaction = await input.runtime.commitAction({
    state: input.state, operation, receiptKind: COMPENDIUM_SEEN_RECEIPT_KIND_V1, codecNow: input.codecNow,
    derive: ({ draft, receiptOrdinal }) => {
      const staged = stageCompendiumSeenV1(draft, input.id);
      if (staged === null) throw new Error('the page was seen before the receipt');
      witnessed = `${COMPENDIUM_SEEN_RECEIPT_KIND_V1}:${sha256Hex(canonicalJson({ operation, receiptOrdinal, id: input.id } as never))}`;
      return { state: staged, witness: witnessed };
    },
  });
  if (transaction.kind !== 'committed') return Object.freeze({ kind: 'refused', detail: transaction.kind, transaction });
  const mismatch = [
    witnessed === null ? 'plan' : null,
    transaction.receipt.kind !== COMPENDIUM_SEEN_RECEIPT_KIND_V1 ? 'receipt-kind' : null,
    witnessed !== null && transaction.receipt.witness !== witnessed ? 'receipt-witness' : null,
    canonicalJson(transaction.state as never) !== canonicalJson(transaction.saved.canonicalState as never) ? 'state-not-stored' : null,
    !transaction.state.seenSp.includes(input.id) ? 'seen' : null,
  ].filter((value): value is string => value !== null);
  if (mismatch.length > 0) return Object.freeze({ kind: 'committed-convergence', mismatch: Object.freeze(mismatch), transaction });
  return Object.freeze({ kind: 'committed', state: transaction.state, transaction });
}

/** The save loop's door for a product action, as far as the mark uses it. */
export interface CompendiumSeenDoorV1 {
  settle(
    kind: string,
    commit: (runtime: CompendiumSeenAuthorityV1, durable: SaveStateV2) => Promise<CompendiumSeenTransactionV1 | { readonly kind: 'declined'; readonly reason: string }>,
  ): Promise<CompendiumSeenTransactionV1 | { readonly kind: 'declined'; readonly reason: string } | { readonly kind: 'refused'; readonly reason: string }>;
}

/** The mark as the page makes it: one product action at a time, never under a write hold, from the last stored
    state. A page seen already does not ask for the door at all. */
export async function settleCompendiumSeenV1(
  deps: Readonly<{ door: CompendiumSeenDoorV1; live(): SaveStateV2; codecNow(): number }>,
  id: string,
): Promise<CompendiumSeenOutcomeV1> {
  if (stageCompendiumSeenV1(deps.live(), id) === null) return Object.freeze({ kind: 'current' });
  let own: CompendiumSeenOutcomeV1 | null = null;
  const answer = await deps.door.settle(COMPENDIUM_SEEN_ACTION, async (runtime, durable) => {
    const outcome = await commitCompendiumSeenV1({ runtime, state: durable, id, codecNow: deps.codecNow() });
    own = outcome;
    if (outcome.kind === 'committed' || outcome.kind === 'committed-convergence') return outcome.transaction;
    if (outcome.kind === 'refused' && outcome.transaction !== null) return outcome.transaction;
    return { kind: 'declined', reason: outcome.kind === 'refused' ? outcome.detail : outcome.kind };
  });
  return own ?? Object.freeze({ kind: 'refused', detail: answer.kind === 'refused' ? answer.reason : answer.kind, transaction: null });
}
