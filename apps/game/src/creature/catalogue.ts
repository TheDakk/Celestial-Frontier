import { parseCatalogueText } from '@cf/art-format';
import type { Catalogue } from '@cf/art-format';

/** A text the catalogue left out: its place among the texts given, from 0, and why in the parser's words. */
export interface RefusedText { readonly index: number; readonly words: string }

/**
 * One catalogue of the loaded parts packs: the texts in the order given (the palette first, then each pack), joined by
 * a line end and read by the format's own parser, as the pack checker joins its files. The parser refuses a text as a
 * whole (a second definition of a part, a scaffold, a ramp, a species or a stand-in is refused, never taken over the
 * first), so when the joined text is refused the packs are added one at a time, each read once against the catalogue
 * of those taken before it: a pack that catalogue cannot take is left out whole and reported, and the rest still form
 * the catalogue. Read that way a pack must begin its own blocks: one that begins inside a block (a `frame` or a row of
 * pixels going on with the last part of the pack before) is refused by name, where the joined text takes it.
 * `refused` says which text each was (its place in `texts`, from 0) and the parser's words, the line numbers the
 * pack's own; `problems` is the same in one line for a caller with no name for a text,
 * `pack <n> of <count>: <the parser's words>`. Never throws.
 */
export function buildCatalogue(texts: readonly string[]): { catalogue: Catalogue; problems: string[]; refused: RefusedText[] } {
  try {
    return { catalogue: parseCatalogueText(texts.join('\n')), problems: [], refused: [] };
  } catch { /* some pack is refused: find which */ }
  const refused: RefusedText[] = [];
  let catalogue = parseCatalogueText('');
  texts.forEach((text, i) => {
    try {
      catalogue = parseCatalogueText(text, catalogue);
    } catch (error) {
      refused.push({ index: i, words: error instanceof Error ? error.message : String(error) });
    }
  });
  return { catalogue, problems: refused.map((one) => `pack ${one.index + 1} of ${texts.length}: ${one.words}`), refused };
}
