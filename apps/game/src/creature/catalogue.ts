import { parseCatalogueText } from '@cf/art-format';
import type { Catalogue } from '@cf/art-format';

/** The parser's line numbers count through the joined text: one inside the pack being added is told from that pack's first line. */
const fromPackStart = (message: string, linesBefore: number): string =>
  message.replace(/\bline (\d+)/g, (whole: string, n: string) => (Number(n) > linesBefore ? `line ${Number(n) - linesBefore}` : whole));

/** A text the catalogue left out: its place among the texts given, from 0, and why in the parser's words. */
export interface RefusedText { readonly index: number; readonly words: string }

/**
 * One catalogue of the loaded parts packs: the texts in the order given (the palette first, then each pack), joined by
 * a line end and read by the format's own parser, as the pack checker joins its files. The parser refuses a text as a
 * whole (a second definition of a part, a scaffold, a ramp, a species or a stand-in is refused, never taken over the
 * first), so when the joined text is refused the packs are added one at a time: a pack the catalogue cannot take with
 * those before it is left out whole and reported, and the rest still form the catalogue. `refused` says which text
 * each was (its place in `texts`, from 0) and the parser's words; `problems` is the same in one line for a caller with
 * no name for a text, `pack <n> of <count>: <the parser's words>`. Never throws.
 */
export function buildCatalogue(texts: readonly string[]): { catalogue: Catalogue; problems: string[]; refused: RefusedText[] } {
  try {
    return { catalogue: parseCatalogueText(texts.join('\n')), problems: [], refused: [] };
  } catch { /* some pack is refused: find which */ }
  const refused: RefusedText[] = [];
  const taken: string[] = [];
  let catalogue = parseCatalogueText('');
  texts.forEach((text, i) => {
    try {
      catalogue = parseCatalogueText([...taken, text].join('\n'));
      taken.push(text);
    } catch (error) {
      const linesBefore = taken.length === 0 ? 0 : taken.join('\n').split('\n').length;
      refused.push({ index: i, words: fromPackStart(error instanceof Error ? error.message : String(error), linesBefore) });
    }
  });
  return { catalogue, problems: refused.map((one) => `pack ${one.index + 1} of ${texts.length}: ${one.words}`), refused };
}
