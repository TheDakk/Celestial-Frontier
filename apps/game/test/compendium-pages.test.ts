// A Compendium page as the list and the card read it, a creature's progress, its picture's resting loop, and the
// mark of a page seen. LEGACY celestial-frontier.html, v1.8.9: `_storeSpecies` 14790-14795; `speciesDetails`
// 14947-14966; the card's stats 15108-15116 and level 15126-15137; the rarest find 15234; the seen pages 15010-15020.
import { describe, expect, it } from 'vitest';
import { testPartsText } from '@cf/art-testparts';
import { battleStats } from '@cf/domain-combatcore';
import { describeSpecies, makeGenome, type Genome } from '@cf/domain-genome';
import { idlePeriodMs } from '@cf/motion';
import { FA_BEHAVIOR, FA_DIET, FA_HABITAT, FA_LIFE, FA_METAB, FA_REPRO, FA_SENSE, FA_SIZE, FA_TEMPER } from '@cf/domain-speciestraits';
import {
  COMPENDIUM_SEEN_RECEIPT_KIND_V1, cardOrigin, commitCompendiumSeenV1, compendiumPage, creatureProgression, fieldNotes, fieldNotesDigest, rarestPage, restingPreview, rowModifiers, rowOrigin,
  settleCompendiumSeenV1, stageCompendiumSeenV1, statBars, woundOf,
} from '../src/compendium';
import { buildCatalogue } from '../src/creature';
import { actionPage } from './action-support';
import { earthRows } from './capture-support';
import { farPlant, heldPage } from './care-support';
import { NOW, namedState } from './save-support';

const civetIndex = earthRows().findIndex((row) => row._earthName === 'Civet');
const civet = (creature: Record<string, unknown> = {}, tier = 2) => ({ ...heldPage(civetIndex, creature)[1], tier });
const catalogue = buildCatalogue([testPartsText()]).catalogue;

describe('a Compendium page', () => {
  it('is its stored row and what its genome says: the line, the diet, the notes, the realm, the role, the biome and the modifiers', () => {
    const entry = civet();
    const said = describeSpecies(entry.g as unknown as Genome);
    const page = compendiumPage(entry);
    expect([page.id, page.name, page.kind, page.realm, page.tier, page.rarity?.name, page.hybrid, page.gen, page.from]).toEqual([entry.id, 'Civet', 'Fauna', 'Subterranean Life', 2, 'Notable', false, 0, 'Earth']);
    expect([page.desc, page.diet, page.detail]).toEqual([said.desc, said.diet ?? null, said.detail]);
    expect([page.biome.length > 0, page.role.length > 0, Array.isArray(page.mods), page.icon]).toEqual([true, true, true, 'cave']);
    // A realm with no icon of its own wears its kind's.
    expect(compendiumPage({ ...entry, realm: 'A realm of no shelf' }).icon).toBe('paw');
    // A species with no grade has no rarity; raw 12 reads as the last display rarity.
    expect([compendiumPage({ ...entry, tier: null }).rarity, compendiumPage({ ...entry, tier: 12 }).rarity?.name]).toEqual([null, 'Transcendent']);
  });

  it('says where it comes from: the kind in a row, the realm and the world on its card, or its generation when it is a hybrid (LEGACY 15255-15260, 15052)', () => {
    const page = compendiumPage(civet());
    expect([rowOrigin(page), cardOrigin(page)]).toEqual(['Fauna', 'Subterranean Life · Earth']);
    const hybrid = compendiumPage({ ...civet(), hybrid: true, g: { ...civet().g, gen: 3 } });
    expect([rowOrigin(hybrid), cardOrigin(hybrid)]).toEqual(['Hybrid · gen 3', 'Hybrid · generation 3']);
  });

  it('has nine field notes for a beast, its size alone for anything else, then its glow and its generation (LEGACY 14947-14966)', () => {
    // The Civet glows: its nine rows are read without the glow first.
    const beast = { ...civet().g, lumin: false };
    expect(civet().g['lumin']).toBe(true);
    expect(fieldNotes(beast).map(([key]) => key)).toEqual(['Size', 'Diet', 'Behavior', 'Habitat', 'Temperament', 'Senses', 'Reproduction', 'Lifespan', 'Metabolism']);
    expect(fieldNotes({ ...beast, lumin: true, gen: 2, parents: [1, 2] }).slice(9)).toEqual([['Glow', 'Bioluminescent — it lights its own way'], ['Generation', 'Gen 2 hybrid']]);
    expect(fieldNotes({ ...beast, gen: 4 }).slice(9)).toEqual([['Generation', 'Gen 4']]);
    const plant = farPlant(7)[1];
    expect(fieldNotes(plant.g).map(([key]) => key)).toEqual(['Size']);
    // A gene past the end of its table wraps, and one below it wraps from the end (the legacy `pick`).
    expect(fieldNotes({ ...beast, size: 6 })[0]).toEqual(fieldNotes({ ...beast, size: 0 })[0]);
    expect(fieldNotes({ ...beast, size: -1 })[0]).toEqual(fieldNotes({ ...beast, size: 5 })[0]);
    // Each row reads its own gene from its own table: nine genes, nine different places.
    const genes = { size: 1, diet: 2, behavior: 3, habitat: 4, temper: 5, sense: 6, repro: 7, life: 1, metab: 2 };
    expect(fieldNotes({ ...beast, ...genes }).map(([, words]) => words)).toEqual([
      FA_SIZE[1], FA_DIET[2], FA_BEHAVIOR[3], FA_HABITAT[4], FA_TEMPER[5], FA_SENSE[6], FA_REPRO[7], FA_LIFE[1], FA_METAB[2],
    ]);
    expect(FA_LIFE[1]).not.toBe(FA_METAB[1]);
    // The fold says the size and the habitat of a beast, the size of anything else (LEGACY 15066-15069).
    const page = compendiumPage(civet());
    expect(fieldNotes(page.genome)[9]).toEqual(['Glow', 'Bioluminescent — it lights its own way']);
    expect(fieldNotesDigest(page)).toBe(`${fieldNotes(beast)[0]![1]} · ${fieldNotes(beast)[3]![1]}`);
    expect(fieldNotesDigest(compendiumPage(plant))).toBe(fieldNotes(plant.g)[0]![1]);
  });

  it('has five stat bars and Power: a stat against 110, Power against 420, and three HP a point of Vitality (LEGACY 15108-15117)', () => {
    const page = compendiumPage(civet());
    const rolled = battleStats({ ...page.genome });
    const bars = statBars(page);
    expect(bars.stats.map((stat) => [stat.name, stat.value])).toEqual([['Vitality', rolled.vit], ['Ferocity', rolled.fer], ['Resilience', rolled.res], ['Agility', rolled.agi], ['Instinct', rolled.ins]]);
    expect(bars.stats.map((stat) => stat.percent)).toEqual([rolled.vit, rolled.fer, rolled.res, rolled.agi, rolled.ins].map((value) => Math.min(100, Math.round(value / 110 * 100))));
    expect(bars.stats.map((stat) => stat.hue)).toEqual(['#7fe6a0', '#ff8a72', '#8fb4ff', '#ffd96a', '#c79fff']);
    expect([bars.power.name, bars.power.value, bars.power.percent, bars.power.hue, bars.hp]).toEqual(['Power', rolled.total, Math.min(100, Math.round(rolled.total / 420 * 100)), page.rarity!.hex, rolled.vit * 3]);
    expect(statBars(compendiumPage({ ...civet(), tier: null })).power.hue).toBe('#9fb6d6');
    // A stat past 110 fills its bar and no more (LEGACY 15110: `Math.min(100, …)`): this far beast's Ferocity at the last level.
    const strong = statBars(compendiumPage({ ...civet(), g: { ...makeGenome(45, 'fauna', 1), xp: 486 } as unknown as Record<string, unknown> }));
    expect([strong.stats[1]!.value > 110, strong.stats[1]!.percent]).toEqual([true, 100]);
    // A row shows four modifiers at most (LEGACY 15265).
    expect([rowModifiers({ mods: ['a', 'b', 'c', 'd', 'e', 'f'] }), rowModifiers({ mods: ['a'] })]).toEqual([['a', 'b', 'c', 'd'], ['a']]);
  });

  it('the rarest find is the first page of the highest tier; none while nothing is graded above the lowest (LEGACY 15234)', () => {
    const pages = [civet({}, 1), { ...heldPage(civetIndex + 1)[1], tier: 3 }, { ...heldPage(civetIndex - 1)[1], tier: 3 }].map(compendiumPage);
    expect(rarestPage(pages)?.id).toBe(pages[1]!.id);
    expect([rarestPage([compendiumPage(civet({}, 0))]), rarestPage([])]).toEqual([null, null]);
  });
});

describe('a creature\'s progress', () => {
  it('is its class, level, arts awake and how far it is through the level; MAX at the last level (LEGACY 15126-15137)', () => {
    const genome = civet().g;
    const cls = battleStats({ ...genome }).cls;
    // Levels begin at 6, 24, 54, 96 … experience (6 a level squared); two arts wake at level 3, three at level 6.
    expect(creatureProgression(genome)).toEqual({ className: cls, level: 0, max: false, awake: 1, xp: 0, percent: 2 });
    expect(creatureProgression({ ...genome, xp: 3 })).toMatchObject({ level: 0, percent: 50 });
    expect(creatureProgression({ ...genome, xp: 60 })).toMatchObject({ level: 3, awake: 2, xp: 60, percent: 14 });
    expect(creatureProgression({ ...genome, xp: 216 })).toMatchObject({ level: 6, awake: 3, percent: 2 });
    expect(creatureProgression({ ...genome, xp: 486 })).toMatchObject({ level: 9, max: true, awake: 3, percent: 100 });
    // Experience past the most a creature can hold reads as the most.
    expect(creatureProgression({ ...genome, xp: 9000 })).toMatchObject({ level: 9, xp: 486 });
    // A plant has no class, and no level.
    expect(creatureProgression(farPlant(7)[1].g)).toBeNull();
    expect([woundOf(genome), woundOf({ ...genome, hurt: 0.4 }), woundOf({ ...genome, hurt: 'x' })]).toEqual([0, 0.4, 0]);
  });
});

describe('the resting loop of a picture', () => {
  it('is the motion kit\'s idle for a beast: the rest pose, held for the creature\'s own period', () => {
    const genome = civet().g;
    const loop = restingPreview(genome, [], catalogue, false);
    expect(loop).toEqual({ action: 'idle', frames: [{ pose: 'rest', holdMs: idlePeriodMs(Number(genome['seed']) | 0, Number(genome['size'])), mirrored: false }] });
    expect(loop.frames[0]!.holdMs).toBeGreaterThan(1800);
    // Reduced motion keeps rest, as for every action; the same creature has the same loop every time.
    expect(restingPreview(genome, [], catalogue, true).frames.map((frame) => frame.pose)).toEqual(['rest']);
    expect(restingPreview(genome, [], catalogue, false)).toEqual(loop);
  });
  it('a body the kit has no template for, and a genome no recipe can be made of, are shown at rest and nothing throws', () => {
    // A flora is drawn on a body the kit names no template for (its family is not `plant`): it stands at rest.
    const plant = restingPreview(makeGenome(7, 'flora', 1) as unknown as Record<string, unknown>, [], catalogue, false);
    expect(plant).toEqual({ action: null, frames: [{ pose: 'rest', holdMs: 0, mirrored: false }] });
    // A genome of nothing, a size that is no size, and no packs at all: a rest frame each time.
    for (const genome of [{ nothing: true }, { ...civet().g, size: 99 }, null as unknown as Record<string, unknown>]) {
      expect(restingPreview(genome, [], catalogue, false).frames.map((frame) => frame.pose)).toEqual(['rest']);
    }
    expect(restingPreview(civet().g, [], buildCatalogue([]).catalogue, false).frames.map((frame) => frame.pose)).toEqual(['rest']);
  });
});

describe('a page seen', () => {
  const page = heldPage(civetIndex);
  it('joins the pages seen once; a page seen already, or one the Compendium does not hold, changes nothing', () => {
    const state = { ...namedState('Vega'), codex: [page] };
    const seen = stageCompendiumSeenV1(state, page[0])!;
    expect([seen.seenSp, state.seenSp, stageCompendiumSeenV1(seen, page[0]), stageCompendiumSeenV1(state, 's1')]).toEqual([[page[0]], [], null, null]);
  });
  it('is stored through a receipt: one revision, one receipt of its kind; a second look writes nothing', async () => {
    const at = await actionPage({ change: (state) => { state.codex = [page]; } });
    const deps = { door: at.loop, live: () => at.live, codecNow: () => NOW };
    const before = { revision: at.runtime.revision, receipts: await at.receipts() };
    const outcome = await settleCompendiumSeenV1(deps, page[0]);
    expect(outcome.kind).toBe('committed');
    if (outcome.kind !== 'committed') return;
    const added = (await at.receipts()).filter((key) => !before.receipts.includes(key));
    expect([(await at.stored()).state.seenSp, at.live.seenSp, at.runtime.revision - before.revision, added.length, outcome.transaction.receipt.kind])
      .toEqual([[page[0]], [page[0]], 1, 1, COMPENDIUM_SEEN_RECEIPT_KIND_V1]);
    expect([await settleCompendiumSeenV1(deps, page[0]), await settleCompendiumSeenV1(deps, 's1'), at.runtime.revision - before.revision]).toEqual([{ kind: 'current' }, { kind: 'current' }, 1]);
  });
  it('a receipt that is not the one staged is told from a stored mark', async () => {
    const at = await actionPage({ change: (state) => { state.codex = [page]; } });
    const runtime = Object.create(at.runtime, {
      commitAction: {
        value: async (input: Parameters<typeof at.runtime.commitAction>[0]) => {
          const answer = await at.runtime.commitAction(input);
          return answer.kind === 'committed' ? { ...answer, receipt: { ...answer.receipt, witness: 'another witness' } } : answer;
        },
      },
    }) as typeof at.runtime;
    expect(await commitCompendiumSeenV1({ runtime, state: at.durable(), id: page[0], codecNow: NOW })).toMatchObject({ kind: 'committed-convergence', mismatch: ['receipt-witness'] });
    // And a state handed back that is not the state storage holds.
    const other = await actionPage({ change: (state) => { state.codex = [page]; } });
    const drifted = Object.create(other.runtime, {
      commitAction: {
        value: async (input: Parameters<typeof other.runtime.commitAction>[0]) => {
          const answer = await other.runtime.commitAction(input);
          return answer.kind === 'committed' ? { ...answer, state: { ...answer.state, essence: answer.state.essence + 1 } } : answer;
        },
      },
    }) as typeof other.runtime;
    expect(await commitCompendiumSeenV1({ runtime: drifted, state: other.durable(), id: page[0], codecNow: NOW })).toMatchObject({ kind: 'committed-convergence', mismatch: ['state-not-stored'] });
  });
});
