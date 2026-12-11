import { afterAll, describe, expect, it } from 'vitest';
import { MANIFEST_PATH, PACKS_DIR } from '../tools/verify-packs.mjs';
import { checkArtPacks } from './support/art-packs';
import type { ArtPacksReport } from './support/art-packs';
import { poseSweepBudget } from './support/budget';

// The art the game ships with: packs/manifest.json, and whatever of it is present and right in the ignored art-packs/
// folder, each present pack put through the game's own readers (tests/support/art-packs.ts). Two states pass:
//   no listed pack is in the folder (a fresh clone has none, and the game then draws its stand-ins): green, and the
//     last line says how many stand-ins there are;
//   every listed pack is there and is the listed bytes: every rule below is held.
// Anything between (some packs absent, or not the listed bytes: the state after a pull that changes the manifest) still
// runs and prints what it finds, by name, and then fails with one line saying how to mend it.
// To check other packs (a scratch build with a fault planted), name them: CF_PACKS_MANIFEST=<file> CF_PACKS_DIR=<folder>.
// A pose-sweep file when the packs are present: it composes every packed species in every pose.
poseSweepBudget();

const manifestPath = process.env['CF_PACKS_MANIFEST'] ?? MANIFEST_PATH;
const packsDir = process.env['CF_PACKS_DIR'] ?? PACKS_DIR;

// The check runs once, in the first test that asks (under the tests' own guard, not a hook's), and every test reads it.
let running: Promise<ArtPacksReport> | undefined;
const report = (): Promise<ArtPacksReport> => (running ??= checkArtPacks({ manifestPath, packsDir }));
/** The faults a test holds the art to: every one when the packs are whole, none when there is nothing to hold or the folder is partial (the last test then fails). */
const held = (state: ArtPacksReport['state'], faults: readonly string[]): readonly string[] => (state === 'whole' ? faults : []);

afterAll(async () => {
  // Written to the output itself: the test runner shows a passing test's console lines only on a terminal, and the gate's log must hold these.
  if (running !== undefined) process.stdout.write(`${(await running).lines.join('\n')}\n`);
});

describe('the art packs of the manifest, as far as they are present', () => {
  it('the manifest lists no pack twice, lists the palette first, and every present pack is the listed bytes', async () => {
    expect((await report()).manifest).toEqual([]);
  });

  it('every species of the loaded catalogue composes in every pose of its template at its tier with no gap, in its own colours, with the eyes its line says', async () => {
    const { state, species, speciesComposed } = await report();
    expect(held(state, species)).toEqual([]);
    if (state === 'whole') expect(speciesComposed).toBeGreaterThan(0);
  });

  it('every growth form composes in each of its tiers, poses and alternates with no gap, and every mark site bears a mark', async () => {
    const { state, growth } = await report();
    expect(held(state, growth)).toEqual([]);
  });

  it('every present scene pack is read as a kit of its own region and passes the kit checker', async () => {
    const { state, scene } = await report();
    expect(held(state, scene)).toEqual([]);
  });

  it('the present interface pack passes the sheet checker and draws every piece and every required icon', async () => {
    const { state, sheet } = await report();
    expect(held(state, sheet)).toEqual([]);
  });

  it('the packs folder holds every listed pack or none of them', async () => {
    const { state, present, listed, lacking } = await report();
    const mend = `art-packs holds ${present.length} of the ${listed.length} listed packs (absent or not the listed bytes: ${lacking.join(', ')}): rebuild them with tools/build-packs.mjs, or remove the folder`;
    expect(state === 'partial' ? mend : 'ok').toBe('ok');
  });
});
