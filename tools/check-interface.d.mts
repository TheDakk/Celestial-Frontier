export interface InterfaceReport {
  ok: boolean;
  /** The parser's message when the sheet does not parse; then `problems` is empty and `summary` null. */
  parseError: string | null;
  /** One line per fault: `missing ramp|glyph|icon|element <name>`, `unknown icon|element <name>`, `icon <name> is <w> by <h>, not 16 by 16`,
   *  the tier faults, `tiers of <name> differ from <sibling>: <widths> against <widths>`, `unknown piece <name>`. */
  problems: string[];
  /** The optional icons the sheet does not draw, in the shared list's order: no fault. */
  undrawnIcons: string[];
  /** The stretching pieces the sheet does not draw, in the shared list's order: no fault. */
  undrawnPieces: string[];
  summary: { glyphs: number; icons: number; elements: number; tiers: number; pieces: number; line: number } | null;
}
/** The side of every interface icon, in art pixels. */
export const ICON_SIZE: number;
export function checkInterface(text: string): InterfaceReport;
export function formatInterfaceReport(report: InterfaceReport): string;
