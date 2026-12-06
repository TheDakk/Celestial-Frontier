// The Atlas chart places its lights and answers a press as it did before the exact maths. The "before" is worked out
// here by an independent path that still calls Math.cos, Math.sin and Math.hypot (LEGACY 14495, 14597-14598); what is
// compared is discrete: the picture pixel of every light, and the light a press picks.
import { describe, expect, it } from 'vitest';
import { ATLAS_CHART_PIXEL, atlasChart, atlasChartPick, type AtlasRow } from '../src/atlas';

const GOLDEN = 2.399963;
const GROUPS: ReadonlyArray<readonly [number, number, number]> = [[90, -60, 40], [3300.2087332308292, 3564.7649709135294, 17], [-1210.5, 880.25, 5]];
const rows: AtlasRow[] = GROUPS.flatMap(([x, y, n], g) => Array.from({ length: n }, (_, i): AtlasRow =>
  ({ id: `p${g}-${i}`, title: `place ${i}`, sub: '', badge: '', fav: false, home: false, t: 0, place: { type: 'galaxy', gal: { x, y, seed: 1 } } })));

type Light = { id: string; x: number; y: number };
/** The lights as they were placed: each group's first light is its middle, and the rest ring it by the golden angle. */
function lightsBefore(chart: ReturnType<typeof atlasChart>, cos: (x: number) => number, sin: (x: number) => number): Light[] {
  const out: Light[] = [];
  let at = 0;
  for (const [, , n] of GROUPS) {
    const base = chart.lights[at]!;
    for (let i = 0; i < n; i++) {
      const radius = i === 0 ? 0 : 9 + ((i * 7) % 3) * 2.4;
      out.push({ id: chart.lights[at + i]!.id, x: base.x + cos(i * GOLDEN) * radius, y: base.y + sin(i * GOLDEN) * radius });
    }
    at += n;
  }
  return out;
}
function pickBefore(lights: readonly Light[], x: number, y: number): string | null {
  let best: Light | null = null, distance = Infinity;
  for (const light of lights) { const d = Math.hypot(light.x - x, light.y - y); if (d < distance) { distance = d; best = light; } }
  return best !== null && distance <= 16 ? best.id : null;
}
const pixel = (v: number): number => Math.round(v / ATLAS_CHART_PIXEL);

function compare(cos: (x: number) => number, sin: (x: number) => number): { lights: number; presses: number; pixels: number; picks: number; picked: number } {
  const out = { lights: 0, presses: 0, pixels: 0, picks: 0, picked: 0 };
  for (let width = 240; width <= 1400; width += 4) {
    const chart = atlasChart(rows, width, { x: 400, y: 200 });
    const before = lightsBefore(chart, cos, sin);
    expect(chart.lights.length).toBe(62);
    chart.lights.forEach((light, i) => {
      out.lights += 1;
      if (pixel(light.x) !== pixel(before[i]!.x) || pixel(light.y) !== pixel(before[i]!.y)) out.pixels += 1;
    });
    if (width % 40 !== 0) continue;
    for (let y = 0; y < chart.h; y += 5) for (let x = 0; x < chart.w; x += 5) {
      const now = atlasChartPick(chart, x, y);
      out.presses += 1;
      if (now !== null) out.picked += 1;
      if (now !== pickBefore(before, x, y)) out.picks += 1;
    }
  }
  return out;
}

describe('the Atlas chart and the exact maths', () => {
  it('every light is on the same picture pixel and every press picks the same light', () => {
    const got = compare(Math.cos, Math.sin);
    expect(got.lights).toBe(291 * 62);
    expect(got.presses).toBeGreaterThan(500_000);
    expect(got.picked).toBeGreaterThan(1000);
    expect({ pixels: got.pixels, picks: got.picks }).toEqual({ pixels: 0, picks: 0 });
  });

  it('the check bites: an angle a hundredth of a turn off moves lights and changes picks', () => {
    const got = compare((x) => Math.cos(x + 0.0628), (x) => Math.sin(x + 0.0628));
    expect(got.pixels).toBeGreaterThan(0);
    expect(got.picks).toBeGreaterThan(0);
  });
});
