// What the mission board says, word for word. Companion missions are Dakk's decision D13 (2026-09-25); the legacy
// game has none. Every expected string below is the painted port's (`apps/game/src/mission-board.ts` and the lines
// of its `main.ts` that word a press), written out whole so a changed character fails here. Where the painted
// port drew the Stardust mark, the words hold the icon `stardust`.
import { describe, expect, it } from 'vitest';
import { COMPANION_MISSION_LORE_V1 } from '@cf/domain-acquisition/missions-internal';
import type { Arc5MissionLogRowV1 } from '@cf/persistence';
import * as notices from '../src/care/mission-notices';
import {
  MISSION_LENGTH_NAMES, MISSION_NEW_WORDS, MISSION_TYPE_NAMES, MISSION_WORDS, missionAwayBadge, missionClaimReason, missionDisclosure, missionRefusedLine,
  missionReturnLine, missionRowLine, missionSendReason, missionSetOutLine, missionSlotsLine, type CareCopyPart,
} from '../src/care';

/** A line as the painted port wrote it: its Stardust mark where the icon `stardust` stands. */
const asPainted = (parts: readonly CareCopyPart[]): string => parts.map((part) => typeof part === 'string' ? part : part.icon === 'stardust' ? '✦' : `<${part.icon}>`).join('');
const row = (over: Partial<Arc5MissionLogRowV1> = {}): Arc5MissionLogRowV1 => ({
  missionId: 'mission:41', creatureId: 'creature:fen', type: 'prospect', length: 'standard', worldKey: 'cf1:world:earth', worldName: 'Earth', outcome: 'returned',
  materials: [['Cu', 3], ['Fe', 5]], stardust: 0, xp: 4, hurt: 0, loreIndex: null, memento: null, atActivePlayMs: 1_800_000,
  ...over,
});

describe('the words of the mission board', () => {
  it('the fixed words: the heading, the buttons, the badge, the pickers, the Chronicle', () => {
    expect(MISSION_WORDS).toEqual({
      heading: 'Missions',
      ready: 'Ready',
      claim: 'Claim',
      recall: 'Recall',
      recallArmed: 'Recall — it comes home with nothing',
      recallTip: 'Recall any time: it comes home unhurt, with nothing.',
      send: 'Send',
      chronicle: 'Mission Chronicle',
      companion: 'Companion',
      pickers: { companion: 'companion', mission: 'mission', length: 'length', world: 'world' },
      saveBusy: 'Missions unavailable. Finish the current save, then try again. Nothing changed.',
      settling: 'Missions unavailable — another action is still settling.',
      changedHands: 'Missions unavailable. Nothing changed.',
      unavailable: 'Mission unavailable. Nothing changed.',
    });
    expect(MISSION_TYPE_NAMES).toEqual({ prospect: 'Prospect', survey: 'Survey' });
    expect(MISSION_LENGTH_NAMES).toEqual({ short: 'Short', standard: 'Standard', long: 'Long' });
    expect(missionSlotsLine(0, 2)).toBe('Field slots: 0 of 2 in use');
    expect(missionSlotsLine(2, 2)).toBe('Field slots: 2 of 2 in use');
    expect(missionAwayBadge(25)).toBe('Away — 25 min of play left');
    expect(missionAwayBadge(1)).toBe('Away — 1 min of play left');
    expect(missionRowLine({ companion: 'Fen', type: 'prospect', length: 'long', worldName: 'Earth' })).toBe('Fen · Prospect (Long) · Earth — ');
    expect(missionRowLine({ companion: 'Platypus', type: 'survey', length: 'short', worldName: 'World 488332735' })).toBe('Platypus · Survey (Short) · World 488332735 — ');
  });

  it('each of the 12 send refusals and the 5 claim refusals has SOURCE\'s words', () => {
    const send = {
      'input-invalid': 'Choose a companion, a mission and a world.',
      'missions-protected': 'Missions are unavailable until the save is repaired.',
      'slots-full': 'Both field slots are in use. Claim or recall one first.',
      'world-not-landed': 'Land on a world first — missions go only where you have been.',
      'world-has-no-deposits': 'This world has no deposits to prospect. Try a Survey.',
      'held-by-command-fight': 'It is in an open Command fight.',
      'creature-not-found': 'Choose one of your companions.',
      'creature-exhibit': 'An exhibit stays home.',
      'creature-assigned': 'Busy — it can go once it is free.',
      'creature-injured': 'Injured — let it Rest first.',
      'bond-too-low': 'Long missions need a Trusted bond (level 2).',
      'clock-exhausted': 'The expedition clock cannot hold a mission this long.',
    } as const;
    const claim = {
      'missions-protected': 'Missions are unavailable until the save is repaired.',
      'mission-not-active': 'Already claimed.',
      'mission-not-ready': 'Still away.',
      'cargo-full': 'The hold is full — make room, then claim. Nothing is lost.',
      'stardust-capacity': 'Stardust is at its limit.',
    } as const;
    expect(Object.keys(send)).toHaveLength(12);
    expect(Object.keys(claim)).toHaveLength(5);
    expect(Object.fromEntries(Object.keys(send).map((reason) => [reason, missionSendReason(reason as keyof typeof send)]))).toEqual(send);
    expect(Object.fromEntries(Object.keys(claim).map((reason) => [reason, missionClaimReason(reason as keyof typeof claim)]))).toEqual(claim);
  });

  it('the disclosure line', () => {
    expect(missionDisclosure({ type: 'prospect', length: 'long', activeMinutes: 60, woundChance: 0.2 }, 'Earth'))
      .toBe('Long · 60 min of play · 20% chance of a wound · brings materials from Earth’s deposits. Recall any time: it comes home with nothing.');
    expect(missionDisclosure({ type: 'survey', length: 'standard', activeMinutes: 25, woundChance: 0.1 }, 'Earth'))
      .toBe('Standard · 25 min of play · 10% chance of a wound · brings a little Stardust and a story. Recall any time: it comes home with nothing.');
    expect(missionDisclosure({ type: 'prospect', length: 'short', activeMinutes: 10, woundChance: 0 }, null))
      .toBe('Short · 10 min of play · 0% chance of a wound · brings materials from this world’s deposits. Recall any time: it comes home with nothing.');
    // A Devoted companion's Standard: half of 10%, a whole percent.
    expect(missionDisclosure({ type: 'survey', length: 'standard', activeMinutes: 25, woundChance: 0.05 }, 'Earth')).toContain(' · 5% chance of a wound · ');
    // No chance of the table falls between two percents; one that did would be said to the nearest, as the painted port's was.
    expect(missionDisclosure({ type: 'survey', length: 'standard', activeMinutes: 25, woundChance: 0.124 }, 'Earth')).toContain(' · 12% chance of a wound · ');
    expect(missionDisclosure({ type: 'survey', length: 'standard', activeMinutes: 25, woundChance: 0.126 }, 'Earth')).toContain(' · 13% chance of a wound · ');
  });

  it('"X set out. It returns after N min of play."', () => {
    expect(missionSetOutLine('Fen', 25 * 60_000, 0)).toBe('Fen set out. It returns after 25 min of play.');
    // The minutes are rounded to the nearest, as the painted port's line was, and never below nothing.
    expect(missionSetOutLine('Fen', 70 * 60_000, 10 * 60_000 + 29_999)).toBe('Fen set out. It returns after 60 min of play.');
    expect(missionSetOutLine('Fen', 70 * 60_000, 10 * 60_000 + 30_001)).toBe('Fen set out. It returns after 59 min of play.');
    expect(missionSetOutLine('Fen', 5, 60_000)).toBe('Fen set out. It returns after 0 min of play.');
  });

  it('the return line: returned, recalled, Bruised, Injured, the quoted line, the memento', () => {
    expect(asPainted(missionReturnLine(row(), 'Fen'))).toBe('Fen returned from Earth (Prospect, Standard): 3 Cu, 5 Fe, +4 XP.');
    expect(asPainted(missionReturnLine(row({ outcome: 'recalled', materials: [], xp: 0, length: 'long' }), 'Fen')))
      .toBe('Fen was recalled from Earth (Prospect, Long) and came home with nothing.');
    expect(asPainted(missionReturnLine(row({ materials: [['Fe', 4]], hurt: 0.15 }), 'Fen'))).toBe('Fen returned from Earth (Prospect, Standard): 4 Fe, +4 XP. It came back Bruised.');
    expect(asPainted(missionReturnLine(row({ length: 'long', materials: [['Cu', 3], ['Fe', 6]], xp: 8, hurt: 0.35 }), 'Fen')))
      .toBe('Fen returned from Earth (Prospect, Long): 3 Cu, 6 Fe, +8 XP. It came back Injured.');
    // Injured begins at 0.3 exactly; just under it is Bruised.
    expect(asPainted(missionReturnLine(row({ hurt: 0.3 }), 'Fen'))).toMatch(/It came back Injured\.$/u);
    expect(asPainted(missionReturnLine(row({ hurt: 0.29 }), 'Fen'))).toMatch(/It came back Bruised\.$/u);
    expect(asPainted(missionReturnLine(row({ type: 'survey', length: 'short', materials: [], xp: 2, loreIndex: 0 }), 'Fen')))
      .toBe('Fen returned from Earth (Survey, Short): +2 XP. “Found a ridge where the wind had carved the rock into long, patient grooves.”');
    // Nothing gained at all: no colon, no list.
    expect(asPainted(missionReturnLine(row({ materials: [], xp: 0 }), 'Fen'))).toBe('Fen returned from Earth (Prospect, Standard).');
    // The longest: a wounded Long Survey, its Stardust, its line and its memento.
    const longest = missionReturnLine(row({ type: 'survey', length: 'long', materials: [], stardust: 3, xp: 8, hurt: 0.35, loreIndex: 7, memento: 'memento:mission:cf1:world:earth' }), 'Fen');
    expect(asPainted(longest)).toBe('Fen returned from Earth (Survey, Long): 3 ✦, +8 XP. It came back Injured. “Came back with the dust of a high pass still caught in its coat.” It kept a memento of the place.');
    expect(longest).toEqual([
      'Fen returned from Earth (Survey, Long): 3 ',
      { icon: 'stardust', label: 'Stardust' },
      ', +8 XP. It came back Injured. “Came back with the dust of a high pass still caught in its coat.” It kept a memento of the place.',
    ]);
  });

  it('every one of the eight written lines is quoted whole', () => {
    expect(COMPANION_MISSION_LORE_V1).toEqual([
      'Found a ridge where the wind had carved the rock into long, patient grooves.',
      'Followed a dry channel to where water must once have run for a very long time.',
      'Watched the light change over a wide plain until the shadows came back.',
      'Crossed old ground where something had grazed in slow, careful circles.',
      'Waited out a storm in a hollow and came back smelling of wet stone.',
      'Traced a line of bright minerals along a cliff face to its end.',
      'Found a quiet place where the ground was warm and nothing moved for hours.',
      'Came back with the dust of a high pass still caught in its coat.',
    ]);
    COMPANION_MISSION_LORE_V1.forEach((line, loreIndex) => {
      expect(asPainted(missionReturnLine(row({ type: 'survey', materials: [], stardust: 1, loreIndex }), 'Fen'))).toBe(`Fen returned from Earth (Survey, Standard): 1 ✦, +4 XP. “${line}”`);
    });
  });

  it('what a refused press says is always words: the board\'s own reason, or what the painted port said of the save; never a code', () => {
    const SEND = ['input-invalid', 'missions-protected', 'slots-full', 'world-not-landed', 'world-has-no-deposits', 'held-by-command-fight',
      'creature-not-found', 'creature-exhibit', 'creature-assigned', 'creature-injured', 'bond-too-low', 'clock-exhausted'] as const;
    const CLAIM = ['missions-protected', 'mission-not-ready', 'cargo-full', 'stardust-capacity'] as const;
    // A send refused by one of its twelve reasons says that reason, as the board says it beside Send.
    for (const reason of SEND) expect(missionRefusedLine('send', reason), reason).toBe(missionSendReason(reason));
    expect(missionRefusedLine('send', 'slots-full')).toBe('Both field slots are in use. Claim or recall one first.');
    // A claim says its reason of the five; one already made is told so as the painted port told it (`main.ts`, 9896).
    for (const reason of CLAIM) expect(missionRefusedLine('claim', reason), reason).toBe(missionClaimReason(reason));
    expect(missionRefusedLine('claim', 'cargo-full')).toBe('The hold is full — make room, then claim. Nothing is lost.');
    expect(missionRefusedLine('claim', 'mission-not-ready')).toBe('Still away.');
    expect(missionRefusedLine('claim', 'mission-not-active')).toBe('Already claimed. Nothing changed.');
    // A claim whose companion is gone says the sentence Dakk approved (2026-12-04), not the send's "Choose one of
    // your companions."; the sentence is the one new word of the missions, held in one place.
    expect(Object.values(MISSION_NEW_WORDS)).toEqual(['This companion is gone. Recall the mission to free its slot.']);
    expect(missionClaimReason('creature-not-found')).toBe(MISSION_NEW_WORDS.companionGone);
    expect(missionRefusedLine('claim', 'creature-not-found')).toBe('This companion is gone. Recall the mission to free its slot.');
    // The save's own refusals, in the painted port's words (`main.ts`, 9876, 9879, 9885, 9927).
    for (const press of ['send', 'claim', 'recall'] as const) {
      expect(missionRefusedLine(press, 'busy')).toBe('Missions unavailable — another action is still settling.');
      for (const reason of ['held', 'lease-unavailable', 'reload-required']) {
        expect(missionRefusedLine(press, reason), reason).toBe('Missions unavailable. Finish the current save, then try again. Nothing changed.');
      }
      // The save changed hands between the press and the commit (`main.ts`, 9885): "Missions", where a fault says "Mission".
      for (const reason of ['stale', 'lost']) expect(missionRefusedLine(press, reason), reason).toBe('Missions unavailable. Nothing changed.');
      for (const reason of ['ownership:protected', 'staging:fault', 'pre-draw-refused', 'toString', 'constructor', '']) {
        expect(missionRefusedLine(press, reason), reason).toBe('Mission unavailable. Nothing changed.');
      }
    }
    // A reason that is another press's is not that press's to say: a recall of a mission no longer away, a send told of a full hold.
    expect(missionRefusedLine('recall', 'mission-not-active')).toBe('Mission unavailable. Nothing changed.');
    expect(missionRefusedLine('send', 'cargo-full')).toBe('Mission unavailable. Nothing changed.');
    expect(missionRefusedLine('recall', 'slots-full')).toBe('Mission unavailable. Nothing changed.');
    // No line names a code, whatever is asked: no reason's own text, no bracket, no "refused:".
    for (const press of ['send', 'claim', 'recall'] as const) for (const reason of [...SEND, ...CLAIM, 'mission-not-active', 'busy', 'held', 'ownership:protected', 'transaction:aborted']) {
      const line = missionRefusedLine(press, reason);
      expect(line, `${press} ${reason}`).not.toMatch(/refused:|[a-z]-[a-z]+-|:[a-z]|\([a-z:-]+\)/i);
      expect(line.includes(reason), `${press} ${reason}`).toBe(false);
    }
    // The instrument sees a code when one is there.
    expect('Mission unavailable. Nothing changed (refused:slots-full).').toMatch(/refused:/);
    expect('Mission unavailable. Nothing changed (toString).').toMatch(/\([a-z:-]+\)/i);
  });

  it('no word holds an emoji or "✦": Stardust is the icon stardust', () => {
    const words: string[] = [];
    const icons: string[] = [];
    const gather = (value: unknown): void => {
      if (typeof value === 'string') words.push(value);
      else if (Array.isArray(value)) value.forEach(gather);
      else if (value !== null && typeof value === 'object') {
        if (typeof (value as { icon?: unknown }).icon === 'string') { icons.push((value as { icon: string }).icon); words.push((value as { label: string }).label); }
        else Object.values(value).forEach(gather);
      }
    };
    // Every constant the module holds, and every line it makes, of every kind of mission and return.
    gather(Object.values(notices).filter((value) => typeof value !== 'function'));
    for (const reason of ['input-invalid', 'missions-protected', 'slots-full', 'world-not-landed', 'world-has-no-deposits', 'held-by-command-fight',
      'creature-not-found', 'creature-exhibit', 'creature-assigned', 'creature-injured', 'bond-too-low', 'clock-exhausted'] as const) gather(missionSendReason(reason));
    for (const reason of ['missions-protected', 'mission-not-active', 'mission-not-ready', 'cargo-full', 'stardust-capacity'] as const) gather(missionClaimReason(reason));
    for (const type of ['prospect', 'survey'] as const) for (const length of ['short', 'standard', 'long'] as const) {
      gather(missionDisclosure({ type, length, activeMinutes: 60, woundChance: 0.2 }, 'Earth'));
      gather(missionRowLine({ companion: 'Fen', type, length, worldName: 'Earth' }));
      for (const outcome of ['returned', 'recalled'] as const) for (const hurt of [0, 0.15, 0.35]) {
        gather(missionReturnLine(row({ type, length, outcome, hurt, stardust: 3, loreIndex: 4, memento: 'memento:mission:cf1:world:earth' }), 'Fen'));
      }
    }
    gather([missionSlotsLine(1, 2), missionAwayBadge(3), missionSetOutLine('Fen', 60_000, 0)]);
    for (const kind of ['send', 'claim', 'recall'] as const) for (const reason of ['cargo-full', 'mission-not-active', 'other']) gather(missionRefusedLine(kind, reason));
    gather(missionClaimReason('creature-not-found'));
    expect(words.length).toBeGreaterThan(80);
    for (const word of words) {
      expect(word, word).not.toMatch(/✦/u);
      expect(word, word).not.toMatch(/\p{Extended_Pictographic}/u);
    }
    // The one picture among the words is Stardust's, and a return that brought Stardust shows it.
    expect([...new Set(icons)]).toEqual(['stardust']);
    // A reader that cannot see the icon is told its name, the painted port's own word.
    const stardust = missionReturnLine(row({ type: 'survey', materials: [], stardust: 1 }), 'Fen').find((part) => typeof part !== 'string');
    expect(stardust).toEqual({ icon: 'stardust', label: 'Stardust' });
    // The instrument sees the mark when it is there.
    expect('3 ✦').toMatch(/✦/u);
    expect('\u{1F43E}').toMatch(/\p{Extended_Pictographic}/u);
  });
});
