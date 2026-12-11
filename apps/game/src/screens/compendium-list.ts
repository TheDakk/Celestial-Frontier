/* The Compendium's list of rows, built from the kit: what stands above the rows, a species' row, a shelf's header,
   and the two rules the layout check holds the list to. A row and a header are the kit's list rows, each one native
   button. A row's specimen is drawn by the specimen rule, at a whole scale, in a room of its own.

   LEGACY celestial-frontier.html, v1.8.9: the chips and the rarity floor (`_codexTabs` 15436-15449), the note with
   the rarest find (15237-15241), the heading (15242-15244), the words of an empty sifting (15245-15248), a shelf's
   header with its count and its hybrids (15288-15306), and a row (`spCard` 15250-15282). */
import { creatureCondition } from '../care';
import {
  COMPENDIUM_WORDS, CONDITION_HUES, codexChipsShownV1, codexEmptyNoteV1, codexShelfLabelV1, rarestPage, rowModifiers, rowOrigin, specimenArt, woundOf,
  type CodexListViewV1, type CodexShelfHeaderV1, type CompendiumPage,
} from '../compendium';
import { icon, label, listRow } from '../ui';
import { countsLine, filterTabs } from './compendium-gallery';
import { el } from './dom';

/** The room a row gives its specimen, in the kit's art pixels: a medium picture's own size, so a small or a medium
 *  species is shown whole at a whole scale. */
export const ROW_ART = Object.freeze({ w: 96, h: 64 });

const data = (text: string, cls: string | null = null): HTMLElement => el('span', { class: cls, 'data-l10n-skip': true }, text);

/** The sheet's own height, in root ems, under which the note stands after the rows (the stylesheet's `30rem`). */
export const SHORT_SHEET_REM = 30;
type Rect = Pick<DOMRect, 'top' | 'bottom'>;
/** For the layout check: what is wrong with the list of a filled Compendium, in words, or null. `sheet` is the room
 *  the sheet gives the list, `note` the note, `rows` the window of the rows and `rem` the root's text size. On a short
 *  sheet the note stands after the rows. `first` is the first species' name where the Compendium stands as it opened:
 *  there a species' name is in sight on every view. */
export function listArrangement(at: { sheet: Rect; note: Rect; rows: Rect; rem: number; first?: Rect | null }): string | null {
  const short = at.sheet.bottom - at.sheet.top <= SHORT_SHEET_REM * at.rem;
  if (short && at.note.top < at.rows.bottom - 1) return 'on a short sheet the note stands before the rows, and pushes the species out of sight';
  if (!short && at.note.bottom > at.rows.top + 1) return 'the note does not stand before the rows';
  if (at.first === undefined) return null;
  if (at.first === null) return 'the Compendium opens with no species drawn';
  return at.first.top < at.sheet.top - 1 || at.first.bottom > at.sheet.bottom + 1
    ? `no species is in sight as the Compendium opens: the first one's name ends at ${Math.round(at.first.bottom)}, the sheet at ${Math.round(at.sheet.bottom)}` : null;
}

/** For the layout check: what is wrong with a row of the filter's choices (its tabs), in words, or null. `tops` is
 *  where each choice of the row stands, in the row's order: a row on two lines or more has no line of one choice. */
export function chipAlone(tops: readonly number[]): string | null {
  const lines = new Map<number, number>();
  for (const top of tops) lines.set(Math.round(top), (lines.get(Math.round(top)) ?? 0) + 1);
  return lines.size > 1 && [...lines.values()].includes(1) ? `a chip stands alone on a line of its row: its ${tops.length} chips stand ${[...lines.values()].join(' and ')} to a line` : null;
}

/** What stands above the rows of a filled list: the two rows of tabs (after training), the note with the rarest
 *  find, the heading, and the words of a sifting that shows nothing. `words` puts the tabs' words in the page's
 *  language; the caller does the same for the rest. */
export function listHead(at: { view: CodexListViewV1; all: readonly CompendiumPage[]; shown: number; tutDone: boolean; words(source: string): string }): HTMLElement[] {
  const { view, all } = at;
  const rarest = rarestPage(all);
  const rarestLine = rarest === null || rarest.rarity === null ? [] : [el('span', { class: 'codex-rarest' }, COMPENDIUM_WORDS.rarest, ' ', data(`${rarest.rarity.name} ${rarest.name}`))];
  if (rarestLine[0] !== undefined && rarest?.rarity != null) rarestLine[0].style.color = rarest.rarity.hex;
  const none = codexEmptyNoteV1(view, at.shown);
  const heading = countsLine(view, all, at.shown);
  heading.classList.add('codex-heading');
  return [
    ...(codexChipsShownV1({ tutDone: at.tutDone, species: all.length }) ? [el('div', { class: 'codex-tabs' }, ...filterTabs(view, at.words))] : []),
    el('p', { class: 'kit-words codex-note' }, COMPENDIUM_WORDS.note, ' ', ...rarestLine),
    heading,
    ...(none === null ? [] : [el('p', { class: 'kit-words codex-empty', 'data-sel': 'codex-none', 'data-l10n-skip': true }, none)]),
  ];
}

const woundWord = (word: string): HTMLElement => {
  const said = el('span', { class: 'codex-wound', 'data-condition': word }, word);
  said.style.color = CONDITION_HUES[word] ?? '';
  return said;
};

/** A species' row: a kit row, one button that opens its card, carrying what the legacy row carries. */
export function pageRow(page: CompendiumPage, facts: { picture(genome: Readonly<Record<string, unknown>>): HTMLCanvasElement; selected: boolean; seen: boolean; scout: boolean }): HTMLButtonElement {
  const wound = creatureCondition(woundOf(page.genome));
  const sub = [page.biome, page.role].filter(Boolean).join(' · ');
  const origin = el('span', { class: 'codex-row-origin' });
  if (page.rarity !== null) {
    const rarity = el('span', { class: 'codex-rarity' }, page.rarity.name);
    rarity.style.color = page.rarity.hex;
    origin.append(rarity, ' · ');
  }
  // A species' kind is one of four fixed words; the world it came from is the game's own text.
  if (page.hybrid) origin.append(data(rowOrigin(page)));
  else origin.append(el('span', { class: 'codex-kind' }, rowOrigin(page)), ' · ', data(page.from));
  const thumb = specimenArt(facts.picture(page.genome), ROW_ART);
  thumb.classList.add('codex-thumb');
  const row = listRow(page.name, { press: true }) as HTMLButtonElement;
  row.classList.add('codex-row');
  for (const [name, value] of [['data-codex', 'page'], ['data-id', page.id], ...(facts.selected ? [['aria-current', 'true']] : [])] as const) row.setAttribute(name!, value!);
  // The kit's row has one line of words: this row's are the name, lettered as a label, and the species' lines under it.
  row.querySelector('.kit-row-words')!.replaceWith(thumb,
    el('span', { class: 'kit-row-words codex-row-words' },
      el('span', { class: 'codex-row-name' }, ...(page.icon === null ? [] : [icon(page.icon, { decorative: true })]), label(page.name),
        ...(facts.seen ? [] : [el('span', { class: 'codex-new', title: COMPENDIUM_WORDS.unseen, role: 'img', 'aria-label': COMPENDIUM_WORDS.unseen })]),
        ...(facts.scout ? [el('span', { class: 'codex-scout' }, COMPENDIUM_WORDS.scout)] : []),
        ...(wound.h > 0 ? [woundWord(wound.label)] : [])),
      data(page.diet === null ? page.desc : `${page.desc} · ${page.diet}`, 'codex-row-line'),
      ...(sub === '' ? [] : [data(sub, 'codex-row-sub')]),
      ...(page.mods.length === 0 ? [] : [el('span', { class: 'codex-mods', 'data-l10n-skip': true }, ...rowModifiers(page).map((mod) => el('em', {}, mod)))]),
      origin));
  return row;
}

/** A shelf's header: a kit row, one button that opens or shuts it. `words` puts its name in the page's language. */
export function shelfRow(header: CodexShelfHeaderV1, words: (source: string) => string): HTMLButtonElement {
  const named = codexShelfLabelV1(header.shelf);
  const row = listRow(words(named.text), {
    press: true, ...(named.icon === null ? {} : { icon: named.icon }),
    end: el('span', { class: 'codex-shelf-count' }, data(String(header.count)), ...(header.hybrids > 0 ? [' · ', data(String(header.hybrids)), ' hybrid'] : [])),
  }) as HTMLButtonElement;
  row.classList.add('codex-shelf');
  for (const [name, value] of [['data-codex', 'shelf'], ['data-shelf', header.shelf], ['aria-expanded', String(header.open)]] as const) row.setAttribute(name, value);
  row.querySelector('.kit-row-words')!.classList.add('codex-shelf-name');
  row.querySelector('canvas.kit-skin')!.after(icon(header.open ? 'fold-open' : 'fold-closed', { decorative: true }));
  return row;
}
