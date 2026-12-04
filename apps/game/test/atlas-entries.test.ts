// The Star Atlas as the save holds it and as the Atlas shows it: its lenses, its order, its words and its chart.
// LEGACY celestial-frontier.html, v1.8.9: `addToLog` 14405-14425, `renderLog` 14515-14586, `_paintAtlasChart` 14428-14514.
import { describe, expect, it } from 'vitest';
import {
  ATLAS_CHART_COLOURS, ATLAS_CHART_PIXEL, ATLAS_EMPTY, atlasChart, atlasChartPick, atlasChartPicture, atlasEmptyLens, atlasEntryOf, atlasIdOf, atlasList,
  atlasPlace, atlasRows, atlasWorldSeed, type AtlasRow,
} from '../src/atlas';
import { mulberry32 } from '@cf/domain-rand';
import { namedState } from './save-support';

const HOME_GAL = { x: 90, y: -60, seed: 999, size: 30 };
const SOL = { x: 560, y: 170, seed: 424242 };
const EARTH = { logId: 'p133', title: 'Earth', sub: 'Terran (Earth-like) world', badge: 'Home', where: { type: 'planet', gal: HOME_GAL, star: SOL, pseed: 133 } };
const row = (id: string, t: number, more: Record<string, unknown> = {}): [string, Record<string, unknown>] =>
  [id, { id, title: `T ${id}`, sub: `S ${id}`, badge: '', fav: false, t, thumb: null, sq: false, where: { type: 'galaxy', gal: { x: 10, y: 20, seed: 5 } }, ...more }];
const stateOf = (rows: Array<[string, Record<string, unknown>]>, more: Partial<ReturnType<typeof namedState>> = {}) =>
  ({ ...namedState('Vega'), logMap: rows, ...more });

describe('an Atlas entry', () => {
  it('is the card\'s id, title, subtitle, badge and place, charted at the time given, and never a favourite at first', () => {
    expect(atlasEntryOf(EARTH, null, 1_700_000_000_123.4)).toEqual({
      id: 'p133', title: 'Earth', sub: 'Terran (Earth-like) world', thumb: null, sq: false, badge: 'Home', where: EARTH.where, fav: false, t: 1_700_000_000_123,
    });
  });
  it('a world charted from inside its system is filed under its biome\'s name (LEGACY 14410-14415)', () => {
    expect(atlasEntryOf(EARTH, 'Temperate World', 5)!['sub']).toBe('Temperate World');
  });
  it('a card with no id cannot be charted; a title is cleaned and kept to 60 characters, a badge to 18', () => {
    expect(atlasIdOf({ title: 'A wormhole' })).toBeNull();
    expect(atlasEntryOf({ title: 'A wormhole' }, null, 5)).toBeNull();
    const entry = atlasEntryOf({ logId: 'g7', title: `<b>${'x'.repeat(80)}`, badge: 'y'.repeat(30) }, null, 5)!;
    expect([entry['title'], (entry['badge'] as string).length, entry['where']]).toEqual([`b${'x'.repeat(59)}`, 18, null]);
    expect(atlasEntryOf({ logId: 'g7', title: '<>' }, null, 5)!['title']).toBe('Charted place');
  });
  it('its line is kept to 120 characters, as the save\'s reader keeps it (LEGACY 16886)', () => {
    expect((atlasEntryOf({ logId: 'g7', title: 'G', sub: 's'.repeat(150) }, null, 5)!['sub'] as string).length).toBe(120);
    expect((atlasEntryOf({ logId: 'p7', title: 'P', sub: 'x' }, 'b'.repeat(150), 5)!['sub'] as string).length).toBe(120);
  });
  it('a place is a galaxy, a star in its galaxy or a world of its star; anything less is no place', () => {
    expect(atlasPlace(EARTH.where)).toEqual({ type: 'planet', gal: { x: 90, y: -60, seed: 999 }, star: SOL, pseed: 133 });
    expect(atlasPlace({ type: 'star', gal: HOME_GAL, star: SOL })).toEqual({ type: 'star', gal: { x: 90, y: -60, seed: 999 }, star: SOL });
    expect(atlasPlace({ type: 'galaxy', gal: HOME_GAL })).toEqual({ type: 'galaxy', gal: { x: 90, y: -60, seed: 999 } });
    for (const bad of [null, 'p133', {}, { type: 'star', gal: HOME_GAL }, { type: 'planet', gal: HOME_GAL, star: SOL }, { type: 'galaxy', gal: { x: 1, y: Number.NaN, seed: 2 } }, { type: 'moon', gal: HOME_GAL, star: SOL }]) {
      expect(atlasPlace(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('the Atlas through its lenses', () => {
  const rows = [row('g1', 100), row('p133', 200, { badge: 'Home' }), row('p134', 300), row('s9', 400, { fav: true }), row('p135', 50, { fav: true, badge: 'Life' })];
  const state = stateOf(rows, { homeId: 'p134', landed: [134, 135], conquered: [[135, { t: 1, tier: 2 }]] });
  const ids = (filter: Parameters<typeof atlasList>[1]): string[] => atlasList(state, filter).rows.map((one) => one.id);

  it('home first, then favourites, then the newest', () => {
    expect(ids('all')).toEqual(['p134', 's9', 'p135', 'p133', 'g1']);
  });
  it('favourites shows favourites and home, and counts favourites alone', () => {
    const list = atlasList(state, 'fav');
    expect([list.rows.map((one) => one.id), list.favourites, list.total, list.home?.id]).toEqual([['p134', 's9', 'p135'], 2, 5, 'p134']);
  });
  it('visited is the worlds stood on, settled the worlds conquered, life the entries with a badge', () => {
    expect([ids('visited'), ids('won'), ids('life')]).toEqual([['p134', 'p135'], ['p135'], ['p135', 'p133']]);
  });
  it('a row that is not a world is in neither world lens, whatever its number', () => {
    const odd = stateOf([row('s134', 1), row('px', 2)], { landed: [134], conquered: [[134, { t: 1, tier: 0 }]] });
    expect([atlasList(odd, 'visited').rows, atlasList(odd, 'won').rows]).toEqual([[], []]);
    expect([atlasWorldSeed('p134'), atlasWorldSeed('s134'), atlasWorldSeed('px')]).toEqual([134, null, null]);
  });
  it('rows read back whole: marks, time and place', () => {
    expect(atlasRows(state)[1]).toEqual({ id: 'p133', title: 'T p133', sub: 'S p133', badge: 'Home', fav: false, home: false, t: 200, place: { type: 'galaxy', gal: { x: 10, y: 20, seed: 5 } } });
  });
  it('says the legacy words for an empty Atlas and for each empty lens', () => {
    expect(ATLAS_EMPTY).toEqual({
      first: 'Nothing saved yet.', open: 'Open any survey and press', button: '+ Add to Star Atlas',
      last: 'Star your favorites and set a home, then jump between them from here.',
    });
    expect(atlasEmptyLens('won')).toBe('No settled worlds bookmarked yet — conquer one and add it here.');
    expect(atlasEmptyLens('life')).toBe('No living or civilized finds bookmarked yet.');
    expect([atlasEmptyLens('fav'), atlasEmptyLens('all')]).toEqual(Array(2).fill('No favorites yet — tap ☆ on any entry to star it.'));
    // The lens of worlds stood on has words of its own: a named improvement (the legacy game says the favourites' line there, 14560).
    expect(atlasEmptyLens('visited')).toBe('No worlds stood on yet — land on a world and it is listed here.');
  });
});

describe('the chart', () => {
  const at = (id: string, x: number, y: number, more: Partial<AtlasRow> = {}): AtlasRow =>
    ({ id, title: `Title of ${id} and more`, sub: '', badge: '', fav: false, home: false, t: 0, place: { type: 'galaxy', gal: { x, y, seed: 1 } }, ...more });

  it('is as wide as the Atlas less 26, never under 240, and 0.94 as tall', () => {
    expect([atlasChart([], 400, null).w, atlasChart([], 400, null).h, atlasChart([], 100, null).w, atlasChart([], 100, null).h]).toEqual([374, 352, 240, 226]);
  });
  it('fits its galaxies and the galaxy in view, 44 from the edge, and leaves out a row with no place', () => {
    const chart = atlasChart([at('g1', 0, 0), at('g2', 100, 0), { ...at('g3', 0, 0), place: null }], 266, { x: 50, y: 100 });
    // 240 by 226: the span is 100 both ways, so 138 screen pixels across it, centred.
    const scale = (226 - 88) / 100;
    expect(chart.lights.map((light) => [light.id, Math.round(light.x), Math.round(light.y)])).toEqual([['g1', 51, 44], ['g2', 189, 44]]);
    expect([Math.round(chart.here!.x), Math.round(chart.here!.y)]).toEqual([120, Math.round(44 + 100 * scale)]);
  });
  it('one galaxy alone sits in the middle: the span is never under 24', () => {
    const chart = atlasChart([at('g1', 500, 500)], 266, null);
    expect([chart.lights[0]!.x, chart.lights[0]!.y, chart.here]).toEqual([120, 113, null]);
  });
  it('places of one galaxy ring its first by the golden angle, and its glow widens with their number', () => {
    const chart = atlasChart([at('p1', 0, 0), at('p2', 0.04, 0), at('p3', 0, 0)], 266, null);
    const [first, second, third] = chart.lights;
    expect(chart.halos).toHaveLength(1);
    expect(chart.halos[0]!.r).toBeCloseTo(14 + 4 * Math.sqrt(3), 9);
    expect(Math.hypot(second!.x - first!.x, second!.y - first!.y)).toBeCloseTo(9 + (7 % 3) * 2.4, 9);
    expect(Math.hypot(third!.x - first!.x, third!.y - first!.y)).toBeCloseTo(9 + (14 % 3) * 2.4, 9);
    expect(Math.atan2(second!.y - first!.y, second!.x - first!.x)).toBeCloseTo(2.399963, 6);
  });
  it('names home and favourites, seven places at most, each in the colour of its kind', () => {
    const rows = [at('p1', 0, 0, { home: true }), ...Array.from({ length: 9 }, (_, i) => at(`s${i}`, 10 * (i + 1), 0, { fav: true })), at('c1', 200, 0)];
    const chart = atlasChart(rows, 400, null);
    expect(chart.lights.map((light) => light.label)).toEqual([
      '⌂ Title of p1 an', ...Array.from({ length: 6 }, (_, i) => `★ Title of s${i} `), null, null, null, null,
    ]);
    expect([chart.lights[0]!.colour, chart.lights[1]!.colour, chart.lights[10]!.colour].map((colour) => ATLAS_CHART_COLOURS[colour]))
      .toEqual([0x7fe6a0, 0xffd96a, 0xbfe8ff]);
  });
  it('a press travels to the nearest light within 16, and to none beyond', () => {
    const chart = atlasChart([at('g1', 0, 0), at('g2', 100, 0)], 266, null);
    expect(chart.lights.map((light) => [Math.round(light.x), Math.round(light.y)])).toEqual([[51, 113], [189, 113]]);
    expect([atlasChartPick(chart, 51, 113), atlasChartPick(chart, 60, 125), atlasChartPick(chart, 51, 130), atlasChartPick(chart, 180, 110), atlasChartPick(chart, 120, 113)])
      .toEqual(['g1', 'g1', null, 'g2', null]);
  });
  it('its picture is whole pixels of the chart\'s own colours, the same every time, with a light where each place is', () => {
    const chart = atlasChart([at('g1', 0, 0), at('p2', 100, 0, { fav: true })], 266, { x: 50, y: 50 });
    const letter = (text: string) => ({ w: text.length, h: 1, pixels: new Uint8Array(text.length).fill(1) });
    const picture = atlasChartPicture(chart, letter);
    expect([picture.w, picture.h]).toEqual([240 / ATLAS_CHART_PIXEL, 226 / ATLAS_CHART_PIXEL]);
    expect([...picture.pixels].every((value) => value > 0 && value < ATLAS_CHART_COLOURS.length)).toBe(true);
    expect(atlasChartPicture(chart, letter).pixels).toEqual(picture.pixels);
    const colourAt = (x: number, y: number): number => ATLAS_CHART_COLOURS[picture.pixels[Math.round(y / ATLAS_CHART_PIXEL) * picture.w + Math.round(x / ATLAS_CHART_PIXEL)]!]!;
    expect([colourAt(chart.lights[0]!.x, chart.lights[0]!.y), colourAt(chart.lights[1]!.x, chart.lights[1]!.y)]).toEqual([0xcdbcff, 0x7fe6a0]);
    // Home's light is the larger: a disc of radius 3 where another place's is 2 (LEGACY 14499-14501: 7 against 5).
    const lone = (home: boolean): number => {
      const one = atlasChart([at('g1', 0, 0, { home })], 266, null);
      const drawn = atlasChartPicture(one, () => ({ w: 0, h: 0, pixels: new Uint8Array(0) }));
      return [...drawn.pixels].filter((value) => ATLAS_CHART_COLOURS[value] === 0xcdbcff).length;
    };
    expect([lone(false), lone(true)]).toEqual([13, 29]);
    // The fixed star field: after the three colour washes' nine values, each of 140 stars takes a brightness, a
    // place across and a place down, then a width (LEGACY 14439-14453). A chart with no words on it is those stars
    // on empty space and nothing else.
    const bare = atlasChartPicture(atlasChart([], 266, null), () => ({ w: 0, h: 0, pixels: new Uint8Array(0) }));
    const random = mulberry32(777001);
    for (let i = 0; i < 9; i++) random();
    const places = new Set<number>();
    for (let i = 0; i < 140; i++) {
      random();
      const x = Math.floor(random() * bare.w);
      const y = Math.floor(random() * bare.h);
      random();
      places.add(y * bare.w + x);
    }
    expect(new Set([...bare.pixels].flatMap((value, index) => (value === 1 ? [] : [index])))).toEqual(places);
    // A chart with nothing mapped says so, in letters.
    const empty = atlasChartPicture(atlasChart([], 266, null), letter);
    expect(new Set(empty.pixels).has(4)).toBe(true);
  });
});
