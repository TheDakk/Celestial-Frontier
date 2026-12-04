// The mission board as data. Companion missions are Dakk's decision D13 (2026-09-25); the legacy game has none.
// Ported from the painted port: its board projection (`packages/persistence/src/arc5-missions.ts`, 331-367) and
// the choice its screen made of what to send (`apps/game/src/mission-board.ts`, 105-106 and 118-122).
// Everything here is read from a stored save and a point of active play handed in; nothing is written.
import { describe, expect, it, vi } from 'vitest';
import { withCompanionBondMemoriesV1 } from '@cf/domain-acquisition/companion-care';
import { sealCompanionMissionV1, type CompanionMissionSealedV1 } from '@cf/domain-acquisition/missions-internal';
import {
  ARC5_MISSIONS_NAMESPACE_V1, applyV5ExtensionWrites, arc5MissionsWriteV1, createEmptyWorldIdentityState, encodeWorldIdentityExtensionWrites,
  recordCanonicalWorldLanding, setCanonicalWorldName,
  type Arc5MissionLogRowV1, type Arc5MissionRecordV1, type Arc5MissionsStateV1, type SaveStateV2, type V5Extensions,
} from '@cf/persistence';
import type { CanonicalCF1WorldAddress } from '@cf/scene';
import {
  MISSION_CHRONICLE_SHOWN, MISSION_FIRST_PICK, missionBoardV1, missionDisclosure, missionSendReason,
  type MissionBoard, type MissionPick,
} from '../src/care';
import { EARTH } from './capture-support';
import { CIVILIZED, carePage, earthId, heldPage, type CarePage } from './care-support';

const MINUTE = 60_000;
const PLATYPUS = earthId(11);
const CIVET = earthId(12);
const THIRD = earthId(13);
const EARTH_KEY = EARTH.key;
const AWAY = { kind: 'mission', missionId: 'mission:41' };
/** A bond of this many memories, as a stored page holds it. */
const bond = (memories: number): Record<string, unknown> =>
  JSON.parse(JSON.stringify(withCompanionBondMemoriesV1(null, Array.from({ length: memories }, (_, index) => ({ id: `first:${index}`, kind: 'test' })), 0))) as Record<string, unknown>;

/** These extensions with these worlds landed on, each under its name (a world given no name has none). */
function landedOn(base: V5Extensions, worlds: ReadonlyArray<readonly [CanonicalCF1WorldAddress, string | null]>): V5Extensions {
  let state = createEmptyWorldIdentityState();
  for (const [address, name] of worlds) {
    if (name !== null) state = setCanonicalWorldName(state, address, name).state;
    state = recordCanonicalWorldLanding(state, address).state;
  }
  return applyV5ExtensionWrites(base, encodeWorldIdentityExtensionWrites(state)).extensions;
}
const withMissions = (base: V5Extensions, state: Arc5MissionsStateV1): V5Extensions => applyV5ExtensionWrites(base, [arc5MissionsWriteV1(state)]).extensions;
const creatureId = (page: CarePage, speciesId: string): string => page.ownership().creatures.find((row) => `s${String(row.genome.seed)}` === speciesId)!.creatureId;
const away = (page: CarePage, over: Partial<Arc5MissionRecordV1> = {}): Arc5MissionRecordV1 => ({
  missionId: 'mission:41', creatureId: creatureId(page, PLATYPUS), type: 'prospect', length: 'standard', worldKey: EARTH_KEY, worldName: 'Earth',
  dispatchedAtActivePlayMs: 5 * MINUTE, readyAtActivePlayMs: 30 * MINUTE,
  sealed: { materials: [['Cu', 3], ['Fe', 5]], stardust: 0, xp: 4, hurt: 0, loreIndex: null },
  ...over,
});
const returned = (n: number, over: Partial<Arc5MissionLogRowV1> = {}): Arc5MissionLogRowV1 => ({
  missionId: `mission:${n}`, creatureId: 'creature:gone', type: 'prospect', length: 'short', worldKey: EARTH_KEY, worldName: 'Earth', outcome: 'returned',
  materials: [['Fe', 3]], stardust: 0, xp: 2, hurt: 0, loreIndex: null, memento: null, atActivePlayMs: n * MINUTE,
  ...over,
});
const DEPOSITS = (): readonly string[] => ['Fe', 'Cu'];
interface Over { readonly state?: SaveStateV2; readonly depositsOf?: (address: CanonicalCF1WorldAddress) => readonly string[]; readonly pick?: Partial<MissionPick> }
const boardOf = (page: CarePage, extensions: V5Extensions, activePlayMs: number, over: Over = {}): MissionBoard | null => missionBoardV1({
  extensions, state: over.state ?? page.durable(), activePlayMs, depositsOf: over.depositsOf ?? DEPOSITS, pick: { ...MISSION_FIRST_PICK, ...over.pick },
});
const loaded = (board: MissionBoard | null): MissionBoard => {
  if (board === null) throw new Error('the board could not be read');
  return board;
};
const refusals = (board: MissionBoard, speciesId: string): Record<string, string | null> =>
  Object.fromEntries(board.companions.find((row) => row.speciesId === speciesId)!.offers.map((offer) => [`${offer.type}:${offer.length}`, offer.refusal]));
const ALL_OFFERS = ['prospect:short', 'prospect:standard', 'prospect:long', 'survey:short', 'survey:standard', 'survey:long'];
const each = (refusal: string | null): Record<string, string | null> => Object.fromEntries(ALL_OFFERS.map((offer) => [offer, refusal]));

describe('the mission board, read from the stored save', () => {
  it('the board of a new expedition: no slot in use, no world, Send refused with "Land on a world first — missions go only where you have been."', async () => {
    // Nothing held, nothing landed on: an empty board, and nothing to choose.
    const empty = await carePage({ held: [] });
    const nothing = loaded(boardOf(empty, empty.runtime.extensions, 0));
    expect(nothing).toMatchObject({ slotsUsed: 0, slots: 2, active: [], companions: [], worlds: [], chronicle: [] });
    expect(nothing.send).toEqual({ creatureId: null, speciesId: null, type: 'prospect', length: 'short', worldKey: null, worldName: null, offer: null, refusal: 'input-invalid' });
    // A companion held and no world landed on: each of its six offers is refused for the world it lacks.
    const page = await carePage({ held: [heldPage(11), heldPage(0)] });
    const board = loaded(boardOf(page, page.runtime.extensions, 0));
    expect(board).toMatchObject({ slotsUsed: 0, slots: 2, active: [], worlds: [], chronicle: [] });
    expect(board.companions.map((row) => [row.speciesId, row.companion, row.creatureId])).toEqual([[PLATYPUS, 'Platypus', creatureId(page, PLATYPUS)]]);
    expect(refusals(board, PLATYPUS)).toEqual(each('world-not-landed'));
    expect(board.send.offer).toMatchObject({ type: 'prospect', length: 'short', refusal: 'world-not-landed' });
    expect(missionSendReason(board.send.offer!.refusal!)).toBe('Land on a world first — missions go only where you have been.');
    // What the painted port's screen said beside Send while a picker stood empty (its line 121).
    expect(board.send.refusal).toBe('input-invalid');
    expect(missionSendReason(board.send.refusal!)).toBe('Choose a companion, a mission and a world.');
  });

  it('a companion, a world landed on and room in the slots: Send is offered, and the first of each is chosen', async () => {
    const page = await carePage({ held: [heldPage(11), heldPage(12), heldPage(0)] });
    const extensions = landedOn(page.runtime.extensions, [[EARTH, 'Earth'], [CIVILIZED(), null]]);
    const board = loaded(boardOf(page, extensions, 0));
    expect(board.worlds).toHaveLength(2);
    expect(board.worlds).toContainEqual({ worldKey: EARTH_KEY, worldName: 'Earth', hasDeposits: true });
    expect(board.worlds).toContainEqual({ worldKey: CIVILIZED().key, worldName: `World ${CIVILIZED().planet.seed}`, hasDeposits: true });
    // A plant is no companion; the beasts stand in the Compendium's own order.
    expect(board.companions.map((row) => row.speciesId)).toEqual([PLATYPUS, CIVET]);
    expect(refusals(board, PLATYPUS)).toEqual({ ...each(null), 'prospect:long': 'bond-too-low', 'survey:long': 'bond-too-low' });
    expect(board.send).toMatchObject({
      creatureId: creatureId(page, PLATYPUS), speciesId: PLATYPUS, type: 'prospect', length: 'short', worldKey: board.worlds[0]!.worldKey, worldName: board.worlds[0]!.worldName, refusal: null,
      offer: { type: 'prospect', length: 'short', activeMinutes: 10, woundChance: 0, unlocked: true, refusal: null },
    });
    // What is chosen is what is sent: the second companion, a Standard Survey, the other world.
    const other = board.worlds[1]!;
    const chosen = loaded(boardOf(page, extensions, 0, { pick: { creatureId: creatureId(page, CIVET), type: 'survey', length: 'standard', worldKey: other.worldKey } }));
    expect(chosen.send).toMatchObject({ creatureId: creatureId(page, CIVET), speciesId: CIVET, type: 'survey', length: 'standard', worldKey: other.worldKey, worldName: other.worldName, refusal: null,
      offer: { type: 'survey', length: 'standard', activeMinutes: 25, woundChance: 0.1 } });
    // Every offer is weighed against the world chosen, not the first: here only Earth can be mined.
    const onlyEarth = (address: CanonicalCF1WorldAddress): readonly string[] => address.key === EARTH_KEY ? ['Fe'] : [];
    const elsewhere = board.worlds.find((row) => row.worldKey !== EARTH_KEY)!.worldKey;
    expect(refusals(loaded(boardOf(page, extensions, 0, { depositsOf: onlyEarth, pick: { worldKey: EARTH_KEY } })), CIVET)).toMatchObject({ 'prospect:short': null, 'survey:short': null });
    expect(refusals(loaded(boardOf(page, extensions, 0, { depositsOf: onlyEarth, pick: { worldKey: elsewhere } })), CIVET)).toMatchObject({ 'prospect:short': 'world-has-no-deposits', 'survey:short': null });
    // A choice the board no longer holds (a companion gone, a world never landed on) falls back to the first.
    const stale = loaded(boardOf(page, extensions, 0, { pick: { creatureId: 'creature:gone', worldKey: 'cf1:world:nowhere' } }));
    expect(stale.send).toMatchObject({ creatureId: creatureId(page, PLATYPUS), worldKey: board.worlds[0]!.worldKey, refusal: null });
    // The Compendium's order is the stored state's: turned about, the pickers turn with it.
    const turned = { ...page.durable(), codex: [...page.durable().codex].reverse() };
    expect(loaded(boardOf(page, extensions, 0, { state: turned })).companions.map((row) => row.speciesId)).toEqual([CIVET, PLATYPUS]);
  });

  it('a mission 24 minutes and 1 second from ready shows 25 minutes of play left; at the boundary it shows Ready', async () => {
    const page = await carePage({ held: [heldPage(11, { assignment: AWAY })] });
    const extensions = withMissions(landedOn(page.runtime.extensions, [[EARTH, 'Earth']]), { active: [away(page)], log: [] });
    const READY = 30 * MINUTE;
    const at = (activePlayMs: number) => loaded(boardOf(page, extensions, activePlayMs)).active;
    expect(at(READY - 24 * MINUTE - 1_000)).toEqual([{
      missionId: 'mission:41', creatureId: creatureId(page, PLATYPUS), speciesId: PLATYPUS, companion: 'Platypus', type: 'prospect', length: 'standard', worldName: 'Earth',
      status: 'away', remainingMinutes: 25, claimRefusal: 'mission-not-ready',
    }]);
    expect(at(READY - 25 * MINUTE)[0]).toMatchObject({ status: 'away', remainingMinutes: 25 });
    expect(at(READY - 24 * MINUTE)[0]).toMatchObject({ status: 'away', remainingMinutes: 24 });
    expect(at(READY - 1)[0]).toMatchObject({ status: 'away', remainingMinutes: 1, claimRefusal: 'mission-not-ready' });
    expect(at(READY)[0]).toMatchObject({ status: 'ready', remainingMinutes: 0, claimRefusal: null });
    // A finished mission never expires.
    expect(at(READY + 100 * 24 * 60 * MINUTE)[0]).toMatchObject({ status: 'ready', remainingMinutes: 0, claimRefusal: null });
    expect(loaded(boardOf(page, extensions, READY))).toMatchObject({ slotsUsed: 1, slots: 2 });
  });

  it('the read model of a mission away holds no material, Stardust, wound or line', async () => {
    const page = await carePage({ held: [heldPage(11, { assignment: AWAY })] });
    const base = landedOn(page.runtime.extensions, [[EARTH, 'Earth']]);
    // Two missions alike in all but what was sealed, each sealed with values found nowhere else on the board.
    const prospect: CompanionMissionSealedV1 = { materials: [['Zq-ore', 777]], stardust: 0, xp: 313, hurt: 0.4321, loreIndex: null };
    const survey: CompanionMissionSealedV1 = { materials: [], stardust: 919, xp: 2, hurt: 0, loreIndex: 6 };
    for (const activePlayMs of [6 * MINUTE, 30 * MINUTE, 90 * MINUTE]) {
      const boards = [prospect, survey].map((sealed) => loaded(boardOf(page, withMissions(base, { active: [away(page, { sealed })], log: [] }), activePlayMs)));
      // Whatever was sealed, the board is the same board: away, and ready.
      expect(boards[0], String(activePlayMs)).toEqual(boards[1]);
      const text = JSON.stringify(boards[0]);
      for (const secret of ['Zq-ore', '777', '313', '4321', '919', 'sealed', 'materials', 'stardust', 'loreIndex', '"hurt"', '"xp"', 'Found a quiet place']) expect(text, secret).not.toContain(secret);
      expect(Object.keys(boards[0]!.active[0]!).sort()).toEqual(['claimRefusal', 'companion', 'creatureId', 'length', 'missionId', 'remainingMinutes', 'speciesId', 'status', 'type', 'worldName']);
    }
    // Once it is home the return is the Chronicle's to show.
    const home = loaded(boardOf(page, withMissions(base, { active: [], log: [returned(7, { creatureId: creatureId(page, PLATYPUS), materials: [['Zq-ore', 777]] })] }), 0));
    expect(home.chronicle).toMatchObject([{ companion: 'Platypus', materials: [['Zq-ore', 777]] }]);
  });

  it('the wound chance shown is the chance sealed: 20% for Long, 10% at Devoted', async () => {
    const page = await carePage({ held: [heldPage(11, { bond: bond(8) }), heldPage(12, { bond: bond(15) })] });
    const board = loaded(boardOf(page, landedOn(page.runtime.extensions, [[EARTH, 'Earth']]), 0));
    const shown = (speciesId: string) => Object.fromEntries(board.companions.find((row) => row.speciesId === speciesId)!.offers.map((offer) => [`${offer.type}:${offer.length}`, offer.woundChance]));
    expect(shown(PLATYPUS)).toEqual({ 'prospect:short': 0, 'prospect:standard': 0.1, 'prospect:long': 0.2, 'survey:short': 0, 'survey:standard': 0.1, 'survey:long': 0.2 });
    expect(shown(CIVET)).toEqual({ 'prospect:short': 0, 'prospect:standard': 0.05, 'prospect:long': 0.1, 'survey:short': 0, 'survey:standard': 0.05, 'survey:long': 0.1 });
    expect(refusals(board, PLATYPUS)).toEqual(each(null));
    // The send seals a wound on a draw below the chance shown, and none at the chance itself or above.
    for (const speciesId of [PLATYPUS, CIVET]) {
      const creature = page.ownership().creatures.find((row) => row.creatureId === creatureId(page, speciesId))!;
      for (const offer of board.companions.find((row) => row.speciesId === speciesId)!.offers) {
        const seal = (draw: number) => sealCompanionMissionV1({ type: offer.type, length: offer.length, bond: creature.bond, deposits: ['Fe'], draws: [draw, 0, 0] }).hurt > 0;
        const label = `${speciesId} ${offer.type} ${offer.length}`;
        expect(seal(offer.woundChance), label).toBe(false);
        if (offer.woundChance > 0) expect(seal(offer.woundChance - 1e-9), label).toBe(true);
        else expect(seal(0), label).toBe(false);
      }
    }
    // And the words say that chance, in whole percent.
    const long = (speciesId: string) => loaded(boardOf(page, landedOn(page.runtime.extensions, [[EARTH, 'Earth']]), 0, { pick: { creatureId: creatureId(page, speciesId), length: 'long' } })).send;
    expect(missionDisclosure(long(PLATYPUS).offer!, long(PLATYPUS).worldName)).toBe('Long · 60 min of play · 20% chance of a wound · brings materials from Earth’s deposits. Recall any time: it comes home with nothing.');
    expect(missionDisclosure(long(CIVET).offer!, long(CIVET).worldName)).toBe('Long · 60 min of play · 10% chance of a wound · brings materials from Earth’s deposits. Recall any time: it comes home with nothing.');
  });

  it('why a send would be refused, for each companion and each offer', async () => {
    const page = await carePage({ held: [
      heldPage(11, { assignment: AWAY }), heldPage(12, { hurt: 0.3 }), heldPage(13, { hurt: 0.29 }), heldPage(14, { exhibit: true }),
      heldPage(15, { assignment: { kind: 'mission', missionId: `rest:${50 * MINUTE}` } }), heldPage(16, { assignment: { kind: 'recovery', readyAtActivePlayMs: 50 * MINUTE } }),
    ] });
    const worlds = landedOn(page.runtime.extensions, [[EARTH, 'Earth']]);
    const one = withMissions(worlds, { active: [away(page)], log: [] });
    const board = loaded(boardOf(page, one, 10 * MINUTE));
    // An exhibit stays home: it is not offered at all.
    expect(board.companions.map((row) => row.speciesId)).toEqual([PLATYPUS, CIVET, THIRD, earthId(15), earthId(16)]);
    expect(refusals(board, PLATYPUS)).toEqual(each('creature-assigned'));
    expect(refusals(board, CIVET)).toEqual(each('creature-injured'));
    expect(refusals(board, THIRD)).toEqual({ ...each(null), 'prospect:long': 'bond-too-low', 'survey:long': 'bond-too-low' });
    expect(refusals(board, earthId(15))).toEqual(each('creature-assigned'));
    expect(refusals(board, earthId(16))).toEqual(each('creature-assigned'));
    // A Rest and a recovery are over at their boundary; the mission away is not.
    const later = loaded(boardOf(page, one, 50 * MINUTE));
    expect(refusals(later, earthId(15))).toMatchObject({ 'prospect:short': null });
    expect(refusals(later, earthId(16))).toMatchObject({ 'prospect:short': null });
    expect(refusals(later, PLATYPUS)).toEqual(each('creature-assigned'));
    // A world with nothing to mine takes a Survey and no Prospect.
    const barren = loaded(boardOf(page, one, 10 * MINUTE, { depositsOf: () => [], pick: { creatureId: creatureId(page, THIRD) } }));
    expect(barren.worlds).toEqual([{ worldKey: EARTH_KEY, worldName: 'Earth', hasDeposits: false }]);
    expect(refusals(barren, THIRD)).toEqual({
      'prospect:short': 'world-has-no-deposits', 'prospect:standard': 'world-has-no-deposits', 'prospect:long': 'bond-too-low',
      'survey:short': null, 'survey:standard': null, 'survey:long': 'bond-too-low',
    });
    expect(barren.send.refusal).toBe('world-has-no-deposits');
    expect(loaded(boardOf(page, one, 10 * MINUTE, { depositsOf: () => [], pick: { creatureId: creatureId(page, THIRD), type: 'survey' } })).send.refusal).toBeNull();
    // Beside Send a Prospect of a barren world says so first, whatever else holds the companion (the painted port's order, its line 122).
    const held = loaded(boardOf(page, one, 10 * MINUTE, { depositsOf: () => [] }));
    expect(held.send).toMatchObject({ speciesId: PLATYPUS, type: 'prospect', refusal: 'world-has-no-deposits', offer: { refusal: 'creature-assigned' } });
    // What is chosen carries its own reason beside Send.
    expect(loaded(boardOf(page, one, 10 * MINUTE)).send).toMatchObject({ speciesId: PLATYPUS, refusal: 'creature-assigned' });
    expect(loaded(boardOf(page, one, 10 * MINUTE, { pick: { creatureId: creatureId(page, THIRD), length: 'long' } })).send.refusal).toBe('bond-too-low');
    // Both slots in use: nobody goes, whoever is asked.
    const two = withMissions(worlds, { active: [away(page), away(page, { missionId: 'mission:42', creatureId: 'creature:gone' })], log: [] });
    const full = loaded(boardOf(page, two, 10 * MINUTE, { pick: { creatureId: creatureId(page, THIRD) } }));
    expect(full).toMatchObject({ slotsUsed: 2, slots: 2 });
    for (const row of full.companions) expect(refusals(full, row.speciesId), row.speciesId).toEqual(each('slots-full'));
    expect(full.send.refusal).toBe('slots-full');
    // A mission whose companion has left the Compendium still stands on the board, under the painted port's word.
    expect(full.active.map((row) => [row.missionId, row.companion, row.speciesId])).toEqual([['mission:41', 'Platypus', PLATYPUS], ['mission:42', 'Companion', null]]);
  });

  it('why a claim would be refused: the hold full keeps the mission ready', async () => {
    const page = await carePage({ held: [heldPage(11, { assignment: AWAY })] });
    const extensions = withMissions(landedOn(page.runtime.extensions, [[EARTH, 'Earth']]), { active: [away(page)], log: [] });
    const READY = 30 * MINUTE;
    const full = { ...page.durable(), cargo: [['Fe', 999_996]] as [string, number][] };
    expect(loaded(boardOf(page, extensions, READY, { state: full })).active[0]).toMatchObject({ status: 'ready', remainingMinutes: 0, claimRefusal: 'cargo-full' });
    const room = { ...page.durable(), cargo: [['Fe', 999_995]] as [string, number][] };
    expect(loaded(boardOf(page, extensions, READY, { state: room })).active[0]).toMatchObject({ status: 'ready', claimRefusal: null });
    const survey = withMissions(landedOn(page.runtime.extensions, [[EARTH, 'Earth']]), { active: [away(page, { type: 'survey', sealed: { materials: [], stardust: 1, xp: 4, hurt: 0, loreIndex: 2 } })], log: [] });
    const purse = { ...page.durable(), essence: 1_000_000_000 };
    expect(loaded(boardOf(page, survey, READY, { state: purse })).active[0]).toMatchObject({ status: 'ready', claimRefusal: 'stardust-capacity' });
  });

  it('the Chronicle shows the latest five, newest first', async () => {
    const page = await carePage({ held: [heldPage(11)] });
    const fen = creatureId(page, PLATYPUS);
    const log = [70, 60, 50, 40, 30, 20, 10].map((n) => returned(n, n === 60 ? { creatureId: fen, outcome: 'recalled', materials: [], xp: 0 } : n === 50 ? { creatureId: fen } : {}));
    const board = loaded(boardOf(page, withMissions(page.runtime.extensions, { active: [], log }), 0));
    expect(MISSION_CHRONICLE_SHOWN).toBe(5);
    expect(board.chronicle.map((row) => [row.missionId, row.companion, row.outcome])).toEqual([
      ['mission:70', 'Companion', 'returned'], ['mission:60', 'Platypus', 'recalled'], ['mission:50', 'Platypus', 'returned'], ['mission:40', 'Companion', 'returned'], ['mission:30', 'Companion', 'returned'],
    ]);
    expect(board.chronicle[2]).toEqual({ ...log[2], companion: 'Platypus' });
    // Fewer than five: all of them.
    expect(loaded(boardOf(page, withMissions(page.runtime.extensions, { active: [], log: log.slice(0, 2) }), 0)).chronicle.map((row) => row.missionId)).toEqual(['mission:70', 'mission:60']);
  });

  it('a record or a Compendium that cannot be read gives no board, never an empty one', async () => {
    const page = await carePage({ held: [heldPage(11, { assignment: AWAY })] });
    const extensions = withMissions(landedOn(page.runtime.extensions, [[EARTH, 'Earth']]), { active: [away(page)], log: [] });
    expect(boardOf(page, extensions, 0)).not.toBeNull();
    const damaged: V5Extensions = { ...extensions, player: { ...extensions.player, [ARC5_MISSIONS_NAMESPACE_V1]: { version: 1, json: '{"schema":"cf-v2-arc5-missions/v1"}' } } };
    expect(boardOf(page, damaged, 0)).toBeNull();
    const newer: V5Extensions = { ...extensions, player: { ...extensions.player, [ARC5_MISSIONS_NAMESPACE_V1]: { ...extensions.player![ARC5_MISSIONS_NAMESPACE_V1]!, version: 2 } } };
    expect(boardOf(page, newer, 0)).toBeNull();
    // No Compendium to read: no companions can be named, so no board.
    expect(boardOf(page, withMissions({}, { active: [], log: [] }), 0)).toBeNull();
  });

  it('the same save and the same point of play give the same board, and no clock or chance is asked', async () => {
    const page = await carePage({ held: [heldPage(11, { assignment: AWAY }), heldPage(12, { bond: bond(15) }), heldPage(0)] });
    const extensions = withMissions(landedOn(page.runtime.extensions, [[EARTH, 'Earth'], [CIVILIZED(), 'Amber Reach']]),
      { active: [away(page)], log: [returned(4), returned(3, { creatureId: creatureId(page, CIVET) })] });
    const first = loaded(boardOf(page, extensions, 7 * MINUTE));
    const before = JSON.stringify([extensions, page.durable()]);
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => { throw new Error('the device clock was read'); });
    const chance = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('chance was asked'); });
    const timer = vi.spyOn(performance, 'now').mockImplementation(() => { throw new Error('the device timer was read'); });
    try {
      const second = loaded(boardOf(page, extensions, 7 * MINUTE));
      expect(second).toEqual(first);
      expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    } finally {
      clock.mockRestore(); chance.mockRestore(); timer.mockRestore();
    }
    // Reading changed nothing it read, and what it gives cannot be changed.
    expect(JSON.stringify([extensions, page.durable()])).toBe(before);
    expect(Object.isFrozen(first) && Object.isFrozen(first.active) && Object.isFrozen(first.active[0]) && Object.isFrozen(first.companions[0]!.offers[0]) && Object.isFrozen(first.send) && Object.isFrozen(first.chronicle[0])).toBe(true);
    // Only the point of play moves it.
    expect(loaded(boardOf(page, extensions, 8 * MINUTE)).active[0]!.remainingMinutes).toBe(first.active[0]!.remainingMinutes - 1);
  });
});
