/** Records one kit's plans into its own fixture and no other file; returns a line saying what was done. Throws, with
 *  nothing written, when the fixture exists and differs and `again` is not true. */
export function recordKit(
  kit: string,
  kitsFolder: string,
  options?: { again?: boolean; fixtures?: string; generated?: Partial<Record<'gas' | 'terran', (kitsFolder: string) => string>> },
): string;
