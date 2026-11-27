export interface SceneReport {
  ok: boolean;
  /** The parser's message when the kit does not parse; then `problems` is empty and `summary` null. */
  parseError: string | null;
  /** One line per fault: `kit <biome>: not a biome of the game`, `ramp <name>: no layer and no water band draws in it`,
   *  `route <route>: slot <name> at <x>,<ground> is in neither cut`, `route <route>: layer <name> alternate <n> draws nothing`,
   *  `route <route> <stage>: <n> empty pixels (world seed <s>)`. */
  problems: string[];
  /** `layers` and `alternates` count the atmosphere layers too; `slots` every route's. */
  summary: { biome: string; height: number; routes: string[]; layers: number; alternates: number; ramps: number; slots: number } | null;
}
/** The world seeds each route is composed for, in both stages, to look for a pixel no layer draws. */
export const HOLE_SEEDS: { readonly first: number; readonly last: number };
/** Whether a text is a scenery kit: its first line that is neither blank nor a comment starts with the word `scene`. */
export function isSceneKitText(text: string): boolean;
export function checkSceneKit(text: string): SceneReport;
export function formatSceneReport(report: SceneReport): string;
/** Checks each kit text and prints its report; true when every kit is OK. */
export function runSceneChecks(texts: readonly string[]): boolean;
