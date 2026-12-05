// The explorer's own name is one committed receipt with no random draw; a name that changes nothing, or is nothing,
// writes nothing. And the nameplate: its line, its colour and the colours to choose from.
// LEGACY celestial-frontier.html, v1.8.9: `cleanName` 15732; `commitExplorerName` 24603-24634; `renderRank` 16320;
// `_plateHue` 16307-16311; `_paintPlate` 16289-16305; `renderPlateBox` 24672-24681.
import { describe, expect, it } from 'vitest';
import {
  EXPLORER_NAME_RECEIPT_KIND_V1, NAMEPLATE_MARK, commitExplorerNameV1, nameplateOf, settleExplorerNameV1, stageExplorerNameV1,
} from '../src/explorer';
import { actionPage, type ActionPageOptions } from './action-support';
import { NOW, namedState } from './save-support';

async function namePage(options: ActionPageOptions = {}) {
  const page = await actionPage(options);
  const deps = { door: page.loop, live: () => page.live, codecNow: () => NOW };
  return { ...page, name: (raw: string) => settleExplorerNameV1(deps, raw) };
}

describe('the explorer\'s name', () => {
  it('the name is stored through a receipt: one revision, one receipt of its kind, and the page shows it', async () => {
    const page = await namePage();
    const before = { revision: page.runtime.revision, receipts: await page.receipts(), state: structuredClone(page.durable()) };
    const outcome = await page.name('Nova Prime');
    expect(outcome.kind).toBe('committed');
    if (outcome.kind !== 'committed') return;
    const stored = await page.stored();
    const added = (await page.receipts()).filter((key) => !before.receipts.includes(key));
    expect([stored.state.explorerName, page.live.explorerName, page.durable().explorerName, page.runtime.revision - before.revision, added.length])
      .toEqual(['Nova Prime', 'Nova Prime', 'Nova Prime', 1, 1]);
    expect([outcome.name, outcome.transaction.receipt.kind, page.outcomes.committed]).toEqual(['Nova Prime', EXPLORER_NAME_RECEIPT_KIND_V1, [{ kind: 'explorer-name', receiptOrdinal: outcome.transaction.receipt.ordinal }]]);
    // Nothing else of the expedition moved, and the explorer's own name earns no achievement (LEGACY 24621: `namer` is a creature's).
    expect({ ...stored.state, explorerName: 'Vega' }).toEqual(before.state);
    expect(stored.state.unlocked).toEqual([]);
  });

  it('a name is cleaned as the game cleans every name: five characters never ride in one, the ends are trimmed, 24 characters at most (LEGACY 15732)', async () => {
    const page = await namePage();
    expect((await page.name('  <N>o&v"a\'  ')).kind).toBe('committed');
    expect(page.live.explorerName).toBe('Nova');
    await page.name('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    expect((await page.stored()).state.explorerName).toBe('ABCDEFGHIJKLMNOPQRSTUVWX');
    // Trimmed before it is cut, so a name of 24 after its spaces is whole.
    await page.name('   ABCDEFGHIJKLMNOPQRSTUVWX');
    expect(page.live.explorerName).toBe('ABCDEFGHIJKLMNOPQRSTUVWX');
  });

  it('a name with nothing left of it is not taken, and the name already held writes nothing', async () => {
    const page = await namePage();
    const before = { revision: page.runtime.revision, receipts: await page.receipts() };
    expect([await page.name('<>&"\''), await page.name('   '), await page.name('Vega'), await page.name(' Vega ')])
      .toEqual([{ kind: 'empty' }, { kind: 'empty' }, { kind: 'current', name: 'Vega' }, { kind: 'current', name: 'Vega' }]);
    expect([page.runtime.revision, await page.receipts(), page.live.explorerName, page.outcomes.committed, page.outcomes.refused]).toEqual([before.revision, before.receipts, 'Vega', [], []]);
  });

  it('staging never touches the state it is handed', () => {
    const state = namedState('Vega');
    const staged = stageExplorerNameV1(state, 'Nova');
    expect([staged.kind === 'ready' && staged.state.explorerName, state.explorerName]).toEqual(['Nova', 'Vega']);
  });

  it('a page that holds no lease stores no name', async () => {
    const page = await namePage();
    await page.runtime.release();
    const outcome = await page.name('Nova');
    expect([outcome.kind, page.live.explorerName, (await page.stored()).state.explorerName]).toEqual(['refused', 'Vega', 'Vega']);
  });

  it('a receipt that is not the one staged is told from a stored name: the outcome says so', async () => {
    const page = await namePage();
    const runtime = Object.create(page.runtime, {
      commitAction: {
        value: async (input: Parameters<typeof page.runtime.commitAction>[0]) => {
          const answer = await page.runtime.commitAction(input);
          return answer.kind === 'committed' ? { ...answer, receipt: { ...answer.receipt, witness: 'another witness' } } : answer;
        },
      },
    }) as typeof page.runtime;
    const outcome = await commitExplorerNameV1({ runtime, state: page.durable(), raw: 'Nova', codecNow: NOW });
    expect(outcome).toMatchObject({ kind: 'committed-convergence', mismatch: ['receipt-witness'] });
    // And a state handed back that is not the state storage holds.
    const other = await namePage();
    const drifted = Object.create(other.runtime, {
      commitAction: {
        value: async (input: Parameters<typeof other.runtime.commitAction>[0]) => {
          const answer = await other.runtime.commitAction(input);
          return answer.kind === 'committed' ? { ...answer, state: { ...answer.state, essence: answer.state.essence + 1 } } : answer;
        },
      },
    }) as typeof other.runtime;
    expect(await commitExplorerNameV1({ runtime: drifted, state: other.durable(), raw: 'Nova', codecNow: NOW })).toMatchObject({ kind: 'committed-convergence', mismatch: ['state-not-stored'] });
  });
});

describe('the nameplate', () => {
  const state = (change: Partial<ReturnType<typeof namedState>> = {}) => ({ ...namedState('Vega'), ...change });

  it('reads the name and the rank; with no name the plate has the rank alone and the menu says Explorer (LEGACY 16320, 24674); its mark is a drawing, no part of the words', () => {
    expect([nameplateOf(state())!.line, nameplateOf(state())!.preview]).toEqual(['Vega — Cadet', 'Vega — Cadet']);
    const unnamed = nameplateOf(state({ explorerName: '' }))!;
    expect([unnamed.line, unnamed.preview, unnamed.rank]).toEqual(['Cadet', 'Explorer — Cadet', 'Cadet']);
    // A best find of tier 3 is 36 points: a Scout from 30 (LEGACY 16260-16264).
    expect(nameplateOf(state({ stats: { ...namedState('Vega').stats, best: 3 } }))!.line).toBe('Vega — Scout');
    expect(NAMEPLATE_MARK).toBe('rank');
  });

  it('wears the current rank\'s colour, or the chosen one while that rank has been reached (LEGACY 16307-16311)', () => {
    const reached = { ...namedState('Vega').stats, bestRank: 5 };
    expect(nameplateOf(state())!.hue).toBe('#9fb6d6');
    expect(nameplateOf(state({ stats: reached, nameHue: 5 }))!.hue).toBe('#ffd96a');
    expect(nameplateOf(state({ stats: reached, nameHue: 2 }))!.hue).toBe('#7fd0ff');
    // A colour not reached falls back to the current rank's.
    expect(nameplateOf(state({ stats: reached, nameHue: 7 }))!.hue).toBe('#9fb6d6');
    expect(nameplateOf(state({ nameHue: 1 }))!.hue).toBe('#9fb6d6');
    // The last rank's plate is the foil: no colour and no ink of its own.
    const summit = nameplateOf(state({ stats: { ...reached, bestRank: 9 }, nameHue: 9 }))!;
    expect([summit.hue, summit.iridescent, summit.ink]).toEqual([null, true, null]);
  });

  it('its words are dark on a bright plate and light on a deep one (LEGACY 16301-16305)', () => {
    const reached = { ...namedState('Vega').stats, bestRank: 8 };
    const ink = (nameHue: number) => nameplateOf(state({ stats: reached, nameHue }))!.ink;
    // Luminance: #9fb6d6 178, #ffd96a 216, #ffe9b8 234 are bright; #5b8cf0 137, #b06cff 145, #7a6af0 126 are deep.
    // The teal of the fifth rank, #46c2b2, has luminance 155: just bright, so its words are dark.
    expect([0, 4, 5, 8].map(ink)).toEqual(['#1a1206', '#1a1206', '#1a1206', '#1a1206']);
    expect([3, 6, 7].map(ink)).toEqual(['#f4f8ff', '#f4f8ff', '#f4f8ff']);
  });

  it('offers Auto and the ten ranks: a rank not reached is locked and says how it unlocks (LEGACY 24675-24680)', () => {
    const plate = nameplateOf(state({ stats: { ...namedState('Vega').stats, bestRank: 2 }, nameHue: 1 }))!;
    expect(plate.choices.map((choice) => choice.index)).toEqual([-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(plate.choices.map((choice) => choice.unlocked)).toEqual([true, true, true, true, false, false, false, false, false, false, false]);
    expect(plate.choices.filter((choice) => choice.selected).map((choice) => choice.index)).toEqual([1]);
    expect([plate.choices[0]!.title, plate.choices[3]!.title, plate.choices[4]!.title, plate.choices[10]!.title])
      .toEqual(['Match current rank', 'Pathfinder', 'Voyager — reach this rank to unlock', 'Eternal Frontier — reach this rank to unlock']);
    expect([plate.choices[2]!.hue, plate.choices[10]!.hue, plate.choices[10]!.iridescent]).toEqual(['#7fe6a0', null, true]);
    // Auto is the choice of a save that names none.
    expect(nameplateOf(state())!.choices.filter((choice) => choice.selected).map((choice) => choice.index)).toEqual([-1]);
  });
});
