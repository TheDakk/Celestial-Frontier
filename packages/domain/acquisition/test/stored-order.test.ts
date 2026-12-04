import { afterEach, describe, expect, it, vi } from 'vitest';
import { compareCodeUnits } from '../src/canonical.js';

// A stored list is read back only when each key is greater than the last by code units (the Guardian companions'
// rows: `creatureId <= priorCreatureId` throws; the combat ledger's conquests and loss rows: `strictAscending`
// answers a corrupt carrier). So the writer orders by code units too, on every device. The two writers are held end
// to end in `guardian-companion.test.ts` here and in `combat-settlement.test.ts` of @cf/persistence; this is the rule.

const hex = (head: string): string => head.padEnd(64, '0');
/** Two companions' ids: Danish and Norwegian read "aa" as one letter after "z". */
const CREATURES = [`creature-v1:${hex('aa3f')}`, `creature-v1:${hex('f00d')}`];
/** Two worlds whose galaxy seeds are one the other's leading digits: collation puts "@" before a digit on every device. */
const WORLDS = ['CF1|g:9990@90,-60|s:424242@560,170|p:133#2', 'CF1|g:999@90,-60|s:424242@560,170|p:133#2'];
const LOSSES = CREATURES.map((id) => `combat-loss-xp/v1|${id}|${WORLDS[0]!}`);

/** The reader's rule, as both readers state it. */
const readable = (keys: readonly string[]): boolean => keys.every((key, index) => index === 0 || keys[index - 1]! < key);
/** Makes every `localeCompare` answer as a device of this language does. */
function device(language: string): void {
  const collator = new Intl.Collator(language);
  vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (this: string, other: string) { return collator.compare(String(this), other); });
}
const shuffles = (keys: readonly string[]): string[][] => [[...keys], [...keys].reverse()];

describe('the order of a stored list', () => {
  afterEach(() => vi.restoreAllMocks());

  it('the examples are real: a device\'s own collation writes a list its reader refuses', () => {
    for (const language of ['da', 'nb']) {
      const collator = new Intl.Collator(language);
      expect([language, readable([...CREATURES].sort(collator.compare)), readable([...LOSSES].sort(collator.compare))]).toEqual([language, false, false]);
    }
    // Welsh reads "dd" as one letter after "d".
    expect(readable([`creature-v1:${hex('dd10')}`, `creature-v1:${hex('de10')}`].sort(new Intl.Collator('cy').compare))).toBe(false);
    for (const language of ['en', 'da', 'cs']) expect([language, readable([...WORLDS].sort(new Intl.Collator(language).compare))]).toEqual([language, false]);
  });

  it.each(['en', 'da', 'nb', 'cy', 'lt', 'cs'])('is the one its reader accepts on a device set to %s', (language) => {
    device(language);
    for (const keys of [CREATURES, WORLDS, LOSSES]) {
      for (const given of shuffles(keys)) {
        const stored = [...given].sort(compareCodeUnits);
        expect([language, readable(stored), stored]).toEqual([language, true, [...keys].sort()]);
      }
    }
    expect(compareCodeUnits('same', 'same')).toBe(0);
  });
});
