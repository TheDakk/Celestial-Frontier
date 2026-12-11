export interface PlannedPack { name: string; kind: 'parts' | 'interface' | 'scene'; file: string; bytes: Uint8Array }
export interface BuiltPack { name: string; kind: 'parts' | 'interface' | 'scene'; file: string; bytes: number; sha256: string }
export function planPacks(files: ReadonlyArray<{ path: string; bytes: Uint8Array }>, opts?: { kits?: readonly string[]; limit?: number }): PlannedPack[];
export function buildPacks(options: { art: string; commit?: string; out?: string; manifestPath?: string; kits?: readonly string[]; limit?: number }):
  Promise<{ commit: string; packs: BuiltPack[] }>;
