export function checkPurity(files: ReadonlyArray<{ path: string; text: string }>): string[];
export interface InexactMathsEntry { readonly path: string; readonly uses: ReadonlyArray<string>; readonly reason: string }
export const INEXACT_MATHS_ALLOWED: ReadonlyArray<InexactMathsEntry>;
export const INEXACT_MATHS_AWAITING: ReadonlyArray<InexactMathsEntry>;
export function awaitingInexactMaths(files: ReadonlyArray<{ path: string }>): string[];
