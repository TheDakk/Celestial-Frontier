export interface SceneReport {
  ok: boolean;
  /** Every fault of the reading when the kit cannot be read; then `problems` is empty and `summary` null. */
  parseErrors: string[];
  /** One line per fault of a kit that was read: what is wrong, where, and what is allowed (see checkSceneKit). */
  problems: string[];
  /** Lines that are not faults: an air layer the game does not show in the kit's biome, which nothing draws today. */
  info: string[];
  /** `layers` and `alternates` count every layer of every route; `slots` every route's. */
  summary: { biome: string; height: number; routes: string[]; layers: number; alternates: number; ramps: number; slots: number } | null;
}
/** The places a route needs in each cut, by kind. */
export const SLOT_NEEDS: Readonly<Record<string, Readonly<Record<'wide' | 'tall', Readonly<Record<string, number>>>>>>;
/** The side of the square of single pixels, alternating between two values, that is reported as a dot mesh. */
export const DITHER_SIDE: number;
/** Whether a text is a scenery kit: its first line that is neither blank nor a comment starts with the word `scene`. */
export function isSceneKitText(text: string): boolean;
export function checkSceneKit(text: string): SceneReport;
export function formatSceneReport(report: SceneReport): string;
/** Checks each kit text and prints its report; true when every kit is OK. */
export function runSceneChecks(texts: readonly string[]): boolean;
