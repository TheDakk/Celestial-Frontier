// What a mission board costs: the Compendium (the ownership carrier, which grows with every species held) is read
// once for a board, however many missions are ready, and once for a claim. The instrument: this file's own copy of
// the save package counts each call of its reader of that carrier; every answer is the real reader's.
import { describe, expect, it, vi } from 'vitest';
import { applyV5ExtensionWrites, arc5MissionsWriteV1, createEmptyWorldIdentityState, encodeWorldIdentityExtensionWrites, recordCanonicalWorldLanding, type Arc5MissionRecordV1 } from '@cf/persistence';
import { MISSION_FIRST_PICK, missionBoardV1, missionClaimRefusalV1 } from '../src/care';
import { EARTH } from './capture-support';
import { carePage, earthId, heldPage } from './care-support';

const reads = vi.hoisted(() => ({ count: 0 }));
vi.mock('@cf/persistence', async (original) => {
  const real = await original<typeof import('@cf/persistence')>();
  return { ...real, readArc4Ownership: (...args: Parameters<typeof real.readArc4Ownership>) => { reads.count++; return real.readArc4Ownership(...args); } };
});

const MINUTE = 60_000;

describe('the cost of a mission board', () => {
  it('the Compendium is read once for a board, however many missions are ready to claim', async () => {
    const page = await carePage({ held: [heldPage(11, { assignment: { kind: 'mission', missionId: 'mission:41' } }), heldPage(12, { assignment: { kind: 'mission', missionId: 'mission:42' } }), heldPage(13)] });
    const creatureOf = (index: number): string => page.ownership().creatures.find((row) => `s${String(row.genome.seed)}` === earthId(index))!.creatureId;
    const away = (missionId: string, index: number): Arc5MissionRecordV1 => ({
      missionId, creatureId: creatureOf(index), type: 'prospect', length: 'standard', worldKey: EARTH.key, worldName: 'Earth',
      dispatchedAtActivePlayMs: 5 * MINUTE, readyAtActivePlayMs: 30 * MINUTE, sealed: { materials: [['Fe', 8]], stardust: 0, xp: 4, hurt: 0, loreIndex: null },
    });
    const landed = applyV5ExtensionWrites(page.runtime.extensions, encodeWorldIdentityExtensionWrites(recordCanonicalWorldLanding(createEmptyWorldIdentityState(), EARTH).state)).extensions;
    const extensions = applyV5ExtensionWrites(landed, [arc5MissionsWriteV1({ active: [away('mission:41', 11), away('mission:42', 12)], log: [] })]).extensions;
    const state = page.durable();
    const boardAt = (activePlayMs: number, ready: number): number => {
      reads.count = 0;
      const board = missionBoardV1({ extensions, state, activePlayMs, depositsOf: () => ['Fe'], worldNameOf: () => null, pick: MISSION_FIRST_PICK })!;
      expect(board.active.map((row) => row.claimRefusal)).toEqual(ready === 2 ? [null, null] : ['mission-not-ready', 'mission-not-ready']);
      expect(board.companions).toHaveLength(3);
      return reads.count;
    };
    // The control: the instrument counts a read when one is made (the claim's gate asked alone reads for itself).
    reads.count = 0;
    expect(missionClaimRefusalV1({ extensions, state, missionId: 'mission:41', activePlayMs: 30 * MINUTE })).toBeNull();
    expect(reads.count).toBe(1);
    expect(boardAt(10 * MINUTE, 0)).toBe(1);
    expect(boardAt(30 * MINUTE, 2)).toBe(1);
  });
});
