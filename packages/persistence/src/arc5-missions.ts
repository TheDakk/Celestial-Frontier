/* D13 stage 2b: companion missions — the `player/arc5.missions` v1 carrier, read and written, and the gates of a send and a claim.

   The carrier holds the active field missions (each with its SEALED result, drawn once at dispatch) and a short return log
   (the mission Chronicle). Absent means nothing is away; damaged, newer or misplaced, it is protected and never read as
   empty. Nothing here commits: the send, the claim and the recall are staged by the game on the ownership model it plays
   (a send is one receipt with three `companion-mission` SessionRNG draws; a claim and a recall are deterministic receipts),
   and each re-reads this carrier from the committed extensions, so a second press of the same claim finds the mission gone.
   The device clock never enters: boundaries are the committed active-play snapshot. Rewards are never lost: a claim whose
   materials do not fit the hold is refused and the mission stays ready. Nothing here knows a world's rules: the deposit
   list of a world comes from the caller. */
import { canonicalJson, canonicalizeData, type CreatureInstanceV1 } from '@cf/domain-acquisition';
import {
  COMPANION_MISSION_LENGTHS_V1,
  COMPANION_MISSION_LORE_V1,
  COMPANION_MISSION_TYPES_V1,
  MISSION_RATES_V1,
  companionMissionCreatureRefusalV1,
  type CompanionMissionDispatchRefusalV1,
  type CompanionMissionLengthV1,
  type CompanionMissionSealedV1,
  type CompanionMissionTypeV1,
} from '@cf/domain-acquisition/missions-internal';
import type { CanonicalCF1WorldAddress } from '@cf/scene';
import { combatOpenEncounterMemberIdsV1 } from './combat-open-encounter.js';
import type { SaveStateV2 } from './import-v2.js';
import { V5_SEGMENTS, canonicalizeV5Extensions, type V5ExtensionCarrier, type V5ExtensionWrite, type V5Extensions } from './migration-v5.js';
import { readWorldIdentity } from './world-identity.js';

export const ARC5_MISSIONS_NAMESPACE_V1 = 'arc5.missions' as const;
export const ARC5_MISSIONS_SCHEMA_V1 = 'cf-v2-arc5-missions/v1' as const;
/** Three ordered draws in the one domain: wound, deposit pick, lore pick. */
export const ARC5_MISSION_DISPATCH_DOMAINS_V1 = Object.freeze(['companion-mission', 'companion-mission', 'companion-mission'] as const);
export const ARC5_MISSION_LOG_MAX_V1 = 24;
/** The hold's compatibility capacity (import-v2 clamps a stack at 1,000,000 and keeps at most 200 material rows). */
export const ARC5_MISSION_CARGO_STACK_MAX_V1 = 1_000_000;
export const ARC5_MISSION_CARGO_ROWS_MAX_V1 = 200;
const COUNTER_MAX = 1_000_000_000;
const VERSION = 1 as const;

export interface Arc5MissionRecordV1 {
  readonly missionId: string;
  readonly creatureId: string;
  readonly type: CompanionMissionTypeV1;
  readonly length: CompanionMissionLengthV1;
  readonly worldKey: string;
  readonly worldName: string;
  readonly dispatchedAtActivePlayMs: number;
  readonly readyAtActivePlayMs: number;
  readonly sealed: CompanionMissionSealedV1;
}
export interface Arc5MissionLogRowV1 {
  readonly missionId: string;
  readonly creatureId: string;
  readonly type: CompanionMissionTypeV1;
  readonly length: CompanionMissionLengthV1;
  readonly worldKey: string;
  readonly worldName: string;
  readonly outcome: 'returned' | 'recalled';
  /** Returned: the sealed result it brought home. Recalled: nothing (the sealed result was discarded unseen). */
  readonly materials: readonly (readonly [string, number])[];
  readonly stardust: number;
  readonly xp: number;
  readonly hurt: number;
  readonly loreIndex: number | null;
  readonly memento: string | null;
  readonly atActivePlayMs: number;
}
export interface Arc5MissionsStateV1 {
  readonly active: readonly Arc5MissionRecordV1[];
  readonly log: readonly Arc5MissionLogRowV1[];
}
export type Arc5MissionsReadV1 =
  | Readonly<{ kind: 'loaded'; state: Arc5MissionsStateV1 }>
  | Readonly<{ kind: 'protected'; reason: 'wrong-segment' | 'corrupt' | 'future-version' }>;

const EMPTY: Arc5MissionsStateV1 = Object.freeze({ active: Object.freeze([]), log: Object.freeze([]) });
const isInt = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && (v as number) >= min;
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/u.test(v);
const exact = (value: unknown, keys: readonly string[]): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const hurtOk = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 0.6;
function materialsOk(v: unknown): v is (readonly [string, number])[] {
  return Array.isArray(v) && v.length <= 8 && v.every((row) => Array.isArray(row) && row.length === 2 && isText(row[0], 64) && isInt(row[1], 1) && (row[1] as number) <= 1_000);
}
function sealedOk(v: unknown): v is CompanionMissionSealedV1 {
  return exact(v, ['hurt', 'loreIndex', 'materials', 'stardust', 'xp']) && materialsOk(v.materials) && isInt(v.stardust) && (v.stardust as number) <= 1_000
    && isInt(v.xp) && (v.xp as number) <= 1_000 && hurtOk(v.hurt)
    && (v.loreIndex === null || (isInt(v.loreIndex) && (v.loreIndex as number) < COMPANION_MISSION_LORE_V1.length));
}
const typeOk = (v: unknown): v is CompanionMissionTypeV1 => (COMPANION_MISSION_TYPES_V1 as readonly unknown[]).includes(v);
const lengthOk = (v: unknown): v is CompanionMissionLengthV1 => (COMPANION_MISSION_LENGTHS_V1 as readonly unknown[]).includes(v);
function recordOk(v: unknown): v is Arc5MissionRecordV1 {
  return exact(v, ['creatureId', 'dispatchedAtActivePlayMs', 'length', 'missionId', 'readyAtActivePlayMs', 'sealed', 'type', 'worldKey', 'worldName'])
    && isText(v.missionId, 32) && /^mission:\d{1,16}$/u.test(v.missionId as string) && isText(v.creatureId, 128) && typeOk(v.type) && lengthOk(v.length)
    && isText(v.worldKey, 2_048) && isText(v.worldName, 128) && isInt(v.dispatchedAtActivePlayMs) && isInt(v.readyAtActivePlayMs)
    && (v.readyAtActivePlayMs as number) === (v.dispatchedAtActivePlayMs as number) + MISSION_RATES_V1.lengths[v.length as CompanionMissionLengthV1].activeMinutes * 60_000
    && sealedOk(v.sealed);
}
function logOk(v: unknown): v is Arc5MissionLogRowV1 {
  return exact(v, ['atActivePlayMs', 'creatureId', 'hurt', 'length', 'loreIndex', 'materials', 'memento', 'missionId', 'outcome', 'stardust', 'type', 'worldKey', 'worldName', 'xp'])
    && isText(v.missionId, 32) && isText(v.creatureId, 128) && typeOk(v.type) && lengthOk(v.length) && isText(v.worldKey, 2_048) && isText(v.worldName, 128)
    && (v.outcome === 'returned' || v.outcome === 'recalled') && materialsOk(v.materials) && isInt(v.stardust) && isInt(v.xp) && hurtOk(v.hurt)
    && (v.loreIndex === null || (isInt(v.loreIndex) && (v.loreIndex as number) < COMPANION_MISSION_LORE_V1.length))
    && (v.memento === null || isText(v.memento, 2_100)) && isInt(v.atActivePlayMs);
}

/** The record these stored bytes hold, or null when they are not a sound record of this version. */
function recordOf(carrier: V5ExtensionCarrier): Arc5MissionsStateV1 | null {
  try {
    const value = canonicalizeData(JSON.parse(carrier.json)) as Record<string, unknown>;
    if (!exact(value, ['active', 'log', 'schema']) || value.schema !== ARC5_MISSIONS_SCHEMA_V1
      || !Array.isArray(value.active) || value.active.length > MISSION_RATES_V1.fieldSlots || !value.active.every(recordOk)
      || !Array.isArray(value.log) || value.log.length > ARC5_MISSION_LOG_MAX_V1 || !value.log.every(logOk)
      || new Set((value.active as Arc5MissionRecordV1[]).map((m) => m.missionId)).size !== value.active.length
      || new Set((value.active as Arc5MissionRecordV1[]).map((m) => m.creatureId)).size !== value.active.length
      || canonicalJson(value as never) !== carrier.json) {
      return null;
    }
    return Object.freeze({ active: Object.freeze(value.active as Arc5MissionRecordV1[]), log: Object.freeze(value.log as Arc5MissionLogRowV1[]) });
  } catch {
    return null;
  }
}

export function readArc5MissionsV1(extensionsValue: unknown): Arc5MissionsReadV1 {
  let extensions: V5Extensions;
  try { extensions = canonicalizeV5Extensions(extensionsValue); } catch { return Object.freeze({ kind: 'protected', reason: 'corrupt' }); }
  if (V5_SEGMENTS.some((segment) => segment !== 'player' && extensions[segment]?.[ARC5_MISSIONS_NAMESPACE_V1] !== undefined)) return Object.freeze({ kind: 'protected', reason: 'wrong-segment' });
  const carrier = extensions.player?.[ARC5_MISSIONS_NAMESPACE_V1];
  if (carrier === undefined) return Object.freeze({ kind: 'loaded', state: EMPTY });
  // A stored carrier's version is 1 or more (`canonicalizeV5Extensions`), so what is not newer is this version.
  if (carrier.version > VERSION) return Object.freeze({ kind: 'protected', reason: 'future-version' });
  const state = recordOf(carrier);
  return state === null ? Object.freeze({ kind: 'protected', reason: 'corrupt' }) : Object.freeze({ kind: 'loaded', state });
}

const carrierOf = (state: Arc5MissionsStateV1): V5ExtensionCarrier => Object.freeze({
  version: VERSION, json: canonicalJson({ schema: ARC5_MISSIONS_SCHEMA_V1, active: state.active, log: state.log } as never) });

/** Whether this record, written, would read back: what a writer asks before it stages a record it did not read whole
 * (a third mission away, a 25th return or a value past its limit would not). */
export function arc5MissionsReadBackV1(state: Arc5MissionsStateV1): boolean {
  try { return recordOf(carrierOf(state)) !== null; } catch { return false; }
}

/** The carrier's write: the whole record, in the bytes `readArc5MissionsV1` reads back. A record the reader would refuse
 * is refused here, so nothing written ever reads as damaged. */
export function arc5MissionsWriteV1(state: Arc5MissionsStateV1): V5ExtensionWrite {
  const carrier = carrierOf(state);
  if (recordOf(carrier) === null) throw new RangeError('mission record would not read back');
  return Object.freeze({ segment: 'player', namespace: ARC5_MISSIONS_NAMESPACE_V1, carrier });
}

/** A world's canonical deposit list, as the game's own world rules give it. */
export type Arc5MissionDepositsOfV1 = (address: CanonicalCF1WorldAddress) => readonly string[];
export interface Arc5MissionWorldV1 { readonly worldKey: string; readonly worldName: string; readonly deposits: readonly string[] }

/** The landed worlds a mission may target: key, display name and the deposit list the caller gives for that world. A world
 * whose list cannot be had still stands, with nothing to prospect. */
export function arc5MissionWorldsV1(extensions: V5Extensions, depositsOf: Arc5MissionDepositsOfV1): readonly Arc5MissionWorldV1[] {
  const identity = readWorldIdentity(extensions);
  if (identity.kind !== 'loaded') return Object.freeze([]);
  const out: Arc5MissionWorldV1[] = [];
  for (const record of identity.state.records) {
    if (!record.landed) continue;
    let deposits: readonly string[] = [];
    try { deposits = Object.freeze([...depositsOf(record.address)]); } catch { deposits = Object.freeze([]); }
    out.push(Object.freeze({ worldKey: record.key, worldName: record.name ?? `World ${record.address.planet.seed}`, deposits }));
  }
  return Object.freeze(out);
}

export type Arc5MissionDispatchRefusalV1 = CompanionMissionDispatchRefusalV1
  | 'missions-protected' | 'slots-full' | 'world-not-landed' | 'world-has-no-deposits' | 'held-by-command-fight' | 'input-invalid';

/** What a send is asked: the companion (as the caller's ownership model holds it, or null when it holds none of that
 * id), the mission, the world and the point of active play. */
export type Arc5MissionDispatchAskV1 = Readonly<{ creatureId: string; creature: Pick<CreatureInstanceV1, 'genome' | 'assignment' | 'hurt' | 'bond'> | null;
  type: CompanionMissionTypeV1; length: CompanionMissionLengthV1; worldKey: string; activePlayMs: number }>;

/** The send's gate over one save: why a send would be refused, or null. What it reads of the save (the mission record,
 * the companions an open fight holds, the worlds landed on) it reads once, when first needed, however many sends are
 * asked of it; so a board may ask it for every companion and every offer. A gate answers for the extensions it was
 * made of: after a write, make another. */
export function arc5MissionDispatchGateV1(extensions: V5Extensions, depositsOf: Arc5MissionDepositsOfV1): (ask: Arc5MissionDispatchAskV1) => Arc5MissionDispatchRefusalV1 | null {
  const once = <T>(read: () => T): (() => T) => {
    let held: { readonly value: T } | null = null;
    return () => (held ??= { value: read() }).value;
  };
  const missions = once(() => readArc5MissionsV1(extensions));
  const fighting = once(() => combatOpenEncounterMemberIdsV1(extensions));
  const worlds = once(() => arc5MissionWorldsV1(extensions, depositsOf));
  return (ask) => {
    if (!typeOk(ask.type) || !lengthOk(ask.length) || typeof ask.worldKey !== 'string' || !isInt(ask.activePlayMs)) return 'input-invalid';
    const record = missions();
    if (record.kind !== 'loaded') return 'missions-protected';
    if (record.state.active.length >= MISSION_RATES_V1.fieldSlots) return 'slots-full';
    const held = fighting();
    if (held === null || held.includes(ask.creatureId)) return 'held-by-command-fight';
    if (ask.creature === null) return 'creature-not-found';
    const creatureRefusal = companionMissionCreatureRefusalV1(ask.creature, ask.length, ask.activePlayMs);
    if (creatureRefusal !== null) return creatureRefusal;
    const world = worlds().find((w) => w.worldKey === ask.worldKey);
    if (world === undefined) return 'world-not-landed';
    if (ask.type === 'prospect' && world.deposits.length === 0) return 'world-has-no-deposits';
    return null;
  };
}

/** Why this send would be refused at `activePlayMs`, or null: one question of the gate (the send's own gate). */
export function arc5MissionDispatchRefusalV1(input: Arc5MissionDispatchAskV1 & Readonly<{ extensions: V5Extensions; depositsOf: Arc5MissionDepositsOfV1 }>): Arc5MissionDispatchRefusalV1 | null {
  return arc5MissionDispatchGateV1(input.extensions, input.depositsOf)(input);
}

export type Arc5MissionClaimRefusalV1 = 'missions-protected' | 'mission-not-active' | 'mission-not-ready' | 'cargo-full' | 'stardust-capacity';

/** Would this claim be refused now? (`cargo-full` keeps the mission ready: rewards are never lost.) */
export function arc5MissionClaimRefusalV1(input: Readonly<{ extensions: V5Extensions; state: Pick<SaveStateV2, 'cargo' | 'essence' | 'stats'>; missionId: string; activePlayMs: number }>): Arc5MissionClaimRefusalV1 | null {
  const missions = readArc5MissionsV1(input.extensions);
  if (missions.kind !== 'loaded') return 'missions-protected';
  const mission = missions.state.active.find((m) => m.missionId === input.missionId);
  if (mission === undefined) return 'mission-not-active';
  if (input.activePlayMs < mission.readyAtActivePlayMs) return 'mission-not-ready';
  const cargo = new Map(input.state.cargo);
  for (const [id, n] of mission.sealed.materials) {
    const next = (cargo.get(id) ?? 0) + n;
    if (next > ARC5_MISSION_CARGO_STACK_MAX_V1 || (!cargo.has(id) && cargo.size >= ARC5_MISSION_CARGO_ROWS_MAX_V1)) return 'cargo-full';
    cargo.set(id, next);
  }
  if (input.state.essence + mission.sealed.stardust > COUNTER_MAX || ((input.state.stats as Record<string, number | undefined>).essenceEarned ?? 0) + mission.sealed.stardust > COUNTER_MAX) return 'stardust-capacity';
  return null;
}
