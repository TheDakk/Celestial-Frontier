// A companion sent on a field mission, by Dakk's decision D13 (2026-09-25; BREEDING_AND_SHARING.md, "missions").
// The legacy game has no missions; the rules and numbers are the painted port's, settled by Dakk on 2026-12-03.
import { describe, expect, it } from 'vitest';
import { canonicalJson, sha256Hex } from '@cf/domain-acquisition';
import { scoutStandsV1 } from '@cf/domain-acquisition/companion-availability';
import { sealCompanionMissionV1 } from '@cf/domain-acquisition/missions-internal';
import { makeGenome } from '@cf/domain-genome';
import { MAX_ACTIVE_PLAY_MS } from '@cf/domain-progression';
import { createSessionRNG } from '@cf/domain-sessionrng';
import {
  ARC5_MISSIONS_NAMESPACE_V1, COMBAT_OPEN_ENCOUNTER_NAMESPACE_V1, combatOpenEncounterSealDigestV1, combatOpenEncounterWriteV1, readArc5MissionsV1,
  type SaveStateV2, type V5ExtensionWrite,
} from '@cf/persistence';
import {
  MISSION_SEND_ACTION, companionLock, settleMissionSendV1,
  type CareAuthority, type CareCommitted, type CareDoor, type CareTransaction,
} from '../src/care';
import { EARTH } from './capture-support';
import { bondWith, earthId, heldPage, missionPage, plant, worldDeposits, type MissionPage } from './care-support';
import { SOL, solWorld } from './landing-support';
import { bootedHarness } from './save-loop-support';
import { NOW, dump } from './save-support';

const committed = async <O extends { kind: string }>(outcome: Promise<O>): Promise<Extract<O, { kind: 'committed' }>> => {
  const settled = await outcome;
  if (settled.kind !== 'committed') throw new Error(`the action was ${settled.kind}: ${JSON.stringify(settled).slice(0, 300)}`);
  return settled as Extract<O, { kind: 'committed' }>;
};
const PLATYPUS = earthId(11);
const SECOND = earthId(12);
const THIRD = earthId(13);
const PERSIMMON = earthId(0);
const MINUTE = 60_000;
const SEED = 0xC4A7_0002;
const beast = (page: MissionPage, id = PLATYPUS) => page.ownership().creatures.find((row) => `s${String(row.genome.seed)}` === id)!;
const draws = (seed: number, from = 0): [number, number, number] => {
  const rng = createSessionRNG(seed);
  return [rng.at('companion-mission', from), rng.at('companion-mission', from + 1), rng.at('companion-mission', from + 2)];
};
const missionDraws = (page: MissionPage): number => (page.runtime.diagnostics().sessionDraws as Record<string, number>)['companion-mission'] ?? 0;
/** The send is refused with this word, and nothing at all is written: no row, no receipt, no random value taken. */
async function refusedWhole(page: MissionPage, send: () => Promise<{ kind: string }>, detail: string): Promise<void> {
  const before = await dump(page.backend);
  const drawn = missionDraws(page);
  expect(await send()).toMatchObject({ kind: 'refused', detail });
  expect(await dump(page.backend), detail).toEqual(before);
  expect(missionDraws(page), detail).toBe(drawn);
}

describe('a send', () => {
  it('a send seals its result and holds the companion; the stored record and the stored companion agree', async () => {
    const page = await missionPage({ activePlayMs: MINUTE, sessionSeed: SEED, held: [heldPage(11, { xp: 10 }), heldPage(12)] });
    const receiptsBefore = (await page.receipts()).length;
    const { state, facts } = await committed(page.send(PLATYPUS, 'prospect', 'standard'));
    const at = facts.dispatchedAtActivePlayMs;
    const { receiptOrdinal } = page.outcomes.committed.at(-1)!;
    expect(page.outcomes.committed.at(-1)!.kind).toBe(MISSION_SEND_ACTION);
    expect(at).toBe(page.runtime.activePlayMs());
    expect(at).toBeGreaterThanOrEqual(MINUTE);
    // The whole result is the three values of the one domain, drawn at the send and sealed with the mission.
    const sealed = sealCompanionMissionV1({ type: 'prospect', length: 'standard', bond: null, deposits: worldDeposits(EARTH), draws: draws(SEED) });
    expect(sealed.materials.reduce((sum, [, count]) => sum + count, 0)).toBe(sealed.hurt > 0 ? 4 : 8);
    expect(page.missions()).toEqual({
      active: [{
        missionId: `mission:${receiptOrdinal}`, creatureId: beast(page).creatureId, type: 'prospect', length: 'standard', worldKey: EARTH.key, worldName: `World ${SOL.earth}`,
        dispatchedAtActivePlayMs: at, readyAtActivePlayMs: at + 25 * MINUTE, sealed,
      }],
      log: [],
    });
    expect(page.runtime.diagnostics().sessionDraws).toEqual({ 'companion-mission': 3 });
    expect(await page.receipts()).toHaveLength(receiptsBefore + 1);
    // The companion is held by that mission, in the carrier and on its Compendium page alike.
    const assignment = { kind: 'mission', missionId: `mission:${receiptOrdinal}` };
    expect(beast(page)).toMatchObject({ assignment, xp: 10, hurt: null });
    expect(state.codex.find(([id]) => id === PLATYPUS)?.[1].g.assignment).toEqual(assignment);
    expect(page.carrierAgrees()).toBe(true);
    expect(companionLock(beast(page), at)).toBe('away');
    expect(companionLock(beast(page), at + 365 * 24 * 60 * MINUTE)).toBe('away');
    // Nothing is paid at the send.
    expect(state).toMatchObject({ cargo: [], essence: 0 });
    // What the press answers: when it returns, and nothing of what it will bring.
    expect(facts).toEqual({
      speciesId: PLATYPUS, creatureId: beast(page).creatureId, name: 'Platypus', missionId: `mission:${receiptOrdinal}`, type: 'prospect', length: 'standard',
      minutes: 25, worldKey: EARTH.key, worldName: `World ${SOL.earth}`, dispatchedAtActivePlayMs: at, readyAtActivePlayMs: at + 25 * MINUTE,
      sealDigest: sha256Hex(canonicalJson(sealed as never)),
    });
    // What storage holds reads back the same.
    const stored = await page.stored();
    expect(readArc5MissionsV1(stored.extensions)).toEqual({ kind: 'loaded', state: page.missions() });
    expect(stored.state.codex.find(([id]) => id === PLATYPUS)?.[1].g.assignment).toEqual(assignment);
  });

  it('the same send after a reload carries the same sealed result', async () => {
    const first = await missionPage({ activePlayMs: MINUTE, sessionSeed: SEED, held: [heldPage(11), heldPage(12)] });
    const sent = await committed(first.send(PLATYPUS, 'survey', 'standard'));
    const record = first.missions();
    await first.runtime.release();
    // Another page opens the same save: the mission is as it was sealed, and the clock of play where it stood.
    const second = await bootedHarness(first.backend, 'document-b');
    expect(readArc5MissionsV1(second.runtime.extensions)).toEqual({ kind: 'loaded', state: record });
    expect(second.runtime.activePlayMs()).toBeLessThan(sent.facts.readyAtActivePlayMs);
    // The same press again rolls nothing: the companion is away.
    const before = await dump(second.backend);
    expect(await settleMissionSendV1({ door: second.loop, depositsOf: worldDeposits }, { speciesId: PLATYPUS, type: 'survey', length: 'standard', worldKey: EARTH.key, codecNow: NOW }))
      .toMatchObject({ kind: 'refused', detail: 'creature-assigned' });
    expect(await dump(second.backend)).toEqual(before);
    expect(readArc5MissionsV1(second.runtime.extensions)).toEqual({ kind: 'loaded', state: record });
    // The next send takes the next three values, never the first three again.
    const next = await settleMissionSendV1({ door: second.loop, depositsOf: worldDeposits }, { speciesId: SECOND, type: 'survey', length: 'standard', worldKey: EARTH.key, codecNow: NOW });
    expect(next.kind).toBe('committed');
    const after = readArc5MissionsV1(second.runtime.extensions);
    expect(after.kind === 'loaded' && after.state.active[0]).toEqual(record.active[0]);
    expect(after.kind === 'loaded' && after.state.active[1]!.sealed)
      .toEqual(sealCompanionMissionV1({ type: 'survey', length: 'standard', bond: null, deposits: worldDeposits(EARTH), draws: draws(SEED, 3) }));
    // The same expedition played the same way seals the same result.
    const twin = await missionPage({ activePlayMs: MINUTE, sessionSeed: SEED, held: [heldPage(11), heldPage(12)] });
    await committed(twin.send(PLATYPUS, 'survey', 'standard'));
    expect(twin.missions().active[0]!.sealed).toEqual(record.active[0]!.sealed);
  });

  it('a third send is refused: both slots in use', async () => {
    const page = await missionPage({ held: [heldPage(11), heldPage(12), heldPage(13)] });
    await committed(page.send(PLATYPUS, 'prospect', 'short'));
    await committed(page.send(SECOND, 'survey', 'short'));
    await refusedWhole(page, () => page.send(THIRD, 'survey', 'short'), 'slots-full');
    expect(page.missions().active.map(({ creatureId }) => creatureId)).toEqual([beast(page).creatureId, beast(page, SECOND).creatureId]);
    expect(beast(page, THIRD).assignment).toBeNull();
    expect(missionDraws(page)).toBe(6);
    // A slot freed is a slot to send into.
    await committed(page.recall(page.missions().active[0]!.missionId));
    await committed(page.send(THIRD, 'survey', 'short'));
    expect(page.missions().active).toHaveLength(2);
  });
});

describe('a send refused writes nothing', () => {
  it('already resting', async () => {
    const page = await missionPage({ held: [heldPage(11, { hurt: 0.2 })] });
    const rest = await committed(page.rest(PLATYPUS));
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short'), 'creature-assigned');
    // At the Rest's boundary it is free, and goes.
    page.playTo(rest.facts.readyAtActivePlayMs - 1);
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short'), 'creature-assigned');
    page.playTo(rest.facts.readyAtActivePlayMs);
    await committed(page.send(PLATYPUS, 'survey', 'short'));
  });

  it('already away', async () => {
    const page = await missionPage({ held: [heldPage(11)] });
    await committed(page.send(PLATYPUS, 'survey', 'short'));
    await refusedWhole(page, () => page.send(PLATYPUS, 'prospect', 'short'), 'creature-assigned');
    expect(page.missions().active).toHaveLength(1);
  });

  it('recovering', async () => {
    const page = await missionPage({ held: [heldPage(11, { assignment: { kind: 'recovery', readyAtActivePlayMs: 1_000_000_000 } }), heldPage(12)] });
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short'), 'creature-assigned');
    await committed(page.send(SECOND, 'survey', 'short'));
  });

  it('Injured or worse', async () => {
    const page = await missionPage({ held: [heldPage(11, { hurt: 0.3 }), heldPage(12, { hurt: 0.29 })] });
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short'), 'creature-injured');
    // A bruise goes.
    await committed(page.send(SECOND, 'survey', 'short'));
  });

  it('Long below Trusted', async () => {
    const page = await missionPage({ held: [heldPage(11, { bond: bondWith(7) }), heldPage(12, { bond: bondWith(8) })] });
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'long'), 'bond-too-low');
    // Standard asks no bond; Long goes at Trusted, eight memories.
    await committed(page.send(PLATYPUS, 'survey', 'standard'));
    expect((await committed(page.send(SECOND, 'survey', 'long'))).facts.minutes).toBe(60);
  });

  it('an exhibit', async () => {
    const page = await missionPage({ held: [heldPage(11, { exhibit: true })] });
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short'), 'creature-exhibit');
  });

  it('a plant, and a species the Compendium does not hold', async () => {
    const page = await missionPage({ held: [heldPage(11), heldPage(0)] });
    await refusedWhole(page, () => page.send(PERSIMMON, 'survey', 'short'), 'creature-not-found');
    await refusedWhole(page, () => page.send(earthId(14), 'survey', 'short'), 'creature-not-found');
  });

  it('a world not landed on', async () => {
    const page = await missionPage({ held: [heldPage(11)] });
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short', solWorld(SOL.mars).key), 'world-not-landed');
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short', 'no such world'), 'world-not-landed');
    // The legacy list of seeds stood on is not the list missions read: a world is landed on when its record says so.
    const seeds = await missionPage({ held: [heldPage(11)], landedOn: [], change: (state) => { state.landed = [SOL.earth]; } });
    await refusedWhole(seeds, () => seeds.send(PLATYPUS, 'survey', 'short'), 'world-not-landed');
  });

  it('Prospect where nothing can be mined', async () => {
    const page = await missionPage({ held: [heldPage(11)], depositsOf: (address) => address.key === EARTH.key ? [] : worldDeposits(address) });
    await refusedWhole(page, () => page.send(PLATYPUS, 'prospect', 'short'), 'world-has-no-deposits');
    // A world whose list cannot be had has nothing to prospect either.
    const broken = await missionPage({ held: [heldPage(11)], depositsOf: () => { throw new Error('no rules'); } });
    await refusedWhole(broken, () => broken.send(PLATYPUS, 'prospect', 'short'), 'world-has-no-deposits');
    // A Survey needs no deposits.
    await committed(page.send(PLATYPUS, 'survey', 'short'));
    // The control: Earth, by the game's own rules, can be prospected.
    expect(worldDeposits(EARTH).length).toBeGreaterThan(0);
  });

  it('the play clock cannot hold it', async () => {
    const late = await missionPage({ activePlayMs: MAX_ACTIVE_PLAY_MS - 20 * MINUTE, held: [heldPage(11)] });
    await refusedWhole(late, () => late.send(PLATYPUS, 'survey', 'standard'), 'clock-exhausted');
    // Ten minutes still fit.
    expect(late.runtime.activePlayMs() + 10 * MINUTE).toBeLessThanOrEqual(MAX_ACTIVE_PLAY_MS);
    await committed(late.send(PLATYPUS, 'survey', 'short'));
  });

  it('a damaged mission record', async () => {
    const page = await missionPage({ held: [heldPage(11)] });
    const damaged: V5ExtensionWrite = { segment: 'player', namespace: ARC5_MISSIONS_NAMESPACE_V1, carrier: { version: 1, json: '{"active":"x","log":[],"schema":"cf-v2-arc5-missions/v1"}' } };
    await plant(page, [damaged]);
    expect(readArc5MissionsV1(page.runtime.extensions)).toEqual({ kind: 'protected', reason: 'corrupt' });
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short'), 'missions-protected');
    // The damaged bytes are still there: never written over as if nothing were away.
    expect(page.runtime.extensions.player?.[ARC5_MISSIONS_NAMESPACE_V1]).toEqual(damaged.carrier);
    // A record of a newer build is kept the same way.
    const newer = await missionPage({ held: [heldPage(11)] });
    await plant(newer, [{ ...damaged, carrier: { version: 2, json: '{}' } }]);
    await refusedWhole(newer, () => newer.send(PLATYPUS, 'survey', 'short'), 'missions-protected');
  });

  it('held by an open Command fight', async () => {
    const page = await missionPage({ held: [heldPage(11), heldPage(12)] });
    const fight = (creatureId: string): V5ExtensionWrite => {
      const seal = { battleId: 'battle:1', encounterDigest: 'a'.repeat(64), defenderGenome: makeGenome(999, 'fauna', 0.5), defenderPhase: false,
        party: [{ champion: { kind: 'owned-fauna' as const, creatureId, name: 'Platypus', genome: makeGenome(7, 'fauna', 0.5), legacyBredLineage: false }, stance: 'balanced' as const }] };
      return combatOpenEncounterWriteV1({ ...seal, worldKey: EARTH.key, defenderName: 'Guardian', openedAtReceiptOrdinal: 1,
        sealDigest: combatOpenEncounterSealDigestV1(seal as never), decisions: [] } as never);
    };
    await plant(page, [fight(beast(page).creatureId)]);
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short'), 'held-by-command-fight');
    // The companion beside it is not in the fight, and goes; the fight closed, the fighter goes too.
    await committed(page.send(SECOND, 'survey', 'short'));
    await plant(page, [combatOpenEncounterWriteV1(null)]);
    await committed(page.send(PLATYPUS, 'survey', 'short'));
    // A fight record that cannot be read holds everybody: it is never read as "no fight".
    const damaged = await missionPage({ held: [heldPage(11)] });
    await plant(damaged, [{ segment: 'player', namespace: COMBAT_OPEN_ENCOUNTER_NAMESPACE_V1, carrier: { version: 1, json: '{"open":7}' } }]);
    await refusedWhole(damaged, () => damaged.send(PLATYPUS, 'survey', 'short'), 'held-by-command-fight');
  });

  it('a send that names no mission, no length or no world', async () => {
    const page = await missionPage({ held: [heldPage(11)] });
    await refusedWhole(page, () => page.send(PLATYPUS, 'forage' as never, 'short'), 'input-invalid');
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'endless' as never), 'input-invalid');
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short', 7 as never), 'input-invalid');
  });

  it('a result the mission record could not hold is refused before it is written, in the game\'s own word', async () => {
    // A material name longer than the record keeps: the write itself would refuse it.
    const page = await missionPage({ held: [heldPage(11)], depositsOf: () => ['x'.repeat(65)] });
    await refusedWhole(page, () => page.send(PLATYPUS, 'prospect', 'short'), 'input-invalid');
    // At the limit it is written and reads back.
    const edge = await missionPage({ held: [heldPage(11)], depositsOf: () => ['x'.repeat(64)] });
    await committed(edge.send(PLATYPUS, 'prospect', 'short'));
    expect(edge.missions().active[0]!.sealed.materials).toEqual([['x'.repeat(64), 3]]);
  });

  it('the refusals are told in the painted port\'s order: the slots, the companion, then the world', async () => {
    const page = await missionPage({ held: [heldPage(11, { hurt: 0.3 }), heldPage(12), heldPage(13)] });
    const mars = solWorld(SOL.mars).key;
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short', mars), 'creature-injured');
    await committed(page.send(SECOND, 'survey', 'short'));
    await committed(page.send(THIRD, 'survey', 'short'));
    await refusedWhole(page, () => page.send(PLATYPUS, 'survey', 'short', mars), 'slots-full');
  });
});

describe('while a companion is away', () => {
  it('a companion away is refused Feed, Mend and Rest', async () => {
    const page = await missionPage({ held: [heldPage(11, { hurt: 0.2 }), heldPage(0), heldPage(1)], scout: PLATYPUS });
    const { facts } = await committed(page.send(PLATYPUS, 'survey', 'short'));
    const before = await dump(page.backend);
    expect(await page.feed(PLATYPUS, PERSIMMON)).toMatchObject({ kind: 'refused', detail: 'away' });
    expect(await page.mend(PLATYPUS)).toMatchObject({ kind: 'refused', detail: 'away' });
    expect(await page.rest(PLATYPUS)).toMatchObject({ kind: 'refused', detail: 'away' });
    // Ready is not home: until it is claimed or recalled it is still away.
    page.playTo(facts.readyAtActivePlayMs + MINUTE);
    expect(await page.feed(PLATYPUS, PERSIMMON)).toMatchObject({ kind: 'refused', detail: 'away' });
    expect(await dump(page.backend)).toEqual(before);
    expect(beast(page)).toMatchObject({ hurt: 0.2, fed: null });
    // The painted port's rule: a scout away on a mission still stands at its post, and Rename and Scout still work.
    expect(scoutStandsV1(beast(page), page.runtime.activePlayMs())).toBe(true);
    expect((await committed(page.rename(PLATYPUS, 'Wanderer'))).facts).toMatchObject({ speciesId: PLATYPUS });
    expect((await committed(page.scout(PLATYPUS))).facts).toMatchObject({ scoutAfter: null });
    expect(beast(page).assignment).toEqual({ kind: 'mission', missionId: facts.missionId });
    // Home again, it is fed.
    await committed(page.recall(facts.missionId));
    expect((await committed(page.feed(PLATYPUS, PERSIMMON))).kind).toBe('committed');
  });
});

describe('the check after storage', () => {
  type Lie = (committed: CareCommitted) => CareCommitted;
  function lyingDoor(page: MissionPage, lie: Lie): CareDoor {
    const changed = (answer: CareTransaction): CareTransaction => answer.kind === 'committed' ? lie(answer) : answer;
    return {
      settle: (kind, commit) => page.loop.settle(kind, (runtime: CareAuthority, durable: SaveStateV2) => commit({
        get extensions() { return runtime.extensions; },
        commitAction: async (input) => changed(await runtime.commitAction(input)),
        commitMultiOutcome: async (input) => changed(await runtime.commitMultiOutcome(input)),
      }, durable)),
    };
  }
  const record = (change: (json: string) => string | null): Lie => (answer) => {
    const { [ARC5_MISSIONS_NAMESPACE_V1]: carrier, ...others } = answer.saved.extensions.player!;
    const json = change(carrier!.json);
    return { ...answer, saved: { ...answer.saved, extensions: { ...answer.saved.extensions, player: json === null ? others : { ...others, [ARC5_MISSIONS_NAMESPACE_V1]: { ...carrier!, json } } } } } as CareCommitted;
  };
  const page11 = (change: (g: Record<string, unknown>) => Record<string, unknown>): Lie => (answer) => {
    const state = { ...answer.state, codex: answer.state.codex.map(([id, entry]) => [id, id === PLATYPUS ? { ...entry, g: change(entry.g) } : entry]) } as SaveStateV2;
    return { ...answer, state, saved: { ...answer.saved, canonicalState: state } } as CareCommitted;
  };

  it('after storage the check fails when the stored record is not what was staged', async () => {
    const cases: Array<[string, Lie]> = [
      ['mission-record', record(() => null)],
      ['mission-record', record(() => '{"active":[],"log":[],"schema":"cf-v2-arc5-missions/v1"}')],
      // Another result than the one sealed, in a record that still reads.
      ['mission-record', record((json) => json.replace('"xp":2', '"xp":4'))],
      ['mission-record', record((json) => json.replace('"type":"survey"', '"type":"prospect"'))],
      ['assignment', page11(({ assignment: _assignment, ...g }) => g)],
      ['assignment', page11((g) => ({ ...g, assignment: { kind: 'mission', missionId: 'mission:999999' } }))],
    ];
    for (const [missing, lie] of cases) {
      const page = await missionPage({ held: [heldPage(11)] });
      expect(await settleMissionSendV1({ door: lyingDoor(page, lie), depositsOf: worldDeposits }, { speciesId: PLATYPUS, type: 'survey', length: 'short', worldKey: EARTH.key, codecNow: NOW }), missing)
        .toMatchObject({ kind: 'committed-convergence', detail: `postcommit:${missing}` });
    }
    const honest = await missionPage({ held: [heldPage(11)] });
    expect(await settleMissionSendV1({ door: lyingDoor(honest, (answer) => answer), depositsOf: worldDeposits }, { speciesId: PLATYPUS, type: 'survey', length: 'short', worldKey: EARTH.key, codecNow: NOW }))
      .toMatchObject({ kind: 'committed' });
  });
});
