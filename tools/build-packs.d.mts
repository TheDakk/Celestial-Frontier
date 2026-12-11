import type { PackProvides } from '../apps/game/src/packs/manifest';

export interface PlannedPack { name: string; kind: 'parts' | 'interface' | 'scene'; file: string; bytes: Uint8Array; provides?: PackProvides }
export interface BuiltPack { name: string; kind: 'parts' | 'interface' | 'scene'; file: string; bytes: number; sha256: string; provides?: PackProvides }
export interface PackSizes { limit?: number; splitOver?: number; pieceMax?: number }
export const SPLIT_OVER_BYTES: number;
export const PIECE_MAX_BYTES: number;
export function planPacks(files: ReadonlyArray<{ path: string; bytes: Uint8Array }>, opts?: PackSizes & { kits?: readonly string[] }): PlannedPack[];
export function providesOfText(bytes: Uint8Array): PackProvides;
export function providesFaults(
  packs: ReadonlyArray<{ name: string; text: string; provides?: PackProvides | undefined }>,
  catalogueReader: () => { add(text: string): void; catalogue(): unknown },
): string[];
export function manifestText(packs: readonly BuiltPack[]): string;
export function buildPacks(options: PackSizes & { art: string; commit?: string; out?: string; manifestPath?: string; kits?: readonly string[] }):
  Promise<{ commit: string; packs: BuiltPack[]; removed: { format: 1 | 2 | null; files: string[] } }>;
