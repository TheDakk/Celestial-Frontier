// The pack load check needs a browser, so it is no part of the gate. What it reckons without one is held here: its
// arguments, the middle of its runs, what it makes of a load's records, and the table it prints.
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROWS, cell, gapKinds, median, medianColumn, notReady, parseArgs, sceneGapWords, summarise, table, type LoadRecord } from '../tools/pack-load-check.mjs';

const status = (at: number, name: string, state = 'ready') => ({ name: 'cf:pack:status', at, detail: { name, state } });
const RECORD: LoadRecord = {
  listed: 3,
  marks: [status(500, 'parts-shared'), status(900, 'parts-a'), { name: 'cf:creature:gap', at: 950, detail: { key: 'k', gap: 'part:leg:walk' } },
    status(1200, 'scene-b', 'standin'), { name: 'cf:creature:catalogue', at: 3300, detail: { packs: 2, refused: [] } }, { name: 'cf:scene:gap', at: 4000, detail: { gap: 'kit:savanna' } },
    { name: 'cf:creature:gap', at: 4100, detail: { key: 'k2', gap: 'part:tail:rest' } }],
  longTasks: [{ at: 100, duration: 300 }, { at: 1000, duration: 150 }, { at: 1250, duration: 2040 }, { at: 3400, duration: 80 }],
  lag: [{ at: 1250, duration: 2060 }, { at: 100, duration: 310 }],
  requests: [{ pack: true, transferred: 1000, decoded: 4000 }, { pack: true, transferred: 500, decoded: 500 }, { pack: false, transferred: 70, decoded: 200 }],
  mapFirstPaint: 640, firstContentfulPaint: 700, heap: { usedSize: 50 * 1024 * 1024, totalSize: 60 * 1024 * 1024, backingStorageSize: 1024 * 1024 }, rss: 300 * 1024 * 1024, rssPeak: null, rssAll: null,
};

describe('pack load check: arguments', () => {
  it('measures three slowed cold loads of the built game, with no still, when told nothing', () => {
    const args = parseArgs([]);
    expect(args).toMatchObject({ runs: 3, rate: 4, out: null, withoutPacks: false, withPacks: true });
    expect(args.dist.replaceAll('\\', '/').endsWith('apps/game/dist')).toBe(true);
  });
  it('takes each argument it names', () => {
    expect(parseArgs(['--dist', 'a/b', '--runs', '5', '--rate', '1', '--out', 'stills', '--without-packs']))
      .toEqual({ dist: resolve('a/b'), runs: 5, rate: 1, out: resolve('stills'), withoutPacks: true, withPacks: true });
    expect(parseArgs(['--only-without-packs'])).toMatchObject({ withoutPacks: true, withPacks: false });
  });
  it.each([
    [['--speed', '2'], 'unknown argument --speed'],
    [['--runs'], '--runs needs a value'],
    [['--out', '--runs', '2'], '--out needs a value'],
    [['--runs', '0'], '--runs takes a whole number from 1 to 20, not 0'],
    [['--rate', '2.5'], '--rate takes a whole number from 1 to 20, not 2.5'],
    [['--runs', '21'], '--runs takes a whole number from 1 to 20, not 21'],
  ])('refuses %j in words', (argv, words) => {
    expect(() => parseArgs(argv)).toThrow(words);
  });
});

describe('pack load check: what a load came to', () => {
  const values = summarise(RECORD);
  it('times the packs and the catalogue from the marks', () => {
    expect(values).toMatchObject({ firstContentfulPaint: 700, mapFirstPaint: 640, firstPack: 500, lastPack: 1200, catalogue: 3300, packToCatalogue: 2100, packsReady: '2 / 3' });
  });
  it('counts the long tasks, and takes as the catalogue\'s the longest that runs between the last pack and the catalogue', () => {
    expect(values).toMatchObject({ longTasks: 4, longTaskTotal: 2570, longestTask: 2040, longestTaskAt: 1250, longestLag: 2060, catalogueBlock: 2040 });
    // A task that ended before the last pack, or began after the catalogue, is not the catalogue's.
    expect(summarise({ ...RECORD, longTasks: [{ at: 100, duration: 900 }, { at: 3400, duration: 5000 }] })['catalogueBlock']).toBe(0);
  });
  it('sums what was fetched, packs apart from the rest', () => {
    expect(values).toMatchObject({ packBytesTransferred: 1500, packBytesDecoded: 4500, restBytesTransferred: 70, restBytesDecoded: 200, requests: '2 / 1' });
  });
  it('has no time for what a load with no pack never reaches', () => {
    expect(summarise({ ...RECORD, listed: 0, marks: [], longTasks: [], lag: [] }))
      .toMatchObject({ firstPack: null, lastPack: null, catalogue: null, packToCatalogue: null, packsReady: '0 / 0', longestTask: 0, longestTaskAt: null, longestLag: 0, catalogueBlock: 0 });
  });
  it('names the packs that are not ready, and the kinds of gap with their counts', () => {
    expect(notReady(RECORD.marks)).toEqual(['scene-b: standin']);
    expect(gapKinds(RECORD.marks)).toEqual(['part x2', 'scene kit x1']);
    expect(gapKinds(RECORD.marks.slice(0, 2))).toEqual([]);
  });
  it('gives each scene gap in its own words, once', () => {
    const again = { name: 'cf:scene:gap', at: 5000, detail: { gap: 'kit:savanna' } };
    expect(sceneGapWords([...RECORD.marks, again, { name: 'cf:scene:gap', at: 5100, detail: { gap: 'pose:alert:oryx' } }])).toEqual(['kit:savanna', 'pose:alert:oryx']);
    expect(sceneGapWords(RECORD.marks.slice(0, 3))).toEqual([]);
  });
});

describe('pack load check: the table', () => {
  it('finds the middle of an odd and of an even count, and none where a value is missing', () => {
    expect(median([30, 10, 20])).toBe(20);
    expect(median([40, 10, 20, 30])).toBe(25);
    expect(median([7])).toBe(7);
    expect(median([])).toBeNull();
    expect(median([1, null, 3])).toBeNull();
  });
  it('writes a time whole, bytes as MB to one place, and a dash for nothing', () => {
    expect(cell(1234.56, 'ms')).toBe('1235');
    expect(cell(157286400, 'MB')).toBe('150.0');
    expect(cell(null, 'ms')).toBe('-');
    expect(cell('2 / 3', 'text')).toBe('2 / 3');
  });
  it('has a row for each measure and a column for each load, the median among them', () => {
    const slow = summarise({ ...RECORD, marks: RECORD.marks.map((mark) => ({ ...mark, at: mark.at * 2 })) });
    const columns = [{ name: 'cold 1', values: summarise(RECORD) }, { name: 'cold 2', values: slow }, { name: 'cold 3', values: summarise(RECORD) }];
    const middle = medianColumn('cold median', columns);
    expect(middle.values).toMatchObject({ catalogue: 3300, packToCatalogue: 2100, packsReady: '2 / 3', heapUsed: 50 * 1024 * 1024, rssPeak: null });
    const lines = table([...columns, middle]).split('\n');
    expect(lines).toHaveLength(ROWS.length + 1);
    expect(lines[0]!.trim().split(/\s{2,}/)).toEqual(['cold 1', 'cold 2', 'cold 3', 'cold median']);
    expect(lines.find((line) => line.startsWith('catalogue built, ms'))!.trim().split(/\s{2,}/)).toEqual(['catalogue built, ms', '3300', '6600', '3300', '3300']);
    expect(lines.find((line) => line.startsWith('JS heap used after the load'))!.trim().split(/\s{2,}/).slice(1)).toEqual(['50.0', '50.0', '50.0', '50.0']);
    expect(lines.find((line) => line.startsWith('renderer process memory, highest seen'))!.trim().split(/\s{2,}/).slice(1)).toEqual(['-', '-', '-', '-']);
    // Every line is as wide as its last column needs and no wider: no line ends in a space.
    expect(lines.every((line) => line === line.trimEnd())).toBe(true);
  });
  it('gives a text row no median when the loads differ', () => {
    const other = summarise({ ...RECORD, marks: RECORD.marks.slice(0, 1) });
    expect(medianColumn('m', [{ name: 'a', values: summarise(RECORD) }, { name: 'b', values: other }]).values['packsReady']).toBeNull();
  });
});
