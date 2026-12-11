import type { PackEntry } from '../apps/game/src/packs/manifest';

export const MANIFEST_PATH: string;
export const PACKS_DIR: string;
export type VerifiedPack = PackEntry;
export function verifyPacks(options?: { manifestPath?: string; packsDir?: string }):
  Promise<{ problems: string[]; notes: string[]; present: VerifiedPack[] }>;
