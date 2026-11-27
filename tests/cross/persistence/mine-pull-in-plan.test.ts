// A mining plan is its pulls: what `planWorldMining` returns for a press is what `minePull` returns for the pulls of
// that press, added up, with the gear the plan was handed. The pull itself against the legacy game is
// packages/domain/opportunity/test/mine-pull.test.ts.
import { describe, expect, it } from 'vitest';
import {
  NO_WORLD_RULES, createEngineeringState, isCanonicalEarthWorldAddress, minePull, planWorldMining, projectWorldOpportunity,
  type EngineeringStateV2, type MinePullFind, type WorldOpportunityRules,
} from '@cf/domain-opportunity';
import { systemFor } from '@cf/domain-worldgen';
import { prepareArc2LootLegacyMigration, readArc2EngineeringLoadout } from '@cf/persistence';
import { navFromCanonicalCF1Address, resolveCF1WorldAddress, type CanonicalCF1WorldAddress } from '@cf/scene';
import { loadRecorded } from '../../support/v1-recorded.js';

type LegacyLoot = Parameters<typeof prepareArc2LootLegacyMigration>[0]['legacy'];
/** The capabilities of worn gear, read the way the game reads them: from the loot carrier of a save. */
function wearing(legacy: LegacyLoot) {
  const prepared = prepareArc2LootLegacyMigration({ extensions: {}, legacy, capacity: 8 });
  if (prepared.kind !== 'prepared') throw new Error(`the test gear was ${prepared.kind}`);
  const read = readArc2EngineeringLoadout(prepared.extensions);
  if (read.kind !== 'loaded') throw new Error(`the test loadout was ${read.kind}`);
  return read.capabilities;
}
const LOADOUTS: readonly LegacyLoot[] = [
  { items: [], equip: {}, equipAff: {} },
  { items: [['rig3', 1], ['headlamp', 1]], equip: { tool: 'rig3', helmet: 'headlamp' }, equipAff: { tool: { k: 'yield', v: 0.25, forId: 'rig3' } } },
  {
    items: [['rig3', 1], ['headlamp', 1], ['resonator', 1], ['prismpendant', 1], ['gripgloves', 1]],
    equip: { tool: 'rig3', helmet: 'headlamp', ears: 'resonator', necklace: 'prismpendant', gloves: 'gripgloves' },
    equipAff: { tool: { k: 'strike', v: 0.06, forId: 'rig3' }, helmet: { k: 'yield', v: 0.35, forId: 'headlamp' }, ears: { k: 'strike', v: 0.03, forId: 'resonator' } },
  },
  // The Auto-Extractor: with the clock running, one plan settles several pulls.
  { items: [['rig3', 1], ['autoext', 1]], equip: { tool: 'rig3' }, equipAff: { tool: { k: 'strike', v: 0.05, forId: 'rig3' } } },
];
const PARENT: WorldOpportunityRules = { biome: 'parent', landing: null, landFamily: 'parent', lifeKey: 'parent', deposits: 'parent', reserveMul: 1 };
const RULES: readonly (WorldOpportunityRules | null)[] = [
  NO_WORLD_RULES, NO_WORLD_RULES, NO_WORLD_RULES,
  { ...PARENT, trickle: { material: 'Ag', chance: 0.15, ownsStrike: false } },
  { ...PARENT, trickle: { material: 'He3', chance: 0.4, ownsStrike: true } },
];

interface Place { galaxy: { seed: number; x: number; y: number }; star: { seed: number; x: number; y: number } }
/** Twenty lifeless worlds of the addressed census, no two alike in tier and veins, those with the most veins first. */
function twentyWorlds(): CanonicalCF1WorldAddress[] {
  const places = (loadRecorded('census-addressed').cases as { group: string; input?: Place }[]).filter((c) => c.group === 'star').map((c) => c.input!);
  const byKind = new Map<string, { address: CanonicalCF1WorldAddress; veins: number }>();
  for (const place of places) {
    for (const planet of systemFor(place.star.seed).planets) {
      const resolved = resolveCF1WorldAddress({ galaxy: place.galaxy, star: place.star, planet: { seed: planet.P.seed } });
      if (!resolved.ok || isCanonicalEarthWorldAddress(resolved.address)) continue;
      const snapshot = projectWorldOpportunity(resolved.address, NO_WORLD_RULES);
      if (snapshot.source.biosphereKey !== 'none') continue;
      const veins = [snapshot.biomeVein, snapshot.cosmicVein, snapshot.exceptionalVein].map((vein) => (vein === null ? '-' : 'v'));
      const kind = `${snapshot.effectiveTier}|${veins.join('')}`;
      if (!byKind.has(kind)) byKind.set(kind, { address: resolved.address, veins: veins.filter((vein) => vein === 'v').length });
    }
  }
  return [...byKind.values()].sort((a, b) => b.veins - a.veins).slice(0, 20).map(({ address }) => address);
}

const count = (finds: readonly MinePullFind[], kind: MinePullFind['kind']): number => finds.filter((find) => find.kind === kind).length;
/** What finds add up to, as a plan lists materials: one line a material, in the order of their names. */
function totals(finds: readonly MinePullFind[]): { id: string; quantity: number }[] {
  const got = new Map<string, number>();
  for (const { material, quantity } of finds) got.set(material, (got.get(material) ?? 0) + quantity);
  return [...got].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([id, quantity]) => ({ id, quantity }));
}

describe('one mining pull inside a mining plan', () => {
  it('a pull from the function equals the same pull inside a mining plan, for 2,000 pulls on 20 worlds', () => {
    const worlds = twentyWorlds();
    expect(worlds.length).toBe(20);
    const seen = { pulls: 0, plansOfSeveralPulls: 0, base: 0, rich: 0, cosmic: 0, exceptional: 0, trickle: 0, biome: 0 };
    worlds.forEach((address, w) => {
      const nav = navFromCanonicalCF1Address(address);
      if (!nav.ok || nav.state.mode !== 'surface') throw new Error('the world has no surface');
      const opportunity = projectWorldOpportunity(address, RULES[w % RULES.length]!);
      const capabilities = wearing(LOADOUTS[w % LOADOUTS.length]!);
      const bonuses = { yieldBonus: capabilities.miningYieldBonus, strikeBonus: capabilities.richStrikeChanceBonus };
      let state: EngineeringStateV2 = createEngineeringState();
      let taken = 0;
      for (let press = 1; taken < 100; press++) {
        // 25 minutes of play a press: an Auto-Extractor brings two more loads each time.
        const plan = planWorldMining({ state, opportunity, currentSurface: nav.state, capabilities, activePlay: { activePlayMs: press * 1_500_000 }, receiptOrdinal: press });
        if (plan.status !== 'planned') throw new Error(plan.reason);
        const finds: MinePullFind[] = [];
        for (let n = taken + 1; n <= taken + plan.result.loads; n++) finds.push(...minePull(opportunity.source.planetSeed, n, opportunity, bonuses));
        expect({
          materials: plan.result.materials, exceptionalMaterials: plan.result.exceptionalMaterials,
          richStrikes: plan.result.richStrikes, cosmicFinds: plan.result.cosmicFinds, exceptionalFinds: plan.result.exceptionalFinds,
        }, `world ${w} press ${press}`).toEqual({
          materials: totals(finds), exceptionalMaterials: totals(finds.filter((find) => find.kind === 'exceptional')),
          richStrikes: count(finds, 'rich'), cosmicFinds: count(finds, 'cosmic'), exceptionalFinds: count(finds, 'exceptional'),
        });
        taken += plan.result.loads;
        seen.pulls += plan.result.loads;
        if (plan.result.loads > 1) seen.plansOfSeveralPulls += 1;
        for (const kind of ['base', 'rich', 'cosmic', 'exceptional', 'trickle', 'biome'] as const) seen[kind] += count(finds, kind);
        state = plan.nextState;
      }
    });
    expect(seen.pulls).toBeGreaterThanOrEqual(2000);
    for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(0);
  });
});
