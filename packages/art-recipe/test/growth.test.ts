import { describe, expect, it } from 'vitest';
import type { Catalogue } from '@cf/art-format';
import { testCatalogue, testGrowthCatalogue } from '@cf/art-testparts';
import * as traits from '@cf/domain-speciestraits';
import { makeGenome } from '@cf/domain-genome';
import { FLORA_DETAIL_LENGTH, GROWTH_ALTERNATES, GROWTH_FORMS, GROWTH_FORM_BY_KIND, GROWTH_MARK_SITES, growthFormOf, growthMarkOf, planGrowthParts } from '../src/growth';
import { bodyOf, buildRecipe } from '../src/recipe';
import { GENE_LENGTHS } from '../src/resolve';
import { artStream } from '../src/streams';

type Genome = Record<string, unknown>;
const growth = testGrowthCatalogue();
const plain = testCatalogue();
const flora = (genes: Genome = {}): Genome => ({ kingdom: 'flora', size: 2, form: 4, color: 3, accent: 5, detail: 0, lumin: false, seed: 1, ...genes });

/** A catalogue without the parts and scaffolds `drop` names. */
function without(cat: Catalogue, drop: (id: string) => boolean): Catalogue {
  return {
    ...cat,
    parts: new Map([...cat.parts].filter(([id]) => !drop(id))),
    scaffolds: new Map([...cat.scaffolds].filter(([id]) => !drop(id))),
  };
}

describe('the growth form of a growth kind', () => {
  it('every table is as long as the game table its form gene indexes, and names only known forms', () => {
    expect(GROWTH_FORM_BY_KIND.land).toHaveLength(traits.FLORA_FORM.length);
    expect(GROWTH_FORM_BY_KIND.aquatic).toHaveLength(traits.AQ_FLORA_FORM.length);
    expect(GROWTH_FORM_BY_KIND.aerial).toHaveLength(traits.AIR_FLORA_FORM.length);
    expect(GROWTH_FORM_BY_KIND.fungi).toHaveLength(traits.FUNGI_FORM.length);
    expect(GROWTH_FORM_BY_KIND.microbe).toHaveLength(traits.MICROBE_FORM.length);
    expect([GROWTH_FORM_BY_KIND.land.length, GROWTH_FORM_BY_KIND.aquatic.length, GROWTH_FORM_BY_KIND.aerial.length, GROWTH_FORM_BY_KIND.fungi.length, GROWTH_FORM_BY_KIND.microbe.length])
      .toEqual([GENE_LENGTHS.floraForm, GENE_LENGTHS.aquaticFloraForm, GENE_LENGTHS.aerialFloraForm, GENE_LENGTHS.fungiForm, GENE_LENGTHS.microbeForm]);
    for (const table of Object.values(GROWTH_FORM_BY_KIND)) for (const name of table) expect(Object.hasOwn(GROWTH_FORMS, name), name).toBe(true);
    expect(FLORA_DETAIL_LENGTH).toBe(traits.FLORA_DETAIL.length);
  });

  it('every form is the form of some kind, and there are nineteen', () => {
    const used = new Set(Object.values(GROWTH_FORM_BY_KIND).flat());
    expect([...used].sort()).toEqual(Object.keys(GROWTH_FORMS).sort());
    expect(Object.keys(GROWTH_FORMS)).toHaveLength(19);
  });

  it('pins the kinds the art trial drew: the gene values by the game\'s own names', () => {
    const land = (name: string): string => GROWTH_FORM_BY_KIND.land[traits.FLORA_FORM.indexOf(name)]!;
    expect(land('umbrella-canopy titans')).toBe('broad-tree');
    expect(land('glass-needle thickets')).toBe('blade-thicket');
    expect(land('reed thickets')).toBe('blade-thicket');
    expect(land('spore-towers')).toBe('stalk-cap');
    expect(land('bladder-leafed shrubs')).toBe('fan-cane');
    expect(land('balloon-pods')).toBe('barrel-succulent');
    expect(land('mirror-bark giants')).toBe('tiered-conifer');
    expect(GROWTH_FORM_BY_KIND.fungi[traits.FUNGI_FORM.indexOf('shelf-fungus terraces')]).toBe('shelf-bracket');
    expect(GROWTH_FORM_BY_KIND.microbe[traits.MICROBE_FORM.indexOf('magnetotactic swarms')]).toBe('cell-swarm');
    expect(GROWTH_FORM_BY_KIND.aquatic[traits.AQ_FLORA_FORM.indexOf('kelp towers')]).toBe('kelp-column');
  });

  it('reads the sea table for a sea plant, the air table for an air plant, the kingdom\'s own for a fungus and a microbe; none for an animal', () => {
    expect(growthFormOf(bodyOf(flora({ form: 3 })))).toBe('blade-thicket');
    expect(growthFormOf(bodyOf(flora({ form: 3, aq: 1 })))).toBe('float-raft');
    expect(growthFormOf(bodyOf(flora({ form: 2, af: 1 })))).toBe('float-raft');
    expect(growthFormOf(bodyOf(flora({ form: 0, af: 1 })))).toBe('drift-veil');
    expect(growthFormOf(bodyOf({ kingdom: 'fungi', form: 2 }))).toBe('puff-globe');
    expect(growthFormOf(bodyOf({ kingdom: 'microbe', form: 5 }))).toBe('cell-swarm');
    // A gene past its table wraps, as the game's own name does.
    expect(growthFormOf(bodyOf({ kingdom: 'fungi', form: 2 + 9 }))).toBe('puff-globe');
    expect(growthFormOf(bodyOf({ kingdom: 'fauna', form: 2 }))).toBeNull();
  });
});

describe('the marks a body bears', () => {
  const mark = (genes: Genome, formName = 'broad-tree') => growthMarkOf(bodyOf(genes), formName, genes);
  it('a plant flowers or spores by its detail gene, fruits when luminous, else bears none', () => {
    expect(mark(flora({ detail: 5 }))).toBe('flower');
    expect(mark(flora({ detail: 8, lumin: true }))).toBe('flower');
    expect(mark(flora({ detail: 2 }))).toBe('spore');
    expect(mark(flora({ detail: 0, lumin: true }))).toBe('fruit');
    expect(mark(flora({ detail: 0 }))).toBeNull();
    expect(mark(flora({ detail: 15 }))).toBe('flower'); // wraps at the table's length
  });
  it('a form whose marks are spores bears spores whatever the genes', () => {
    expect(mark(flora({ detail: 5 }), 'stalk-cap')).toBe('spore');
    expect(mark({ kingdom: 'fungi' }, 'puff-globe')).toBe('spore');
  });
  it('any other fungus or microbe bears spores only when luminous', () => {
    expect(mark({ kingdom: 'fungi', lumin: true }, 'ground-mat')).toBe('spore');
    expect(mark({ kingdom: 'fungi', detail: 5 }, 'ground-mat')).toBeNull();
    expect(mark({ kingdom: 'microbe', lumin: true }, 'cell-swarm')).toBe('spore');
    expect(mark({ kingdom: 'microbe' }, 'cell-swarm')).toBeNull();
  });
});

describe('a recipe drawn from a growth form', () => {
  it('stands on the form\'s scaffold with its support, then its foliage, then a stamp on each site it bears', () => {
    const genome = flora({ detail: 5 });
    const r = buildRecipe(genome, [], growth);
    expect(r.family).toBe('flora');
    expect(r.scaffoldId).toBe('growth/broad-tree/medium');
    const alt = /\/v(\d)$/.exec(r.parts[0]!.partId)![1];
    expect(r.parts[0]).toEqual({ slot: 'torso', index: 0, partId: `growth/torso/broad-tree/medium/v${alt}`, source: 'own' });
    expect(r.parts[1]).toEqual({ slot: 'bodyFeature', index: 0, partId: `growth/bodyFeature/broad-tree/medium/v${alt}`, source: 'own' });
    const stamps = r.parts.slice(2);
    expect(stamps.length).toBeGreaterThan(0);
    for (const s of stamps) expect(s).toEqual({ slot: 'back', index: s.index, partId: 'growth/back/flower/medium/v0', source: 'own', at: { host: 'torso', point: `mark${s.index}` } });
    expect(r.gaps).toEqual([]);
    expect(Object.isFrozen(r.parts)).toBe(true);
  });

  it('the alternate is the growth-alternate stream\'s, and each site is borne by its own stream, two times in three', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const genome = flora({ seed, detail: 5 });
      const r = buildRecipe(genome, [], growth);
      const stream = (name: string) => artStream(r.identity, name, r.version);
      const alt = Math.floor(stream('growth-alternate')() * GROWTH_ALTERNATES);
      expect(r.parts[0]!.partId, `seed ${seed}`).toBe(`growth/torso/broad-tree/medium/v${alt}`);
      const sites = Object.keys(growth.parts.get(r.parts[0]!.partId)!.frames['rest']!.attach).filter((n) => n.startsWith('mark')).length;
      const borne: number[] = [];
      for (let site = 0; site < sites; site++) if (Math.floor(stream(`growth-mark-${site}`)() * 3) < 2) borne.push(site);
      expect(r.parts.slice(2).map((p) => p.index), `seed ${seed}`).toEqual(borne);
    }
  });

  it('keeps every other field of the recipe as it was: colours, tier, the neutral fields', () => {
    for (const kingdom of ['flora', 'fungi', 'microbe']) {
      for (let seed = 1; seed <= 40; seed++) {
        const genome = makeGenome(seed, kingdom, 1);
        const { scaffoldId: _a, parts: _b, gaps: _c, ...after } = buildRecipe(genome, [], growth);
        const { scaffoldId: _d, parts: _e, gaps: _f, ...before } = buildRecipe(genome, [], plain);
        expect(after, `${kingdom} ${seed}`).toEqual(before);
      }
    }
  });

  it('a form the catalogue lacks at the tier is not planned: the recipe is the one it always was', () => {
    const genome = flora();
    const before = buildRecipe(genome, [], plain);
    expect([before.scaffoldId, before.parts, before.gaps]).toEqual(['flora/body/medium', [], []]);
    // No support at v0, or no scaffold: either way the form is not held.
    const noSupport = without(growth, (id) => id === 'growth/torso/broad-tree/medium/v0');
    const noScaffold = without(growth, (id) => id === 'growth/broad-tree/medium');
    expect(buildRecipe(genome, [], noSupport)).toEqual(before);
    expect(buildRecipe(genome, [], noScaffold)).toEqual(before);
    expect(planGrowthParts(bodyOf(genome), genome, () => () => 0, noSupport)).toBeNull();
    // The placeholder forms stop at the large tier: a guardian-scale plant is drawn as it was.
    const giant = flora({ apex: 12 });
    expect(buildRecipe(giant, [], growth)).toEqual(buildRecipe(giant, [], plain));
  });

  it('a missing second alternate is taken at v0 with a variant gap; missing foliage or a missing stamp is a missing gap', () => {
    const second = (seed: number): boolean => buildRecipe(flora({ seed, detail: 5 }), [], growth).parts[0]!.partId.endsWith('/v1');
    let seed = 1;
    while (!second(seed)) seed++;
    const genome = flora({ seed, detail: 5 });
    const noV1 = buildRecipe(genome, [], without(growth, (id) => id === 'growth/torso/broad-tree/medium/v1'));
    expect(noV1.parts.slice(0, 2).map((p) => p.partId)).toEqual(['growth/torso/broad-tree/medium/v0', 'growth/bodyFeature/broad-tree/medium/v0']);
    expect(noV1.gaps).toEqual(['variant:growth/torso/broad-tree/medium/v1']);
    const noFoliage = buildRecipe(genome, [], without(growth, (id) => id === 'growth/bodyFeature/broad-tree/medium/v1'));
    expect(noFoliage.parts.some((p) => p.slot === 'bodyFeature')).toBe(false);
    expect(noFoliage.gaps).toEqual(['missing:growth/bodyFeature/broad-tree/medium/v1']);
    const noStamp = buildRecipe(genome, [], without(growth, (id) => id === 'growth/back/flower/medium/v0'));
    expect(noStamp.parts.map((p) => p.slot)).toEqual(['torso', 'bodyFeature']);
    expect(noStamp.gaps).toEqual(['missing:growth/back/flower/medium/v0']);
  });

  it('a plant that bears no marks asks for no stamp, and its other choices are the same', () => {
    const bare = buildRecipe(flora({ detail: 0 }), [], growth);
    expect(bare.parts.map((p) => p.slot)).toEqual(['torso', 'bodyFeature']);
    expect(bare.gaps).toEqual([]);
  });

  it('the placeholder supports carry no more mark sites than a pose entry can index', () => {
    for (const [id, part] of growth.parts) {
      if (!id.startsWith('growth/torso/')) continue;
      const marks = Object.keys(part.frames['rest']!.attach).filter((n) => n.startsWith('mark'));
      expect(marks.length, id).toBeGreaterThan(0);
      expect(marks.length, id).toBeLessThanOrEqual(GROWTH_MARK_SITES);
      marks.forEach((_, i) => expect(Object.hasOwn(part.frames['rest']!.attach, `mark${i}`), `${id} mark${i}`).toBe(true));
    }
  });

  it('an animal is never planned as a growth form', () => {
    const animal = { ...makeGenome(5, 'fauna', 1) };
    expect(planGrowthParts(bodyOf(animal), animal, () => () => 0, growth)).toBeNull();
  });
});
