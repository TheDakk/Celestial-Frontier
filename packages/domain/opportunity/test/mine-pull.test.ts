// One mining pull as a function a test can call: `minePull`, the body of LEGACY celestial-frontier.html's mineWorld
// loop (21440-21470), moved out of the mining planner with nothing changed.
// fixtures/v1/recorded/mining-pull.json was recorded from the legacy game (tools/record-v1-fixtures.mjs,
// `mining-pull`): 100 pulls on each of 20 worlds, whose deposits, cosmic vein and exceptional vein the legacy game
// made itself (21260-21276, 21313-21321, 21336-21342).
// The same pull inside a mining plan is tests/cross/persistence/mine-pull-in-plan.test.ts.
import { describe, expect, it } from 'vitest';
import { minePull, type EngineeringRawTier, type MinePullFind, type MinePullWorld } from '../src/index.js';
import { loadRecorded } from '../../../../tests/support/v1-recorded.js';

type RecordedPull = [haul: [string, number][], rare: string | null, exceptional: number, cosmic: number];
interface RecordedWorld {
  input: { seed: number; type: string; tier: number; biome: string | null; yield: number; strike: number; from: number };
  output: { deps: string[]; bv: string | null; cv: string | null; xv: string | null; pulls: RecordedPull[] };
}
const recorded = loadRecorded('mining-pull').cases as RecordedWorld[];

const count = (finds: readonly MinePullFind[], kind: MinePullFind['kind']): number => finds.filter((find) => find.kind === kind).length;
/** A pull as the legacy game leaves it: the haul material by material in the order each was first met, the rare
    find it names, exceptional units and cosmic finds. */
function asRecorded(finds: readonly MinePullFind[]): RecordedPull {
  const got = new Map<string, number>();
  for (const { material, quantity } of finds) got.set(material, (got.get(material) ?? 0) + quantity);
  const rare = finds.filter((find) => find.kind === 'rich' || find.kind === 'cosmic').at(-1)?.material ?? null;
  return [[...got], rare, count(finds, 'exceptional'), count(finds, 'cosmic')];
}
const worldOf = ({ input, output }: RecordedWorld): MinePullWorld => ({
  effectiveTier: input.tier as EngineeringRawTier, deposits: output.deps, biomeVein: output.bv, cosmicVein: output.cv, exceptionalVein: output.xv, trickle: null,
});
const pullsOf = (world: RecordedWorld): MinePullFind[][] => world.output.pulls.map((_, i) => minePull(
  world.input.seed, world.input.from + i + 1, worldOf(world), { yieldBonus: world.input.yield, strikeBonus: world.input.strike },
));

describe('one mining pull against the legacy game', () => {
  it('the fixture holds 2,000 pulls on 20 worlds, with every kind of find among them', () => {
    expect(recorded.length).toBe(20);
    const pulls = recorded.flatMap(({ output }) => output.pulls);
    expect(pulls.length).toBe(2000);
    expect({
      rare: pulls.filter(([, rare]) => rare !== null).length, exceptional: pulls.filter(([, , units]) => units > 0).length, cosmic: pulls.filter(([, , , finds]) => finds > 0).length,
      biomeVein: recorded.filter(({ output }) => output.bv !== null).length, tiers: new Set(recorded.map(({ input }) => input.tier)).size,
    }).toEqual({ rare: 582, exceptional: 74, cosmic: 26, biomeVein: 5, tiers: 15 });
  });

  it('a pull is the legacy game\'s pull, for 2,000 pulls on 20 worlds', () => {
    for (const world of recorded) expect(pullsOf(world).map(asRecorded), `seed ${world.input.seed}`).toEqual(world.output.pulls);
  });

  it('a strike on a biome-vein world is always the biome\'s exotic, and elsewhere a rare vein', () => {
    const strikes = (world: RecordedWorld): string[] => [...new Set(pullsOf(world).flat().filter((find) => find.kind === 'rich').map((find) => find.material))].sort();
    expect(strikes(recorded.find(({ input }) => input.biome === 'magmasea' && input.tier === 11)!)).toEqual(['Pz']);
    expect(strikes(recorded.find(({ input }) => input.tier === 12)!)).toEqual(['Ag', 'Au', 'Ir', 'Nd', 'Pm', 'Pt', 'Pz', 'U', 'Vg']);
  });

  it('a pull asked without the world\'s trickle is refused: a world is mined with its rules, or with none said outright', () => {
    const world = worldOf(recorded[0]!);
    const { trickle: _unsaid, ...silent } = world;
    expect(() => minePull(recorded[0]!.input.seed, 1, silent as MinePullWorld, { yieldBonus: 0, strikeBonus: 0 })).toThrow(/trickle/);
    expect(minePull(recorded[0]!.input.seed, 1, world, { yieldBonus: 0, strikeBonus: 0 }).length).toBeGreaterThan(0);
  });
});
