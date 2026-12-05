/* What the mission board says, as data. No element is made here; a screen draws from this.

   Companion missions are Dakk's decision D13 (2026-09-25); the legacy game has none. Every word is the painted
   port's, character for character:
   - `apps/game/src/mission-board.ts`: the names of the two types and the three lengths (11-12); why a send is
     refused, twelve reasons (14-20); why a claim is refused, five (21-24); the return line (29-40); the
     companion with no name (60); the heading and the slots (81-82); the badge and the row (86-87); Claim, Recall
     and its second press (89, 92), Recall's tip (95); the four pickers' names (113-116); the disclosure before a
     send (124-125); Send (128); the Chronicle's heading (140);
   - its `main.ts`: what a refused press says (9876, 9879, 9885, 9895-9896, 9927) and what a send says (9920).
   The painted port drew the Stardust mark in the return line; here it is the icon `stardust`, which carries the
   painted port's own word "Stardust" for a reader that cannot see it.

   One sentence is NOT the painted port's (`MISSION_NEW_WORDS`): there a mission whose companion was gone could
   never be claimed and nothing said so. Dakk approved the sentence on 2026-12-04. */
import { COMPANION_INJURED_HURT_V1 } from '@cf/domain-acquisition/companion-care';
import {
  COMPANION_MISSION_LORE_V1, type CompanionMissionLengthV1, type CompanionMissionOfferV1, type CompanionMissionTypeV1,
} from '@cf/domain-acquisition/missions-internal';
import type { Arc5MissionClaimRefusalV1, Arc5MissionDispatchRefusalV1, Arc5MissionLogRowV1 } from '@cf/persistence';
import type { IconName } from '../ui';

/** Words with icons among them, as `CareCopyPart`; an icon here also carries the word a screen reader says. */
export type MissionCopyPart = string | Readonly<{ icon: IconName; label: string }>;
const STARDUST: MissionCopyPart = Object.freeze({ icon: 'stardust', label: 'Stardust' });

/** The words the painted port did not have, approved by Dakk (2026-12-04). Kept here and nowhere else. */
export const MISSION_NEW_WORDS = Object.freeze({
  /** Why Claim is refused on a mission whose companion the Compendium no longer holds. */
  companionGone: 'This companion is gone. Recall the mission to free its slot.',
});

export const MISSION_TYPE_NAMES: Readonly<Record<CompanionMissionTypeV1, string>> = Object.freeze({ prospect: 'Prospect', survey: 'Survey' });
export const MISSION_LENGTH_NAMES: Readonly<Record<CompanionMissionLengthV1, string>> = Object.freeze({ short: 'Short', standard: 'Standard', long: 'Long' });

/** The words that never change: the heading, the badge of a mission come home, the buttons (Recall takes two
    presses, and its second reads `recallArmed`), the Chronicle's heading, the name of a companion the Compendium
    no longer holds, and the names the four pickers answer to. */
export const MISSION_WORDS = Object.freeze({
  heading: 'Missions',
  ready: 'Ready',
  claim: 'Claim',
  recall: 'Recall',
  recallArmed: 'Recall — it comes home with nothing',
  recallTip: 'Recall any time: it comes home unhurt, with nothing.',
  send: 'Send',
  chronicle: 'Mission Chronicle',
  companion: 'Companion',
  pickers: Object.freeze({ companion: 'companion', mission: 'mission', length: 'length', world: 'world' }),
  /** A press refused by the save and not by a rule of the missions (the painted port's `main.ts` 9876, 9879, 9885, 9927). */
  saveBusy: 'Missions unavailable. Finish the current save, then try again. Nothing changed.',
  settling: 'Missions unavailable — another action is still settling.',
  changedHands: 'Missions unavailable. Nothing changed.',
  unavailable: 'Mission unavailable. Nothing changed.',
});
/** What the save's door answers when this page may not write as the press is taken (the painted port's check before
    it claimed the action, 9874-9876). */
const SAVE_NOT_WRITABLE: readonly string[] = Object.freeze(['held', 'lease-unavailable', 'reload-required']);
/** What storage answers when the save changed hands between the press and the commit (the painted port's second
    check, after its heartbeat settled, 9884-9885). */
const SAVE_CHANGED_HANDS: readonly string[] = Object.freeze(['stale', 'lost']);

export const missionSlotsLine = (used: number, slots: number): string => `Field slots: ${used} of ${slots} in use`;
/** The badge of a mission still away, with its minutes of play left. */
export const missionAwayBadge = (minutes: number): string => `Away — ${minutes} min of play left`;
/** The row of a mission away; its badge follows the dash. */
export const missionRowLine = (row: Readonly<{ companion: string; type: CompanionMissionTypeV1; length: CompanionMissionLengthV1; worldName: string }>): string =>
  `${row.companion} · ${MISSION_TYPE_NAMES[row.type]} (${MISSION_LENGTH_NAMES[row.length]}) · ${row.worldName} — `;

const SEND_WHY: Readonly<Record<Arc5MissionDispatchRefusalV1, string>> = Object.freeze({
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
});
const CLAIM_WHY: Readonly<Record<Arc5MissionClaimRefusalV1, string>> = Object.freeze({
  'missions-protected': 'Missions are unavailable until the save is repaired.',
  'mission-not-active': 'Already claimed.',
  'mission-not-ready': 'Still away.',
  'cargo-full': 'The hold is full — make room, then claim. Nothing is lost.',
  'stardust-capacity': 'Stardust is at its limit.',
});
/** Why Send is refused, shown beside it. */
export const missionSendReason = (reason: Arc5MissionDispatchRefusalV1): string => SEND_WHY[reason];
/** Why Claim is refused. */
export const missionClaimReason = (reason: Arc5MissionClaimRefusalV1 | 'creature-not-found'): string =>
  reason === 'creature-not-found' ? MISSION_NEW_WORDS.companionGone : CLAIM_WHY[reason];

/** What is said before anything leaves: the length, its minutes of play, the wound chance in whole percent, what
    the mission brings, and that a recall brings nothing. `worldName` is the world chosen, or null when none is. */
export function missionDisclosure(offer: Pick<CompanionMissionOfferV1, 'type' | 'length' | 'activeMinutes' | 'woundChance'>, worldName: string | null): string {
  const brings = offer.type === 'prospect' ? `brings materials from ${worldName ?? 'this world'}’s deposits` : 'brings a little Stardust and a story';
  return `${MISSION_LENGTH_NAMES[offer.length]} · ${offer.activeMinutes} min of play · ${Math.round(offer.woundChance * 100)}% chance of a wound · ${brings}. Recall any time: it comes home with nothing.`;
}

/** What a committed send says: the minutes of play from now to the mission's return, to the nearest. */
export function missionSetOutLine(companion: string, readyAtActivePlayMs: number, activePlayMs: number): string {
  return `${companion} set out. It returns after ${Math.max(0, Math.round((readyAtActivePlayMs - activePlayMs) / 60_000))} min of play.`;
}

/** The line of one return, for the Chronicle and for the press that brought it home: what it gained, its wound,
    the line a Survey wrote, its memento; or that it was recalled with nothing. */
export function missionReturnLine(row: Arc5MissionLogRowV1, companion: string): readonly MissionCopyPart[] {
  const what = `${MISSION_TYPE_NAMES[row.type]}, ${MISSION_LENGTH_NAMES[row.length]}`;
  if (row.outcome === 'recalled') return Object.freeze([`${companion} was recalled from ${row.worldName} (${what}) and came home with nothing.`]);
  const gains: MissionCopyPart[][] = row.materials.map(([id, n]) => [`${n} ${id}`]);
  if (row.stardust > 0) gains.push([`${row.stardust} `, STARDUST]);
  if (row.xp > 0) gains.push([`+${row.xp} XP`]);
  const line: MissionCopyPart[] = [`${companion} returned from ${row.worldName} (${what})${gains.length > 0 ? ': ' : ''}`];
  gains.forEach((gain, index) => { line.push(...(index > 0 ? [', '] : []), ...gain); });
  line.push('.');
  if (row.hurt > 0) line.push(row.hurt >= COMPANION_INJURED_HURT_V1 ? ' It came back Injured.' : ' It came back Bruised.');
  if (row.loreIndex !== null) line.push(` “${COMPANION_MISSION_LORE_V1[row.loreIndex]}”`);
  if (row.memento !== null) line.push(' It kept a memento of the place.');
  // Words that stand together are one part; an icon stands between two.
  const parts: MissionCopyPart[] = [];
  for (const part of line) {
    const last = parts.at(-1);
    if (typeof part === 'string' && typeof last === 'string') parts[parts.length - 1] = last + part;
    else parts.push(part);
  }
  return Object.freeze(parts);
}

/** What a press that was refused says: always words, never a code. A send says its own reason of the twelve; a
    claim its reason of the five (the painted port's `main.ts` 9895-9896 words a claim already made "Already
    claimed. Nothing changed."), or that its companion is gone. Anything else is the save's own business, said as the
    painted port said it: another action is still settling (`busy`; `main.ts` 9879), the save is not this page's to
    write just now (9876), the save changed hands between the press and the commit (9885), or, for everything else,
    that nothing changed (9927). The painted port printed its own
    code after "Nothing changed" for the rest; a player is never shown one here. */
export function missionRefusedLine(press: 'send' | 'claim' | 'recall', reason: string): string {
  if (press === 'claim' && reason === 'mission-not-active') return 'Already claimed. Nothing changed.';
  if (press === 'claim' && (reason === 'creature-not-found' || Object.hasOwn(CLAIM_WHY, reason))) return missionClaimReason(reason as Arc5MissionClaimRefusalV1);
  if (press === 'send' && Object.hasOwn(SEND_WHY, reason)) return SEND_WHY[reason as Arc5MissionDispatchRefusalV1];
  if (reason === 'busy') return MISSION_WORDS.settling;
  if (SAVE_NOT_WRITABLE.includes(reason)) return MISSION_WORDS.saveBusy;
  if (SAVE_CHANGED_HANDS.includes(reason)) return MISSION_WORDS.changedHands;
  return MISSION_WORDS.unavailable;
}
