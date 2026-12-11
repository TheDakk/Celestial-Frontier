export interface LoadArgs { dist: string; runs: number; rate: number; out: string | null; withoutPacks: boolean; withPacks: boolean }
export interface LoadMark { name: string; at: number; detail?: { name?: string; state?: string; gap?: string; key?: string; packs?: number; refused?: string[] } | null }
export interface LoadRecord {
  listed: number;
  marks: LoadMark[];
  longTasks: Array<{ at: number; duration: number }>;
  lag: Array<{ at: number; duration: number }>;
  requests: Array<{ pack: boolean; transferred: number; decoded: number }>;
  mapFirstPaint: number | null;
  firstContentfulPaint: number | null;
  heap?: { usedSize: number; totalSize: number; backingStorageSize?: number } | null;
  rss?: number | null;
  rssPeak?: number | null;
  rssAll?: number | null;
}
export type LoadValues = Record<string, number | string | null>;
export interface LoadColumn { name: string; values: LoadValues }
export const PHONE: { width: number; height: number; ratio: number };
export const LANDING_VIEWS: number[][];
export const ROWS: Array<[string, string, string]>;
export function parseArgs(argv: readonly string[]): LoadArgs;
export function median(values: ReadonlyArray<number | string | null | undefined>): number | null;
export function cell(value: number | string | null | undefined, unit: string): string;
export function table(columns: readonly LoadColumn[]): string;
export function medianColumn(name: string, columns: readonly LoadColumn[]): LoadColumn;
export function summarise(record: LoadRecord): LoadValues;
export function notReady(marks: readonly LoadMark[]): string[];
export function gapKinds(marks: readonly LoadMark[]): string[];
export function sceneGapWords(marks: readonly LoadMark[]): string[];
