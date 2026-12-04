/* A mission claimed, and a mission recalled, each committed: one press, in one receipt, or nothing at all.

   Dakk's decision D13 (2026-09-25); the legacy game has no missions. The rules are the painted port's
   (`@cf/domain-acquisition`, `companion-missions.ts`; `@cf/persistence`, `arc5-missions.ts`), settled by Dakk on
   2026-12-03.

   A CLAIM pays exactly what the send sealed, once:
   - it is refused for a mission record that cannot be read, a mission not away (so a second press pays nothing), a
     mission not ready (ready is the clock of active play at the send's boundary or past it; the device's clock
     never enters), a hold that cannot take the materials (the mission stays ready and nothing is lost) and
     Stardust at its limit;
   - the materials go to the hold; the Stardust to the purse and the lifetime count; the experience to the
     companion, capped; the wound is the larger of the hurt it holds and the one sealed; its bond gains the
     mission's firsts, and the first Long return from a world leaves a memento (`companionMissionReturnV1`). The
     Compendium page is made again from the carrier in the same step, so the two agree;
   - the slot is freed, the return is the first row of the mission Chronicle (the latest 24 are kept; its
     experience is what was gained after the cap), and the achievements are looked at.
   A RECALL is allowed at any time: the companion comes home as it left, with nothing, and the sealed result is
   discarded unseen; the Chronicle says recalled.

   A mission whose companion the Compendium no longer holds (the painted port lets a scout away on a mission stand
   at its post, where a strike can take it) cannot be claimed, for there is nobody to bring it home; it can be
   recalled, which frees its slot. */
import { canonicalJson, createCreatureInstanceV1, type CreatureInstanceV1, type OwnershipStateV1 } from '@cf/domain-acquisition';
import { companionMissionReturnV1 } from '@cf/domain-acquisition/missions-internal';
import { levelOf } from '@cf/domain-combatcore';
import {
  ARC5_MISSION_LOG_MAX_V1, arc5MissionClaimRefusalV1, arc5MissionsWriteV1,
  type Arc5MissionClaimRefusalV1, type Arc5MissionLogRowV1, type Arc5MissionRecordV1, type Arc5MissionsStateV1, type SaveStateV2, type V5ExtensionWrite,
  type V5Extensions,
} from '@cf/persistence';
import { bondOf } from './bond';
import { commitCare, refreshProgression, refuse, settleCare, type CareAuthority, type CareDoor, type CareOutcome } from './commit';
import { checkedAgainstRecord, missionsOf } from './mission-send-action';
import { compendiumId, contentsOf, ownershipOf, stageOwnership } from './ownership';

export const MISSION_CLAIM_ACTION = 'mission-claim' as const;
export const MISSION_CLAIM_RECEIPT_KIND_V1 = 'care-mission-claim-v1' as const;
export const MISSION_RECALL_ACTION = 'mission-recall' as const;
export const MISSION_RECALL_RECEIPT_KIND_V1 = 'care-mission-recall-v1' as const;

export interface MissionClaimFactsV1 {
  readonly missionId: string;
  /** The Compendium id of the companion that came home. */
  readonly speciesId: string;
  readonly name: string;
  /** The return as the mission Chronicle keeps it: what it brought, the wound, the line, the memento. */
  readonly row: Arc5MissionLogRowV1;
  /** What the hold has of each material brought, the purse and the lifetime count, after the claim. */
  readonly hold: ReadonlyArray<readonly [string, number]>;
  readonly stardust: number;
  readonly lifetimeStardust: number;
  readonly xpAfter: number;
  readonly hurtAfter: number;
  readonly levelBefore: number;
  readonly levelAfter: number;
  readonly bond: Readonly<{ levelBefore: number; levelAfter: number; memories: number }>;
  readonly achievementIds: readonly string[];
}
export interface MissionRecallFactsV1 {
  readonly missionId: string;
  /** The Compendium id of the companion called home; null when the Compendium no longer holds it. */
  readonly speciesId: string | null;
  readonly name: string;
  readonly row: Arc5MissionLogRowV1;
}
export type MissionClaimOutcomeV1 = CareOutcome<MissionClaimFactsV1>;
export type MissionRecallOutcomeV1 = CareOutcome<MissionRecallFactsV1>;
export interface MissionReturnInputV1 {
  readonly runtime: CareAuthority;
  /** The last stored state. */
  readonly state: SaveStateV2;
  readonly missionId: string;
  readonly codecNow: number;
}

/** The companion this mission holds and its Compendium page; null when the Compendium holds no such companion. */
function companionOf(ownership: OwnershipStateV1, mission: Arc5MissionRecordV1): Readonly<{ creature: CreatureInstanceV1; speciesId: string }> | null {
  const creature = ownership.creatures.find((row) => row.creatureId === mission.creatureId);
  if (creature === undefined || creature.assignment?.kind !== 'mission' || creature.assignment.missionId !== mission.missionId) return null;
  const species = ownership.catalogSpecies.find((row) => row.firstObservationId === creature.acquisitionRecordId);
  return species === undefined ? null : { creature, speciesId: compendiumId(species.genome.seed) };
}

/** The record with this mission gone from the slots and its return the first row of the Chronicle. */
const returned = (missions: Arc5MissionsStateV1, row: Arc5MissionLogRowV1): Arc5MissionsStateV1 => ({
  active: missions.active.filter((mission) => mission.missionId !== row.missionId),
  log: [row, ...missions.log].slice(0, ARC5_MISSION_LOG_MAX_V1),
});
const sameRow = (a: Arc5MissionLogRowV1 | undefined, b: Arc5MissionLogRowV1): boolean => a !== undefined && canonicalJson(a as never) === canonicalJson(b as never);
const home = (record: Arc5MissionsStateV1, facts: Readonly<{ missionId: string; row: Arc5MissionLogRowV1 }>): boolean =>
  !record.active.some((mission) => mission.missionId === facts.missionId) && sameRow(record.log[0], facts.row);
const pageOf = (stored: SaveStateV2, speciesId: string): Record<string, unknown> | undefined => stored.codex.find(([id]) => id === speciesId)?.[1].g;

/** Why a claim is refused: the record's five reasons, and a mission whose companion the Compendium no longer holds. */
export type MissionClaimRefusalV1 = Arc5MissionClaimRefusalV1 | 'creature-not-found';
/** Why a claim of this mission would be refused at `activePlayMs`, or null: the claim's own gate, whole, so a board
    that asks it offers Claim exactly where a press would pay. A ready mission that answers `creature-not-found` can
    only be recalled. Raises a `CareRefusal`, as the claim does, when the ownership cannot be read. A caller that has
    already read the ownership of these same extensions hands it in as `ownership`, and it is not read again. */
export function missionClaimRefusalV1(input: Readonly<{
  extensions: V5Extensions; state: Pick<SaveStateV2, 'cargo' | 'essence' | 'stats'>; missionId: string; activePlayMs: number; ownership?: OwnershipStateV1;
}>): MissionClaimRefusalV1 | null {
  const refusal = arc5MissionClaimRefusalV1(input);
  if (refusal !== null) return refusal;
  const mission = missionsOf(input.extensions).active.find((row) => row.missionId === input.missionId)!;
  return companionOf(input.ownership ?? ownershipOf(input.extensions), mission) === null ? 'creature-not-found' : null;
}

/** Commits one claim. Everything is decided on the receipt's own draft; the caller's state is not touched. */
export async function commitMissionClaimV1(input: MissionReturnInputV1): Promise<MissionClaimOutcomeV1> {
  const { missionId } = input;
  return checkedAgainstRecord(await commitCare<MissionClaimFactsV1>({
    runtime: input.runtime, state: input.state, codecNow: input.codecNow, receiptKind: MISSION_CLAIM_RECEIPT_KIND_V1,
    route: () => ({ operation: `care.mission-claim:${missionId}` }),
    preflight: (_state, extensions) => { ownershipOf(extensions); },
    stage: ({ draft, extensions, activePlayMs }) => {
      const ownership = ownershipOf(extensions);
      const refusal = missionClaimRefusalV1({ extensions, state: draft, missionId, activePlayMs });
      if (refusal !== null) return refuse(refusal);
      const missions = missionsOf(extensions);
      const mission = missions.active.find((row) => row.missionId === missionId)!;
      const { creature, speciesId } = companionOf(ownership, mission)!;
      const { sealed } = mission;
      const back = companionMissionReturnV1(creature, { missionId, type: mission.type, length: mission.length, worldKey: mission.worldKey, sealed, activePlayMs });
      const after = createCreatureInstanceV1({ ...creature, ...back.changes });
      const row: Arc5MissionLogRowV1 = Object.freeze({
        missionId, creatureId: mission.creatureId, type: mission.type, length: mission.length, worldKey: mission.worldKey, worldName: mission.worldName,
        outcome: 'returned', materials: sealed.materials, stardust: sealed.stardust, xp: (after.xp ?? 0) - (creature.xp ?? 0), hurt: sealed.hurt,
        loreIndex: sealed.loreIndex, memento: back.memento, atActivePlayMs: activePlayMs,
      });
      const cargo = new Map(draft.cargo);
      for (const [id, count] of sealed.materials) cargo.set(id, (cargo.get(id) ?? 0) + count);
      draft.cargo = [...cargo.entries()];
      if (sealed.stardust > 0) {
        draft.essence += sealed.stardust;
        draft.stats = { ...draft.stats, essenceEarned: (draft.stats.essenceEarned ?? 0) + sealed.stardust };
      }
      const extensionWrites: V5ExtensionWrite[] = [
        ...stageOwnership({
          draft, extensions, parent: ownership, touched: [speciesId],
          contents: { ...contentsOf(ownership), creatures: ownership.creatures.map((held) => held === creature ? after : held) },
        }),
        arc5MissionsWriteV1(returned(missions, row)),
      ];
      const unlockedBefore = new Set(draft.unlocked);
      refreshProgression(draft);
      return {
        facts: Object.freeze({
          missionId, speciesId, name: draft.codex.find(([id]) => id === speciesId)?.[1].name ?? '', row,
          hold: Object.freeze(sealed.materials.map(([id]) => Object.freeze([id, cargo.get(id)!] as const))),
          stardust: draft.essence, lifetimeStardust: draft.stats.essenceEarned ?? 0,
          xpAfter: after.xp ?? 0, hurtAfter: after.hurt ?? 0, levelBefore: levelOf({ xp: creature.xp ?? 0 }), levelAfter: levelOf({ xp: after.xp ?? 0 }),
          bond: Object.freeze({ levelBefore: bondOf(creature.bond?.memories.length ?? 0).level, levelAfter: bondOf(after.bond?.memories.length ?? 0).level, memories: after.bond?.memories.length ?? 0 }),
          achievementIds: Object.freeze(draft.unlocked.filter((id) => !unlockedBefore.has(id))),
        }),
        extensionWrites,
      };
    },
    verify: (stored, facts) => {
      const g = pageOf(stored, facts.speciesId);
      const held = new Map(stored.cargo);
      return facts.hold.some(([id, count]) => held.get(id) !== count) ? 'hold'
        : stored.essence !== facts.stardust || (stored.stats.essenceEarned ?? 0) !== facts.lifetimeStardust ? 'stardust'
          : g === undefined || (g.assignment ?? null) !== null ? 'assignment'
            : (Number(g.xp) || 0) !== facts.xpAfter ? 'experience'
              : (Number(g.hurt) || 0) !== facts.hurtAfter ? 'hurt'
                : ((g.bond as { memories?: unknown[] } | undefined)?.memories?.length ?? 0) !== facts.bond.memories ? 'bond'
                  : facts.achievementIds.some((id) => !stored.unlocked.includes(id)) ? 'achievements' : null;
    },
  }), home);
}

/** Commits one recall. Everything is decided on the receipt's own draft; the caller's state is not touched. */
export async function commitMissionRecallV1(input: MissionReturnInputV1): Promise<MissionRecallOutcomeV1> {
  const { missionId } = input;
  const awayOf = (extensions: Parameters<typeof missionsOf>[0]) => {
    const missions = missionsOf(extensions);
    return { missions, mission: missions.active.find((row) => row.missionId === missionId) ?? refuse('mission-not-active') };
  };
  return checkedAgainstRecord(await commitCare<MissionRecallFactsV1>({
    runtime: input.runtime, state: input.state, codecNow: input.codecNow, receiptKind: MISSION_RECALL_RECEIPT_KIND_V1,
    route: () => ({ operation: `care.mission-recall:${missionId}` }),
    preflight: (_state, extensions) => { ownershipOf(extensions); },
    stage: ({ draft, extensions, activePlayMs }) => {
      const ownership = ownershipOf(extensions);
      const { missions, mission } = awayOf(extensions);
      const companion = companionOf(ownership, mission);
      const row: Arc5MissionLogRowV1 = Object.freeze({
        missionId, creatureId: mission.creatureId, type: mission.type, length: mission.length, worldKey: mission.worldKey, worldName: mission.worldName,
        outcome: 'recalled', materials: Object.freeze([]), stardust: 0, xp: 0, hurt: 0, loreIndex: null, memento: null, atActivePlayMs: activePlayMs,
      });
      // A companion the Compendium no longer holds has nothing to come home to: the slot alone is freed.
      const ownershipWrites = companion === null ? [] : stageOwnership({
        draft, extensions, parent: ownership, touched: [companion.speciesId],
        contents: { ...contentsOf(ownership), creatures: ownership.creatures.map((held) => held === companion.creature ? createCreatureInstanceV1({ ...held, assignment: null }) : held) },
      });
      return {
        facts: Object.freeze({
          missionId, speciesId: companion?.speciesId ?? null, row,
          name: companion === null ? '' : draft.codex.find(([id]) => id === companion.speciesId)?.[1].name ?? '',
        }),
        extensionWrites: [...ownershipWrites, arc5MissionsWriteV1(returned(missions, row))],
      };
    },
    verify: (stored, facts) => facts.speciesId !== null && (pageOf(stored, facts.speciesId)?.assignment ?? null) !== null ? 'assignment' : null,
  }), home);
}

/** One claim as the page makes it. */
export function settleMissionClaimV1(deps: Readonly<{ door: CareDoor }>, input: Pick<MissionReturnInputV1, 'missionId' | 'codecNow'>): Promise<MissionClaimOutcomeV1> {
  return settleCare(deps.door, MISSION_CLAIM_ACTION, (runtime, durable) => commitMissionClaimV1({ ...input, runtime, state: durable }));
}
/** One recall as the page makes it. */
export function settleMissionRecallV1(deps: Readonly<{ door: CareDoor }>, input: Pick<MissionReturnInputV1, 'missionId' | 'codecNow'>): Promise<MissionRecallOutcomeV1> {
  return settleCare(deps.door, MISSION_RECALL_ACTION, (runtime, durable) => commitMissionRecallV1({ ...input, runtime, state: durable }));
}
