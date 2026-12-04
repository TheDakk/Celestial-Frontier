/* A companion sent on a field mission, committed: one press, in one receipt, or nothing at all.

   Dakk's decision D13 (2026-09-25); the legacy game has no missions. The rules and numbers are the painted port's
   (`@cf/domain-acquisition`, `companion-missions.ts`; the record and its gates, `@cf/persistence`,
   `arc5-missions.ts`), settled by Dakk on 2026-12-03:
   - one companion goes alone to a world the explorer has landed on, to Prospect or to Survey, for 10, 25 or 60
     minutes of active play; two may be away at once;
   - the send is refused, in this order, for a mission, length or world not named, a mission record that cannot be
     read, both slots in use, an open Command fight that holds the companion, a companion the Compendium does not
     hold, an exhibit, a companion already held (it rests, is away, recovers), Injured or worse, a bond too low for
     the length, a clock of play that cannot hold the length, a world not landed on, and a Prospect where nothing
     can be mined. The refusal is the painted port's own word for it;
   - one receipt takes three values of the one domain `companion-mission` (the wound, the deposit, the line) and
     SEALS the whole result with the mission. Nothing of it is told before the return: the facts hold its digest
     alone. The companion is given the assignment `mission:<the receipt's ordinal>`, so every reader of its lock
     says `away` (`companionLock`) until a claim or a recall sends it home;
   - ready is the active play this receipt commits plus the length. The device's clock never enters.
   The companion is named by its Compendium page, as every action of this folder names it. A world's deposit list
   is the world system's to give: it arrives as `depositsOf`. The painted port staged this on the second ownership
   model; here it is staged on the one the game plays, as a Rest is (`rest-action.ts`). */
import { canonicalJson, createCreatureInstanceV1, sha256Hex } from '@cf/domain-acquisition';
import {
  MISSION_RATES_V1, companionMissionIdV1, sealCompanionMissionV1,
  type CompanionMissionLengthV1, type CompanionMissionSealedV1, type CompanionMissionTypeV1,
} from '@cf/domain-acquisition/missions-internal';
import {
  ARC5_MISSION_DISPATCH_DOMAINS_V1, arc5MissionDispatchRefusalV1, arc5MissionWorldsV1, arc5MissionsReadBackV1, arc5MissionsWriteV1, readArc5MissionsV1,
  type Arc5MissionDepositsOfV1, type Arc5MissionRecordV1, type Arc5MissionsStateV1, type SaveStateV2, type V5Extensions,
} from '@cf/persistence';
import { commitCare, refuse, settleCare, type CareAuthority, type CareDoor, type CareOutcome } from './commit';
import { compendiumRow, contentsOf, ownershipOf, stageOwnership } from './ownership';

export const MISSION_SEND_ACTION = 'mission-send' as const;
export const MISSION_SEND_RECEIPT_KIND_V1 = 'care-mission-send-v1' as const;

export interface MissionSendFactsV1 {
  /** The Compendium id of the companion, and its id in the mission record. */
  readonly speciesId: string;
  readonly creatureId: string;
  readonly name: string;
  readonly missionId: string;
  readonly type: CompanionMissionTypeV1;
  readonly length: CompanionMissionLengthV1;
  /** The mission's length in minutes of active play. */
  readonly minutes: number;
  readonly worldKey: string;
  readonly worldName: string;
  /** The active play this receipt committed, and the boundary at which the mission is ready. */
  readonly dispatchedAtActivePlayMs: number;
  readonly readyAtActivePlayMs: number;
  /** The digest of the sealed result: what the receipt binds, and nothing a screen can show. */
  readonly sealDigest: string;
}
export type MissionSendOutcomeV1 = CareOutcome<MissionSendFactsV1>;
export interface MissionSendInputV1 {
  readonly runtime: CareAuthority;
  /** The last stored state. */
  readonly state: SaveStateV2;
  /** The world system's deposit list for a world. */
  readonly depositsOf: Arc5MissionDepositsOfV1;
  /** The Compendium id of the companion. */
  readonly speciesId: string;
  readonly type: CompanionMissionTypeV1;
  readonly length: CompanionMissionLengthV1;
  readonly worldKey: string;
  readonly codecNow: number;
}

export const sealDigest = (sealed: CompanionMissionSealedV1): string => sha256Hex(canonicalJson(sealed as never));

/** The mission record of these extensions; raises a `CareRefusal` when it is damaged, newer or misplaced. */
export function missionsOf(extensions: V5Extensions): Arc5MissionsStateV1 {
  const read = readArc5MissionsV1(extensions);
  return read.kind === 'loaded' ? read.state : refuse('missions-protected');
}

/** A committed mission action whose stored record is not the one its facts say is not called committed. */
export function checkedAgainstRecord<Facts>(outcome: CareOutcome<Facts>, holds: (record: Arc5MissionsStateV1, facts: Facts) => boolean): CareOutcome<Facts> {
  if (outcome.kind !== 'committed') return outcome;
  const read = readArc5MissionsV1(outcome.transaction.saved.extensions);
  return read.kind === 'loaded' && holds(read.state, outcome.facts) ? outcome
    : Object.freeze({ kind: 'committed-convergence', detail: 'postcommit:mission-record', transaction: outcome.transaction });
}

const sentAs = (mission: Arc5MissionRecordV1, facts: MissionSendFactsV1): boolean => mission.missionId === facts.missionId
  && mission.creatureId === facts.creatureId && mission.type === facts.type && mission.length === facts.length && mission.worldKey === facts.worldKey
  && mission.dispatchedAtActivePlayMs === facts.dispatchedAtActivePlayMs && mission.readyAtActivePlayMs === facts.readyAtActivePlayMs
  && sealDigest(mission.sealed) === facts.sealDigest;

/** Commits one send. Everything is decided on the receipt's own draft; the caller's state is not touched. */
export async function commitMissionSendV1(input: MissionSendInputV1): Promise<MissionSendOutcomeV1> {
  const { speciesId, type, length, worldKey, depositsOf } = input;
  return checkedAgainstRecord(await commitCare<MissionSendFactsV1>({
    runtime: input.runtime, state: input.state, codecNow: input.codecNow, receiptKind: MISSION_SEND_RECEIPT_KIND_V1,
    route: () => ({ domains: ARC5_MISSION_DISPATCH_DOMAINS_V1 }),
    preflight: (_state, extensions) => { ownershipOf(extensions); },
    stage: ({ draft, extensions, receiptOrdinal, activePlayMs, draws }) => {
      const ownership = ownershipOf(extensions);
      const creature = compendiumRow(ownership, speciesId)?.creature ?? null;
      const refusal = arc5MissionDispatchRefusalV1({ extensions, creatureId: creature?.creatureId ?? '', creature, depositsOf, type, length, worldKey, activePlayMs });
      if (refusal !== null || creature === null) return refuse(refusal ?? 'creature-not-found');
      const world = arc5MissionWorldsV1(extensions, depositsOf).find((row) => row.worldKey === worldKey)!;
      const sealed = sealCompanionMissionV1({ type, length, bond: creature.bond, deposits: world.deposits, draws: [draws[0]!, draws[1]!, draws[2]!] });
      const missionId = companionMissionIdV1(receiptOrdinal);
      const minutes = MISSION_RATES_V1.lengths[length].activeMinutes;
      const mission: Arc5MissionRecordV1 = Object.freeze({
        missionId, creatureId: creature.creatureId, type, length, worldKey: world.worldKey, worldName: world.worldName,
        dispatchedAtActivePlayMs: activePlayMs, readyAtActivePlayMs: activePlayMs + minutes * 60_000, sealed,
      });
      const missions = missionsOf(extensions);
      const record: Arc5MissionsStateV1 = { active: [...missions.active, mission], log: missions.log };
      // What this send would add comes from outside the record (a world's name, its materials): a record the reader
      // would then refuse is refused here, before anything is written.
      if (!arc5MissionsReadBackV1(record)) return refuse('input-invalid');
      const away = createCreatureInstanceV1({ ...creature, assignment: { kind: 'mission', missionId } });
      const extensionWrites = [
        ...stageOwnership({
          draft, extensions, parent: ownership, touched: [speciesId],
          contents: { ...contentsOf(ownership), creatures: ownership.creatures.map((row) => row === creature ? away : row) },
        }),
        arc5MissionsWriteV1(record),
      ];
      return {
        facts: Object.freeze({
          speciesId, creatureId: creature.creatureId, name: draft.codex.find(([id]) => id === speciesId)?.[1].name ?? '', missionId, type, length, minutes,
          worldKey: world.worldKey, worldName: world.worldName, dispatchedAtActivePlayMs: activePlayMs, readyAtActivePlayMs: mission.readyAtActivePlayMs,
          sealDigest: sealDigest(sealed),
        }),
        extensionWrites,
      };
    },
    verify: (stored, facts) => {
      const assignment = stored.codex.find(([id]) => id === facts.speciesId)?.[1].g.assignment as { kind?: unknown; missionId?: unknown } | undefined;
      return assignment?.kind !== 'mission' || assignment.missionId !== facts.missionId ? 'assignment' : null;
    },
  }), (record, facts) => record.active.some((mission) => sentAs(mission, facts)));
}

/** What a send needs of the page: the save loop's door and the world system's deposit list. */
export interface MissionSendDeps {
  readonly door: CareDoor;
  readonly depositsOf: Arc5MissionDepositsOfV1;
}
/** One send as the page makes it. */
export function settleMissionSendV1(deps: MissionSendDeps, input: Pick<MissionSendInputV1, 'speciesId' | 'type' | 'length' | 'worldKey' | 'codecNow'>): Promise<MissionSendOutcomeV1> {
  return settleCare(deps.door, MISSION_SEND_ACTION, (runtime, durable) => commitMissionSendV1({ ...input, depositsOf: deps.depositsOf, runtime, state: durable }));
}
