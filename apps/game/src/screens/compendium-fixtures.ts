/* What the layout check draws of the Compendium, and the rules its list is held to there. Never part of what a
   player sees. */
import type { CodexEntry } from '@cf/persistence';
import type { MissionPageWay } from '../care';
import { TEXT_SIZE_PX, type LocaleId } from '../ui';
import { cardArrangement, galleryArrangement, specimenArrangement, tabsArrangement } from './compendium-checks';
import { contentArrangement } from './compendium-content-checks';
import { chipAlone, listArrangement } from './compendium-list';
import { badgesAlone } from './missions-fixtures';

/** The layout check's card of a companion at home, and its mission on the card of one away: the longest row a mission has. */
export const SAMPLE_WAY: MissionPageWay = { creatureId: 'sample', away: null };
export const SAMPLE_AWAY: NonNullable<MissionPageWay['away']> = {
  missionId: 'mission:1', creatureId: 'sample', speciesId: 'sample', companion: 'Civet', type: 'prospect', length: 'standard', worldName: 'Kepler-442 b Meridian',
  status: 'away', remainingMinutes: 25, claimRefusal: 'mission-not-ready',
};

/** For the layout check: 240 species made by rule from the sample's own, each a species of its own id and name, some
 *  names long. */
export function manyRows(sample: readonly [string, CodexEntry][], count = 240): [string, CodexEntry][] {
  const SUFFIX = ['', ' Minor', ' of the Outermost Meridian Reaches', ' Major', ' Variegata', ' the Lesser Night-Wandering Kind'];
  return sample.length === 0 ? [] : Array.from({ length: count }, (_, i): [string, CodexEntry] => {
    const [id, entry] = sample[i % sample.length]!;
    const round = Math.floor(i / sample.length);
    return [`${id}-${round}`, { ...entry, id: `${id}-${round}`, name: `${entry.name}${round === 0 ? '' : ` ${round + 1}`}${SUFFIX[i % SUFFIX.length]}` }];
  });
}

/** The longest name among rows (the first of equals): the name that leaves a window's plate and a tile least room. */
export const longestName = (rows: readonly [string, CodexEntry][]): string | null =>
  rows.reduce<string | null>((longest, [, entry]) => (longest === null || entry.name.length > longest.length ? entry.name : longest), null);

/** What is wrong with a state of the Compendium as it is laid out, in words, or null: the gallery's rules, the
 *  card's, the rows of tabs', the mission's row on the card of a companion away, and the list's. */
export function compendiumArranged(root: HTMLElement, way: MissionPageWay | null, locale: LocaleId, travels = false): string | null {
  // The gallery's own rules, the card's (`travels`: the card shown is of a species with a world), the tabs' and the
  // specimens'; then what is shown there (the name, the picture, the scene, the bars).
  const wrong = galleryArrangement(root, root.closest('.panel'), locale) ?? cardArrangement(root, travels) ?? tabsArrangement(root, locale) ?? specimenArrangement(root) ?? contentArrangement(root);
  if (wrong !== null) return wrong;
  // The card of a companion away: its mission's row is drawn, and its badge keeps the row's last name with it.
  if (way?.away != null) {
    if (root.querySelector('[data-sel="codex-mission"]') === null) return 'the card of a companion away shows no row of its mission';
    const alone = badgesAlone(root);
    if (alone !== null) return alone;
  }
  const [note, rows] = [root.querySelector('.codex-note'), root.querySelector('.codex-rows')];
  // The empty Compendium has no rows, and a card on a narrow sheet stands in place of the list.
  const view = root.ownerDocument.defaultView!;
  if (note === null || rows === null || view.getComputedStyle(root.querySelector('.codex-list')!).display === 'none') return null;
  for (const chips of root.querySelectorAll('.codex-list .kit-tabs')) {
    const alone = chipAlone([...chips.querySelectorAll('.kit-tab')].map((chip) => chip.getBoundingClientRect().top));
    if (alone !== null) return alone;
  }
  const rem = parseFloat(view.getComputedStyle(root.ownerDocument.documentElement).fontSize);
  // As it opened: nothing of the list scrolled yet. Judged at every text size in English. In the pseudo-locale
  // at the smallest only: at the largest, on a tablet on its side under touch, its chips are four lines of 44 px
  // and the 330 px sheet has no room for a species under them (a known limit).
  const opened = (locale === 'en' || rem <= TEXT_SIZE_PX['']) && [rows, root.querySelector('.codex-list')!].every((pane) => pane.scrollTop === 0);
  return listArrangement({
    sheet: root.getBoundingClientRect(), note: note.getBoundingClientRect(), rows: rows.getBoundingClientRect(), rem,
    ...(opened ? { first: root.querySelector('.codex-row .codex-row-name')?.getBoundingClientRect() ?? null } : {}),
  });
}
