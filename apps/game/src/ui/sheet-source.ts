import { parseInterfaceSheet, type Gaps, type InterfaceSheet } from '@cf/art-interface';
import placeholderText from '../../../../packages/art-testparts/src/interface.txt?raw';

let placeholder: InterfaceSheet | undefined;
let pack: InterfaceSheet | null = null;

/** The placeholder sheet carried in the script, parsed once. */
export function placeholderSheet(): InterfaceSheet {
  placeholder ??= parseInterfaceSheet(placeholderText);
  return placeholder;
}

const watchers = new Set<() => void>();

/** Gives the sheet of the loaded `interface` pack, or null to go back to the placeholder. */
export function useSheet(sheet: InterfaceSheet | null): void {
  pack = sheet;
  // A watcher that fails must not make a good sheet look refused to the one who gave it.
  for (const told of [...watchers]) { try { told(); } catch { /* the sheet is in use all the same */ } }
}

/** Calls `told` each time another sheet comes into use. Returns the call that stops it. */
export function onSheetChange(told: () => void): () => void {
  watchers.add(told);
  return () => { watchers.delete(told); };
}

/** The sheet display text and icons are drawn from now: the `interface` pack when loaded, else the placeholder. */
export function currentSheet(): InterfaceSheet {
  return pack ?? placeholderSheet();
}

export function sheetState(): 'pack' | 'standin' {
  return pack === null ? 'standin' : 'pack';
}

/** Every glyph and icon asked for that the sheet in use lacked: an icon's name once, however often it is drawn; a
 *  glyph of display text once per use. */
export const interfaceGaps: Gaps = { glyphs: [], icons: [], elements: [] };

/** The colour (0xRRGGBB) of each pixel value of a sheet: 1 to 4 its `ink` ramp, 5 to 8 its `accent` ramp. */
export function sheetColours(sheet: InterfaceSheet): number[] {
  const ramp = (name: string): number[] => {
    const indices = Object.hasOwn(sheet.palette.ramps, name) ? sheet.palette.ramps[name] : undefined;
    return (indices ?? [0, 0, 0, 0]).map((index) => sheet.palette.colours[index] ?? 0);
  };
  return [0, ...ramp('ink'), ...ramp('accent')];
}
