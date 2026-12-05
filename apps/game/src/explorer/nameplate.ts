/* The nameplate: the explorer's name and rank on a plate of a rank's colour, and the colours to choose from.

   LEGACY celestial-frontier.html, v1.8.9:
   - the plate reads the mark, the name and a dash when there is a name, then the rank (`renderRank` 16320); the
     Nameplate menu's own plate always shows a name, "Explorer" when there is none (24674); the mark is drawn
     before the words (`NAMEPLATE_MARK`) and is no part of them;
   - its colour is the chosen rank's while that rank has been reached, else the current rank's (`_plateHue`
     16307-16311); a rank once reached stays unlocked (`applyNameplate` 16314, held here by the save's best rank);
   - its words are dark on a bright plate and light on a deep one, by the plate's luminance against 150
     (`_paintPlate` 16301-16305); the last rank's plate is the iridescent foil and has no colour of its own (16291);
   - the menu lists Auto, then every rank's colour; one not reached yet takes no press and says how it unlocks
     (`renderPlateBox` 24675-24680); a press stores the choice as a setting (24689).
   The ranks, their colours and the choice rule are `@cf/domain-progression`'s; the best rank is the save's. */
import { EXPLORER_RANKS } from '@cf/domain-progression';
import { projectArc9ProgressionStateV1, type SaveStateV2 } from '@cf/persistence';

/** The mark before the name, by the name of its drawing in the interface sheet. LEGACY's is the character U+272A
 *  (16320), which its own font does not hold, so each device drew its own; here it is drawn (Dakk's decision of
 *  2026-12-05). It is an ornament: a reader hears the name and the rank. */
export const NAMEPLATE_MARK = 'rank';
export const NAMEPLATE_WORDS = Object.freeze({
  unnamed: 'Explorer',
  auto: 'A',
  autoTip: 'Match current rank',
  locked: '— reach this rank to unlock',
});
/** The luminance above which a plate is bright and its words are dark (LEGACY 16303-16304). */
const BRIGHT_PLATE = 150;
export const NAMEPLATE_INK = Object.freeze({ dark: '#1a1206', light: '#f4f8ff' });

export interface NameplateChoice {
  /** The rank's place in the table; -1 for Auto. */
  readonly index: number;
  /** The rank's name; empty for Auto. */
  readonly name: string;
  /** What the choice says of itself: Auto's own words, or the rank's name, with how it unlocks while it is locked. */
  readonly title: string;
  /** `#rrggbb`; null for Auto and for the iridescent foil. */
  readonly hue: string | null;
  readonly iridescent: boolean;
  readonly unlocked: boolean;
  readonly selected: boolean;
}
export interface Nameplate {
  /** The words of the plate of the top bar, after its mark. */
  readonly line: string;
  /** The words of the plate of the Nameplate menu, after its mark. */
  readonly preview: string;
  readonly rank: string;
  /** `#rrggbb`; null for the iridescent foil. */
  readonly hue: string | null;
  readonly iridescent: boolean;
  /** The colour of the words on the plate; null on the foil, which has its own. */
  readonly ink: string | null;
  readonly choices: readonly NameplateChoice[];
}

const inkOn = (hue: string): string => {
  const n = Number.parseInt(hue.slice(1), 16);
  const luminance = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return luminance > BRIGHT_PLATE ? NAMEPLATE_INK.dark : NAMEPLATE_INK.light;
};

/** The nameplate of this save; null when its record cannot be read. */
export function nameplateOf(state: SaveStateV2): Nameplate | null {
  const read = projectArc9ProgressionStateV1(state);
  if (read.kind !== 'projected') return null;
  const { rank, nameplate, rewards } = read.projection;
  const hue = nameplate.iridescent ? null : nameplate.hue;
  return Object.freeze({
    line: `${state.explorerName === '' ? '' : `${state.explorerName} — `}${rank.name}`,
    preview: `${state.explorerName || NAMEPLATE_WORDS.unnamed} — ${rank.name}`,
    rank: rank.name,
    hue,
    iridescent: nameplate.iridescent,
    ink: hue === null ? null : inkOn(hue),
    choices: Object.freeze([
      Object.freeze({ index: -1, name: '', title: NAMEPLATE_WORDS.autoTip, hue: null, iridescent: false, unlocked: true, selected: state.nameHue < 0 }),
      ...EXPLORER_RANKS.map((definition) => {
        const unlocked = definition.index <= rewards.bestRankIndex;
        return Object.freeze({
          index: definition.index, name: definition.name, title: unlocked ? definition.name : `${definition.name} ${NAMEPLATE_WORDS.locked}`,
          hue: definition.iridescent ? null : definition.nameplateHue, iridescent: definition.iridescent, unlocked, selected: state.nameHue === definition.index,
        });
      }),
    ]),
  });
}
