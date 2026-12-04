/* The explorer's own name, committed: the name and one receipt in one revision or not at all, with no random draw.

   LEGACY celestial-frontier.html, v1.8.9:
   - a name is cleaned by the one name rule, 24 characters at most (`cleanName` 15732; the field's own limit, 2341);
   - a name that cleans to nothing is not taken, and the dialog says why (`commitExplorerName` 24603-24613);
   - any other name is taken, the one already held included (24628-24634): here that press writes nothing, since
     nothing changes, and the screen says the same words;
   - renaming the explorer earns nothing: `namer` is for a creature's name (24621).

   Ported from the painted port's `arc9-explorer-name-action.ts`: the preparation before storage, the same
   preparation on the receipt's own draft, then a check that what was stored is what the press staged. Not carried:
   its digests and seals of the whole state. */
import { canonicalJson, sha256Hex } from '@cf/domain-acquisition';
import { cleanName } from '@cf/domain-naming';
import type { F4DeterministicProductDeriveInput, F4DeterministicProductTransactionOutcome, F4OutcomeDerivation, SaveStateV2 } from '@cf/persistence';

export const EXPLORER_NAME_MAX = 24;
export const EXPLORER_NAME_RECEIPT_KIND_V1 = 'explorer-name-v1' as const;
/** The name the save loop and the bus know this action by. */
export const EXPLORER_NAME_ACTION = 'explorer-name' as const;

/** The name as the game would keep it; empty when nothing of it may ride in a name. */
export const cleanExplorerName = (raw: string): string => cleanName(raw, EXPLORER_NAME_MAX);

export type ExplorerNameStageV1 =
  | Readonly<{ kind: 'ready'; state: SaveStateV2; name: string }>
  /** The explorer already bears this name. */
  | Readonly<{ kind: 'current'; name: string }>
  /** Nothing is left of the name once cleaned. */
  | Readonly<{ kind: 'empty' }>;

/** What this name would leave in the state. Pure: `state` is not touched. */
export function stageExplorerNameV1(state: SaveStateV2, raw: string): ExplorerNameStageV1 {
  const name = cleanExplorerName(raw);
  if (name === '') return Object.freeze({ kind: 'empty' });
  if (name === state.explorerName) return Object.freeze({ kind: 'current', name });
  return Object.freeze({ kind: 'ready', state: { ...state, explorerName: name }, name });
}

/** What the save runtime's action path answers: the stored state rides on a committed outcome. */
export type ExplorerNameTransactionV1 =
  | Exclude<F4DeterministicProductTransactionOutcome, { readonly kind: 'committed' }>
  | (Extract<F4DeterministicProductTransactionOutcome, { readonly kind: 'committed' }> & { readonly state: SaveStateV2 })
  | { readonly kind: 'lease-unavailable' };
type Committed = Extract<ExplorerNameTransactionV1, { readonly kind: 'committed' }>;
/** The one path of the save runtime a new name needs. */
export interface ExplorerNameAuthorityV1 {
  commitAction(input: {
    readonly state: SaveStateV2; readonly operation: string; readonly receiptKind: string; readonly codecNow: number;
    readonly derive: (input: F4DeterministicProductDeriveInput) => F4OutcomeDerivation;
  }): Promise<ExplorerNameTransactionV1>;
}

export type ExplorerNameOutcomeV1 =
  /** Nothing to change, or nothing to take: nothing written. */
  | Readonly<{ kind: 'current'; name: string }>
  | Readonly<{ kind: 'empty' }>
  | Readonly<{ kind: 'committed'; state: SaveStateV2; name: string; transaction: Committed }>
  /** Stored, but what was stored is not what this press staged: the page should stop writing and reload. */
  | Readonly<{ kind: 'committed-convergence'; mismatch: readonly string[]; transaction: Committed }>
  /** Nothing was written. `transaction` is storage's own answer when the press got that far. */
  | Readonly<{ kind: 'refused'; detail: string; transaction: Exclude<ExplorerNameTransactionV1, { readonly kind: 'committed' }> | null }>;

/** Commits one name. Everything is decided on the receipt's own draft; the caller's state is not touched. */
export async function commitExplorerNameV1(input: Readonly<{
  runtime: ExplorerNameAuthorityV1;
  /** The last stored state. */
  state: SaveStateV2;
  raw: string;
  codecNow: number;
}>): Promise<ExplorerNameOutcomeV1> {
  const preflight = stageExplorerNameV1(input.state, input.raw);
  if (preflight.kind !== 'ready') return preflight;
  const operation = `explorer.name:${sha256Hex(preflight.name)}`;
  let plan: { name: string; witness: string } | null = null;
  const transaction = await input.runtime.commitAction({
    state: input.state, operation, receiptKind: EXPLORER_NAME_RECEIPT_KIND_V1, codecNow: input.codecNow,
    derive: ({ draft, receiptOrdinal }) => {
      const staged = stageExplorerNameV1(draft, input.raw);
      if (staged.kind !== 'ready') throw new Error('the name changed before the receipt');
      const witness = `${EXPLORER_NAME_RECEIPT_KIND_V1}:${sha256Hex(canonicalJson({ operation, receiptOrdinal, name: staged.name } as never))}`;
      plan = { name: staged.name, witness };
      return { state: staged.state, witness };
    },
  });
  if (transaction.kind !== 'committed') return Object.freeze({ kind: 'refused', detail: transaction.kind, transaction });
  const staged = plan as { name: string; witness: string } | null;
  if (staged === null) return Object.freeze({ kind: 'committed-convergence', mismatch: Object.freeze(['plan']), transaction });
  const mismatch = [
    transaction.receipt.kind !== EXPLORER_NAME_RECEIPT_KIND_V1 ? 'receipt-kind' : null,
    transaction.receipt.witness !== staged.witness ? 'receipt-witness' : null,
    canonicalJson(transaction.state as never) !== canonicalJson(transaction.saved.canonicalState as never) ? 'state-not-stored' : null,
    transaction.state.explorerName !== staged.name ? 'name' : null,
  ].filter((value): value is string => value !== null);
  if (mismatch.length > 0) return Object.freeze({ kind: 'committed-convergence', mismatch: Object.freeze(mismatch), transaction });
  return Object.freeze({ kind: 'committed', state: transaction.state, name: staged.name, transaction });
}

/** The save loop's door for a product action, as far as a new name uses it. */
export interface ExplorerNameDoorV1 {
  settle(
    kind: string,
    commit: (runtime: ExplorerNameAuthorityV1, durable: SaveStateV2) => Promise<ExplorerNameTransactionV1 | { readonly kind: 'declined'; readonly reason: string }>,
  ): Promise<ExplorerNameTransactionV1 | { readonly kind: 'declined'; readonly reason: string } | { readonly kind: 'refused'; readonly reason: string }>;
}

/** One name as the page takes it: one product action at a time, never under a write hold, from the last stored
    state. A committed name is in the live state when this resolves. A name that changes nothing, or is nothing,
    does not ask for the door at all. */
export async function settleExplorerNameV1(
  deps: Readonly<{ door: ExplorerNameDoorV1; live(): SaveStateV2; codecNow(): number }>,
  raw: string,
): Promise<ExplorerNameOutcomeV1> {
  const now = stageExplorerNameV1(deps.live(), raw);
  if (now.kind !== 'ready') return now;
  let own: ExplorerNameOutcomeV1 | null = null;
  const answer = await deps.door.settle(EXPLORER_NAME_ACTION, async (runtime, durable) => {
    const outcome = await commitExplorerNameV1({ runtime, state: durable, raw, codecNow: deps.codecNow() });
    own = outcome;
    if (outcome.kind === 'committed' || outcome.kind === 'committed-convergence') return outcome.transaction;
    if (outcome.kind === 'refused' && outcome.transaction !== null) return outcome.transaction;
    return { kind: 'declined', reason: outcome.kind === 'refused' ? outcome.detail : outcome.kind };
  });
  return own ?? Object.freeze({ kind: 'refused', detail: answer.kind === 'refused' ? answer.reason : answer.kind, transaction: null });
}
