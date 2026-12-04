// A mission claimed, by Dakk's decision D13 (2026-09-25; BREEDING_AND_SHARING.md, "missions"): the claim pays
// exactly what the send sealed, once. The legacy game has no missions; the rules and numbers are the painted
// port's, settled by Dakk on 2026-12-03.
import { describe, expect, it } from 'vitest';
import { canonicalJson } from '@cf/domain-acquisition';
import { COMPANION_XP_MAX_V1 } from '@cf/domain-acquisition/companion-care';
import { sealCompanionMissionV1 } from '@cf/domain-acquisition/missions-internal';
import { createSessionRNG } from '@cf/domain-sessionrng';
import {
  ARC5_MISSIONS_NAMESPACE_V1, arc5MissionsWriteV1, readArc5MissionsV1,
  type Arc5MissionLogRowV1, type SaveStateV2,
} from '@cf/persistence';
import {
  MISSION_CLAIM_ACTION, companionLock, creatureCondition, settleMissionClaimV1,
  type CareAuthority, type CareCommitted, type CareDoor, type CareTransaction,
} from '../src/care';
import { EARTH } from './capture-support';
import { bondWith, earthId, heldPage, missionPage, missionSession, plant, worldDeposits, type MissionPage } from './care-support';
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
const MINUTE = 60_000;
const DAY = 86_400_000;
const beast = (page: MissionPage, id = PLATYPUS) => page.ownership().creatures.find((row) => `s${String(row.genome.seed)}` === id)!;
const total = (materials: ReadonlyArray<readonly [string, number]>): number => materials.reduce((sum, [, count]) => sum + count, 0);
/** A wound roll that lands no wound on any length, for a companion of any bond. */
const WHOLE = missionSession((wound) => wound >= 0.2);
/** Sends, and plays on to the mission's boundary. */
async function sentAndReady(page: MissionPage, id: string, type: 'prospect' | 'survey', length: 'short' | 'standard' | 'long', worldKey?: string) {
  const { facts } = await committed(page.send(id, type, length, worldKey));
  page.playTo(facts.readyAtActivePlayMs);
  return page.missions().active.find(({ missionId }) => missionId === facts.missionId)!;
}

describe('a claim', () => {
  it('a claim before the ready time is refused; at the exact boundary it commits', async () => {
    const page = await missionPage({ activePlayMs: MINUTE, held: [heldPage(11)] });
    const { facts } = await committed(page.send(PLATYPUS, 'prospect', 'short'));
    expect(facts.readyAtActivePlayMs - facts.dispatchedAtActivePlayMs).toBe(10 * MINUTE);
    const before = await dump(page.backend);
    expect(await page.claim(facts.missionId)).toMatchObject({ kind: 'refused', detail: 'mission-not-ready' });
    // One millisecond of play short of the boundary it is still away.
    page.playTo(facts.readyAtActivePlayMs - 1);
    expect(page.runtime.activePlayMs()).toBe(facts.readyAtActivePlayMs - 1);
    expect(await page.claim(facts.missionId)).toMatchObject({ kind: 'refused', detail: 'mission-not-ready' });
    expect(await dump(page.backend)).toEqual(before);
    expect(page.missions().active).toHaveLength(1);
    page.playTo(facts.readyAtActivePlayMs);
    expect(page.runtime.activePlayMs()).toBe(facts.readyAtActivePlayMs);
    const claim = await committed(page.claim(facts.missionId));
    expect(claim.facts.row).toMatchObject({ outcome: 'returned', atActivePlayMs: facts.readyAtActivePlayMs });
    expect(page.outcomes.committed.at(-1)!.kind).toBe(MISSION_CLAIM_ACTION);
    // A finished mission never expires: long after the boundary it pays the same.
    const late = await missionPage({ activePlayMs: MINUTE, held: [heldPage(11)] });
    const sent = await committed(late.send(PLATYPUS, 'prospect', 'short'));
    late.playTo(sent.facts.readyAtActivePlayMs + 400 * DAY);
    expect((await committed(late.claim(sent.facts.missionId))).facts.row.materials).toEqual(claim.facts.row.materials);
  });

  it('the device clock a day ahead does not make a mission ready', async () => {
    const page = await missionPage({ activePlayMs: MINUTE, held: [heldPage(11)] });
    const { facts } = await committed(page.send(PLATYPUS, 'prospect', 'standard'));
    page.playTo(facts.readyAtActivePlayMs - 1);
    const before = await dump(page.backend);
    for (const codecNow of [NOW + DAY, NOW - DAY, NOW + 400 * DAY]) {
      expect(await page.claim(facts.missionId, codecNow)).toMatchObject({ kind: 'refused', detail: 'mission-not-ready' });
    }
    expect(await dump(page.backend)).toEqual(before);
    // And a device clock a day behind does not hold back a mission that is ready by play.
    page.playTo(facts.readyAtActivePlayMs);
    expect((await page.claim(facts.missionId, NOW - DAY)).kind).toBe('committed');
  });

  it('a claim pays once: a second press, and a second page, commit nothing', async () => {
    const page = await missionPage({ activePlayMs: MINUTE, sessionSeed: WHOLE, held: [heldPage(11, { xp: 10 }), heldPage(12)], change: (state) => { state.cargo = [['Fe', 5]]; } });
    const mission = await sentAndReady(page, PLATYPUS, 'prospect', 'standard');
    expect(total(mission.sealed.materials)).toBe(8);
    // Another page opened on the same save before the claim, holding what was stored then.
    const stale = await bootedHarness(page.backend, 'document-b');
    const { state, facts } = await committed(page.claim(mission.missionId));
    // The hold has exactly what was sealed, beside what it held.
    const merged = new Map<string, number>([['Fe', 5]]);
    for (const [id, count] of mission.sealed.materials) merged.set(id, (merged.get(id) ?? 0) + count);
    expect([...state.cargo].sort()).toEqual([...merged.entries()].sort());
    expect(total(state.cargo)).toBe(13);
    expect(facts.hold).toEqual(mission.sealed.materials.map(([id]) => [id, merged.get(id)]));
    // The experience is on the companion and on its Compendium page; it is home and whole.
    expect(beast(page)).toMatchObject({ xp: 14, hurt: null, assignment: null });
    expect(page.creature(PLATYPUS)).toMatchObject({ xp: 14 });
    expect(page.creature(PLATYPUS)).not.toHaveProperty('assignment');
    expect(page.carrierAgrees()).toBe(true);
    expect(companionLock(beast(page), page.runtime.activePlayMs())).toBeNull();
    // The slot is free and the return is the Chronicle's first row.
    const row: Arc5MissionLogRowV1 = {
      missionId: mission.missionId, creatureId: mission.creatureId, type: 'prospect', length: 'standard', worldKey: EARTH.key, worldName: `World ${SOL.earth}`,
      outcome: 'returned', materials: mission.sealed.materials, stardust: 0, xp: 4, hurt: 0, loreIndex: null, memento: null, atActivePlayMs: mission.readyAtActivePlayMs,
    };
    expect(page.missions()).toEqual({ active: [], log: [row] });
    expect(facts).toMatchObject({ missionId: mission.missionId, speciesId: PLATYPUS, name: 'Platypus', row, xpAfter: 14, hurtAfter: 0, stardust: 0, lifetimeStardust: 0 });
    // Its bond remembers the firsts: this kind of mission, and this world.
    expect(beast(page).bond!.memories.map(({ id, kind, worldKey, atActivePlayMs }) => [id, kind, worldKey, atActivePlayMs])).toEqual([
      ['mission:first:prospect', 'mission', null, mission.readyAtActivePlayMs],
      [`mission:world:${EARTH.key}`, 'mission', EARTH.key, mission.readyAtActivePlayMs],
    ]);
    expect(facts.bond).toEqual({ levelBefore: 0, levelAfter: 0, memories: 2 });
    expect(beast(page).bond!.mementoIds).toEqual([]);
    // What storage holds reads back the same.
    const stored = await page.stored();
    expect(page.live.cargo).toEqual(state.cargo);
    expect(stored.state.cargo).toEqual(state.cargo);
    expect(readArc5MissionsV1(stored.extensions)).toEqual({ kind: 'loaded', state: page.missions() });

    // A second press pays nothing and writes nothing.
    const paid = await dump(page.backend);
    const receipts = (await page.receipts()).length;
    expect(await page.claim(mission.missionId)).toMatchObject({ kind: 'refused', detail: 'mission-not-active' });
    expect(await dump(page.backend)).toEqual(paid);
    expect(await page.receipts()).toHaveLength(receipts);
    // The page that still holds the save as it was before the claim cannot claim it again.
    stale.time.advance(DAY);
    expect((await settleMissionClaimV1({ door: stale.loop }, { missionId: mission.missionId, codecNow: NOW })).kind).toBe('refused');
    expect(await dump(page.backend)).toEqual(paid);
    // Nor a page opened afterwards.
    await page.runtime.release();
    const next = await bootedHarness(page.backend, 'document-c');
    const reopened = await dump(next.backend);
    expect(await settleMissionClaimV1({ door: next.loop }, { missionId: mission.missionId, codecNow: NOW })).toMatchObject({ kind: 'refused', detail: 'mission-not-active' });
    expect(await dump(next.backend)).toEqual(reopened);
    expect(next.runtime.checkpointParent()!.cargo).toEqual(state.cargo);
  });

  it('a claim pays the mission asked for, not another that is away', async () => {
    const page = await missionPage({ activePlayMs: MINUTE, sessionSeed: WHOLE, held: [heldPage(11, { xp: 10 }), heldPage(12, { xp: 20 })], change: (state) => { state.essence = 40; } });
    const first = await sentAndReady(page, PLATYPUS, 'prospect', 'short');
    const second = await sentAndReady(page, SECOND, 'survey', 'standard');
    expect(page.missions().active.map(({ missionId }) => missionId)).toEqual([first.missionId, second.missionId]);
    const { state, facts } = await committed(page.claim(second.missionId));
    // The second's result, to the second's companion: Stardust and a line, no materials.
    expect(facts).toMatchObject({ missionId: second.missionId, speciesId: SECOND, row: { creatureId: second.creatureId, type: 'survey', stardust: 1, materials: [] } });
    expect(state).toMatchObject({ essence: 41, cargo: [] });
    expect(beast(page, SECOND)).toMatchObject({ xp: 24, assignment: null });
    // The first is still in its slot as sealed, and its companion still away, unpaid.
    expect(page.missions().active).toEqual([first]);
    expect(beast(page)).toMatchObject({ xp: 10, assignment: { kind: 'mission', missionId: first.missionId } });
    expect(page.carrierAgrees()).toBe(true);
    // And then pays its own.
    expect((await committed(page.claim(first.missionId))).state.cargo).toEqual(first.sealed.materials);
  });

  it('a claim on another page pays what the first page sealed', async () => {
    const first = await missionPage({ activePlayMs: MINUTE, held: [heldPage(11)] });
    const mission = await sentAndReady(first, PLATYPUS, 'prospect', 'short');
    await first.loop.flush();
    await first.runtime.release();
    const second = await bootedHarness(first.backend, 'document-b');
    second.time.advance(mission.readyAtActivePlayMs - second.runtime.activePlayMs());
    const claim = await committed(settleMissionClaimV1({ door: second.loop }, { missionId: mission.missionId, codecNow: NOW }));
    expect(claim.state.cargo).toEqual(mission.sealed.materials);
    expect(claim.facts.row.materials).toEqual(mission.sealed.materials);
  });

  it('a full hold keeps the mission ready and loses nothing; after room is made the same claim pays the same result', async () => {
    const deposits = worldDeposits(EARTH);
    const full: Array<[string, number]> = deposits.map((id) => [id, 999_999]);
    const page = await missionPage({ activePlayMs: MINUTE, sessionSeed: WHOLE, held: [heldPage(11, { xp: 10 })], change: (state) => { state.cargo = full.map(([id, count]) => [id, count]); } });
    const mission = await sentAndReady(page, PLATYPUS, 'prospect', 'standard');
    const before = await dump(page.backend);
    expect(await page.claim(mission.missionId)).toMatchObject({ kind: 'refused', detail: 'cargo-full' });
    expect(await dump(page.backend)).toEqual(before);
    expect(page.missions().active).toEqual([mission]);
    expect(beast(page)).toMatchObject({ xp: 10, assignment: { kind: 'mission', missionId: mission.missionId } });
    expect(page.durable().cargo).toEqual(full);
    // Room is made; the same claim pays the same sealed result.
    await plant(page, [], (draft) => { draft.cargo = full.map(([id]) => [id, 100]); });
    const { state } = await committed(page.claim(mission.missionId));
    const brought = new Map(mission.sealed.materials);
    expect(state.cargo).toEqual(full.map(([id]) => [id, 100 + (brought.get(id) ?? 0)]));
    expect(total(mission.sealed.materials)).toBe(8);
    expect(beast(page)).toMatchObject({ xp: 14, assignment: null });
    // A stack that takes the claim to its limit exactly is room enough.
    const edge = await missionPage({ sessionSeed: WHOLE, held: [heldPage(11)], change: (state) => { state.cargo = deposits.map((id) => [id, 1_000_000 - 3]); } });
    const short = await sentAndReady(edge, PLATYPUS, 'prospect', 'short');
    expect(short.sealed.materials.every(([, count]) => count <= 3)).toBe(true);
    expect((await edge.claim(short.missionId)).kind).toBe('committed');
  });

  it('a Standard Survey pays its Stardust to the purse and the lifetime count and keeps its line; no materials', async () => {
    const page = await missionPage({ activePlayMs: MINUTE, sessionSeed: WHOLE, held: [heldPage(11)], change: (state) => { state.essence = 40; state.stats.essenceEarned = 499; state.cargo = [['Fe', 2]]; } });
    const mission = await sentAndReady(page, PLATYPUS, 'survey', 'standard');
    expect(mission.sealed).toEqual({ materials: [], stardust: 1, xp: 4, hurt: 0, loreIndex: Math.floor(createSessionRNG(WHOLE).at('companion-mission', 2) * 8) });
    expect(page.durable()).toMatchObject({ essence: 40, stats: { essenceEarned: 499 } });
    expect(page.durable().unlocked).not.toContain('essence500');
    const { state, facts } = await committed(page.claim(mission.missionId));
    expect(state.essence).toBe(41);
    expect(state.stats.essenceEarned).toBe(500);
    expect(state.cargo).toEqual([['Fe', 2]]);
    expect(page.missions().log[0]).toMatchObject({ outcome: 'returned', materials: [], stardust: 1, xp: 4, loreIndex: mission.sealed.loreIndex, memento: null });
    expect(facts).toMatchObject({ stardust: 41, lifetimeStardust: 500, hold: [] });
    // The claim looks at the achievements: the five hundredth Stardust earned is the Stockpiler's.
    expect(state.unlocked).toContain('essence500');
    // (and any other the counts had already earned: the first species held).
    expect(facts.achievementIds).toEqual(['first', 'essence500']);
    expect(beast(page).bond!.memories.map(({ id }) => id)).toEqual(['mission:first:survey', `mission:world:${EARTH.key}`]);
    // A Short Survey pays no Stardust, and the purse is not touched.
    const short = await missionPage({ sessionSeed: WHOLE, held: [heldPage(11)], change: (state) => { state.essence = 40; state.stats.essenceEarned = 499; } });
    const none = await sentAndReady(short, PLATYPUS, 'survey', 'short');
    const paid = await committed(short.claim(none.missionId));
    expect(paid.state).toMatchObject({ essence: 40, stats: { essenceEarned: 499 } });
    expect(paid.facts.achievementIds).toEqual(['first']);
    expect(paid.state.unlocked).not.toContain('essence500');
  });

  it('a Long Survey pays its three Stardust to the purse and the lifetime count', async () => {
    const page = await missionPage({ sessionSeed: WHOLE, held: [heldPage(11, { bond: bondWith(8) })], change: (state) => { state.essence = 40; state.stats.essenceEarned = 60; } });
    const mission = await sentAndReady(page, PLATYPUS, 'survey', 'long');
    expect(mission.sealed).toMatchObject({ stardust: 3, xp: 8, materials: [] });
    const { state, facts } = await committed(page.claim(mission.missionId));
    expect(state).toMatchObject({ essence: 43, stats: { essenceEarned: 63 }, cargo: [] });
    expect(facts).toMatchObject({ stardust: 43, lifetimeStardust: 63, row: { stardust: 3 } });
    expect(page.live).toMatchObject({ essence: 43, stats: { essenceEarned: 63 } });
  });

  it('Stardust at its limit keeps the mission ready', async () => {
    const page = await missionPage({ sessionSeed: WHOLE, held: [heldPage(11)], change: (state) => { state.essence = 1_000_000_000; } });
    const mission = await sentAndReady(page, PLATYPUS, 'survey', 'standard');
    const before = await dump(page.backend);
    expect(await page.claim(mission.missionId)).toMatchObject({ kind: 'refused', detail: 'stardust-capacity' });
    expect(await dump(page.backend)).toEqual(before);
    expect(page.missions().active).toEqual([mission]);
  });
});

describe('what the companion comes home with', () => {
  it('a wounded Long Prospect brings 9, and the companion comes home Injured or Bruised as sealed', async () => {
    // Long wounds one time in five: the lower half of those is Injured (0.35), the upper half Bruised (0.15).
    const cases: Array<[string, number, number, number]> = [
      ['Injured', missionSession((wound) => wound < 0.1), 0.35, 9],
      ['Bruised', missionSession((wound) => wound >= 0.1 && wound < 0.2), 0.15, 9],
      ['Healthy', WHOLE, 0, 18],
    ];
    for (const [condition, sessionSeed, hurt, brought] of cases) {
      const page = await missionPage({ activePlayMs: MINUTE, sessionSeed, held: [heldPage(11, { bond: bondWith(8) })] });
      const mission = await sentAndReady(page, PLATYPUS, 'prospect', 'long');
      expect(mission.sealed, condition).toMatchObject({ hurt, xp: 8, stardust: 0, loreIndex: null });
      expect(total(mission.sealed.materials), condition).toBe(brought);
      // Until the claim it is as it left: the wound is the return's.
      expect(beast(page).hurt, condition).toBeNull();
      const { state, facts } = await committed(page.claim(mission.missionId));
      expect(total(state.cargo), condition).toBe(brought);
      expect(beast(page).hurt, condition).toBe(hurt === 0 ? null : hurt);
      expect(creatureCondition(beast(page).hurt).label, condition).toBe(condition);
      expect(Number(page.creature(PLATYPUS)!.hurt) || 0, condition).toBe(hurt);
      expect(facts, condition).toMatchObject({ hurtAfter: hurt, row: { hurt, xp: 8 } });
    }
    // A Standard wound is a bruise, and halves the eight to four.
    const standard = await missionPage({ sessionSeed: missionSession((wound) => wound < 0.1), held: [heldPage(11)] });
    const bruised = await sentAndReady(standard, PLATYPUS, 'prospect', 'standard');
    expect(bruised.sealed.hurt).toBe(0.15);
    expect(total(bruised.sealed.materials)).toBe(4);
    // A Short mission never wounds, whatever is drawn.
    const short = await missionPage({ sessionSeed: missionSession((wound) => wound < 0.01), held: [heldPage(11)] });
    expect((await sentAndReady(short, PLATYPUS, 'prospect', 'short')).sealed).toMatchObject({ hurt: 0 });
  });

  it('the materials are two thirds of one deposit and the rest of the next in the world\'s list; the reserve is not touched', async () => {
    const page = await missionPage({ activePlayMs: MINUTE, sessionSeed: WHOLE, held: [heldPage(11, { bond: bondWith(8) })] });
    const deposits = worldDeposits(EARTH);
    expect(deposits.length).toBeGreaterThan(1);
    const first = Math.floor(createSessionRNG(WHOLE).at('companion-mission', 1) * deposits.length);
    const mission = await sentAndReady(page, PLATYPUS, 'prospect', 'long');
    expect([...mission.sealed.materials].sort()).toEqual([[deposits[first]!, 12], [deposits[(first + 1) % deposits.length]!, 6]].sort());
    const { state } = await committed(page.claim(mission.missionId));
    expect(state.mined).toEqual(page.booted.state.mined);
    expect(state.mineX).toEqual(page.booted.state.mineX);
  });

  it('a companion already hurt worse than the wound keeps its hurt', async () => {
    const wounding = missionSession((wound) => wound < 0.1);
    for (const [held, home] of [[0.29, 0.29], [0.1, 0.15], [0.15, 0.15]] as const) {
      const page = await missionPage({ sessionSeed: wounding, held: [heldPage(11, { hurt: held })] });
      const mission = await sentAndReady(page, PLATYPUS, 'survey', 'standard');
      expect(mission.sealed.hurt).toBe(0.15);
      await committed(page.claim(mission.missionId));
      expect(beast(page).hurt, String(held)).toBe(home);
      // The Chronicle tells the wound the mission gave, not the hurt the companion holds.
      expect(page.missions().log[0]!.hurt, String(held)).toBe(0.15);
    }
    // No wound sealed: the hurt it left with is the hurt it has.
    const whole = await missionPage({ sessionSeed: WHOLE, held: [heldPage(11, { hurt: 0.29 })] });
    const mission = await sentAndReady(whole, PLATYPUS, 'survey', 'standard');
    await committed(whole.claim(mission.missionId));
    expect(beast(whole).hurt).toBe(0.29);
  });

  it('a Devoted companion\'s sealed wound follows half the chance', async () => {
    // Long at Devoted wounds one time in ten: the lower half Injured, the upper half Bruised.
    const cases: Array<[number, number, number]> = [
      // [the wound roll is below, Trusted comes home, Devoted comes home]
      [0.05, 0.35, 0.35],
      [0.1, 0.35, 0.15],
      [0.2, 0.15, 0],
    ];
    let floor = 0;
    for (const [ceiling, trusted, devoted] of cases) {
      const low = floor;
      const sessionSeed = missionSession((wound) => wound >= low && wound < ceiling);
      const page = await missionPage({ sessionSeed, held: [heldPage(11, { bond: bondWith(8) }), heldPage(12, { bond: bondWith(15) })] });
      // Each page sends one companion first, so each takes the same first three values.
      const one = await sentAndReady(page, PLATYPUS, 'prospect', 'long');
      expect(one.sealed.hurt, `Trusted under ${ceiling}`).toBe(trusted);
      const other = await missionPage({ sessionSeed, held: [heldPage(11, { bond: bondWith(8) }), heldPage(12, { bond: bondWith(15) })] });
      const two = await sentAndReady(other, SECOND, 'prospect', 'long');
      expect(two.sealed.hurt, `Devoted under ${ceiling}`).toBe(devoted);
      expect(total(two.sealed.materials)).toBe(devoted > 0 ? 9 : 18);
      await committed(other.claim(two.missionId));
      expect(beast(other, SECOND).hurt ?? 0).toBe(devoted);
      floor = ceiling;
    }
    // Standard at Devoted: one time in twenty.
    const standard = missionSession((wound) => wound >= 0.05 && wound < 0.1);
    const page = await missionPage({ sessionSeed: standard, held: [heldPage(11, { bond: bondWith(15) })] });
    expect((await sentAndReady(page, PLATYPUS, 'prospect', 'standard')).sealed.hurt).toBe(0);
    const fourteen = await missionPage({ sessionSeed: standard, held: [heldPage(11, { bond: bondWith(14) })] });
    expect((await sentAndReady(fourteen, PLATYPUS, 'prospect', 'standard')).sealed.hurt).toBe(0.15);
  });

  it('the first Long return from a world leaves a memento; the second from the same world does not', async () => {
    const mars = solWorld(SOL.mars);
    const page = await missionPage({ activePlayMs: MINUTE, sessionSeed: WHOLE, held: [heldPage(11, { bond: bondWith(8) })], landedOn: [EARTH, mars] });
    // A Standard return leaves none.
    const standard = await sentAndReady(page, PLATYPUS, 'survey', 'standard');
    expect((await committed(page.claim(standard.missionId))).facts.row.memento).toBeNull();
    expect(beast(page).bond!.mementoIds).toEqual([]);
    const first = await sentAndReady(page, PLATYPUS, 'survey', 'long');
    const one = await committed(page.claim(first.missionId));
    expect(one.facts.row.memento).toBe(`memento:mission:${EARTH.key}`);
    expect(beast(page).bond!.mementoIds).toEqual([`memento:mission:${EARTH.key}`]);
    // Its Compendium page holds the same bond.
    expect(page.creature(PLATYPUS)!.bond).toMatchObject({ mementoIds: [`memento:mission:${EARTH.key}`] });
    expect(page.carrierAgrees()).toBe(true);
    // The three firsts, once each: the kind, the world, and the first Long.
    const firsts = ['mission:first:survey', `mission:world:${EARTH.key}`, 'mission:first:long'];
    expect(beast(page).bond!.memories.map(({ id }) => id).slice(8)).toEqual(firsts);
    expect(one.facts.bond).toEqual({ levelBefore: 2, levelAfter: 2, memories: 11 });
    const second = await sentAndReady(page, PLATYPUS, 'survey', 'long');
    const two = await committed(page.claim(second.missionId));
    expect(two.facts.row.memento).toBeNull();
    expect(page.missions().log[0]!.memento).toBeNull();
    expect(beast(page).bond!.mementoIds).toEqual([`memento:mission:${EARTH.key}`]);
    expect(beast(page).bond!.memories.map(({ id }) => id).slice(8)).toEqual(firsts);
    // Another world is another first, and another memento.
    const third = await sentAndReady(page, PLATYPUS, 'prospect', 'long', mars.key);
    // A Prospect brings the materials of the world it went to: twelve and six of two neighbours in Mars's own list.
    const ores = worldDeposits(mars);
    expect(ores).not.toEqual(worldDeposits(EARTH));
    const pick = Math.floor(createSessionRNG(WHOLE).at('companion-mission', 3 * 3 + 1) * ores.length);
    expect([...third.sealed.materials].sort()).toEqual([[ores[pick]!, 12], [ores[(pick + 1) % ores.length]!, 6]].sort());
    expect((await committed(page.claim(third.missionId))).facts.row.memento).toBe(`memento:mission:${mars.key}`);
    expect(beast(page).bond!.mementoIds).toEqual([`memento:mission:${EARTH.key}`, `memento:mission:${mars.key}`]);
    expect(beast(page).bond!.memories.map(({ id }) => id).slice(8)).toEqual([...firsts, 'mission:first:prospect', `mission:world:${mars.key}`]);
  });

  it('a claim made late is told at the time of the claim, and a bond it raises is told from where it stood', async () => {
    const page = await missionPage({ activePlayMs: MINUTE, sessionSeed: WHOLE, held: [heldPage(11, { bond: bondWith(7) })] });
    const mission = await sentAndReady(page, PLATYPUS, 'survey', 'short');
    page.playTo(mission.readyAtActivePlayMs + MINUTE);
    const { facts } = await committed(page.claim(mission.missionId));
    expect(facts.row.atActivePlayMs).toBe(mission.readyAtActivePlayMs + MINUTE);
    expect(page.missions().log[0]!.atActivePlayMs).toBe(mission.readyAtActivePlayMs + MINUTE);
    expect(beast(page).bond!.memories.slice(7).map(({ atActivePlayMs }) => atActivePlayMs)).toEqual([mission.readyAtActivePlayMs + MINUTE, mission.readyAtActivePlayMs + MINUTE]);
    // Seven memories are Familiar; the two firsts make nine, Trusted.
    expect(facts.bond).toEqual({ levelBefore: 1, levelAfter: 2, memories: 9 });
  });

  it('experience stops at the companion\'s most, and the Chronicle tells what was gained; a level raised is in the facts', async () => {
    const page = await missionPage({ sessionSeed: WHOLE, held: [heldPage(11, { xp: COMPANION_XP_MAX_V1 - 1 }), heldPage(12, { xp: 5 })] });
    const capped = await sentAndReady(page, PLATYPUS, 'survey', 'standard');
    expect(capped.sealed.xp).toBe(4);
    const one = await committed(page.claim(capped.missionId));
    expect(beast(page).xp).toBe(COMPANION_XP_MAX_V1);
    expect(one.facts).toMatchObject({ xpAfter: COMPANION_XP_MAX_V1, row: { xp: 1 } });
    expect(page.missions().log[0]!.xp).toBe(1);
    // Six experience is the first level (the legacy game's `levelOf`).
    const raised = await sentAndReady(page, SECOND, 'survey', 'short');
    const two = await committed(page.claim(raised.missionId));
    expect(two.facts).toMatchObject({ xpAfter: 7, levelBefore: 0, levelAfter: 1, row: { xp: 2 } });
    expect(one.facts).toMatchObject({ levelBefore: 8, levelAfter: 9 });
  });
});

describe('the mission Chronicle', () => {
  it('the 25th return drops the oldest and the record still reads', async () => {
    const page = await missionPage({ held: [heldPage(11)] });
    const old = (n: number): Arc5MissionLogRowV1 => ({
      missionId: `mission:${1000 + n}`, creatureId: beast(page).creatureId, type: 'survey', length: 'short', worldKey: EARTH.key, worldName: 'Earth', outcome: 'returned',
      materials: [], stardust: 0, xp: 2, hurt: 0, loreIndex: 3, memento: null, atActivePlayMs: 0,
    });
    // Twenty-four returns kept, the newest first.
    const kept = Array.from({ length: 24 }, (_, index) => old(24 - index));
    await plant(page, [arc5MissionsWriteV1({ active: [], log: kept })]);
    const mission = await sentAndReady(page, PLATYPUS, 'survey', 'short');
    const { facts } = await committed(page.claim(mission.missionId));
    const { log } = page.missions();
    expect(log).toHaveLength(24);
    expect(log[0]).toEqual(facts.row);
    expect(log.slice(1)).toEqual(kept.slice(0, 23));
    expect(log.map(({ missionId }) => missionId)).not.toContain('mission:1001');
    expect(readArc5MissionsV1((await page.stored()).extensions).kind).toBe('loaded');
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
  const record = (change: (json: string) => string): Lie => (answer) => {
    const player = answer.saved.extensions.player!;
    const carrier = player[ARC5_MISSIONS_NAMESPACE_V1]!;
    return { ...answer, saved: { ...answer.saved, extensions: { ...answer.saved.extensions, player: { ...player, [ARC5_MISSIONS_NAMESPACE_V1]: { ...carrier, json: change(carrier.json) } } } } } as CareCommitted;
  };
  const stored = (change: (state: SaveStateV2) => Partial<SaveStateV2>): Lie => (answer) => {
    const state = { ...answer.state, ...change(answer.state) } as SaveStateV2;
    return { ...answer, state, saved: { ...answer.saved, canonicalState: state } } as CareCommitted;
  };
  const page11 = (change: (g: Record<string, unknown>) => Record<string, unknown>): Lie =>
    stored((state) => ({ codex: state.codex.map(([id, entry]) => [id, id === PLATYPUS ? { ...entry, g: change(entry.g) } : entry]) }));

  it('a claim whose stored state or record is not the staged one is not called committed, whatever is missing', async () => {
    const wounding = missionSession((wound) => wound < 0.1);
    const cases: Array<[string, 'prospect' | 'survey', Lie]> = [
      ['hold', 'prospect', stored(() => ({ cargo: [] }))],
      ['stardust', 'survey', stored((state) => ({ essence: state.essence - 1 }))],
      ['stardust', 'survey', stored((state) => ({ stats: { ...state.stats, essenceEarned: 499 } }))],
      ['assignment', 'survey', page11((g) => ({ ...g, assignment: { kind: 'mission', missionId: 'mission:3' } }))],
      ['experience', 'survey', page11(({ xp: _xp, ...g }) => g)],
      ['hurt', 'survey', page11(({ hurt: _hurt, ...g }) => g)],
      ['bond', 'survey', page11(({ bond: _bond, ...g }) => g)],
      ['achievements', 'survey', stored((state) => ({ unlocked: state.unlocked.filter((id) => id !== 'essence500') }))],
      // The mission still in its slot, and a Chronicle row that is not the return.
      ['mission-record', 'survey', record((json) => json.replace('"outcome":"returned"', '"outcome":"recalled"'))],
      ['mission-record', 'survey', record((json) => json.replace('"stardust":1', '"stardust":0'))],
    ];
    for (const [missing, type, lie] of cases) {
      const page = await missionPage({ sessionSeed: wounding, held: [heldPage(11)], change: (state) => { state.stats.essenceEarned = 499; } });
      const mission = await sentAndReady(page, PLATYPUS, type, 'standard');
      expect(await settleMissionClaimV1({ door: lyingDoor(page, lie) }, { missionId: mission.missionId, codecNow: NOW }), missing)
        .toMatchObject({ kind: 'committed-convergence', detail: `postcommit:${missing}` });
    }
    const honest = await missionPage({ sessionSeed: wounding, held: [heldPage(11)], change: (state) => { state.stats.essenceEarned = 499; } });
    const mission = await sentAndReady(honest, PLATYPUS, 'survey', 'standard');
    expect(await settleMissionClaimV1({ door: lyingDoor(honest, (answer) => answer) }, { missionId: mission.missionId, codecNow: NOW })).toMatchObject({ kind: 'committed' });
  });

  it('a record with the mission still in its slot after a claim is not called committed', async () => {
    const page = await missionPage({ held: [heldPage(11)] });
    const mission = await sentAndReady(page, PLATYPUS, 'survey', 'short');
    const before = page.runtime.extensions.player![ARC5_MISSIONS_NAMESPACE_V1]!.json;
    // The stored record keeps the mission away and has the return's row too: the row is right, the slot is not.
    const lie = record((json) => {
      const after = JSON.parse(json) as { active: unknown[]; log: unknown[]; schema: string };
      return canonicalJson({ active: (JSON.parse(before) as { active: unknown[] }).active, log: after.log, schema: after.schema } as never);
    });
    expect(await settleMissionClaimV1({ door: lyingDoor(page, lie) }, { missionId: mission.missionId, codecNow: NOW }))
      .toMatchObject({ kind: 'committed-convergence', detail: 'postcommit:mission-record' });
  });
});
