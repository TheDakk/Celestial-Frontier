/* The time budgets of the tests that are all work: those that sweep poses (every test that drives the pack checker,
   tools/check-pack.mjs, or composes thousands of creature poses itself), and those that sweep worlds or frames. */
import { vi } from 'vitest';

/**
 * The hang guard of a pose-sweep test file, in place of the 30 seconds every other test has (vitest.config.ts).
 *
 * Why: these tests are all work and no waiting. One checker run on a single four-legged scaffold of the placeholder
 * pack composes some 6,000 creature poses and takes 10 seconds alone on an idle machine; the slowest of these tests
 * take 12 to 14 seconds alone. The test files run side by side, and the machine also runs other jobs, so the same
 * work took 20 seconds in a full run under load and passed 30 with no assertion failing, on four branches in one day.
 * A guard that fires on honest work hides real failures. 120 seconds is about ten times the slowest test alone: a test
 * that passes it is hung, or has become ten times dearer, and either is worth a red gate.
 *
 * It is still a hang guard only: no test asserts on its own speed. The guard of every other test stays at 30 seconds.
 */
export const POSE_SWEEP_BUDGET_MS = 120_000;

/** Gives every test of the calling file the pose-sweep budget. Call it once, at the top of the file, before any test is declared. */
export function poseSweepBudget(): void {
  vi.setConfig({ testTimeout: POSE_SWEEP_BUDGET_MS });
}

/**
 * The hang guard of a test file that sweeps worlds or frames, in place of the 30 seconds every other test has: the
 * same guard as a pose sweep's, for the same reason.
 *
 * Why: these tests too are all work and no waiting. Laying one living world's maps takes 40 milliseconds of processor
 * at 192 wide and 115 at 384, its plan included, and the tests lay hundreds; a zoom of the map screen is 80 frames
 * drawn; the census reads 100,000 worlds. The slowest take 9 to 13 seconds of processor alone, and the same work took
 * 30 to 49 seconds in a full run while the machine ran other jobs at a load of 40 to 50: five of them passed the 30
 * second guard in one run with no assertion failing, and one branch could not get a green gate in a day. 120 seconds
 * is about nine times the slowest alone.
 *
 * Which files: every file with a test that took 15 seconds or more in that run, half the guard. A test that was slow
 * only for asserting a million pixels one by one was made to count them instead, and takes no budget.
 *
 * It is still a hang guard only: no test asserts on its own speed.
 */
export const WORLD_SWEEP_BUDGET_MS = POSE_SWEEP_BUDGET_MS;

/** Gives every test of the calling file the world-sweep budget. Call it once, at the top of the file, before any test is declared. */
export function worldSweepBudget(): void {
  vi.setConfig({ testTimeout: WORLD_SWEEP_BUDGET_MS });
}
