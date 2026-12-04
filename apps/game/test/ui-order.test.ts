// The order of names a player reads is the same on every device: it never asks the device's language.
// LEGACY celestial-frontier.html, v1.8.9, 15232: the Compendium's order ends in `a.kind.localeCompare(b.kind) ||
// a.name.localeCompare(b.name)`, which the browser's own language decides. Rule 2 says a seed's results are the same
// everywhere; the comparison here gives the order an English device gives, on every device.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { _EARTH_NAMES } from '@cf/domain-descriptors';
import { speciesName } from '@cf/domain-speciestraits';
import { compareCodexEntriesV1 } from '../src/compendium';
import { compareNames } from '../src/ui';

afterEach(() => { vi.restoreAllMocks(); });

/** Makes every `localeCompare` of the page answer as a device of this language does. */
function deviceSpeaks(language: string): void {
  const collator = new Intl.Collator(language);
  vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (this: string, other: string) { return collator.compare(String(this), other); });
}
const entry = (name: string, kind = 'Fauna') => ({ name, kind, realm: 'Land Fauna', tier: 1, hybrid: false });
const sorted = (names: readonly string[]): string[] => names.map((name) => entry(name)).sort(compareCodexEntriesV1).map((one) => one.name);

describe('the order of names', () => {
  it('the instrument: a Danish device puts Aardvark after Jaguar, a Lithuanian one puts Yak before Jaguar, an English one neither', () => {
    expect([new Intl.Collator('da').compare('Aardvark', 'Jaguar') > 0, new Intl.Collator('lt').compare('Yak', 'Jaguar') < 0]).toEqual([true, true]);
    expect([new Intl.Collator('en').compare('Aardvark', 'Jaguar') < 0, new Intl.Collator('en').compare('Yak', 'Jaguar') > 0]).toEqual([true, true]);
  });

  it('the Compendium reads Aardvark, Jaguar, Yak on a Danish and on a Lithuanian device, as on an English one', () => {
    for (const language of ['da', 'lt', 'cs', 'et', 'cy', 'en']) {
      deviceSpeaks(language);
      expect(sorted(['Yak', 'Jaguar', 'Aardvark']), language).toEqual(['Aardvark', 'Jaguar', 'Yak']);
      expect(sorted(['Clouded Leopard', 'Tiger', 'Zebra', 'Thrips', 'Chimpanzee']), language).toEqual(['Chimpanzee', 'Clouded Leopard', 'Thrips', 'Tiger', 'Zebra']);
      vi.restoreAllMocks();
    }
    // The kinds too: one order of the four on every device.
    deviceSpeaks('da');
    expect(['Microbe', 'Fungi', 'Flora', 'Fauna'].map((kind) => entry('Same', kind)).sort(compareCodexEntriesV1).map((one) => one.kind)).toEqual(['Fauna', 'Flora', 'Fungi', 'Microbe']);
  });

  it('the legacy game\'s own names keep the order an English device gives them: every Earth name and 2,500 generated ones', () => {
    const english = new Intl.Collator('en');
    const earth = [...new Set(Object.values(_EARTH_NAMES).flat())];
    const generated = [...new Set(Array.from({ length: 2500 }, (_, seed) => speciesName(seed * 7919 + 1)))];
    expect([earth.length > 900, generated.length > 1000]).toEqual([true, true]);
    for (const names of [earth, generated]) {
      expect([...names].sort(compareNames)).toEqual([...names].sort((a, b) => english.compare(a, b)));
    }
  });

  it('orders without case, a space, a hyphen and an apostrophe before digits before letters, the shorter first; and is never undecided between two different names', () => {
    expect(['b', 'A', 'a b', 'ab', 'a-b', 'a1', 'a\'b', 'a’b', 'a'].sort(compareNames)).toEqual(['a', 'A', 'a b', 'a-b', 'a’b', 'a\'b', 'a1', 'ab', 'b']);
    expect([compareNames('Lionfish', 'Lion’s Mane') > 0, compareNames('Lion', 'Lionfish') < 0, compareNames('a1', 'ab') < 0, compareNames('a b', 'a1') < 0, compareNames('same', 'same')]).toEqual([true, true, true, true, 0]);
    expect([compareNames('a', 'A') !== 0, Math.sign(compareNames('a', 'A')) === -Math.sign(compareNames('A', 'a'))]).toEqual([true, true]);
  });
});
