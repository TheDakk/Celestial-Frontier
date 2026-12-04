/* What stands on the page over the map: the nameplate, and under it the objective chip.

   The chip is the quest log's one line (LEGACY celestial-frontier.html, v1.8.9, `_chBadge` 24981-25079): the first
   accepted Charter, else the chapter's next goal, with its count "p / n" and how many more are accepted; with no
   objective, the best action available instead. It is shown after training only, follows every stored change,
   and is marked when its own goal's progress has moved (25065-25067). What it shows is decided by the guidance
   rules (`objectiveChip`); a press says `guidance:quest-log`, with where a suggestion leads, and the quest log and
   the boards that hear it do the rest (25029-25051).

   Ported from the painted port's `app-chrome.ts` (the player chip and the objective chip of its status row). Not
   carried: its health bar, Prime chip, trail, context line and hint, each another task's, and its measuring of
   the chrome, which this shell's stylesheet does not need.

   The legacy chip stood at the left under the top bar; here both stand at the foot of the map, clear of the card
   and of a side sheet in every arrangement, and yield to a sheet that rises over them on a compact view. The
   count of presses that makes the chip offer a way forward (the stall, 25052) is the Charters board's task: until
   then `stalled` is never true. And the suggestion never says "Craft … at the Shipyard" (`_nextBest`, 25337-25341):
   what the explorer can afford to build is the fabricator's to say, and there is none yet, so `craftable` is null. */
import { projectWeeklyCharterBoardV1, type SaveStateV2 } from '@cf/persistence';
import { chipProgressMoved, guidanceView, objectiveChip, projectStarterCharterBoardV1, type ObjectiveChip } from '../guidance';
import { capturePanelRefillFocus, icon, localizeElement, type LocaleId } from '../ui';
import { el } from './dom';
import { createNameplate } from './nameplate';
import type { ScreenDef } from './registry';
import { HUD_CATALOG } from './strings';

export interface HudPorts {
  live(): SaveStateV2;
  /** Milliseconds of active play: the weekly board's clock. */
  activePlayMs(): number;
  /** Ten presses with nothing to show for them (the stall counter's word). */
  stalled(): boolean;
  locale: LocaleId;
}

/** The chip of this save now; null in training, and when the Charters cannot be read. */
export function chipOf(state: SaveStateV2, activePlayMs: number, stalled: boolean): ObjectiveChip | null {
  const starter = projectStarterCharterBoardV1(state);
  if (starter.kind !== 'projected') return null;
  return objectiveChip(guidanceView({ state, starter: starter.board, weekly: projectWeeklyCharterBoardV1(state, activePlayMs), craftable: null }), stalled);
}

export function hudScreen(ports: HudPorts): ScreenDef {
  /** Draws the mounted plate and chip again: a fixture's way in. */
  let refresh: (() => void) | null = null;
  /** Past training, under the longest name the game keeps. */
  const state = (id: string, change: (live: SaveStateV2) => void): ScreenDef['fixtures'][number] => ({
    id,
    setup() {
      const live = ports.live();
      Object.assign(live, { tutDone: true, explorerName: 'Wwwwwwww Mmmmmmmm Wwwwww', ascCh: 0, ascProg: {}, chacc: [], chProg: {} });
      change(live);
      refresh?.();
    },
  });
  return {
    id: 'hud',
    fixtures: [
      state('hud-objective', () => {}),
      state('hud-charter', (live) => { live.chacc = ['st-land', 'st-mercury', 'st-mine']; }),
      state('hud-suggestion', (live) => { live.ascCh = Number.MAX_SAFE_INTEGER; }),
    ],
    mount(root, ctx) {
      const plate = createNameplate(ports.live);
      const slot = el('div', { class: 'hud-chip-slot' });
      const hud = el('div', { class: 'hud' }, plate.el, slot);
      root.append(hud);
      let shown: ObjectiveChip | null = null;
      const draw = (): void => {
        plate.refresh();
        const chip = chipOf(ports.live(), ports.activePlayMs(), ports.stalled());
        const moved = chipProgressMoved(shown, chip);
        shown = chip;
        const restoreFocus = capturePanelRefillFocus(slot, ['data-hud']);
        if (chip === null) { slot.replaceChildren(); return; }
        const button = el('button', { type: 'button', class: 'hud-chip', 'data-hud': 'chip', 'data-chip': chip.kind, 'data-moved': String(moved) },
          icon(chip.icon, { decorative: true }),
          el('b', { class: 'chip-text', 'data-l10n-skip': true }, chip.text),
          ...(chip.kind === 'objective' ? [' · ', el('span', { class: 'chip-count', 'data-l10n-skip': true }, chip.count)] : []),
          ...(chip.kind === 'objective' && chip.more > 0 ? [' ', el('span', { class: 'chip-more', 'data-l10n-skip': true }, `+${chip.more}`)] : []));
        button.addEventListener('click', () => { ctx.bus.emit('guidance:quest-log', { opens: chip.kind === 'suggestion' ? chip.opens : null }); });
        slot.replaceChildren(button);
        localizeElement(slot, HUD_CATALOG, ports.locale);
        restoreFocus();
      };
      refresh = draw;
      draw();
      const stops = [ctx.bus.on('save:committed', draw), ctx.bus.on('settings:changed', draw)];
      return () => {
        refresh = null;
        for (const stop of stops) stop();
        hud.remove();
      };
    },
  };
}
