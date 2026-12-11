/** The ending of the page's address that opens it for measuring (`npm run packs:measure`). It is a fragment, so it
 *  never reaches a server or the offline worker, and the game gives no fragment a meaning of its own. */
export const MEASURE_HASH = '#cf-measure';

/** Whether the page was opened for measuring: only then does it mark the outcomes of its load on the browser's
 *  timeline. A page opened any other way makes no mark, so nothing gathers there however long it is played. */
export function openedForMeasuring(hash: string): boolean {
  return hash === MEASURE_HASH;
}
