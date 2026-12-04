/* Companion missions (Dakk's decision D13): the record `player/arc5.missions` and the rules that work on one creature.

   The record is written and read back byte for byte; absent, nothing is away; damaged, newer or misplaced, it is
   protected and never read as empty. The claim's rule and the send's rule are asked of ONE creature and of no
   ownership model. Every time here is active play in milliseconds, passed in; no clock is read. */
import { describe, expect, it } from 'vitest';
import { MAX_ACTIVE_PLAY_MS } from '@cf/domain-progression';
import { canonicalJson } from '@cf/domain-acquisition';
import {
  COMPANION_MISSION_LORE_V1, companionMissionCreatureRefusalV1, companionMissionReturnV1, sealCompanionMissionV1,
  type CompanionMissionSealedV1,
} from '@cf/domain-acquisition/missions-internal';
import { makeGenome } from '@cf/domain-genome';
import { resolveCF1WorldAddress, type CanonicalCF1WorldAddress } from '@cf/scene';
import {
  COMBAT_OPEN_ENCOUNTER_NAMESPACE_V1, combatOpenEncounterMemberIdsV1, combatOpenEncounterSealDigestV1, combatOpenEncounterWriteV1,
  ARC5_MISSIONS_NAMESPACE_V1, ARC5_MISSIONS_SCHEMA_V1, applyV5ExtensionWrites, arc5MissionClaimRefusalV1, arc5MissionDispatchGateV1, arc5MissionDispatchRefusalV1, arc5MissionWorldsV1,
  arc5MissionsReadBackV1, arc5MissionsWriteV1, createEmptyWorldIdentityState, encodeWorldIdentityExtensionWrites, readArc5MissionsV1,
  recordCanonicalWorldLanding, setCanonicalWorldName,
  type Arc5MissionLogRowV1, type Arc5MissionRecordV1, type Arc5MissionsStateV1, type V5Extensions,
} from '@cf/persistence';

const MINUTE = 60_000;
const EARTH = 'cf1:world:earth';
const away = (over: Partial<Arc5MissionRecordV1> = {}): Arc5MissionRecordV1 => ({
  missionId: 'mission:41', creatureId: 'creature:fox', type: 'prospect', length: 'standard', worldKey: EARTH, worldName: 'Earth',
  dispatchedAtActivePlayMs: 5 * MINUTE, readyAtActivePlayMs: 30 * MINUTE,
  sealed: { materials: [['Cu', 3], ['Fe', 5]], stardust: 0, xp: 4, hurt: 0, loreIndex: null },
  ...over,
});
const returned = (n: number, over: Partial<Arc5MissionLogRowV1> = {}): Arc5MissionLogRowV1 => ({
  missionId: `mission:${n}`, creatureId: 'creature:fox', type: 'survey', length: 'long', worldKey: EARTH, worldName: 'Earth', outcome: 'returned',
  materials: [], stardust: 3, xp: 8, hurt: 0.35, loreIndex: 7, memento: `memento:mission:${EARTH}`, atActivePlayMs: n * MINUTE,
  ...over,
});
const STATE: Arc5MissionsStateV1 = {
  active: [away()],
  log: [
    returned(30),
    returned(20, { type: 'prospect', length: 'short', materials: [['Fe', 3]], stardust: 0, xp: 2, hurt: 0, loreIndex: null, memento: null }),
    returned(10, { outcome: 'recalled', materials: [], stardust: 0, xp: 0, hurt: 0, loreIndex: null, memento: null }),
  ],
};
const stored = (state: Arc5MissionsStateV1, base: V5Extensions = {}): V5Extensions => applyV5ExtensionWrites(base, [arc5MissionsWriteV1(state)]).extensions;
/** A record exactly as these bytes would sit in storage: canonical JSON, so only the fault named is at work. */
const raw = (value: unknown, version = 1): V5Extensions => ({ player: { [ARC5_MISSIONS_NAMESPACE_V1]: { version, json: canonicalJson(value as never) } } });
/** Bytes no writer here would make, set down as they are. */
const rawText = (json: string): V5Extensions => ({ player: { [ARC5_MISSIONS_NAMESPACE_V1]: { version: 1, json } } });
const body = (state: Arc5MissionsStateV1): Record<string, unknown> => ({ schema: ARC5_MISSIONS_SCHEMA_V1, active: state.active, log: state.log });
const PROTECTED = { kind: 'protected', reason: 'corrupt' };

describe('the mission record', () => {
  it('a carrier with one mission away and three returns reads back as written', () => {
    const write = arc5MissionsWriteV1(STATE);
    expect(write.segment).toBe('player');
    expect(write.namespace).toBe('arc5.missions');
    expect(write.carrier.version).toBe(1);
    const read = readArc5MissionsV1(stored(STATE));
    expect(read).toEqual({ kind: 'loaded', state: STATE });
    if (read.kind !== 'loaded') return;
    // What was read writes the very bytes that were stored.
    expect(arc5MissionsWriteV1(read.state).carrier.json).toBe(write.carrier.json);
    expect(read.state.active[0]!.sealed.materials).toEqual([['Cu', 3], ['Fe', 5]]);
    expect(read.state.log.map((row) => row.outcome)).toEqual(['returned', 'returned', 'recalled']);
    // The record sits beside whatever else the save carries and disturbs none of it.
    const other = { player: { 'other.owner': { version: 3, json: '{"kept":true}' } } };
    expect(stored(STATE, other).player!['other.owner']).toEqual(other.player['other.owner']);
  });

  it('the write refuses a record that would not read back, so nothing the game writes is ever read as damaged', () => {
    const refused = /mission record would not read back/u;
    const second = away({ missionId: 'mission:42', creatureId: 'creature:owl' });
    const returns = (count: number) => Array.from({ length: count }, (_, i) => returned(i + 1));
    // At each limit the record is written, and reads back as written.
    for (const sound of [{ active: [], log: [] }, { active: [away(), second], log: [] }, { active: [], log: returns(24) }] as Arc5MissionsStateV1[]) {
      expect(arc5MissionsReadBackV1(sound)).toBe(true);
      expect(readArc5MissionsV1(stored(sound))).toEqual({ kind: 'loaded', state: sound });
    }
    // One past it, nothing is written at all; and a writer that asks first is told so, in the same cases.
    const unsound = [
      { active: [away(), second, away({ missionId: 'mission:43', creatureId: 'creature:elk' })], log: [] },
      { active: [], log: returns(25) },
      { active: [away(), away({ missionId: 'mission:42' })], log: [] },
      { active: [away({ readyAtActivePlayMs: 30 * MINUTE + 1 })], log: [] },
      { active: [away({ sealed: { ...away().sealed, materials: [['Fe', 1_001]] } })], log: [] },
      { active: [away({ sealed: { ...away().sealed, materials: [['x'.repeat(65), 1]] } })], log: [] },
      { active: [away({ sealed: { ...away().sealed, hurt: 0.6 } })], log: [] },
      { active: [{ ...away(), extra: 1 }], log: [] },
      // A value no record can hold at all is a plain no, not a fault thrown at the asker.
      { active: [away({ sealed: { ...away().sealed, xp: Number.NaN } })], log: [] },
    ] as unknown as Arc5MissionsStateV1[];
    for (const state of unsound) expect(arc5MissionsReadBackV1(state)).toBe(false);
    for (const state of unsound.slice(0, -1)) expect(() => arc5MissionsWriteV1(state)).toThrow(refused);
    // The last is refused by the bytes themselves, before the record is asked.
    expect(() => arc5MissionsWriteV1(unsound.at(-1)!)).toThrow();
    expect(() => stored({ active: [], log: returns(25) }, stored(STATE))).toThrow(refused);
  });

  it('no carrier means nothing is away', () => {
    expect(readArc5MissionsV1({})).toEqual({ kind: 'loaded', state: { active: [], log: [] } });
    expect(readArc5MissionsV1({ player: { 'other.owner': { version: 1, json: '{}' } } })).toEqual({ kind: 'loaded', state: { active: [], log: [] } });
  });

  it('a damaged carrier is protected, never read as empty', () => {
    // The control: the same builder, with no fault, loads. So each refusal below is its own fault's doing.
    expect(readArc5MissionsV1(raw(body(STATE)))).toEqual({ kind: 'loaded', state: STATE });
    const second = away({ missionId: 'mission:42', creatureId: 'creature:owl' });
    expect(readArc5MissionsV1(raw(body({ ...STATE, active: [away(), second] })))).toMatchObject({ kind: 'loaded' });

    const faults: Record<string, V5Extensions> = {
      'bad JSON': rawText('{"active":['),
      'bytes that are not the canonical ones': rawText(` ${canonicalJson(body(STATE) as never)}`),
      // JSON that parses and that no record can hold: a number past what a number is, and lists nested without end.
      'a number beyond any number': rawText('{"active":[],"log":[],"schema":1e999}'),
      'lists nested two hundred deep': rawText(`{"active":${'['.repeat(200)}${']'.repeat(200)},"log":[],"schema":"${ARC5_MISSIONS_SCHEMA_V1}"}`),
      'an unknown key in the record': raw({ ...body(STATE), extra: 1 }),
      'an unknown key in a mission': raw(body({ ...STATE, active: [{ ...away(), extra: 1 } as never] })),
      'an unknown key in a sealed result': raw(body({ ...STATE, active: [away({ sealed: { ...away().sealed, extra: 1 } as never })] })),
      'an unknown key in a return': raw(body({ ...STATE, log: [{ ...returned(30), extra: 1 } as never] })),
      'another schema': raw({ ...body(STATE), schema: 'cf-v2-arc5-missions/v0' }),
      'an older version number': raw(body(STATE), 0),
      'a third active mission': raw(body({ ...STATE, active: [away(), second, away({ missionId: 'mission:43', creatureId: 'creature:elk' })] })),
      'two missions on one companion': raw(body({ ...STATE, active: [away(), away({ missionId: 'mission:42' })] })),
      'one mission twice': raw(body({ ...STATE, active: [away(), away({ creatureId: 'creature:owl' })] })),
      'a ready time that is not the send time plus the length': raw(body({ ...STATE, active: [away({ readyAtActivePlayMs: 30 * MINUTE + 1 })] })),
      'a ready time of another length': raw(body({ ...STATE, active: [away({ readyAtActivePlayMs: 15 * MINUTE })] })),
      'a line index of 8': raw(body({ ...STATE, active: [away({ sealed: { ...away().sealed, loreIndex: COMPANION_MISSION_LORE_V1.length } })] })),
      'a line index of 8 in a return': raw(body({ ...STATE, log: [returned(30, { loreIndex: 8 })] })),
      'a Critical wound': raw(body({ ...STATE, active: [away({ sealed: { ...away().sealed, hurt: 0.6 } })] })),
      'a mission of no known type': raw(body({ ...STATE, active: [away({ type: 'forage' as never })] })),
      'a mission of no known length': raw(body({ ...STATE, active: [away({ length: 'endless' as never })] })),
      'a mission id that is a Rest': raw(body({ ...STATE, active: [away({ missionId: 'rest:1800000' })] })),
      'a material count of nothing': raw(body({ ...STATE, active: [away({ sealed: { ...away().sealed, materials: [['Fe', 0]] } })] })),
      'more returns than the Chronicle keeps': raw(body({ ...STATE, log: Array.from({ length: 25 }, (_, i) => returned(i + 1)) })),
      'a return that neither returned nor was recalled': raw(body({ ...STATE, log: [returned(30, { outcome: 'lost' as never })] })),
    };
    for (const [fault, extensions] of Object.entries(faults)) expect(readArc5MissionsV1(extensions), fault).toEqual(PROTECTED);

    // The reader's upper limits. The control: a record with every value AT its limit loads, and reads back as written.
    const kinds = (count: number): [string, number][] => Array.from({ length: count }, (_, i): [string, number] => [`ore-${i}`, 1]);
    const atLimit: Arc5MissionsStateV1 = {
      active: [away({ creatureId: 'c'.repeat(128), worldKey: 'k'.repeat(2_048), worldName: 'n'.repeat(128),
        sealed: { materials: [['m'.repeat(64), 1_000], ...kinds(7)], stardust: 1_000, xp: 1_000, hurt: 0, loreIndex: null } })],
      log: [returned(30, { missionId: 'i'.repeat(32), creatureId: 'c'.repeat(128), worldKey: 'k'.repeat(2_048), worldName: 'n'.repeat(128),
        materials: kinds(8), memento: 'e'.repeat(2_100) })],
    };
    expect(readArc5MissionsV1(raw(body(atLimit)))).toEqual({ kind: 'loaded', state: atLimit });
    const sealedWith = (over: Partial<CompanionMissionSealedV1>) => raw(body({ ...STATE, active: [away({ sealed: { ...away().sealed, ...over } })] }));
    const awayWith = (over: Partial<Arc5MissionRecordV1>) => raw(body({ ...STATE, active: [away(over)] }));
    const returnWith = (over: Partial<Arc5MissionLogRowV1>) => raw(body({ ...STATE, log: [returned(30, over)] }));
    const over: Record<string, V5Extensions> = {
      'a material count of 1,001': sealedWith({ materials: [['Fe', 1_001]] }),
      'nine kinds of material': sealedWith({ materials: kinds(9) }),
      'nine kinds of material in a return': returnWith({ materials: kinds(9) }),
      'a material id of 65 characters': sealedWith({ materials: [['m'.repeat(65), 1]] }),
      'sealed Stardust of 1,001': sealedWith({ stardust: 1_001 }),
      'sealed experience of 1,001': sealedWith({ xp: 1_001 }),
      'a control character in a world name': awayWith({ worldName: 'Ea\u0000rth' }),
      'a control character in a return': returnWith({ worldName: 'Ea\u007frth' }),
      'a world name of nothing': awayWith({ worldName: '' }),
      'a world name of 129 characters': awayWith({ worldName: 'n'.repeat(129) }),
      'a world key of 2,049 characters': awayWith({ worldKey: 'k'.repeat(2_049) }),
      'a companion id of 129 characters': awayWith({ creatureId: 'c'.repeat(129) }),
      'a return\'s world name of 129 characters': returnWith({ worldName: 'n'.repeat(129) }),
      'a return\'s world key of 2,049 characters': returnWith({ worldKey: 'k'.repeat(2_049) }),
      'a return\'s companion id of 129 characters': returnWith({ creatureId: 'c'.repeat(129) }),
      'a return\'s mission id of 33 characters': returnWith({ missionId: 'i'.repeat(33) }),
      'a memento of 2,101 characters': returnWith({ memento: 'e'.repeat(2_101) }),
      // A list holding a mission id would pass for the id wherever it is only matched as text.
      'a mission id that is a list': awayWith({ missionId: ['mission:41'] as never }),
    };
    for (const [fault, extensions] of Object.entries(over)) expect(readArc5MissionsV1(extensions), fault).toEqual(PROTECTED);
    expect(readArc5MissionsV1(null)).toEqual(PROTECTED);
    // The Chronicle's own limit is not the fault: 24 returns load.
    expect(readArc5MissionsV1(raw(body({ ...STATE, log: Array.from({ length: 24 }, (_, i) => returned(i + 1)) })))).toMatchObject({ kind: 'loaded' });
  });

  it('a carrier from a newer build is protected as newer', () => {
    expect(readArc5MissionsV1(raw(body(STATE), 2))).toEqual({ kind: 'protected', reason: 'future-version' });
    // Newer bytes are not judged by this build's shape: whatever they hold, they are newer, not damaged.
    expect(readArc5MissionsV1({ player: { [ARC5_MISSIONS_NAMESPACE_V1]: { version: 9, json: '{"anything":1}' } } })).toEqual({ kind: 'protected', reason: 'future-version' });
  });

  it('a carrier in the wrong segment is protected', () => {
    const carrier = arc5MissionsWriteV1(STATE).carrier;
    for (const segment of ['creatures', 'catalog', 'inventory', 'settings'] as const) {
      expect(readArc5MissionsV1({ [segment]: { [ARC5_MISSIONS_NAMESPACE_V1]: carrier } }), segment).toEqual({ kind: 'protected', reason: 'wrong-segment' });
    }
    // Even beside a sound record in its own place.
    expect(readArc5MissionsV1({ ...stored(STATE), inventory: { [ARC5_MISSIONS_NAMESPACE_V1]: carrier } })).toEqual({ kind: 'protected', reason: 'wrong-segment' });
  });
});

describe('the claim against the hold', () => {
  const READY = 30 * MINUTE;
  const extensions = stored(STATE); // the mission away brings 3 Cu and 5 Fe
  const claim = (state: { cargo: [string, number][]; essence?: number; essenceEarned?: number }, activePlayMs = READY, missionId = 'mission:41') => arc5MissionClaimRefusalV1({
    extensions, missionId, activePlayMs,
    state: { cargo: state.cargo, essence: state.essence ?? 0, stats: { essenceEarned: state.essenceEarned ?? 0 } } as never,
  });
  const rows = (count: number, first: [string, number][] = []): [string, number][] => [...first, ...Array.from({ length: count - first.length }, (_, i): [string, number] => [`ore-${i}`, 1])];

  it('a claim fits the hold up to 1,000,000 a stack and 200 rows, and not one over', () => {
    expect(claim({ cargo: [] })).toBeNull();
    expect(claim({ cargo: [['Fe', 999_995], ['Cu', 999_997]] })).toBeNull();
    expect(claim({ cargo: [['Fe', 999_996]] })).toBe('cargo-full');
    expect(claim({ cargo: [['Cu', 999_998]] })).toBe('cargo-full');
    // Rows: both materials new, room for exactly two; then for one; a held material needs no new row.
    expect(rows(198)).toHaveLength(198);
    expect(claim({ cargo: rows(198) })).toBeNull();
    expect(claim({ cargo: rows(199) })).toBe('cargo-full');
    expect(claim({ cargo: rows(199, [['Fe', 1]]) })).toBeNull();
    expect(claim({ cargo: rows(200, [['Fe', 1]]) })).toBe('cargo-full');
    expect(claim({ cargo: rows(200, [['Fe', 1], ['Cu', 1]]) })).toBeNull();
    // A refused claim changed nothing it was shown: the mission is still away in the record.
    expect(readArc5MissionsV1(extensions)).toEqual({ kind: 'loaded', state: STATE });
  });

  it('a claim is refused one millisecond early, for a mission not away, at the Stardust limit, and on a protected record', () => {
    expect(claim({ cargo: [] }, READY - 1)).toBe('mission-not-ready');
    expect(claim({ cargo: [] }, READY)).toBeNull();
    expect(claim({ cargo: [] }, READY, 'mission:40')).toBe('mission-not-active');
    const survey = stored({ active: [away({ type: 'survey', sealed: { materials: [], stardust: 1, xp: 4, hurt: 0, loreIndex: 2 } })], log: [] });
    const purse = (essence: number, essenceEarned: number) => arc5MissionClaimRefusalV1({ extensions: survey, missionId: 'mission:41', activePlayMs: READY,
      state: { cargo: [], essence, stats: { essenceEarned } } as never });
    expect(purse(999_999_999, 999_999_999)).toBeNull();
    expect(purse(1_000_000_000, 0)).toBe('stardust-capacity');
    expect(purse(0, 1_000_000_000)).toBe('stardust-capacity');
    expect(arc5MissionClaimRefusalV1({ extensions: raw({ ...body(STATE), extra: 1 }), missionId: 'mission:41', activePlayMs: READY,
      state: { cargo: [], essence: 0, stats: {} } as never })).toBe('missions-protected');
  });
});

describe('the rules on one creature', () => {
  const WORLD = 'cf1:world:kestrel', OTHER = 'cf1:world:heron';
  const sealed = (over: Partial<CompanionMissionSealedV1> = {}): CompanionMissionSealedV1 => ({ materials: [], stardust: 0, xp: 8, hurt: 0, loreIndex: null, ...over });
  const onMission = (over: Record<string, unknown> = {}) => ({ assignment: { kind: 'mission' as const, missionId: 'mission:7' }, xp: 0, hurt: null, bond: null, ...over });
  const claim = (creature: ReturnType<typeof onMission>, over: Record<string, unknown> = {}) => companionMissionReturnV1(creature as never, {
    missionId: 'mission:7', type: 'prospect', length: 'long', worldKey: WORLD, sealed: sealed(), activePlayMs: 90_000, ...over,
  } as never);

  it('the claim\'s rule on one creature: experience capped, the larger hurt kept, the three firsts once each, a memento only on the first Long return from a world', () => {
    // Experience: added, and capped at the companion's most (486).
    expect(claim(onMission({ xp: 10 })).changes.xp).toBe(18);
    expect(claim(onMission({ xp: 480 })).changes.xp).toBe(486);
    expect(claim(onMission({ xp: 486 })).changes.xp).toBe(486);
    // The wound: the larger of the hurt held and the wound sealed; no wound leaves the hurt as it was.
    expect(claim(onMission({ hurt: 0.1 }), { sealed: sealed({ hurt: 0.35 }) }).changes.hurt).toBe(0.35);
    expect(claim(onMission({ hurt: 0.4 }), { sealed: sealed({ hurt: 0.35 }) }).changes.hurt).toBe(0.4);
    expect(claim(onMission({ hurt: null }), { sealed: sealed({ hurt: 0.15 }) }).changes.hurt).toBe(0.15);
    expect(claim(onMission({ hurt: 0.2 })).changes.hurt).toBe(0.2);
    expect(claim(onMission({ hurt: null })).changes.hurt).toBeNull();
    // It comes home: the assignment is gone.
    expect(claim(onMission()).changes.assignment).toBeNull();

    // The first Long Prospect from a world: three firsts, each stamped with the claim's active play, and a memento.
    const first = claim(onMission());
    expect(first.changes.bond!.memories).toEqual([
      { id: 'mission:first:prospect', kind: 'mission', worldKey: null, atActivePlayMs: 90_000 },
      { id: `mission:world:${WORLD}`, kind: 'mission', worldKey: WORLD, atActivePlayMs: 90_000 },
      { id: 'mission:first:long', kind: 'mission', worldKey: null, atActivePlayMs: 90_000 },
    ]);
    expect(first.memento).toBe(`memento:mission:${WORLD}`);
    expect(first.changes.bond!.mementoIds).toEqual([`memento:mission:${WORLD}`]);

    // The same again: nothing is a first any more, and no second memento from that world.
    const again = claim(onMission({ bond: first.changes.bond }), { activePlayMs: 200_000 });
    expect(again.changes.bond!.memories).toEqual(first.changes.bond!.memories);
    expect(again.memento).toBeNull();
    expect(again.changes.bond!.mementoIds).toEqual([`memento:mission:${WORLD}`]);

    // A Long Survey from another world: the type and the world are firsts, Long is not; that world's memento.
    const other = claim(onMission({ bond: again.changes.bond }), { type: 'survey', worldKey: OTHER, activePlayMs: 300_000 });
    expect(other.changes.bond!.memories.map((m) => m.id)).toEqual([
      'mission:first:prospect', `mission:world:${WORLD}`, 'mission:first:long', 'mission:first:survey', `mission:world:${OTHER}`,
    ]);
    expect(other.changes.bond!.memories.slice(3).map((m) => m.atActivePlayMs)).toEqual([300_000, 300_000]);
    expect(other.memento).toBe(`memento:mission:${OTHER}`);
    expect(other.changes.bond!.mementoIds).toEqual([`memento:mission:${WORLD}`, `memento:mission:${OTHER}`]);

    // Short and Standard leave no memento and no Long first, even from a new world.
    for (const length of ['short', 'standard']) {
      const brief = claim(onMission(), { length });
      expect(brief.memento, length).toBeNull();
      expect(brief.changes.bond!.mementoIds, length).toEqual([]);
      expect(brief.changes.bond!.memories.map((m) => m.id), length).toEqual(['mission:first:prospect', `mission:world:${WORLD}`]);
    }
    // A companion keeps 128 mementos at most.
    const full = { ...first.changes.bond!, mementoIds: Array.from({ length: 128 }, (_, i) => `memento:mission:w${i}`) };
    const capped = claim(onMission({ bond: full }), { worldKey: OTHER });
    expect(capped.memento).toBeNull();
    expect(capped.changes.bond!.mementoIds).toHaveLength(128);
    const room = claim(onMission({ bond: { ...full, mementoIds: full.mementoIds.slice(0, 127) } }), { worldKey: OTHER });
    expect(room.memento).toBe(`memento:mission:${OTHER}`);
    expect(room.changes.bond!.mementoIds).toHaveLength(128);

    // It answers only for the creature that is on this mission, and it asks for the play clock.
    expect(() => claim(onMission({ assignment: null }))).toThrow(/assignment does not match/u);
    expect(() => claim(onMission({ assignment: { kind: 'mission', missionId: 'mission:8' } }))).toThrow(/assignment does not match/u);
    expect(() => claim(onMission(), { activePlayMs: undefined })).toThrow(/bond memory active-play time is invalid/u);
    // The creature it was shown is not changed.
    const shown = onMission({ xp: 10 });
    claim(shown);
    expect(shown).toEqual(onMission({ xp: 10 }));
  });

  it('the send\'s rule on one creature: an exhibit, a companion already held, Injured or worse, Long below Trusted, a play clock that cannot hold the length', () => {
    const bond = (memories: number) => ({ level: 0, preferredRole: null, worldsSurvived: 0, guardianVictories: 0, mementoIds: [],
      memories: Array.from({ length: memories }, (_, i) => ({ id: `m${i}`, kind: 'x', worldKey: null, atActivePlayMs: 0 })) });
    const home = (over: Record<string, unknown> = {}) => ({ genome: {}, assignment: null, hurt: null, bond: null, ...over });
    const send = (creature: ReturnType<typeof home>, length: 'short' | 'standard' | 'long' = 'short', activePlayMs = 1_000) => companionMissionCreatureRefusalV1(creature as never, length, activePlayMs);

    expect(send(home())).toBeNull();
    expect(send(home(), 'standard')).toBeNull();
    expect(send(home({ genome: { exhibit: true } }))).toBe('creature-exhibit');
    expect(send(home({ assignment: { kind: 'mission', missionId: 'mission:3' } }))).toBe('creature-assigned');
    expect(send(home({ assignment: { kind: 'recovery', readyAtActivePlayMs: 1_001 } }))).toBe('creature-assigned');
    expect(send(home({ assignment: { kind: 'recovery', readyAtActivePlayMs: 1_000 } }))).toBeNull();
    expect(send(home({ assignment: { kind: 'mission', missionId: 'rest:1001' } }))).toBe('creature-assigned');
    expect(send(home({ assignment: { kind: 'mission', missionId: 'rest:1000' } }))).toBeNull();
    expect(send(home({ hurt: 0.3 }))).toBe('creature-injured');
    expect(send(home({ hurt: 0.29 }))).toBeNull();
    expect(send(home({ bond: bond(7) }), 'long')).toBe('bond-too-low');
    expect(send(home({ bond: bond(8) }), 'long')).toBeNull();
    expect(send(home({ bond: bond(7) }), 'standard')).toBeNull();
    expect(send(home(), 'short', MAX_ACTIVE_PLAY_MS - 10 * MINUTE)).toBeNull();
    expect(send(home(), 'short', MAX_ACTIVE_PLAY_MS - 10 * MINUTE + 1)).toBe('clock-exhausted');
    expect(send(home(), 'standard', MAX_ACTIVE_PLAY_MS - 25 * MINUTE + 1)).toBe('clock-exhausted');
    // One reason at a time, in the order the player is told them.
    expect(send(home({ genome: { exhibit: true }, assignment: { kind: 'mission', missionId: 'mission:3' }, hurt: 0.5 }))).toBe('creature-exhibit');
    expect(send(home({ assignment: { kind: 'mission', missionId: 'mission:3' }, hurt: 0.5 }))).toBe('creature-assigned');
    expect(send(home({ hurt: 0.5 }), 'long')).toBe('creature-injured');
    expect(() => send(home(), 'short', null as never)).toThrow(/companion activePlayMs must be an integer/u);
  });

  it('a sealed result is the three draws alone: a wound halves Prospect; Survey pays Stardust and a line, never materials', () => {
    const base = { type: 'prospect' as const, length: 'standard' as const, bond: null, deposits: ['Fe', 'Cu'] };
    const clean = sealCompanionMissionV1({ ...base, draws: [0.9, 0.2, 0.5] });
    const hurt = sealCompanionMissionV1({ ...base, draws: [0.05, 0.2, 0.5] });
    expect(clean).toEqual(sealCompanionMissionV1({ ...base, draws: [0.9, 0.2, 0.5] }));
    expect(clean).toEqual({ materials: [['Cu', 2], ['Fe', 6]], stardust: 0, xp: 4, hurt: 0, loreIndex: null });
    expect(clean.materials.reduce((n, [, c]) => n + c, 0)).toBe(8);
    expect(hurt.hurt).toBe(0.15);
    expect(hurt.materials.reduce((n, [, c]) => n + c, 0)).toBe(4);
    const survey = sealCompanionMissionV1({ ...base, type: 'survey', draws: [0.9, 0.2, 0.5] });
    expect(survey).toEqual({ materials: [], stardust: 1, xp: 4, hurt: 0, loreIndex: 4 });
    // Each draw moves only its own part: the second the deposits, the third the line.
    expect(sealCompanionMissionV1({ ...base, draws: [0.9, 0.7, 0.5] }).materials).toEqual([['Cu', 6], ['Fe', 2]]);
    expect(sealCompanionMissionV1({ ...base, draws: [0.9, 0.2, 0.99] })).toEqual(clean);
    expect(sealCompanionMissionV1({ ...base, type: 'survey', draws: [0.9, 0.7, 0.99] })).toEqual({ ...survey, loreIndex: 7 });
    // A Devoted companion (bond 3) halves the wound chance: the same 0.07 wounds a new companion and not a Devoted one.
    const devoted = { level: 3, preferredRole: null, worldsSurvived: 0, guardianVictories: 0, mementoIds: [],
      memories: Array.from({ length: 15 }, (_, i) => ({ id: `m${i}`, kind: 'x', worldKey: null, atActivePlayMs: 0 })) };
    expect(sealCompanionMissionV1({ ...base, draws: [0.07, 0.2, 0.5] }).hurt).toBe(0.15);
    expect(sealCompanionMissionV1({ ...base, bond: devoted as never, draws: [0.07, 0.2, 0.5] }).hurt).toBe(0);
  });
});

describe('the worlds a mission may go to', () => {
  const address = (galaxy: [number, number, number], star: [number, number, number], planet: number): CanonicalCF1WorldAddress => {
    const resolved = resolveCF1WorldAddress({ galaxy: { seed: galaxy[0], x: galaxy[1], y: galaxy[2] }, star: { seed: star[0], x: star[1], y: star[2] }, planet: { seed: planet } });
    if (!resolved.ok) throw new Error(`world did not resolve: ${resolved.reason}`);
    return resolved.address;
  };
  const first = address([1_594_395_733, -5_501.81, -11_753.64], [4_077_594_722, -271.54, -67.36], 488_332_735);
  const second = address([1_336_287_406, -2_657.91, -11_817.01], [1_391_422_746, -646.79, 119.97], 488_332_735);

  /** These extensions with a Command fight left open that holds this companion. */
  const fightOver = (base: V5Extensions, creatureId: string): V5Extensions => {
    const seal = { battleId: 'battle:1', encounterDigest: 'a'.repeat(64), defenderGenome: makeGenome(999, 'fauna', 0.5), defenderPhase: false,
      party: [{ champion: { kind: 'owned-fauna' as const, creatureId, name: 'Fox', genome: makeGenome(7, 'fauna', 0.5), legacyBredLineage: false }, stance: 'balanced' as const }] };
    return applyV5ExtensionWrites(base, [combatOpenEncounterWriteV1({ ...seal, worldKey: first.key, defenderName: 'Guardian', openedAtReceiptOrdinal: 1,
      sealDigest: combatOpenEncounterSealDigestV1(seal as never), decisions: [] } as never)]).extensions;
  };

  it('the landed worlds, each with the deposit list its caller gives for that world', () => {
    let state = createEmptyWorldIdentityState();
    state = setCanonicalWorldName(state, first, 'Amber Reach').state;
    state = recordCanonicalWorldLanding(state, first).state;
    state = setCanonicalWorldName(state, second, 'Violet Haven').state; // named, never landed on
    const extensions = applyV5ExtensionWrites({}, encodeWorldIdentityExtensionWrites(state)).extensions;
    const asked: string[] = [];
    const worlds = arc5MissionWorldsV1(extensions, (world) => { asked.push(world.key); return ['Fe', 'Cu']; });
    expect(worlds).toEqual([{ worldKey: first.key, worldName: 'Amber Reach', deposits: ['Fe', 'Cu'] }]);
    expect(asked).toEqual([first.key]);
    // Another list from the caller is another list here: nothing of the deposits is decided inside.
    expect(arc5MissionWorldsV1(extensions, () => ['Xe'])[0]!.deposits).toEqual(['Xe']);
    expect(arc5MissionWorldsV1(extensions, () => [])[0]!.deposits).toEqual([]);
    // A world whose list cannot be had still stands, with nothing to prospect.
    expect(arc5MissionWorldsV1(extensions, () => { throw new Error('no rules'); })).toEqual([{ worldKey: first.key, worldName: 'Amber Reach', deposits: [] }]);
    // An unnamed landed world is called by its seed.
    const both = recordCanonicalWorldLanding(createEmptyWorldIdentityState(), second).state;
    expect(arc5MissionWorldsV1(applyV5ExtensionWrites({}, encodeWorldIdentityExtensionWrites(both)).extensions, () => [])[0]!.worldName).toBe('World 488332735');
    // No world record: nowhere to go.
    expect(arc5MissionWorldsV1({}, () => ['Fe'])).toEqual([]);
  });

  it('one gate asked of many sends answers each as a gate of its own would, and asks each world its deposits once', () => {
    let landed = recordCanonicalWorldLanding(setCanonicalWorldName(createEmptyWorldIdentityState(), first, 'Amber Reach').state, first).state;
    landed = recordCanonicalWorldLanding(landed, second).state;
    const worlds = applyV5ExtensionWrites({}, encodeWorldIdentityExtensionWrites(landed)).extensions;
    const one = away({ creatureId: 'creature:owl' }), two = away({ missionId: 'mission:42', creatureId: 'creature:elk' });
    const home = { genome: {}, assignment: null, hurt: null, bond: null };
    const creatures = [home, null, { ...home, hurt: 0.3 }, { ...home, genome: { exhibit: true } }, { ...home, assignment: { kind: 'mission', missionId: 'mission:41' } }];
    const saves: V5Extensions[] = [worlds, {}, stored({ active: [one], log: [] }, worlds), stored({ active: [one, two], log: [] }, worlds),
      { ...worlds, player: { ...worlds.player, ...raw({ ...body(STATE), extra: 1 }).player } }, fightOver(worlds, 'creature:fox')];
    const depositsOf = (address: CanonicalCF1WorldAddress): readonly string[] => address.key === first.key ? ['Fe'] : [];
    let answers = 0;
    const seen = new Set<string | null>();
    for (const extensions of saves) {
      const asked: string[] = [];
      const gate = arc5MissionDispatchGateV1(extensions, (address) => { asked.push(address.key); return depositsOf(address); });
      for (const creature of creatures) for (const type of ['prospect', 'survey', 'forage']) for (const length of ['short', 'long', 'endless'])
        for (const worldKey of [first.key, second.key, 'cf1:nowhere', 7]) for (const activePlayMs of [1_000, 1.5, MAX_ACTIVE_PLAY_MS]) {
          const ask = { creatureId: 'creature:fox', creature, type, length, worldKey, activePlayMs } as never;
          const answer = gate(ask);
          expect(answer, JSON.stringify(ask)).toBe(arc5MissionDispatchRefusalV1({ ...(ask as object), extensions, depositsOf } as never));
          seen.add(answer); answers++;
        }
      // However many sends were asked, each world landed on was asked its deposits once at most.
      expect(asked.length, String(saves.indexOf(extensions))).toBeLessThanOrEqual(2);
      expect(new Set(asked).size).toBe(asked.length);
    }
    expect(answers).toBe(6 * 5 * 3 * 3 * 4 * 3);
    // The companion asked for above is the one the open fight holds, so on that save no other reason is reached; the
    // other saves reach the rest.
    expect([...seen].map(String).sort()).toEqual(['bond-too-low', 'clock-exhausted', 'creature-assigned', 'creature-exhibit', 'creature-injured', 'creature-not-found',
      'held-by-command-fight', 'input-invalid', 'missions-protected', 'null', 'slots-full', 'world-has-no-deposits', 'world-not-landed']);
    // One gate over a save with a Command fight open, asked of two companions in turn: the fighter is held each time
    // it is asked, the other goes, and the answer for one is never given for the other.
    const open = arc5MissionDispatchGateV1(fightOver(worlds, 'creature:fox'), depositsOf);
    const askOf = (creatureId: string) => open({ creatureId, creature: home as never, type: 'survey', length: 'short', worldKey: first.key, activePlayMs: 1_000 });
    expect(['creature:fox', 'creature:owl', 'creature:fox', 'creature:owl'].map(askOf)).toEqual(['held-by-command-fight', null, 'held-by-command-fight', null]);
    const other = arc5MissionDispatchGateV1(fightOver(worlds, 'creature:fox'), depositsOf);
    expect(['creature:owl', 'creature:fox'].map((creatureId) => other({ creatureId, creature: home as never, type: 'survey', length: 'short', worldKey: first.key, activePlayMs: 1_000 })))
      .toEqual([null, 'held-by-command-fight']);
    // A gate that is never asked reads nothing; one asked only what the asking itself refuses asks no world.
    const untouched: string[] = [];
    const idle = arc5MissionDispatchGateV1(worlds, (address) => { untouched.push(address.key); return []; });
    expect(idle({ creatureId: 'creature:fox', creature: home, type: 'forage', length: 'short', worldKey: first.key, activePlayMs: 1_000 } as never)).toBe('input-invalid');
    expect(idle({ creatureId: 'creature:fox', creature: null, type: 'survey', length: 'short', worldKey: first.key, activePlayMs: 1_000 })).toBe('creature-not-found');
    expect(untouched).toEqual([]);
  });

  it('a send is refused for one reason at a time: the record, the slots, the companion, then the world', () => {
    const landed = recordCanonicalWorldLanding(setCanonicalWorldName(createEmptyWorldIdentityState(), first, 'Amber Reach').state, first).state;
    const worlds = applyV5ExtensionWrites({}, encodeWorldIdentityExtensionWrites(landed)).extensions;
    const home = { genome: {}, assignment: null, hurt: null, bond: null };
    const send = (over: Record<string, unknown> = {}) => arc5MissionDispatchRefusalV1({
      extensions: worlds, creatureId: 'creature:fox', creature: home, depositsOf: () => ['Fe'], type: 'prospect', length: 'short', worldKey: first.key, activePlayMs: 1_000, ...over,
    } as never);
    const one = away({ creatureId: 'creature:owl' }), two = away({ missionId: 'mission:42', creatureId: 'creature:elk' });

    // A save with no fight open and no mission away sends.
    expect(send()).toBeNull();
    expect(send({ extensions: stored({ active: [one], log: [] }, worlds) })).toBeNull();
    expect(send({ type: 'forage' })).toBe('input-invalid');
    expect(send({ length: 'endless' })).toBe('input-invalid');
    expect(send({ activePlayMs: 1.5 })).toBe('input-invalid');
    // A world key that is no text is a fault of the asking, not a world not yet landed on.
    expect(send({ worldKey: 7 })).toBe('input-invalid');
    expect(send({ extensions: { ...worlds, player: { ...worlds.player, ...raw({ ...body(STATE), extra: 1 }).player } } })).toBe('missions-protected');
    expect(send({ extensions: stored({ active: [one, two], log: [] }, worlds) })).toBe('slots-full');
    expect(send({ creature: null })).toBe('creature-not-found');
    expect(send({ creature: { ...home, hurt: 0.3 } })).toBe('creature-injured');
    expect(send({ worldKey: second.key })).toBe('world-not-landed');
    expect(send({ depositsOf: () => [] })).toBe('world-has-no-deposits');
    // A Survey needs no deposits.
    expect(send({ depositsOf: () => [], type: 'survey' })).toBeNull();

    // A Command fight left open holds its fighters: the companion in it is not sent, another is.
    const fight = (creatureId: string): V5Extensions => fightOver(worlds, creatureId);
    // The control: the fight record made here is a sound one, read as holding exactly that fighter.
    expect(combatOpenEncounterMemberIdsV1(fight('creature:fox'))).toEqual(['creature:fox']);
    expect(send({ extensions: fight('creature:fox') })).toBe('held-by-command-fight');
    expect(send({ extensions: fight('creature:owl') })).toBeNull();
    // A fight closed again holds nobody.
    expect(send({ extensions: applyV5ExtensionWrites(fight('creature:fox'), [combatOpenEncounterWriteV1(null)]).extensions })).toBeNull();
    // A fight record that cannot be read holds everybody: it is never read as "no fight".
    const damagedFight = { ...worlds, player: { ...worlds.player, [COMBAT_OPEN_ENCOUNTER_NAMESPACE_V1]: { version: 1, json: '{"open":7}' } } };
    expect(combatOpenEncounterMemberIdsV1(damagedFight)).toBeNull();
    expect(send({ extensions: damagedFight })).toBe('held-by-command-fight');
    expect(send({ extensions: { ...worlds, player: { ...worlds.player, [COMBAT_OPEN_ENCOUNTER_NAMESPACE_V1]: { version: 2, json: '{}' } } } })).toBe('held-by-command-fight');
    // The fight is told before a companion the Compendium does not hold, and after full slots.
    expect(send({ extensions: fight('creature:fox'), creature: null })).toBe('held-by-command-fight');
    expect(send({ extensions: stored({ active: [one, two], log: [] }, fight('creature:fox')) })).toBe('slots-full');

    // The order: full slots are told before a hurt companion, a hurt companion before a world not landed on.
    expect(send({ extensions: stored({ active: [one, two], log: [] }, worlds), creature: { ...home, hurt: 0.3 }, worldKey: second.key })).toBe('slots-full');
    expect(send({ creature: { ...home, hurt: 0.3 }, worldKey: second.key })).toBe('creature-injured');
  });
});
