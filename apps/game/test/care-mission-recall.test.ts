// A mission recalled, by Dakk's decision D13 (2026-09-25; BREEDING_AND_SHARING.md, "missions"): the companion
// comes home as it left, with nothing. Also here: a mission whose companion is gone, and a mission carried through
// a backup. The legacy game has no missions; the rules are the painted port's, settled by Dakk on 2026-12-03.
import { describe, expect, it } from 'vitest';
import { createSessionRNG } from '@cf/domain-sessionrng';
import {
  ARC5_MISSIONS_NAMESPACE_V1, arc5MissionClaimRefusalV1, arc5MissionDispatchRefusalV1, arc5MissionsWriteV1, readArc5MissionsV1,
  type Arc5MissionLogRowV1, type SaveStateV2,
} from '@cf/persistence';
import {
  MISSION_RECALL_ACTION, companionLock, missionClaimRefusalV1, settleMissionClaimV1, settleMissionRecallV1,
  type CareAuthority, type CareCommitted, type CareDoor, type CareTransaction,
} from '../src/care';
import { checkRestoreText, createBackupText, restoreBackup } from '../src/protect/index';
import { REGISTRY, replaceExpedition } from '../src/save/index';
import { EARTH } from './capture-support';
import { FAR, bondWith, earthId, heldPage, missionPage, missionSession, plant, worldDeposits, type MissionPage } from './care-support';
import { SOL } from './landing-support';
import { boot, bootedHarness } from './save-loop-support';
import { NOW, dump } from './save-support';

const committed = async <O extends { kind: string }>(outcome: Promise<O>): Promise<Extract<O, { kind: 'committed' }>> => {
  const settled = await outcome;
  if (settled.kind !== 'committed') throw new Error(`the action was ${settled.kind}: ${JSON.stringify(settled).slice(0, 300)}`);
  return settled as Extract<O, { kind: 'committed' }>;
};
const PLATYPUS = earthId(11);
const SECOND = earthId(12);
const MINUTE = 60_000;
const beast = (page: MissionPage, id = PLATYPUS) => page.ownership().creatures.find((row) => `s${String(row.genome.seed)}` === id);
/** A session whose mission would wound and pay: what a recall must not let through. */
const WOUNDING = missionSession((wound) => wound < 0.1);

describe('a recall', () => {
  it('a recall pays nothing, harms nothing and frees the slot', async () => {
    const page = await missionPage({
      activePlayMs: MINUTE, sessionSeed: WOUNDING, held: [heldPage(11, { xp: 10, hurt: 0.1, bond: bondWith(8) }), heldPage(12)],
      change: (state) => { state.essence = 40; state.stats.essenceEarned = 60; state.cargo = [['Fe', 2]]; },
    });
    const bondBefore = beast(page)!.bond;
    expect(bondBefore!.memories).toHaveLength(8);
    const sent = await committed(page.send(PLATYPUS, 'survey', 'standard'));
    const mission = page.missions().active[0]!;
    // What it would have brought: Stardust, experience, a line and a wound.
    expect(mission.sealed).toMatchObject({ stardust: 1, xp: 4, hurt: 0.15 });
    page.playTo(sent.facts.dispatchedAtActivePlayMs + 3 * MINUTE);
    const { state, facts } = await committed(page.recall(mission.missionId));
    expect(page.outcomes.committed.at(-1)!.kind).toBe(MISSION_RECALL_ACTION);
    // Home as it left.
    expect(beast(page)).toMatchObject({ xp: 10, hurt: 0.1, assignment: null });
    expect(beast(page)!.bond).toEqual(bondBefore);
    expect(page.creature(PLATYPUS)!.bond).toMatchObject({ memories: { length: 8 } });
    expect(page.creature(PLATYPUS)).toMatchObject({ xp: 10, hurt: 0.1 });
    expect(page.creature(PLATYPUS)).not.toHaveProperty('assignment');
    expect(page.carrierAgrees()).toBe(true);
    expect(companionLock(beast(page)!, page.runtime.activePlayMs())).toBeNull();
    // Nothing paid.
    expect(state).toMatchObject({ essence: 40, cargo: [['Fe', 2]], stats: { essenceEarned: 60 } });
    // The slot is free, and the Chronicle says recalled and nothing of what was sealed.
    const row: Arc5MissionLogRowV1 = {
      missionId: mission.missionId, creatureId: mission.creatureId, type: 'survey', length: 'standard', worldKey: EARTH.key, worldName: `World ${SOL.earth}`,
      outcome: 'recalled', materials: [], stardust: 0, xp: 0, hurt: 0, loreIndex: null, memento: null, atActivePlayMs: sent.facts.dispatchedAtActivePlayMs + 3 * MINUTE,
    };
    expect(page.missions()).toEqual({ active: [], log: [row] });
    expect(facts).toEqual({ missionId: mission.missionId, speciesId: PLATYPUS, name: 'Platypus', row });
    expect(readArc5MissionsV1((await page.stored()).extensions)).toEqual({ kind: 'loaded', state: page.missions() });
    // A recall takes no random value.
    expect(page.runtime.diagnostics().sessionDraws).toEqual({ 'companion-mission': 3 });
    // A second press, and a claim of the mission recalled, write nothing.
    const before = await dump(page.backend);
    expect(await page.recall(mission.missionId)).toMatchObject({ kind: 'refused', detail: 'mission-not-active' });
    page.playTo(sent.facts.readyAtActivePlayMs);
    expect(await page.claim(mission.missionId)).toMatchObject({ kind: 'refused', detail: 'mission-not-active' });
    expect(await page.recall('mission:999')).toMatchObject({ kind: 'refused', detail: 'mission-not-active' });
    expect(await dump(page.backend)).toEqual(before);
    // It can be sent again at once.
    expect((await page.send(PLATYPUS, 'survey', 'short')).kind).toBe('committed');
  });

  it('a mission that is ready can still be recalled, and then pays nothing', async () => {
    const page = await missionPage({ sessionSeed: WOUNDING, held: [heldPage(11), heldPage(12)] });
    const one = await committed(page.send(PLATYPUS, 'prospect', 'standard'));
    const two = await committed(page.send(SECOND, 'prospect', 'short'));
    page.playTo(one.facts.readyAtActivePlayMs + MINUTE);
    // The claim's gate, asked as a board asks it, answers what a press would: the first is ready, the second not yet.
    const ask = (missionId: string) => missionClaimRefusalV1({ extensions: page.runtime.extensions, state: page.durable(), missionId, activePlayMs: page.runtime.activePlayMs() });
    expect([ask(one.facts.missionId), ask('mission:999')]).toEqual([null, 'mission-not-active']);
    expect(missionClaimRefusalV1({ extensions: page.runtime.extensions, state: page.durable(), missionId: two.facts.missionId, activePlayMs: two.facts.readyAtActivePlayMs - 1 })).toBe('mission-not-ready');
    // A mission that is not away is neither recalled nor claimed, whatever else is: no other mission stands in for it.
    const before = await dump(page.backend);
    expect(await page.recall('mission:999')).toMatchObject({ kind: 'refused', detail: 'mission-not-active' });
    expect(await page.claim('mission:999')).toMatchObject({ kind: 'refused', detail: 'mission-not-active' });
    expect(await dump(page.backend)).toEqual(before);
    const { state } = await committed(page.recall(one.facts.missionId));
    expect(state.cargo).toEqual([]);
    expect(beast(page)).toMatchObject({ xp: null, hurt: null, assignment: null });
    // The other mission is untouched, and still pays.
    expect(page.missions().active.map(({ missionId }) => missionId)).toEqual([two.facts.missionId]);
    expect(beast(page, SECOND)!.assignment).toEqual({ kind: 'mission', missionId: two.facts.missionId });
    expect((await committed(page.claim(two.facts.missionId))).state.cargo.reduce((sum, [, count]) => sum + count, 0)).toBe(3);
  });

  it('a damaged mission record refuses a recall and a claim, and is left as it is', async () => {
    const page = await missionPage({ held: [heldPage(11)] });
    const { facts } = await committed(page.send(PLATYPUS, 'survey', 'short'));
    page.playTo(facts.readyAtActivePlayMs);
    const damaged = { version: 1, json: '{"active":"x","log":[],"schema":"cf-v2-arc5-missions/v1"}' };
    await plant(page, [{ segment: 'player', namespace: ARC5_MISSIONS_NAMESPACE_V1, carrier: damaged }]);
    const before = await dump(page.backend);
    expect(await page.recall(facts.missionId)).toMatchObject({ kind: 'refused', detail: 'missions-protected' });
    expect(await page.claim(facts.missionId)).toMatchObject({ kind: 'refused', detail: 'missions-protected' });
    expect(await dump(page.backend)).toEqual(before);
    expect(page.runtime.extensions.player?.[ARC5_MISSIONS_NAMESPACE_V1]).toEqual(damaged);
  });

  it('the 25th return drops the oldest and the record still reads', async () => {
    const page = await missionPage({ held: [heldPage(11)] });
    const old = (n: number): Arc5MissionLogRowV1 => ({
      missionId: `mission:${1000 + n}`, creatureId: beast(page)!.creatureId, type: 'survey', length: 'short', worldKey: EARTH.key, worldName: 'Earth', outcome: 'returned',
      materials: [], stardust: 0, xp: 2, hurt: 0, loreIndex: 3, memento: null, atActivePlayMs: 0,
    });
    const kept = Array.from({ length: 24 }, (_, index) => old(24 - index));
    await plant(page, [arc5MissionsWriteV1({ active: [], log: kept })]);
    const sent = await committed(page.send(PLATYPUS, 'survey', 'short'));
    const { facts } = await committed(page.recall(sent.facts.missionId));
    const { log } = page.missions();
    expect(log).toHaveLength(24);
    expect(log[0]).toEqual(facts.row);
    expect(log.slice(1)).toEqual(kept.slice(0, 23));
    expect(readArc5MissionsV1((await page.stored()).extensions).kind).toBe('loaded');
  });
});

// The painted port lets a scout that is away on a mission stand at its post, so a strike can take it while its
// mission is open. Until Dakk rules otherwise that rule is the game's; this is what then becomes of the mission.
describe('a mission whose companion is gone', () => {
  /** A session whose first two scans both meet a strike. */
  const strikes = (): number => {
    for (let seed = 1; seed < 5000; seed++) {
      const rng = createSessionRNG(seed);
      if (rng.at('survey.hazard', 0) < 0.2 && rng.at('survey.hazard', 1) < 0.2) return seed;
    }
    throw new Error('no session seed strikes twice');
  };

  it('a mission whose companion has left the Compendium can be recalled and cannot be claimed; the board still reads', async () => {
    const far = FAR();
    const page = await missionPage({
      activePlayMs: MINUTE, sessionSeed: strikes(), held: [heldPage(11, { hurt: 0.29 }), heldPage(12)], scout: PLATYPUS,
      change: (state) => { state.landed = [far.planet.seed]; },
    });
    const sent = await committed(page.send(PLATYPUS, 'prospect', 'short'));
    const gone = beast(page)!.creatureId;
    // Away, it still stands at the post: the first strike wounds it, the second costs it its life.
    expect((await committed(page.scan(far))).facts.scout).toMatchObject({ id: PLATYPUS, lost: false, hurtBefore: 0.29, condition: 'Critical' });
    expect((await committed(page.scan(EARTH))).facts.scout).toMatchObject({ id: PLATYPUS, lost: true });
    expect(beast(page)).toBeUndefined();
    expect(page.creature(PLATYPUS)).toBeNull();
    // Its mission is still in its slot, as sealed.
    expect(page.missions().active).toMatchObject([{ missionId: sent.facts.missionId, creatureId: gone }]);
    page.playTo(sent.facts.readyAtActivePlayMs);
    // What a board asks to offer Claim is the claim's own gate, and it says so before any press: this mission is
    // ready by the record's five reasons alone, and still not to be claimed. Recall is what is left.
    const asked = { extensions: page.runtime.extensions, state: page.durable(), missionId: sent.facts.missionId, activePlayMs: page.runtime.activePlayMs() };
    expect(arc5MissionClaimRefusalV1(asked)).toBeNull();
    expect(missionClaimRefusalV1(asked)).toBe('creature-not-found');
    expect(missionClaimRefusalV1({ ...asked, activePlayMs: sent.facts.readyAtActivePlayMs - 1 })).toBe('mission-not-ready');
    // Nobody is there to bring it home: the claim is refused, and nothing is paid or written.
    const before = await dump(page.backend);
    expect(await page.claim(sent.facts.missionId)).toMatchObject({ kind: 'refused', detail: 'creature-not-found' });
    expect(await dump(page.backend)).toEqual(before);
    expect(page.durable().cargo).toEqual([]);
    // The record still reads, and what a board asks of it still answers: the other companion may go.
    expect(readArc5MissionsV1(page.runtime.extensions).kind).toBe('loaded');
    const other = beast(page, SECOND)!;
    expect(arc5MissionDispatchRefusalV1({
      extensions: page.runtime.extensions, creatureId: other.creatureId, creature: other, depositsOf: worldDeposits, type: 'survey', length: 'short',
      worldKey: EARTH.key, activePlayMs: page.runtime.activePlayMs(),
    })).toBeNull();
    // The recall frees the slot, and the Chronicle says recalled.
    const { state, facts } = await committed(page.recall(sent.facts.missionId));
    expect(facts).toMatchObject({ missionId: sent.facts.missionId, speciesId: null, name: '', row: { outcome: 'recalled', creatureId: gone, materials: [], xp: 0 } });
    expect(page.missions()).toEqual({ active: [], log: [facts.row] });
    expect(state.cargo).toEqual([]);
    expect(state.codex.map(([id]) => id)).toEqual([SECOND]);
    expect(page.carrierAgrees()).toBe(true);
    // Both slots are free again.
    expect((await page.send(SECOND, 'survey', 'short')).kind).toBe('committed');
  });

  it('with two missions away the claim\'s gate answers for the mission asked: the lost companion\'s is refused, the other\'s would pay', async () => {
    const far = FAR();
    const page = await missionPage({
      activePlayMs: MINUTE, sessionSeed: strikes(), held: [heldPage(11, { hurt: 0.29 }), heldPage(12)], scout: PLATYPUS,
      change: (state) => { state.landed = [far.planet.seed]; },
    });
    const lost = await committed(page.send(PLATYPUS, 'prospect', 'short'));
    const kept = await committed(page.send(SECOND, 'survey', 'short'));
    await committed(page.scan(far));
    await committed(page.scan(EARTH));
    expect(beast(page)).toBeUndefined();
    expect(page.missions().active.map((mission) => mission.missionId)).toEqual([lost.facts.missionId, kept.facts.missionId]);
    page.playTo(Math.max(lost.facts.readyAtActivePlayMs, kept.facts.readyAtActivePlayMs));
    const asked = (missionId: string) => missionClaimRefusalV1({ extensions: page.runtime.extensions, state: page.durable(), missionId, activePlayMs: page.runtime.activePlayMs() });
    expect(asked(lost.facts.missionId)).toBe('creature-not-found');
    expect(asked(kept.facts.missionId)).toBeNull();
    // And the presses say the same of each.
    expect(await page.claim(lost.facts.missionId)).toMatchObject({ kind: 'refused', detail: 'creature-not-found' });
    expect((await page.claim(kept.facts.missionId)).kind).toBe('committed');
  });

  it('a companion that holds another assignment than the mission\'s is not brought home by it', async () => {
    // A record and a companion that disagree (only damage makes them): the claim pays nobody; the recall frees
    // the slot and leaves the companion as it is.
    const page = await missionPage({ held: [heldPage(11)] });
    const sent = await committed(page.send(PLATYPUS, 'prospect', 'short'));
    const [mission] = page.missions().active;
    await plant(page, [arc5MissionsWriteV1({ active: [{ ...mission!, missionId: 'mission:77' }], log: [] })]);
    page.playTo(sent.facts.readyAtActivePlayMs);
    const before = await dump(page.backend);
    expect(await page.claim('mission:77')).toMatchObject({ kind: 'refused', detail: 'creature-not-found' });
    expect(await dump(page.backend)).toEqual(before);
    expect((await committed(page.recall('mission:77'))).facts).toMatchObject({ speciesId: null });
    expect(page.missions().active).toEqual([]);
    expect(beast(page)!.assignment).toEqual({ kind: 'mission', missionId: sent.facts.missionId });
  });
});

describe('a mission and the save around it', () => {
  it('a backup made with a mission away restores with it away', async () => {
    const first = await missionPage({ activePlayMs: MINUTE, held: [heldPage(11, { xp: 10 })] });
    const sent = await committed(first.send(PLATYPUS, 'prospect', 'standard'));
    const record = first.missions();
    await first.loop.flush();
    const text = createBackupText({ state: first.live, extensions: first.runtime.extensions, registry: REGISTRY, wallNow: NOW });
    // Another device, with an expedition of its own and nothing away.
    const other = await bootedHarness();
    expect(readArc5MissionsV1(other.runtime.extensions)).toEqual({ kind: 'loaded', state: { active: [], log: [] } });
    const check = checkRestoreText(text, REGISTRY, NOW);
    if (check.kind !== 'ok') throw new Error(check.kind);
    const replace = { runtime: other.runtime, gate: other.gate, settle: (): Promise<void> => other.loop.flush(), reload: (): void => undefined };
    expect(await restoreBackup({ replaceExpedition: (operations) => replaceExpedition(replace, operations) }, check)).toBe('restored');
    const restored = await boot(other.backend);
    expect(readArc5MissionsV1(restored.extensions)).toEqual({ kind: 'loaded', state: record });
    expect(restored.state.codex.find(([id]) => id === PLATYPUS)?.[1].g.assignment).toEqual({ kind: 'mission', missionId: sent.facts.missionId });
    // Reopened there, it is still away by the clock of play the backup carried; at its boundary it pays what was sealed.
    const page = await bootedHarness(other.backend, 'document-c');
    expect(page.runtime.activePlayMs()).toBeLessThan(sent.facts.readyAtActivePlayMs);
    expect(await settleMissionClaimV1({ door: page.loop }, { missionId: sent.facts.missionId, codecNow: NOW })).toMatchObject({ kind: 'refused', detail: 'mission-not-ready' });
    page.time.advance(sent.facts.readyAtActivePlayMs - page.runtime.activePlayMs());
    const claim = await committed(settleMissionClaimV1({ door: page.loop }, { missionId: sent.facts.missionId, codecNow: NOW }));
    expect(claim.state.cargo).toEqual(record.active[0]!.sealed.materials);
    expect(claim.facts).toMatchObject({ speciesId: PLATYPUS, xpAfter: 14 });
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

  it('a recall whose stored state or record is not the staged one is not called committed', async () => {
    const cases: Array<[string, (sent: string) => Lie]> = [
      ['assignment', (sent) => (answer) => {
        const state = { ...answer.state, codex: answer.state.codex.map(([id, entry]) => [id, { ...entry, g: { ...entry.g, assignment: { kind: 'mission', missionId: sent } } }]) } as SaveStateV2;
        return { ...answer, state, saved: { ...answer.saved, canonicalState: state } } as CareCommitted;
      }],
      ['mission-record', () => (answer) => {
        const player = answer.saved.extensions.player!;
        const carrier = player[ARC5_MISSIONS_NAMESPACE_V1]!;
        const json = carrier.json.replace('"outcome":"recalled"', '"outcome":"returned"');
        return { ...answer, saved: { ...answer.saved, extensions: { ...answer.saved.extensions, player: { ...player, [ARC5_MISSIONS_NAMESPACE_V1]: { ...carrier, json } } } } } as CareCommitted;
      }],
      ['mission-record', () => (answer) => {
        const { [ARC5_MISSIONS_NAMESPACE_V1]: _carrier, ...player } = answer.saved.extensions.player!;
        return { ...answer, saved: { ...answer.saved, extensions: { ...answer.saved.extensions, player } } } as CareCommitted;
      }],
    ];
    for (const [missing, lie] of cases) {
      const page = await missionPage({ held: [heldPage(11)] });
      const sent = await committed(page.send(PLATYPUS, 'survey', 'short'));
      expect(await settleMissionRecallV1({ door: lyingDoor(page, lie(sent.facts.missionId)) }, { missionId: sent.facts.missionId, codecNow: NOW }), missing)
        .toMatchObject({ kind: 'committed-convergence', detail: `postcommit:${missing}` });
    }
    const honest = await missionPage({ held: [heldPage(11)] });
    const sent = await committed(honest.send(PLATYPUS, 'survey', 'short'));
    expect(await settleMissionRecallV1({ door: lyingDoor(honest, (answer) => answer) }, { missionId: sent.facts.missionId, codecNow: NOW })).toMatchObject({ kind: 'committed' });
  });
});
