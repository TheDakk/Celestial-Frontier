import { describe, expect, it } from 'vitest';
import { MEASURE_HASH, openedForMeasuring } from '../src/platform/measure';

describe('the page opened for measuring', () => {
  it('is the page whose address ends in the measuring fragment', () => {
    expect(MEASURE_HASH).toBe('#cf-measure');
    expect(openedForMeasuring('#cf-measure')).toBe(true);
  });
  it.each(['', '#', '#cf-measure-2', '#CF-MEASURE', '#x#cf-measure', 'cf-measure', '?cf-measure', '#cf-measure ', '#measure'])('is not a page whose fragment is %j', (hash) => {
    expect(openedForMeasuring(hash)).toBe(false);
  });
});
