/* What the survey card holds, drawn from its descriptor and what the expedition knows of the place.

   LEGACY celestial-frontier.html, v1.8.9, `renderPanel` 13696-14137. The order of the card: its head; the
   actions (the Atlas row, then Land: 14084-14095, 14123, at the top since 1.1.2: 14125-14127); then the rows;
   then how the place is known (14137).
   - A world's grade is unread until the world is grounded (13822-13830); its biome follows the grade (13831,
     13835-13837) and names the card (14135).
   - The environment and the census fold, both closed at first, remembered in the save (`world/survey-folds.ts`);
     a press folds in place (14265-14279).
   - Life: signatures from orbit (13928-13932), the scan's row on the ground (13933-13943), then the roster, which
     folds for this card only and is not remembered (13944-13993, 14281-14288).
   - The Atlas row: Add or the charted mark, the star and the home mark, each with its tip (14084-14090).
   - Land: one plain button on every world's card (14091-14095).

   Not the legacy game's: the Now line (a named improvement, `world/survey-world.ts`), and the travel action of a
   galaxy's or a star's card, which this game's map already had.

   Not drawn here, each with its own system: Tame, Scavenge and Sample, the press of the scan's row, a roster row's
   page and the Compendium link (the capture card, the Bioscan screen, the Compendium); a titan, a guardian,
   Conquer and Harvest; the mineral veins, Mine and Skim; Planetside and Leave (the landing screen); Share; the
   Charter row of a place beyond reach; the telescope's glance, which was the legacy game's hover. */
import type { Descriptor } from '@cf/domain-descriptors';
import { displayRarity } from '@cf/domain-speciestraits';
import { LAND_BUTTON, SURVEY_NOW_WORDS, surveyNowParts, surveyRows, type SurveyCardItem, type SurveyRow, type SurveyWorld } from '../world';
import { icon } from '../ui';
import { el } from './dom';

export interface CardAction { label: 'Enter galaxy' | 'Enter system'; run(): void }

/** What the join knows of a card's place. */
export interface SurveyCardFacts {
  /** The place's marks in the Atlas; null for a card that cannot be charted. */
  readonly atlas: Readonly<{ charted: boolean; fav: boolean; home: boolean }> | null;
  /** Null for a card that is not a world's. */
  readonly world: SurveyWorld | null;
  /** The scan's row, when the world's life is `undiscovered`: its words and its danger. */
  readonly discover: Readonly<{ label: string; text: string; danger: string | null; tip: string }> | null;
  /** The roster's line, when the world's life is a `roster`. */
  readonly rosterLine: string | null;
  /** The save's fold bits. */
  readonly cardExpand: number;
  /** The roster's fold stands open. */
  readonly lifeOpen: boolean;
}

const ATLAS_ROW = Object.freeze({
  add: '+ Add to Star Atlas', addTip: 'Bookmark this place — travel back anytime from the Star Atlas.',
  charted: '✓ In Star Atlas', chartedTip: 'Remove from your Star Atlas.',
  fav: 'Favorite — also saves to your Star Atlas', unfav: 'Remove favorite',
  home: 'Set as home — also saves to your Star Atlas', unhome: 'Clear home',
});
const SURVEY_WORDS = Object.freeze({
  unread: 'Unread — land to reveal this world’s grade',
  rare: ' — a rare kind of world',
  environmentTip: 'The full environmental survey — atmosphere, water, weather and more',
  censusTip: 'The census — tech era, local calendar and population',
  lifeTip: 'This world’s living roster — tame beasts and scavenge growths to fill your Compendium',
  signatures: ' — land to survey the biosphere',
  more: 'more species — open the Compendium to see them all',
  top: ' · top 8 shown',
  ground: 'Ground-surveyed',
  procedural: 'Procedural survey',
});

const GRADE_TIER_MAX = 14;
/** The rarity a grade is shown as; a missing or malformed grade shows none. */
function rarityName(designation: Descriptor['designation']): string | null {
  const tier = designation?.['tier'];
  if (typeof designation?.['name'] !== 'string' || typeof tier !== 'number' || !Number.isInteger(tier) || tier < 0 || tier > GRADE_TIER_MAX) return null;
  return displayRarity(tier).name;
}

/** A row of generated words: its key and its value are the game's own text for this place, not the interface's. */
const dataRow = (key: string, value: string, cls = ''): HTMLElement =>
  el('div', { class: 'survey-row', 'data-row': key, 'data-cls': cls, 'data-l10n-skip': true }, el('span', {}, key), el('br'), value);
/** A row whose key is the interface's; `value` is its words, or elements. */
const wordRow = (key: string, cls: string, ...value: Array<Node | string>): HTMLElement =>
  el('div', { class: 'survey-row', 'data-row': key, 'data-cls': cls }, el('span', {}, key), el('br'), ...value);
const data = (text: string): HTMLElement => el('span', { class: 'survey-data', 'data-l10n-skip': true }, text);

function fold(id: string, key: string, digest: Node | string, cls: string, open: boolean, tip: string, body: readonly HTMLElement[], keyIsData: boolean): HTMLElement {
  const head = el('button', { type: 'button', class: 'fold-head', 'data-fold': id, 'aria-expanded': String(open), title: tip },
    el('span', { class: 'fold-key', 'data-l10n-skip': keyIsData }, key), el('span', { class: 'fold-digest' }, digest), icon(open ? 'fold-open' : 'fold-closed', { decorative: true }));
  return el('div', { class: 'fold', 'data-open': String(open), 'data-cls': cls }, head, el('div', { class: 'fold-body', hidden: !open }, ...body));
}

/** The card's own controls and rows, below its head. */
export function drawSurveyCard(d: Descriptor, travel: CardAction | null, facts: SurveyCardFacts): HTMLElement[] {
  const world = typeof d.planetSeed === 'number' ? facts.world : null;
  const isWorld = typeof d.planetSeed === 'number';
  const out: HTMLElement[] = [];

  const actions: HTMLElement[] = [];
  if (travel !== null) actions.push(el('button', { type: 'button', 'data-act': 'travel', 'data-key': 'travel', class: 'primary' }, travel.label));
  if (facts.atlas !== null) {
    const { charted, fav, home } = facts.atlas;
    actions.push(el('div', { class: 'atlas-row' },
      el('button', { type: 'button', class: charted ? 'atlas-add on' : 'atlas-add', 'data-act': charted ? 'del' : 'add', 'data-key': 'atlas', title: charted ? ATLAS_ROW.chartedTip : ATLAS_ROW.addTip },
        charted ? ATLAS_ROW.charted : ATLAS_ROW.add),
      el('button', { type: 'button', 'data-act': 'fav', 'data-key': 'fav', 'aria-pressed': String(fav), 'aria-label': fav ? ATLAS_ROW.unfav : ATLAS_ROW.fav, title: fav ? ATLAS_ROW.unfav : ATLAS_ROW.fav }, fav ? '★' : '☆'),
      el('button', { type: 'button', 'data-act': 'home', 'data-key': 'home', 'aria-pressed': String(home), 'aria-label': home ? ATLAS_ROW.unhome : ATLAS_ROW.home, title: home ? ATLAS_ROW.unhome : ATLAS_ROW.home }, '⌂')));
  }
  if (isWorld) actions.push(el('button', { type: 'button', 'data-act': 'land', 'data-key': 'land', class: 'primary', title: LAND_BUTTON.tip }, LAND_BUTTON.label));
  if (actions.length > 0) out.push(el('div', { class: 'card-actions' }, ...actions));

  if (!isWorld) {
    const rarity = rarityName(d.designation);
    if (rarity !== null) out.push(wordRow('Rarity', '', rarity));
    for (const [key, value, cls] of d.rows) if (key !== 'Spectral class') out.push(dataRow(key, value, cls));
    out.push(el('span', { class: 'survey-tag' }, SURVEY_WORDS.procedural));
    return out;
  }

  const grounded = world?.grounded === true;
  const card = surveyRows(d.rows as readonly SurveyRow[], { grounded, known: world?.known === true, cardExpand: facts.cardExpand });
  const item = (one: SurveyCardItem): HTMLElement[] => {
    if (one.kind === 'summary') return [wordRow(one.title, '', data(one.digest), ` ${one.hint}`)];
    if (one.kind === 'fold') {
      const body = one.rows.map(([key, value, cls]) => dataRow(key, value, cls));
      return [fold(String(one.bit), one.title, data(one.digest), one.cls, one.open, one.bit === 1 ? SURVEY_WORDS.environmentTip : SURVEY_WORDS.censusTip, body, one.headRow)];
    }
    const [key, value, cls] = one.row;
    if (cls !== 'grade') return [dataRow(key, value, cls)];
    // The grade is the landing's to reveal; the biome follows it.
    const rarity = grounded ? rarityName(d.designation) : null;
    const grade = grounded ? (rarity === null ? [] : [wordRow('Rarity', 'grade', rarity)]) : [wordRow('Rarity', 'grade', SURVEY_WORDS.unread)];
    const biome = world?.biome ?? null;
    return biome === null ? grade
      : [...grade, wordRow('Biome', biome.rare && grounded ? 'rare' : '', data(biome.full), ...(biome.rare && grounded ? [SURVEY_WORDS.rare] : []))];
  };
  for (const one of card.rows) out.push(...item(one));
  if (world !== null) out.push(wordRow(SURVEY_NOW_WORDS.key, 'now', ...surveyNowParts(world.now).flatMap((part, i) => (i === 0 ? [el('span', { class: 'survey-part' }, part)] : [' · ', el('span', { class: 'survey-part' }, part)]))));

  const life = world?.life ?? null;
  if (life?.kind === 'signatures') {
    out.push(el('div', { class: 'survey-row', 'data-row': 'life', 'data-cls': 'bio' }, el('b', {}, data(String(life.total)), ' life signatures'), SURVEY_WORDS.signatures));
  } else if (life?.kind === 'undiscovered' && facts.discover !== null) {
    const { label, text, danger, tip } = facts.discover;
    out.push(el('div', { class: 'survey-row', 'data-row': 'discover', 'data-cls': 'bio' },
      el('b', {}, label), el('span', { 'data-l10n-skip': true, title: tip }, ` — ${text}`,
        ...(danger === null ? [] : [' · ', el('b', { class: 'danger-words' }, icon('warn', { decorative: true }), danger)]))));
  } else if (life?.kind === 'roster') {
    const body = life.shown.map((row) => el('div', { class: 'survey-row', 'data-row': 'species', 'data-sp': row.speciesId, 'data-tier': row.tier === null ? null : String(row.tier), 'data-l10n-skip': true },
      el('span', {}, row.kind), el('br'), row.text));
    if (life.more > 0) body.push(el('div', { class: 'survey-row', 'data-row': 'more' }, el('span', {}, data(`+${life.more}`)), el('br'), SURVEY_WORDS.more));
    // The line is the capture card's, whole (LEGACY 13984-13988); where that cannot be said the head shows none.
    const digest = facts.rosterLine === null ? '' : el('span', {}, data(facts.rosterLine), ...(life.more > 0 ? [SURVEY_WORDS.top] : []));
    out.push(fold('life', 'Life forms', digest, 'bio', facts.lifeOpen, SURVEY_WORDS.lifeTip, body, false));
  }
  for (const one of card.below) out.push(...item(one));
  out.push(el('span', { class: 'survey-tag' }, world?.landed === true ? SURVEY_WORDS.ground : SURVEY_WORDS.procedural));
  return out;
}
