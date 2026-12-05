/* The Missions screen's lines, cut into what is the interface's own (words a locale rewrites) and what is the
   expedition's (a companion's name, a world's, a material, a number), and the list of every word of the interface
   the screen can show.

   Each line is made by the mission system's own word function (`care/mission-notices.ts`: the painted port's words,
   character for character) and cut afterwards: a name is handed to the function as a mark and put back as data, and
   a run of digits is data. So a line reads in English exactly as the word function wrote it, and the catalogue is
   the same functions asked for every kind of mission and return. */
import { COMPANION_MISSION_LORE_V1, MISSION_RATES_V1, type CompanionMissionLengthV1, type CompanionMissionTypeV1 } from '@cf/domain-acquisition/missions-internal';
import type { Arc5MissionLogRowV1 } from '@cf/persistence';
import type { IconName } from '../ui';
import {
  MISSION_LENGTH_NAMES, MISSION_NEW_WORDS, MISSION_TYPE_NAMES, MISSION_WORDS, missionAwayBadge, missionClaimReason, missionDisclosure, missionRefusedLine,
  missionReturnLine, missionRowLine, missionSendReason, missionSetOutLine, missionSlotsLine,
  type MissionAway, type MissionOffer,
} from '../care';

/** One piece of a line: the interface's words, the expedition's data, or an icon with the word a reader hears. */
export type Piece = Readonly<{ kind: 'words' | 'data'; text: string }> | Readonly<{ kind: 'icon'; icon: IconName; label: string }>;

/** The marks that stand for names while a line is made: private-use characters no name or word holds. */
const MARK_BASE = 0xE000;
const mark = (index: number): string => String.fromCharCode(MARK_BASE + index);
const CUT = /([-]|\d+)/u;
const LORE: readonly string[] = COMPANION_MISSION_LORE_V1;

/** What a mark stands for: a name of the expedition's, or (a companion that has none) a word of the interface's. */
type Named = string | Readonly<{ words: string }>;
/** The companion of a line: its own name, or the interface's word for one that has none. */
const companionOf = (companion: string, named: boolean): Named => (named ? companion : { words: companion });

/** Cuts a line at its marks and its numbers; `names` are what the marks stand for, in order. A Survey's own line
    stands as a piece of its own. */
function cut(line: string, names: readonly Named[]): Piece[] {
  const out: Piece[] = [];
  const words = (text: string): void => {
    const lore = LORE.find((one) => text.includes(one));
    if (lore === undefined) { if (text !== '') out.push({ kind: 'words', text }); return; }
    const at = text.indexOf(lore);
    words(text.slice(0, at));
    out.push({ kind: 'words', text: lore });
    words(text.slice(at + lore.length));
  };
  for (const part of line.split(CUT)) {
    const code = part.charCodeAt(0);
    if (part.length === 1 && code >= MARK_BASE && code <= MARK_BASE + 0xFF) {
      const name = names[code - MARK_BASE] ?? '';
      out.push(typeof name === 'string' ? { kind: 'data', text: name } : { kind: 'words', text: name.words });
    }
    else if (/^\d+$/.test(part)) out.push({ kind: 'data', text: part });
    else words(part);
  }
  return out;
}

export const slotsPieces = (used: number, slots: number): Piece[] => cut(missionSlotsLine(used, slots), []);
/** The row of a mission away. A companion the Compendium no longer holds is called by the interface's own word. */
export function rowPieces(mission: Pick<MissionAway, 'companion' | 'speciesId' | 'type' | 'length' | 'worldName'>): Piece[] {
  return cut(missionRowLine({ companion: mark(0), type: mission.type, length: mission.length, worldName: mark(1) }), [companionOf(mission.companion, mission.speciesId !== null), mission.worldName]);
}
/** A row in two: what stands before its last name, and the last name with the dash after it. The second stands with
 *  the badge (`.mission-tail`), so a row too long for its line breaks before the name and never leaves the badge alone. */
export function rowTail(line: readonly Piece[]): readonly [head: readonly Piece[], where: readonly Piece[]] {
  const last = Math.max(line.map((piece) => piece.kind).lastIndexOf('data'), 0);
  return [line.slice(0, last), line.slice(last)];
}
export const badgePieces = (mission: Pick<MissionAway, 'status' | 'remainingMinutes'>): Piece[] =>
  mission.status === 'ready' ? [{ kind: 'words', text: MISSION_WORDS.ready }] : cut(missionAwayBadge(mission.remainingMinutes), []);
export const disclosurePieces = (offer: Pick<MissionOffer, 'type' | 'length' | 'activeMinutes' | 'woundChance'>, worldName: string | null): Piece[] =>
  cut(missionDisclosure(offer, worldName === null ? null : mark(0)), worldName === null ? [] : [worldName]);
/** What a committed send says. A companion with no name is called by the interface's own word. */
export const setOutPieces = (companion: string, readyAtActivePlayMs: number, activePlayMs: number): Piece[] =>
  cut(missionSetOutLine(mark(0), readyAtActivePlayMs, activePlayMs), [companionOf(companion === '' ? MISSION_WORDS.companion : companion, companion !== '')]);
/** The line of one return, for the status line and the Chronicle. */
export function returnPieces(row: Arc5MissionLogRowV1, companion: string, named = true): Piece[] {
  const names = [companionOf(companion, named), row.worldName, ...row.materials.map(([id]) => id)];
  const marked = { ...row, worldName: mark(1), materials: row.materials.map(([, count], index) => [mark(2 + index), count] as const) };
  return missionReturnLine(marked, mark(0)).flatMap((part): Piece[] =>
    (typeof part === 'string' ? cut(part, names) : [{ kind: 'icon', icon: part.icon, label: part.label }]));
}
/** Words that are not cut: a reason, a refusal, a button. */
export const plain = (text: string): Piece[] => [{ kind: 'words', text }];

const TYPES = Object.keys(MISSION_TYPE_NAMES) as CompanionMissionTypeV1[];
const LENGTHS = Object.keys(MISSION_LENGTH_NAMES) as CompanionMissionLengthV1[];
/** Every reason a send and a claim can be refused for: a reason added to either union must be added here. */
const SEND_REASONS: Readonly<Record<Parameters<typeof missionSendReason>[0], true>> = {
  'input-invalid': true, 'missions-protected': true, 'slots-full': true, 'world-not-landed': true, 'world-has-no-deposits': true, 'held-by-command-fight': true,
  'creature-not-found': true, 'creature-exhibit': true, 'creature-assigned': true, 'creature-injured': true, 'bond-too-low': true, 'clock-exhausted': true,
};
const CLAIM_REASONS: Readonly<Record<Parameters<typeof missionClaimReason>[0], true>> = {
  'missions-protected': true, 'mission-not-active': true, 'mission-not-ready': true, 'cargo-full': true, 'stardust-capacity': true, 'creature-not-found': true,
};

/** Every word of the interface a Compendium page shows of the missions: its button, and the row and badge of a
    mission of every kind. */
export function missionPageWords(): string[] {
  const found = new Set<string>([MISSION_WORDS.heading]);
  const rows = TYPES.flatMap((type) => LENGTHS.map((length) => rowPieces({ companion: 'a', speciesId: 'a', type, length, worldName: 'a' })));
  for (const pieces of [...rows, badgePieces({ status: 'away', remainingMinutes: 1 }), badgePieces({ status: 'ready', remainingMinutes: 0 })]) {
    for (const piece of pieces) if (piece.kind === 'words' && piece.text.trim() !== '') found.add(piece.text.trim());
  }
  return [...found];
}

/** Every word of the interface the Missions screen can show: its fixed words, and the words of every line it
    composes, for every kind of mission, offer and return. */
export function missionFixedWords(): string[] {
  const found = new Set<string>();
  const take = (pieces: readonly Piece[]): void => {
    for (const piece of pieces) {
      if (piece.kind === 'icon') found.add(piece.label);
      else if (piece.kind === 'words' && piece.text.trim() !== '') found.add(piece.text.trim());
    }
  };
  const { pickers, ...words } = MISSION_WORDS;
  for (const text of [...Object.values(words), ...Object.values(pickers), ...Object.values(MISSION_NEW_WORDS), ...Object.values(MISSION_TYPE_NAMES), ...Object.values(MISSION_LENGTH_NAMES), `Close ${MISSION_WORDS.heading}`]) found.add(text);
  for (const reason of Object.keys(SEND_REASONS) as Array<keyof typeof SEND_REASONS>) { found.add(missionSendReason(reason)); found.add(missionRefusedLine('send', reason)); }
  for (const reason of Object.keys(CLAIM_REASONS) as Array<keyof typeof CLAIM_REASONS>) { found.add(missionClaimReason(reason)); found.add(missionRefusedLine('claim', reason)); }
  take(slotsPieces(1, MISSION_RATES_V1.fieldSlots));
  take(badgePieces({ status: 'away', remainingMinutes: 1 }));
  take(setOutPieces('a', 0, 0));
  const hurts = [0, ...new Set(LENGTHS.flatMap((length) => MISSION_RATES_V1.lengths[length].woundHurt))];
  for (const type of TYPES) for (const length of LENGTHS) {
    take(rowPieces({ companion: 'a', speciesId: 'a', type, length, worldName: 'a' }));
    const rate = MISSION_RATES_V1.lengths[length];
    for (const woundChance of [rate.woundChance, rate.woundChance * MISSION_RATES_V1.devotedWoundFactor]) for (const worldName of ['a', null]) {
      take(disclosurePieces({ type, length, activeMinutes: rate.activeMinutes, woundChance }, worldName));
    }
    const base = { missionId: 'a', creatureId: 'a', type, length, worldKey: 'a', worldName: 'a', atActivePlayMs: 0 };
    take(returnPieces({ ...base, outcome: 'recalled', materials: [], stardust: 0, xp: 0, hurt: 0, loreIndex: null, memento: null }, 'a'));
    for (const materials of [[], [['a', 1]], [['a', 1], ['b', 1]]] as Array<Array<readonly [string, number]>>) for (const stardust of [0, 1]) for (const xp of [0, 1]) {
      for (const hurt of hurts) for (const loreIndex of [null, ...LORE.keys()]) for (const memento of [null, 'a']) {
        take(returnPieces({ ...base, outcome: 'returned', materials, stardust, xp, hurt, loreIndex, memento }, 'a'));
      }
    }
  }
  return [...found];
}
