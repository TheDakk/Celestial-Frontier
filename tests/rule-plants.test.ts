// The proof owed by step 1 of the everything-by-rule stream: plants, fungi and microbes are drawn from growth forms,
// and nothing else changed.
//   Before and after: fixtures/art/rule-plants-before-v1.json holds what 20,000 animal seeds and 5,000 seeds of each
//   other kingdom drew before any growth form code (tools/record-rule-plants-hashes.mjs, run at b786d595). The same
//   seeds are drawn here by today's code and must give the same hashes: every animal's whole recipe and picture, with
//   or without the growth forms loaded, and every plant whose form is not loaded.
//   The rule: over the same 5,000 plain consecutive seeds of each kingdom, with the placeholder forms loaded, none is
//   drawn as a fallback or with any other gap, every form and alternate is reached, and a seed draws the same bytes twice.
// Each check is proved both ways: a fault is planted and the check must catch it.
// What the hash run is and is not: with the placeholder parts about two animals in three are drawn as their family's
// fallback (the parts are medium only), so their picture hash is a fallback's; the recipe is hashed whole for every
// one of them. It covers plain seeds; animals the game marks (sea, air, extremophile, guardian scale) are compared
// directly, with and without the growth forms, further down.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCatalogueText, type Catalogue, type Part } from '@cf/art-format';
import { buildRecipe, GROWTH_ALTERNATES, GROWTH_FORMS, GROWTH_MARKS, RENDERER_VERSION, type Recipe } from '@cf/art-recipe';
import { buildTimeline, restingAction, TEMPLATES, type TemplateName } from '@cf/motion';
import { compose } from '@cf/art-compose';
import { testCatalogue, testGrowthCatalogue, testGrowthPackText, testPartsText } from '@cf/art-testparts';
import { makeGenome } from '@cf/domain-genome';
import { poseSweepBudget } from './support/budget';

// A pose-sweep file: it composes tens of thousands of creature poses. Its tests take the pose-sweep budget.
poseSweepBudget();

interface Run { kingdom: string; seeds: number; poses: string[]; blocks: string[] }
interface Fixture { rendererVersion: number; catalogue: string; block: number; runs: Run[] }
type Genome = Record<string, unknown>;
type Build = (genome: Genome, catalogue: Catalogue, seed: number) => Recipe;

const fixture: Fixture = JSON.parse(readFileSync(new URL('../fixtures/art/rule-plants-before-v1.json', import.meta.url), 'utf8'));
const plain = testCatalogue();
const growth = testGrowthCatalogue();
const today: Build = (genome, catalogue) => buildRecipe(genome, [], catalogue);

/** The recorder's roll-up, written again here: one line a seed (seed, whole recipe, each pose's hash, gaps and contact), a SHA-256 a block. */
function blocksOf(run: Run, catalogue: Catalogue, build: Build = today): string[] {
  const blocks: string[] = [];
  let block = createHash('sha256');
  for (let seed = 1; seed <= run.seeds; seed++) {
    const recipe = build(makeGenome(seed, run.kingdom, 1), catalogue, seed);
    const pictures = run.poses.map((pose) => {
      const { hash, gaps, contact } = compose(recipe, pose, catalogue);
      return [pose, hash, gaps, contact];
    });
    block.update(JSON.stringify([seed, recipe, pictures]) + '\n');
    if (seed % fixture.block === 0 || seed === run.seeds) {
      blocks.push(block.digest('hex'));
      block = createHash('sha256');
    }
  }
  return blocks;
}

/** The indexes at which two lists of block hashes differ. */
const differing = (a: readonly string[], b: readonly string[]): number[] => a.flatMap((hash, i) => (hash === b[i] ? [] : [i]));
const runOf = (kingdom: string): Run => fixture.runs.find((r) => r.kingdom === kingdom)!;

/** A catalogue without the parts and scaffolds `drop` names. */
function without(cat: Catalogue, drop: (id: string) => boolean): Catalogue {
  return { ...cat, parts: new Map([...cat.parts].filter(([id]) => !drop(id))), scaffolds: new Map([...cat.scaffolds].filter(([id]) => !drop(id))) };
}

describe('before and after growth forms', () => {
  it('the fixture is the long run it says it is', () => {
    expect(fixture.rendererVersion).toBe(RENDERER_VERSION);
    expect(fixture.catalogue).toBe('art-testparts');
    expect(fixture.runs.map((r) => [r.kingdom, r.seeds, r.poses, r.blocks.length])).toEqual([
      ['fauna', 20000, ['rest', 'strike'], 200], ['flora', 5000, ['rest'], 50], ['fungi', 5000, ['rest'], 50], ['microbe', 5000, ['rest'], 50],
    ]);
    // No two blocks alike: each is its own hundred seeds.
    for (const r of fixture.runs) expect(new Set(r.blocks).size, r.kingdom).toBe(r.blocks.length);
  });

  it('no animal of 20,000 consecutive seeds changes: the whole recipe and both pictures, by hash', () => {
    expect(differing(blocksOf(runOf('fauna'), plain), runOf('fauna').blocks)).toEqual([]);
  });

  it('nor with the growth forms loaded: the forms change no animal', () => {
    expect(differing(blocksOf(runOf('fauna'), growth), runOf('fauna').blocks)).toEqual([]);
  });

  it('nor does an animal the game marks, which plain seeds never are: sea, air, extremophile and guardian scale, 300 seeds each', () => {
    let compared = 0;
    for (const marker of [{ aq: 1 }, { af: 1 }, { x: 1 }, { apex: 12 }]) {
      for (let seed = 1; seed <= 300; seed++) {
        const genome = { ...makeGenome(seed, 'fauna', 1), ...marker };
        const [without, withForms] = [buildRecipe(genome, [], plain), buildRecipe(genome, [], growth)];
        if (JSON.stringify(without) !== JSON.stringify(withForms)) expect.fail(`fauna ${seed} ${JSON.stringify(marker)}: two recipes`);
        if (compose(without, 'rest', plain).hash !== compose(withForms, 'rest', growth).hash) expect.fail(`fauna ${seed} ${JSON.stringify(marker)}: two pictures`);
        if (withForms.template !== undefined) expect.fail(`fauna ${seed}: an animal took a template`);
        compared++;
      }
    }
    expect(compared).toBe(1200);
  });

  it.each(['flora', 'fungi', 'microbe'])('a %s whose growth form is not loaded is drawn exactly as before, fallback gap and all', (kingdom) => {
    expect(differing(blocksOf(runOf(kingdom), plain), runOf(kingdom).blocks)).toEqual([]);
    // What "as before" is: the kingdom's fallback, noted as it always was.
    const out = compose(buildRecipe(makeGenome(8, kingdom, 1), [], plain), 'rest', plain);
    expect(out.gaps.at(-1)).toBe(`fallback:${kingdom}`);
  });

  it('planted fault: one animal\'s recipe changed is caught, in its own block and no other', () => {
    // Seed 7,777 is given another seed's recipe: one line of block 77 changes.
    const fault: Build = (genome, catalogue, seed) => buildRecipe(seed === 7777 ? makeGenome(1, 'fauna', 1) : genome, [], catalogue);
    const short = { ...runOf('fauna'), seeds: 8000 };
    expect(differing(blocksOf(short, plain, fault), runOf('fauna').blocks)).toEqual([77]);
  });

  it('planted fault: one pixel of one animal part changed is caught, though no recipe changed', () => {
    const id = 'quadruped/torso/sturdy/medium/v0';
    const part = plain.parts.get(id)!;
    const rest = part.frames['rest']!;
    const pixels = Uint8Array.from(rest.pixels);
    const at = pixels.findIndex((v) => v === 3);
    pixels[at] = 2;
    const nudged: Part = { ...part, frames: { ...part.frames, rest: { ...rest, pixels } } };
    const faulty: Catalogue = { ...plain, parts: new Map([...plain.parts, [id, nudged]]) };
    const short = { ...runOf('fauna'), seeds: 2000 };
    const caught = differing(blocksOf(short, faulty), runOf('fauna').blocks);
    expect(caught.length).toBeGreaterThan(0);
    // And the same short run with the true parts is clean, so the fault is what was caught.
    expect(differing(blocksOf(short, plain), runOf('fauna').blocks)).toEqual([]);
  });

  it('planted fault: a plant drawn from its form where it should have fallen back is caught', () => {
    // The growth forms loaded where the fixture had none: every block of plants differs.
    const short = { ...runOf('flora'), seeds: 300 };
    expect(differing(blocksOf(short, growth), runOf('flora').blocks)).toEqual([0, 1, 2]);
  });
});

const PLANT_POSES = ['rest', 'disturb', 'harvest', 'grow'];
const KINGDOMS = ['flora', 'fungi', 'microbe'];
const SEEDS = 5000;
/** The sea and air plants the game makes by marking a plant genome (`aq`, `af`): plain seeds never carry the marker. */
const MARKED: readonly (readonly [string, Genome])[] = [['sea flora', { aq: 1 }], ['air flora', { af: 1 }]];

interface Survey {
  drawn: number; gaps: Map<string, number>; reached: Set<string>; marks: Set<string>; empty: number;
  /** Pictures in which a planned layer does not show: no foliage pixel, or fewer mark pixels than the stamps borne draw. */
  unseen: string[];
  /** Parts asked for at a tier that is not the recipe's. */
  wrongTier: string[];
}

const drawnPixels = (catalogue: Catalogue, id: string): number => catalogue.parts.get(id)?.frames['rest']?.pixels.reduce((n, v) => n + (v === 0 ? 0 : 1), 0) ?? 0;

/**
 * Draws seeds 1 to `seeds` of each given kind in every plant pose, and says what was met. A layer that is planned must
 * show: the composer notes no gap for a part that lands off the canvas, so the picture itself is read. Foliage is drawn
 * in the primary values 1 to 4 and nothing else is, so a recipe with foliage shows some; a stamp is drawn in the accent
 * values 5 to 8 and nothing else is, so a recipe with n stamps shows n times the stamp's pixels. `alter` plants a fault
 * in each recipe.
 */
function survey(kinds: readonly (readonly [string, string, Genome])[], seeds: number, catalogue: Catalogue, alter: (recipe: Recipe) => Recipe = (r) => r): Survey {
  const s: Survey = { drawn: 0, gaps: new Map(), reached: new Set(), marks: new Set(), empty: 0, unseen: [], wrongTier: [] };
  for (const [label, kingdom, extra] of kinds) {
    for (let seed = 1; seed <= seeds; seed++) {
      const recipe = alter(buildRecipe({ ...makeGenome(seed, kingdom, 1), ...extra }, [], catalogue));
      const foliage = recipe.parts.some((p) => p.slot === 'bodyFeature');
      const stamps = recipe.parts.filter((p) => p.slot === 'back');
      const markPixels = stamps.reduce((n, p) => n + drawnPixels(catalogue, p.partId), 0);
      for (const pose of PLANT_POSES) {
        const out = compose(recipe, pose, catalogue);
        s.drawn++;
        for (const gap of out.gaps) s.gaps.set(gap, (s.gaps.get(gap) ?? 0) + 1);
        if (!out.buffer.pixels.includes(16)) s.empty++;
        let primary = 0;
        let accent = 0;
        for (const v of out.buffer.pixels) { if (v >= 1 && v <= 4) primary++; else if (v >= 5 && v <= 8) accent++; }
        if (foliage && primary === 0) s.unseen.push(`${label} ${seed} ${pose}: no foliage pixel`);
        if (accent !== markPixels) s.unseen.push(`${label} ${seed} ${pose}: ${accent} mark pixels of ${markPixels}`);
      }
      for (const p of recipe.parts) if (p.partId.split('/')[3] !== recipe.tier) s.wrongTier.push(`${label} ${seed}: ${p.partId} on a ${recipe.tier} creature`);
      const support = recipe.parts.find((p) => p.slot === 'torso');
      if (support !== undefined) {
        // The tier is the one the part was asked for at, read from its id, not the recipe's word for it.
        const [, , formName, tier, variant] = support.partId.split('/');
        s.reached.add(`${formName}/${variant}`);
        s.reached.add(`${formName}/${variant}/${tier}`);
      }
      for (const p of stamps) s.marks.add(p.partId.split('/')[2]!);
    }
  }
  return s;
}

const PLAIN_KINDS = KINGDOMS.map((k) => [k, k, {}] as const);
const MARKED_KINDS = MARKED.map(([label, extra]) => [label, 'flora', extra] as const);
/** Every form in each alternate: 38 names. */
const EVERY = Object.keys(GROWTH_FORMS).flatMap((f) => Array.from({ length: GROWTH_ALTERNATES }, (_, v) => `${f}/v${v}`)).sort();
const formsOf = (reached: Set<string>): string[] => [...reached].filter((r) => r.split('/').length === 2).sort();

describe('plants, fungi and microbes by rule', () => {
  const plainRun = survey(PLAIN_KINDS, SEEDS, growth);
  const markedRun = survey(MARKED_KINDS, SEEDS, growth);

  it('of 15,000 plain consecutive seeds, none is a fallback, none has any gap, none is an empty picture', () => {
    expect(plainRun.drawn).toBe(KINGDOMS.length * SEEDS * PLANT_POSES.length);
    expect([...plainRun.gaps]).toEqual([]);
    expect(plainRun.empty).toBe(0);
  });

  it('and every layer planned is seen: foliage shows, every stamp borne shows whole, every part is of the creature\'s tier', () => {
    expect(plainRun.unseen).toEqual([]);
    expect(markedRun.unseen).toEqual([]);
    expect(plainRun.wrongTier).toEqual([]);
    expect(markedRun.wrongTier).toEqual([]);
  });

  it('a generated plant is held to the plant\'s poses and sways: its template is the plant one, and its scaffold holds every pose its actions show', () => {
    for (const kingdom of KINGDOMS) {
      for (let seed = 1; seed <= 200; seed++) {
        const recipe = buildRecipe(makeGenome(seed, kingdom, 1), [], growth);
        expect(recipe.template, `${kingdom} ${seed}`).toBe('plant');
        const template = recipe.template as TemplateName;
        expect(restingAction(template)).toBe('sway');
        const held = new Set(Object.keys(growth.scaffolds.get(recipe.scaffoldId)!.poses));
        for (const action of Object.keys(TEMPLATES[template].actions)) {
          const timeline = buildTimeline(template, action, 'medium', held, false);
          if (timeline.gaps.length > 0) expect.fail(`${kingdom} ${seed} ${action}: ${timeline.gaps.join(' ')}`);
        }
        // With no form loaded it is the fallback it was, with no template: it stays still, as before.
        expect(buildRecipe(makeGenome(seed, kingdom, 1), [], plain).template).toBeUndefined();
      }
    }
  });

  it('nor of 10,000 sea and air plants', () => {
    expect(markedRun.drawn).toBe(MARKED.length * SEEDS * PLANT_POSES.length);
    expect([...markedRun.gaps]).toEqual([]);
    expect(markedRun.empty).toBe(0);
  });

  it('every form and alternate is reached: fourteen forms by plain seeds, the other five by sea and air plants', () => {
    const SEA_AND_AIR_ONLY = ['drift-veil', 'float-raft', 'kelp-column', 'reef-mound', 'sea-meadow'];
    expect(formsOf(plainRun.reached)).toEqual(EVERY.filter((name) => !SEA_AND_AIR_ONLY.includes(name.split('/')[0]!)));
    expect(formsOf(new Set([...plainRun.reached, ...markedRun.reached]))).toEqual(EVERY);
    // And each at every tier a plain seed can have, with every kind of mark.
    for (const name of formsOf(plainRun.reached)) for (const tier of ['small', 'medium', 'large']) expect(plainRun.reached.has(`${name}/${tier}`), `${name} ${tier}`).toBe(true);
    expect([...plainRun.marks].sort()).toEqual([...GROWTH_MARKS].sort());
  });

  it('the same seed gives the same bytes twice, from a catalogue read afresh', () => {
    const again = parseCatalogueText(`${testPartsText()}\n${testGrowthPackText()}`);
    let alike = 0;
    let neighbours = 0;
    let before: Uint8Array | null = null;
    for (const kingdom of KINGDOMS) {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const first = buildRecipe(makeGenome(seed, kingdom, 1), [], growth);
        const second = buildRecipe(makeGenome(seed, kingdom, 1), [], again);
        if (JSON.stringify(first) !== JSON.stringify(second)) expect.fail(`${kingdom} ${seed}: two recipes`);
        const a = compose(first, 'rest', growth);
        const b = compose(second, 'rest', again);
        if (a.hash !== b.hash || Buffer.compare(a.buffer.pixels, b.buffer.pixels) !== 0) expect.fail(`${kingdom} ${seed}: two pictures`);
        alike++;
        // The comparison is not blind: a seed and the seed before it are mostly two pictures.
        if (before !== null && before.length === a.buffer.pixels.length && Buffer.compare(before, a.buffer.pixels) === 0) neighbours++;
        before = a.buffer.pixels;
      }
    }
    expect(alike).toBe(KINGDOMS.length * SEEDS);
    expect(neighbours).toBeLessThan(alike / 20);
  });

  it('planted fault: a form taken out of the catalogue at one tier is drawn as the fallback, and the survey says so', () => {
    const holed = without(growth, (id) => id === 'growth/torso/stalk-cap/medium/v0');
    const s = survey(PLAIN_KINDS, 300, holed);
    expect(s.gaps.get('fallback:flora')).toBeGreaterThan(0);
    expect(s.gaps.get('fallback:fungi')).toBeGreaterThan(0);
    expect(s.gaps.has('fallback:microbe')).toBe(false); // no microbe grows as a stalk and cap
    // The same short run with the whole catalogue has no gap, so the hole is what was caught.
    expect([...survey(PLAIN_KINDS, 300, growth).gaps]).toEqual([]);
  });

  it('planted fault: an alternate taken out is not reached, and the survey says so', () => {
    const oneWay = without(growth, (id) => /^growth\/torso\/tiered-conifer\/[a-z]+\/v1$/.test(id));
    const s = survey(PLAIN_KINDS, 1500, oneWay);
    expect(formsOf(s.reached)).not.toContain('tiered-conifer/v1');
    expect(formsOf(s.reached)).toContain('tiered-conifer/v0');
    expect([...s.gaps.keys()].every((gap) => /^variant:growth\/torso\/tiered-conifer\/[a-z]+\/v1$/.test(gap))).toBe(true);
    expect(s.gaps.size).toBe(3);
  });

  it('planted fault: a missing stamp and a missing foliage layer are each a gap the survey counts', () => {
    const noStamp = survey(PLAIN_KINDS, 300, without(growth, (id) => id === 'growth/back/spore/large/v0'));
    expect([...noStamp.gaps.keys()]).toEqual(['missing:growth/back/spore/large/v0']);
    const noFoliage = survey(PLAIN_KINDS, 300, without(growth, (id) => id === 'growth/bodyFeature/ground-mat/small/v1'));
    expect([...noFoliage.gaps.keys()]).toEqual(['missing:growth/bodyFeature/ground-mat/small/v1']);
  });

  /** The catalogue with one part's rest frame changed. */
  const reframed = (id: string, change: (frame: Part['frames'][string]) => Part['frames'][string]): Catalogue => {
    const part = growth.parts.get(id)!;
    return { ...growth, parts: new Map([...growth.parts, [id, { ...part, frames: { ...part.frames, rest: change(part.frames['rest']!) } }]]) };
  };

  it('planted fault: a support whose mark sites lie off the canvas draws no stamp and notes no gap; the survey sees it', () => {
    const id = 'growth/torso/ground-mat/medium/v0';
    const off = reframed(id, (frame) => ({ ...frame, attach: Object.fromEntries(Object.entries(frame.attach).map(([name, point]) => [name, name.startsWith('mark') ? [-500, -500] as const : point])) }));
    const s = survey(PLAIN_KINDS, 300, off);
    expect([...s.gaps]).toEqual([]); // the gap list alone is blind to it
    expect(s.unseen.length).toBeGreaterThan(0);
    expect(s.unseen.every((line) => / 0 mark pixels of \d+$/.test(line))).toBe(true);
    expect(survey(PLAIN_KINDS, 300, growth).unseen).toEqual([]);
  });

  it('planted fault: a foliage layer anchored off the canvas is not drawn and notes no gap; the survey sees it', () => {
    const off = reframed('growth/bodyFeature/ground-mat/medium/v0', (frame) => ({ ...frame, anchor: [500, 500] as const }));
    const s = survey(PLAIN_KINDS, 300, off);
    expect([...s.gaps]).toEqual([]);
    expect(s.unseen.length).toBeGreaterThan(0);
    expect(s.unseen.every((line) => line.endsWith('no foliage pixel'))).toBe(true);
  });

  it('planted fault: every part asked for at the medium tier whatever the size is caught as a wrong tier', () => {
    const atMedium = (recipe: Recipe): Recipe => ({ ...recipe, parts: recipe.parts.map((p) => ({ ...p, partId: p.partId.replace(/\/(small|large)\//, '/medium/') })) });
    const s = survey(PLAIN_KINDS, 300, growth, atMedium);
    expect(s.wrongTier.length).toBeGreaterThan(0);
    expect(s.wrongTier.some((line) => line.endsWith('on a small creature'))).toBe(true);
    expect(s.wrongTier.some((line) => line.endsWith('on a large creature'))).toBe(true);
    // And the tiers reached are read from the parts: only medium.
    expect([...s.reached].filter((r) => r.split('/').length === 3).every((r) => r.endsWith('/medium'))).toBe(true);
  });
});
