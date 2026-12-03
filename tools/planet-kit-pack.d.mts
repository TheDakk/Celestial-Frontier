/** The gas kit's literal porting tables, a line a table, as the kit text carries them. */
export const GAS_TABLES: readonly string[];
export const PLAN_SEEDS: readonly number[];
export function packGasKit(kitsFolder: string): string;
export function readPortChecks(kitsFolder: string): { seed: number; wide: string; narrow: string }[];
export function readZonalMaps(kitsFolder: string): { seed: number; width: number; hash: string }[];
export function generatedPlans(kitsFolder: string): string;
export function planAsGenerated(plan: unknown, kit: unknown): Record<string, unknown>;
export const TERRAN_TABLES: readonly string[];
export function terranPlanAsGenerated(plan: unknown): Record<string, unknown>;
export const TERRAN_PLAN_SEEDS: readonly number[];
/** The first seed whose plan shows which of two candidate sites exactly as good is kept, for each of the plan's three choices of a best site. */
export const TERRAN_TIE_SEEDS: Readonly<Record<string, number>>;
export function generatedTerranPlans(kitsFolder: string, whole?: readonly number[]): string;
export function terranPlanAsRecorded(plan: unknown): Record<string, unknown>;
export function packTerranKit(kitsFolder: string): string;
export function generatedTerranMaps(kitsFolder: string, seeds: readonly number[]): Record<string, string>;
