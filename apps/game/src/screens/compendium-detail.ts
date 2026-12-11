/* The specimen card of a Compendium page: its picture at rest, its name, where it comes from, the way back there,
   its stats, its level and its wound, and its field notes.

   LEGACY celestial-frontier.html, v1.8.9 (`showReveal` 15013-15166), in the card's own order:
   - the card's title, "Compendium specimen", or "Hybrid specimen" for a hybrid (15021); the picture, the name in
     its rarity's colour, and the line under it: the rarity's word, then the realm and the
     world, or "Hybrid · generation N" (15028, 15040-15052);
   - the five stat bars and Power (15108-15116), then what it stands with in a battle and its condition (15117-15123),
     then for a beast its class, level, innate arts awake, the bar of its level and its experience (15126-15137);
   - the Field notes fold, remembered with the survey card's folds (bit 4), with its digest: the species' notes and
     the rows of its genome; the extremophile's line never folds and stands after the folds (15054-15077,
     15171-15179; the card's markup, 2436-2451).
   The way back to the world it was first catalogued on is the legacy list's own control (15258-15260, 15337-15347):
   on the card here, since a row of this list is one control.

   Not on this card yet, each another task's: the verbs (Breed, Feed, Duel, Scout, Code, Champion, Record) and the
   rename mark (15040-15048, 15141-15157), the ability and the tastes (15124-15140), a flora's nourishment (15121),
   the Lineage fold of a bred creature (15079-15094), the voice (15030), and the frame, glow and aura of its rarity
   (15031-15038, 15095-15101).

   Built from the kit: the specimen stands in the window of its home scene (the gallery's own window), its name on
   the window's plate in its rarity's colour; the way back to its world and the way to the
   missions are the kit's buttons; each stat is a row with its value and a bar of whole art pixels in the stat's own
   colour; the Field notes fold is a row that is pressed.

   The way to the Missions screen, last on the card of a beast the expedition holds. The painted port drew its whole
   mission board there, beside Care & bond (its `main.ts`, 4195, 4239-4244). NAMED IMPROVEMENT (NI-1, Dakk,
   2026-12-03): the board is a docked panel of its own, and the card has a button that opens it with this companion
   chosen, under the row of its own mission while it is on one, in the board's words. */
import type { SaveStateV2 } from '@cf/persistence';
import { MISSION_WORDS, type MissionAway } from '../care';
import { COMPENDIUM_WORDS, CONDITION_HUES, cardOrigin, fieldNotes, fieldNotesDigest, statBars, type CompendiumPage, type CreatureProgression, type StatBar } from '../compendium';
import { button, icon, label, listRow, rowValue, skin } from '../ui';
import { el } from './dom';
import { badgePieces, rowPieces, rowTail, type Piece } from './missions-words';

/** The bit of the save's folds the Field notes keep (LEGACY 15171). */
export const FIELD_NOTES_FOLD = 4;

export interface DetailFacts {
  readonly page: CompendiumPage;
  /** The creature's progress; null for a species that is no creature, or one with no class. */
  readonly progression: CreatureProgression | null;
  /** The wound's word and how much is hurt (0 for a whole one). */
  readonly condition: Readonly<{ label: string; hurt: number }>;
  readonly cardExpand: SaveStateV2['cardExpand'];
  /** The species in the window of its home scene: the card's portrait. */
  readonly portrait: () => HTMLElement;
  /** The interface's own words in the page's locale, for a line composed with the world's name. */
  readonly words: (source: string) => string;
  /** The way to the Missions screen, with the creature's mission while it is on one; null on a page that has none. */
  readonly missions: Readonly<{ away: MissionAway | null }> | null;
}

const data = (text: string, cls: string | null = null): HTMLElement => el('span', { class: cls, 'data-l10n-skip': true }, text);
const classed = <E extends HTMLElement>(made: E, ...names: string[]): E => { made.classList.add(...names); return made; };
const keyed = <E extends HTMLElement>(made: E, attrs: Readonly<Record<string, string>>): E => { for (const [name, value] of Object.entries(attrs)) made.setAttribute(name, value); return made; };
/** The art pixels a stat's track is long, and how many of them its bar fills: the nearest whole number to its share,
 *  at least 1 for any value above nothing, and every one only at the value the bar is full at. */
export const BAR_TRACK = 100;
export function barBlocks(stat: Pick<StatBar, 'value' | 'full'>): number {
  if (stat.value >= stat.full) return BAR_TRACK;
  return Math.max(stat.value > 0 ? 1 : 0, Math.min(BAR_TRACK - 1, Math.round((stat.value / stat.full) * BAR_TRACK)));
}
/** A stat's row: its name, its bar and its value. `name` is in the page's language; with `rarity` (a raw grade) the
 *  name is lettered in that rarity's colour. */
const bar = (stat: StatBar, name: string, rarity: number | null = null): HTMLElement => {
  const fill = el('i', {});
  fill.style.width = `calc(${barBlocks(stat)} * var(--kit-px))`;
  fill.style.backgroundColor = stat.hue;
  return el('div', { class: 'kit kit-row codex-stat', 'data-stat': stat.name }, skin('list-row'),
    classed(label(name, rarity === null ? {} : { rarity }), 'kit-row-words', 'codex-stat-name'),
    el('span', { class: 'kit-row-end' }, el('span', { class: 'codex-bar', role: 'presentation' }, fill), classed(rowValue(String(stat.value)), 'codex-stat-value')));
};

/** The card of one page. */
export function specimenCard(facts: DetailFacts): HTMLElement {
  const { page, progression, condition } = facts;
  const stats = statBars(page);
  const open = (facts.cardExpand & FIELD_NOTES_FOLD) !== 0;
  const notes = fieldNotes(page.genome);
  // The name stands on the window's plate, in its rarity's colour (LEGACY 15028): it is the card's name for a reader.
  const portrait = facts.portrait();
  const name = portrait.querySelector<HTMLElement>('.kit-window-title .kit-label');
  if (name !== null) { name.id = 'codex-card-name'; name.setAttribute('data-sel', 'codex-name'); name.setAttribute('role', 'heading'); name.setAttribute('aria-level', '3'); }
  const rarity = page.rarity === null || page.tier === null ? [] : [classed(label(facts.words(page.rarity.name), { rarity: page.tier }), 'codex-rarity'), ' · '];

  const tip = `${facts.words(COMPENDIUM_WORDS.travel.tip)} ${page.from}`;
  const travel = page.where === null || page.hybrid ? [] : [keyed(classed(button(page.from, { icon: 'world' }), 'codex-travel'), { 'data-codex': 'travel', 'data-l10n-skip': '', 'aria-label': tip, title: tip })];

  // Power's own word wears the rarity's colour, as its bar does (LEGACY 15114).
  const power = bar(stats.power, facts.words(stats.power.name), page.rarity === null ? null : page.tier);
  const wounded = condition.hurt > 0;
  const conditionWord = el('b', { 'data-condition': condition.label }, condition.label);
  conditionWord.style.color = CONDITION_HUES[condition.label] ?? '';
  const state = el('p', { class: 'codex-line', 'data-sel': 'codex-condition' },
    data(String(stats.hp)), ' HP in battle · Condition: ', conditionWord, ' — ',
    ...(wounded
      ? ['wounded (', data(`${Math.round(condition.hurt * 100)}%`), ' hurt) and fighting below its strength. Feed it flora it ', icon('heart', { decorative: true }), 'loves to mend.']
      : ['friendly duels are sport, but conquest leaves scars — a fallen wild champion is lost forever; a bred one crawls home Critical.']));

  const level = progression === null ? [] : [(() => {
    const fill = el('i', {});
    fill.style.width = `${progression.percent}%`;
    return el('div', { class: 'codex-line codex-level', 'data-sel': 'codex-level' },
      el('p', {}, data(progression.className, 'codex-class'), ' · Level ', data(String(progression.level)), ...(progression.max ? [' · MAX'] : []),
        ' — innate arts, always on (', data(String(progression.awake)), ' of 3 awake)'),
      el('span', { class: 'codex-bar codex-xp', role: 'presentation' }, fill),
      el('p', { class: 'sub' }, 'XP ', data(String(progression.xp)), ' — care and challenge feed it: first tastes, unions and new lineages · duels +8 · conquests +20 · guardians +60'));
  })()];

  const foldHead = (): HTMLElement => {
    const head = keyed(classed(listRow(facts.words(COMPENDIUM_WORDS.notes.key), { press: true, end: data(fieldNotesDigest(page), 'fold-digest') }), 'codex-fold'),
      { 'data-codex': 'notes', 'aria-expanded': String(open), 'aria-controls': 'codex-notes', title: COMPENDIUM_WORDS.notes.tip });
    head.querySelector('.kit-row-words')!.classList.add('fold-key');
    head.querySelector('canvas.kit-skin')!.after(icon(open ? 'fold-open' : 'fold-closed', { decorative: true }));
    return head;
  };
  const fold = page.detail === '' && notes.length === 0 ? [] : [
    foldHead(),
    el('div', { class: 'fold-body', id: 'codex-notes', hidden: !open },
      ...(page.detail === '' ? [] : [el('p', { class: 'codex-notes-text', 'data-l10n-skip': true }, page.detail)]),
      ...notes.map(([key, value]) => el('div', { class: 'survey-row', 'data-note': key }, el('span', {}, key), ' ', data(value)))),
  ];

  return el('article', { class: 'codex-card', 'data-sel': 'codex-card', 'data-id': page.id, 'aria-labelledby': 'codex-card-name' },
    el('p', { class: 'codex-title', 'data-sel': 'codex-title', 'data-l10n-skip': true }, label(facts.words(page.hybrid ? COMPENDIUM_WORDS.hybridSpecimen : COMPENDIUM_WORDS.specimen), { tone: 'gold' })),
    el('div', { class: 'codex-portrait' }, portrait),
    el('p', { class: 'codex-origin', 'data-sel': 'codex-origin' }, ...rarity, data(cardOrigin(page))),
    ...travel,
    el('div', { class: 'codex-stats', 'data-sel': 'codex-stats' }, ...stats.stats.map((stat) => bar(stat, facts.words(stat.name))), power),
    state,
    ...level,
    ...fold,
    ...(page.genome['x'] ? [el('p', { class: 'codex-line codex-extremophile', 'data-sel': 'codex-extremophile' }, COMPENDIUM_WORDS.extremophile)] : []),
    ...(facts.missions === null ? [] : [missionsWay(facts.missions.away, facts.words)]));
}

const pieces = (line: readonly Piece[]): Array<Node | string> => line.map((piece) => (piece.kind === 'icon' ? icon(piece.icon, { label: piece.label })
  : piece.kind === 'data' ? data(piece.text) : piece.text));
/** The row of the creature's own mission, as the Missions board writes it, and the button that opens the board. As
 *  on the board, the row's last name stands with the badge: a row too long for its line breaks before the name. */
function missionsWay(away: MissionAway | null, words: (source: string) => string): HTMLElement {
  const [head, where] = away === null ? [[], []] : rowTail(rowPieces(away));
  return el('div', { class: 'codex-line codex-missions', 'data-sel': 'codex-missions' },
    away === null ? null : el('p', { class: 'mission-line', 'data-sel': 'codex-mission' }, ...pieces(head),
      el('span', { class: 'mission-tail' }, el('span', { class: 'mission-where' }, ...pieces(where)), el('span', { class: 'mission-badge', 'data-badge': away.status }, ...pieces(badgePieces(away))))),
    keyed(button(words(MISSION_WORDS.heading), { icon: 'missions' }), { 'data-codex': 'missions' }));
}
