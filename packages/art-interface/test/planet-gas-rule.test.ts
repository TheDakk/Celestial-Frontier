/* The gas composer's pixel arithmetic, held two ways on the test kit. First against the kit's rule ("Painting the
   wrap") written out a second time here, plainly, with ordinary division and whole numbers of any size: which row
   and column of which drawing every brush cell reads. Then by a change detector: the whole hashes of a dozen
   composed test-kit maps. The test kit is made in code, so these are hashes of no artist's work. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SINE, gasBrush, gasMap, gasPlan, parsePlanetKit, type GasPlan, type PlanetKit } from '../src/index';
import { testGasKitText } from './planet-kit-support';

const TEXT = testGasKitText();
const KIT = parsePlanetKit(TEXT);
const floorDiv = (a: bigint, b: bigint): bigint => (a >= 0n ? a / b : -((-a + b - 1n) / b));
const sine = (tick: number): number => {
  const part = tick % 768;
  const half = part % 384;
  return (part < 384 ? 1 : -1) * SINE[Math.min(half, 384 - half)]!;
};

/** The kit's rule, steps 1 to 5, as the kit states it: the brush cells of a plan before the mend. */
function ruleBrush(plan: GasPlan, kit: PlanetKit, width: number): Uint8Array {
  const p = width === 192 ? 2 : 1;
  const [w, h] = [width / p, width / p / 3];
  const tier = kit.tiers.get(width)!;
  let field = new Uint8Array(w * h);
  // 1. Ribbons north to south: column (p x - p floor(phase w / 384)) mod W of the mirrored drawing, row
  //    floor(((y + 0.5) 32 / h - T) n / B + (H - n) / 2), a negative row skipped and a high row held to the last.
  for (const ribbon of plan.ribbons) {
    const own = kit.tables.get(`ribbon/${ribbon.name}`);
    const rest = kit.tables.get('ribbons-else')!;
    const name = own !== undefined ? own[p === 1 ? 0 : 2]! : `${rest[0]}/${ribbon.name}-${ribbon.variant}`;
    const n = Number(own !== undefined ? own[p === 1 ? 1 : 3] : rest[p]);
    const piece = tier.get(name)!;
    for (let y = 0; y < h; y++) {
      // ((2y + 1) 32 - 2 h T) n / (2 h B) + (H - n) / 2, over the one lower part 2 h B.
      const row = Math.floor((((2 * y + 1) * 32 - 2 * h * ribbon.top) * n + h * ribbon.depth * (piece.h - n)) / (2 * h * ribbon.depth));
      if (row < 0) continue;
      for (let x = 0; x < w; x++) {
        const column = (((p * x - p * Math.floor((ribbon.phase * w) / 384)) % width) + width) % width;
        const ink = piece.values[Math.min(row, piece.h - 1) * piece.w + (ribbon.mirror ? piece.w - 1 - column : column)]!;
        if (ink !== 0) field[y * w + x] = ink;
      }
    }
  }
  // 2. Winds: R = 2 h radius, t = floor(256 max(0, R - |(2y + 1) 128 - 2 h centre|) / R), weight = floor(t t (768 -
  //    2t) / 256), each wind adds floor(weight amplitude S / 65536); the row read is roundEven(y + push h / (128
  //    65536)), held to the map.
  const unit = 128n * 65536n;
  const displaced: bigint[] = Array.from({ length: w * h }, (_, i) => BigInt(Math.floor(i / w)) * unit);
  for (const wind of plan.winds) {
    const R = 2 * h * wind.radius;
    for (let y = 0; y < h; y++) {
      const t = Math.floor((256 * Math.max(0, R - Math.abs((2 * y + 1) * 128 - 2 * h * wind.centre))) / R);
      const weight = Math.floor((t * t * (768 - 2 * t)) / 256);
      for (let x = 0; x < w; x++) displaced[y * w + x]! += floorDiv(BigInt(weight * wind.amplitude) * BigInt(sine(wind.frequency * x * (768 / w) + 2 * wind.phase)), 65536n) * BigInt(h);
    }
  }
  const blown = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = displaced[y * w + x]!;
      let row = floorDiv(at, unit);
      const twice = 2n * (at - row * unit);
      if (twice > unit || (twice === unit && (row & 1n) === 1n)) row += 1n;
      blown[y * w + x] = field[Math.max(0, Math.min(h - 1, Number(row))) * w + x]!;
    }
  }
  field = blown;
  const night = (kit.tables.get('night') ?? []).includes(plan.family);
  const swapsOf = (words: readonly string[]): [number, number][] => words.map((word) => word.split(':').map(Number) as [number, number]);
  if (night) {
    const swap = new Map(swapsOf(kit.tables.get('night-ribbon') ?? []));
    field = field.map((ink) => swap.get(ink) ?? ink);
  }
  // 3 to 5. The hood, then the others in the plan's order: a stamp max(3, floor(sw width / (100 p))) by max(2,
  //    floor(sh height / (100 p))) cells (the hood w across), each cell reading floor(i sw / dw), floor(j sh / dh) of
  //    the mirrored drawing; its middle at column floor(longitude w / 384) and at the first row whose carried place
  //    is nearest floor(latitude h / 128), less half its size each way; wrapped east and west, clipped at the poles.
  const order = [...plan.events.filter((event) => event.kind === 'polar-hood'), ...plan.events.filter((event) => event.kind !== 'polar-hood')];
  for (const event of order) {
    const table = kit.tables.get(`event/${event.kind}`)!;
    const stamp = tier.get(table[0]!)!;
    const inks = Array.from({ length: 17 }, (_, i) => i);
    for (const [from, to] of swapsOf(table.slice(1))) inks[from] = to;
    if (night) for (const [from, to] of swapsOf(kit.tables.get(`night-event/${event.kind}`) ?? [])) inks[from] = to;
    const hood = event.kind === 'polar-hood';
    const dw = hood ? w : Math.max(3, Math.floor((stamp.w * event.width) / (100 * p)));
    const dh = Math.max(2, Math.floor((stamp.h * event.height) / (100 * p)));
    const X = Math.floor((event.longitude * w) / 384);
    const centre = BigInt(Math.floor((event.latitude * h) / 128)) * unit;
    let [anchor, best] = [0, -1n];
    for (let y = 0; y < h; y++) {
      const off = displaced[y * w + X]! - centre;
      const far = off < 0n ? -off : off;
      if (best < 0n || far < best) [anchor, best] = [y, far];
    }
    for (let j = 0; j < dh; j++) {
      const y = hood ? j : anchor - Math.floor(dh / 2) + j;
      if (y < 0 || y >= h) continue;
      for (let i = 0; i < dw; i++) {
        const column = Math.floor((i * stamp.w) / dw);
        const ink = inks[stamp.values[Math.floor((j * stamp.h) / dh) * stamp.w + (event.mirror ? stamp.w - 1 - column : column)]!]!;
        if (ink !== 0) field[y * w + ((((X - Math.floor(dw / 2) + i) % w) + w) % w)] = ink;
      }
    }
  }
  return field;
}

const plain = (): GasPlan => ({
  seed: 0, family: 'ember', profile: 'quiet', swatches: gasPlan(1, KIT).swatches, winds: [], events: [],
  ribbons: [
    { name: 'north', kind: 'cap', variant: 1, top: 0, depth: 16, phase: 0, mirror: false },
    { name: 'south', kind: 'cap', variant: 1, top: 16, depth: 16, phase: 0, mirror: false },
  ],
});
const cells = (plan: GasPlan, width: number): string => Buffer.from(gasBrush(plan, KIT, width).values).toString('latin1');
const ruled = (plan: GasPlan, width: number): string => Buffer.from(ruleBrush(plan, KIT, width)).toString('latin1');
const differing = (a: string, b: string): number => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };

describe('the gas composer reads, cell for cell, what the kit\'s rule says', () => {
  it('on the plans of 120 consecutive seeds, at both sizes: wild worlds, rare openings, night worlds and hoods among them', () => {
    const met = { wild: 0, rare: 0, night: 0, hood: 0, linen: 0 };
    for (let seed = 1; seed <= 120; seed++) {
      const plan = gasPlan(seed, KIT);
      if (plan.profile === 'wild') met.wild++;
      if (plan.family === 'night') met.night++;
      if (plan.events.some((event) => event.kind === 'breaking-comb' || event.kind === 'banner-front')) met.rare++;
      if (plan.events.some((event) => event.kind === 'polar-hood')) met.hood++;
      if (plan.ribbons.some((ribbon) => ribbon.name === 'linen')) met.linen++;
      for (const width of [384, 192]) expect(`seed ${seed}, ${width} wide: ${differing(cells(plan, width), ruled(plan, width))} cells differ`).toBe(`seed ${seed}, ${width} wide: 0 cells differ`);
    }
    for (const count of Object.values(met)) expect(count).toBeGreaterThanOrEqual(4);
  });
  it('a ribbon\'s row is read at the middle of each cell, from the drawing and at the depth its own tier names', () => {
    // Ribbons of every depth from 2 to 14 cells, of the three sorts: one drawing at one depth a tier (north), two
    // tiers of different drawings and depths (linen), and a drawing by its variant at the kit's shared depths (sail).
    for (const name of ['north', 'linen', 'sail']) {
      for (let depth = 2; depth <= 14; depth++) {
        const plan = plain();
        plan.ribbons = [{ name: 'north', kind: 'cap', variant: 1, top: 0, depth: 9, phase: 0, mirror: false }, { name, kind: 'light', variant: 2, top: 9, depth, phase: 7, mirror: true }, { name: 'south', kind: 'cap', variant: 1, top: 9 + depth, depth: 23 - depth, phase: 0, mirror: false }];
        for (const width of [384, 192]) expect(`${name} ${depth} deep, ${width} wide: ${differing(cells(plan, width), ruled(plan, width))}`).toBe(`${name} ${depth} deep, ${width} wide: 0`);
      }
    }
  });
  it('a wind\'s reach is rounded down to a 256th, and its push down, to the north as to the south', () => {
    // Winds of every reach from 1 to 40 rows and heights from 1 to 61, a whole wave round: every row is pushed
    // south on half the globe and north on the other half.
    for (let radius = 1; radius <= 40; radius += 3) {
      for (const amplitude of [1, 2, 5, 12, 33, 61]) {
        const plan = plain();
        plan.winds.push({ centre: 61, radius, frequency: 1, amplitude, phase: 5 * radius });
        for (const width of [384, 192]) expect(`reach ${radius}, height ${amplitude}, ${width} wide: ${differing(cells(plan, width), ruled(plan, width))}`).toBe(`reach ${radius}, height ${amplitude}, ${width} wide: 0`);
      }
    }
  });
  it('a push to the north is rounded down like one to the south: a row carried north by a part under exactly a half is read at the even row', () => {
    // A wind of reach 13 and height 14 pushes the two rows about its middle north by 819,200 and a fraction parts
    // where its wave stands at tick 520: rounded down, 819,200 parts, twelve and a half rows exactly, and the row is
    // read at the even row. Rounded toward nothing it would be a part less than a half, and read a row further south.
    let met = 0;
    // Caps of 13 and 19 cells, so that neighbouring rows of the map read different rows of their drawings.
    const uneven = (): GasPlan => {
      const plan = plain();
      plan.ribbons[0]!.depth = 13;
      plan.ribbons[1] = { ...plan.ribbons[1]!, top: 13, depth: 19 };
      return plan;
    };
    const still = gasBrush(uneven(), KIT, 384);
    for (let centre = 31; centre <= 111; centre += 2) {
      for (let phase = 0; phase < 256; phase += 7) {
        const windy = uneven();
        windy.winds.push({ centre, radius: 13, frequency: 1, amplitude: 14, phase });
        const blown = gasBrush(windy, KIT, 384);
        const x = 260 - phase;
        // Row `centre` stands at centre less 12 and a half: an odd centre is read 13 rows north, at the even row.
        const [even, other] = [still.values[(centre - 13) * 384 + x]!, still.values[(centre - 12) * 384 + x]!];
        expect(blown.values[centre * 384 + x]).toBe(even);
        if (even === other) continue;
        met++;
        if (met <= 3) expect(cells(windy, 384)).toBe(ruled(windy, 384));
      }
    }
    expect(met).toBeGreaterThan(3);
  });
  it('a stamp\'s cells read their drawing\'s columns rounded down, and its middle is its longitude\'s cell rounded down', () => {
    // The banner is not its own mirror image; at every longitude of an eighth of the turn and at scales that do not
    // divide its drawing evenly.
    for (let longitude = 0; longitude < 48; longitude++) {
      for (const [across, down] of [[100, 100], [94, 147], [135, 112], [61, 100], [173, 131]] as const) {
        const plan = plain();
        plan.events.push({ kind: 'banner-front', longitude, latitude: 70, width: across, height: down, mirror: longitude % 2 === 1 });
        for (const width of [384, 192]) expect(`banner at ${longitude}, ${across} by ${down}, ${width} wide: ${differing(cells(plan, width), ruled(plan, width))}`).toBe(`banner at ${longitude}, ${across} by ${down}, ${width} wide: 0`);
      }
    }
  });
});

describe('a change detector: the bytes the composer makes of the test kit', () => {
  // NOT a proof: these were recorded from the composer itself, at a tip where tools/check-planet-kit.mjs exits 0 on
  // the live kit. They say only that the composed bytes have changed since.
  const PINNED: Readonly<Record<string, string>> = {
    'seed 1, 384 wide': '72708faabee8f6afddbf2cd3a2be50dbb5f911f36d41672ccf95d7bf955cfced',
    'seed 1, 192 wide': '10d5cf19d53baccd46d0a58952f927a87da8b8a06d7a20550d168a2c69519c18',
    'seed 2, 384 wide': '8acc8b8be6a1bf1f189b4c410304245ab8c5486defd5c733d204b9b5b058abb2',
    'seed 3, 192 wide': '5b810552e0792eb79a9c49ca8e794453df3cad54de8a82d7b2bba2a72e46399c',
    'seed 5, 384 wide': '8281d364e59cbef92a5c7d7274d2c8474d36bba5c69e0438095afc81c0d5b90b',
    'seed 6, 192 wide': '875d1bff23299bad7c80bfcdaaa20983eec4c371702bea90de6425d7301491ff',
    'seed 7, 384 wide': '4b1a89d9ea22e8e944ebeffd048e95e2c7e14ffec4f8434966638370b59b2d50',
    'seed 8, 192 wide': 'c687cd4bcbc4b7dab346d0215178d7e8e52f5a36942c7776bac7d99d40fa3467',
    'seed 11, 384 wide': 'e1b7258a62d51f7fd32c6c0544844036890aa1e68030fff5841063bea88fdcba',
    'seed 14, 192 wide': 'e8763aae73c7de0696671c779d3a6a72e16cd3171a5e888b0758907a7446fc1a',
    'seed 18, 384 wide': '06703d6b8e09844783ff6d562723623967fc5fbdd0d463f9ba32780403571f23',
    'seed 20, 192 wide': '05510da50a19efc1dcc0169656074672308be5edd1d6b4fb47f521b0ede1e825',
  };
  it('the whole hashes of a dozen composed maps are the ones recorded; if not, the composed bytes changed: run tools/check-planet-kit.mjs on the live kit before re-recording', () => {
    const made: Record<string, string> = {};
    const met = { wild: 0, rare: 0, night: 0, hood: 0 };
    for (const [seed, width] of [[1, 384], [1, 192], [2, 384], [3, 192], [5, 384], [6, 192], [7, 384], [8, 192], [11, 384], [14, 192], [18, 384], [20, 192]] as const) {
      const plan = gasPlan(seed, KIT);
      if (plan.profile === 'wild') met.wild++;
      if (plan.family === 'night') met.night++;
      if (plan.events.some((event) => event.kind === 'breaking-comb' || event.kind === 'banner-front')) met.rare++;
      if (plan.events.some((event) => event.kind === 'polar-hood')) met.hood++;
      made[`seed ${seed}, ${width} wide`] = createHash('sha256').update(gasMap(plan, KIT, width).values).digest('hex');
    }
    // A wild world, a rare opening, a night world and a hood are among the twelve.
    expect(Object.values(met).every((count) => count >= 1), JSON.stringify(met)).toBe(true);
    expect(made, 'the composed bytes changed: run `tools/check-planet-kit.mjs` on the live kit before re-recording').toEqual(PINNED);
  });
});
