/* The nameplate, in the top bar, and the objective chip, under the top bar at the left.

   LEGACY celestial-frontier.html, v1.8.9:
   - the plate (`#rank`) is the first thing of the top bar's one row, at its left, with the search field at the
     right of the same row; the bar shows no title (`#brand` is not shown, 79); the plate is one line, at most
     `min(38vw, 340px)` wide, cut with an ellipsis (93-96, 104); on a screen up to 900 px wide it is smaller, at most
     58% of the width, still one line and still cut, and the search field takes what is left, 56 px at least
     (1503-1512);
     the larger text sizes are held down there so it never leaves its row (1516-1521);
   - the chip (`#chchip`, `_chBadge` 24981-25079) is fixed at the left under the top bar (1846): the first accepted
     Charter, else the chapter's next goal, with its count "p / n" and how many more are accepted; with no
     objective, the best action available instead. It is shown after training only, follows every stored change,
     and is marked when its own goal's progress has moved (25065-25067). A card and every board lie over it.
   What the chip shows is decided by the guidance rules (`objectiveChip`); a press says `guidance:quest-log`, with
   where a suggestion leads, and the quest log and the boards that hear it do the rest (25029-25051).

   Here: the plate is the first thing of the bar, at its left, and the search field ends it: its room is measured,
   and a name too long for it is cut with an ellipsis. The bar draws no title at any size, as the legacy bar draws
   none (Dakk's decision of 2026-12-05): the page's heading is kept for a reader and not drawn. The plate is at most
   58% of a view up to 900 px wide and at most `min(38vw, 340px)` of a wider one, the legacy game's two rules at the
   legacy game's own breakpoint (not this game's size classes). The chip stands
   under the bar at the left and is not shown while something lies over that corner: the survey card or a sheet on a
   compact view, a standing notice on a compact or a medium one.

   Ported from the painted port's `app-chrome.ts` (the player chip and the objective chip of its status row). Not
   carried: its health bar, Prime chip, trail, context line and hint, each another task's.

   The count of presses that makes the chip offer a way forward (the stall, 25052) is the Charters board's task:
   until then `stalled` is never true. And the suggestion never says "Craft … at the Shipyard" (`_nextBest`,
   25337-25341): what the explorer can afford to build is the fabricator's to say, and there is none yet, so
   `craftable` is null. */
import { projectWeeklyCharterBoardV1, type SaveStateV2 } from '@cf/persistence';
import { chipProgressMoved, guidanceView, objectiveChip, projectStarterCharterBoardV1, type ObjectiveChip } from '../guidance';
import { PANEL_LAYOUT_EVENT, capturePanelRefillFocus, icon, localizeElement, type LocaleId } from '../ui';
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

/** The names the layout check draws the plate with: a short ordinary one, and the longest the game keeps. */
const SHORT_NAME = 'Dakk';
const LONGEST_NAME = 'Wwwwwwww Mmmmmmmm Wwwwww';
/** The state the layout check draws with a world's card open: the chip and the card on one view. */
const HUD_WITH_CARD = 'hud-charter-card';
/** The room kept between the plate and the search field. */
const PLATE_GAP = 12;
/** The plate's two legacy rules, keyed on the view's width as the legacy stylesheet keys them: on a view up to
 *  900 px wide at most 58% of it (LEGACY 1511, `max-width:58vw` inside `@media (max-width:900px)`, 1503); on a wider
 *  one at most the lesser of 38% and 340 px (LEGACY 96, `max-width:min(38vw,340px)`). */
export const PLATE_NARROW = { upTo: 900, share: 0.58 } as const;
export const PLATE_MOST = { share: 0.38, px: 340 } as const;

/** What is wrong with the plate's width on a view this wide, in words; null when it keeps the legacy game's rule. */
export function plateTooWide(plateWidth: number, viewWidth: number): string | null {
  if (viewWidth <= PLATE_NARROW.upTo) {
    return plateWidth > viewWidth * PLATE_NARROW.share + 1 ? `the plate is ${Math.round(plateWidth)} px wide, over 58% of a view of ${Math.round(viewWidth)}` : null;
  }
  return plateWidth > Math.min(viewWidth * PLATE_MOST.share, PLATE_MOST.px) + 1
    ? `the plate is ${Math.round(plateWidth)} px wide, over the lesser of 38% and 340 px of a view of ${Math.round(viewWidth)}` : null;
}
/** The most the legacy rule gives the plate on a view this wide, in pixels. */
const plateMost = (viewWidth: number): number => (viewWidth <= PLATE_NARROW.upTo ? viewWidth * PLATE_NARROW.share : Math.min(viewWidth * PLATE_MOST.share, PLATE_MOST.px));
/** What is wrong when a name is cut short of what the legacy rule and the bar's own room (to the search field) both
 *  allow it, in words: a tablet must not cut a name the legacy game shows whole. */
export function plateCutEarly(plateWidth: number, wordsWidth: number, room: number, viewWidth: number): string | null {
  const most = Math.min(plateMost(viewWidth), room);
  return wordsWidth > plateWidth + 1 && plateWidth < most - 2 ? `the plate is cut at ${Math.round(plateWidth)} px where a view of ${Math.round(viewWidth)} gives it ${Math.round(most)}` : null;
}
/** What is wrong when the bar draws the game's title, in words: the legacy bar draws none at any size (79). The
 *  heading is kept for a reader, cut to a point. */
export function titleDrawn(titleWidth: number, titleHeight: number): string | null {
  return titleWidth > 1 || titleHeight > 1 ? `the top bar draws the title, ${Math.round(titleWidth)} by ${Math.round(titleHeight)} px` : null;
}

export function hudScreen(ports: HudPorts): ScreenDef {
  /** Draws the mounted plate and chip again: a fixture's way in. */
  let refresh: (() => void) | null = null;
  /** Past training, under a short ordinary name or the longest the game keeps. */
  const state = (id: string, explorerName: string, change: (live: SaveStateV2) => void): ScreenDef['fixtures'][number] => ({
    id,
    setup() {
      const live = ports.live();
      Object.assign(live, { tutDone: true, explorerName, ascCh: 0, ascProg: {}, chacc: [], chProg: {} });
      change(live);
      refresh?.();
    },
    arranged(root) {
      const doc = root.ownerDocument;
      const title = doc.querySelector('#app > h1')?.getBoundingClientRect();
      const plate = doc.querySelector<HTMLElement>('.hud .nameplate');
      const width = plate?.getBoundingClientRect().width ?? 0;
      const view = doc.defaultView!;
      // The bar's own room for it, measured to the search field (`place`); not a number where nothing ends the plate.
      const room = parseFloat(plate?.parentElement?.style.maxWidth ?? '');
      return titleDrawn(title?.width ?? 0, title?.height ?? 0) ?? plateTooWide(width, view.innerWidth)
        ?? plateCutEarly(width, width + (plate?.scrollWidth ?? 0) - (plate?.clientWidth ?? 0), Number.isFinite(room) ? room : Infinity, view.innerWidth);
    },
  });
  return {
    id: 'hud',
    fixtures: [
      state('hud-objective', SHORT_NAME, () => {}),
      state('hud-charter', LONGEST_NAME, (live) => { live.chacc = ['st-land', 'st-mercury', 'st-mine']; }),
      // The same, with the survey card of a world opened over it (the layout check opens the card).
      state(HUD_WITH_CARD, LONGEST_NAME, (live) => { live.chacc = ['st-land', 'st-mercury', 'st-mine']; }),
      state('hud-suggestion', LONGEST_NAME, (live) => { live.ascCh = Number.MAX_SAFE_INTEGER; }),
    ],
    mount(root, ctx) {
      const plate = createNameplate(ports.live);
      // One line, cut with an ellipsis where the bar has no room for all of it.
      const bar = el('div', { class: 'hud-plate', 'data-layout-allow': 'ellipsis' }, plate.el);
      const slot = el('div', { class: 'hud-chip-slot' });
      const hud = el('div', { class: 'hud' }, bar, slot);
      root.append(hud);
      const doc = root.ownerDocument;
      /** The plate begins the bar and ends before the search field. Measured. */
      const place = (): void => {
        bar.style.maxWidth = '';
        const search = root.querySelector<HTMLElement>('.search')?.getBoundingClientRect();
        const mine = bar.getBoundingClientRect();
        // The field, on the bar's one row, ends the plate.
        if (search !== undefined && search.width > 0 && search.left > mine.left) bar.style.maxWidth = `${Math.max(0, search.left - mine.left - PLATE_GAP)}px`;
      };
      let shown: ObjectiveChip | null = null;
      const draw = (): void => {
        plate.refresh();
        place();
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
      // The bar is laid out again when the view, the card or a board changes what stands in it; a pack that arrives
      // brings its own drawing of the plate's mark, so the plate is drawn again.
      const view = doc.defaultView!;
      const watch = typeof view.ResizeObserver === 'undefined' ? null : new view.ResizeObserver(place);
      watch?.observe(root);
      const changed = new view.MutationObserver(place);
      changed.observe(root, { attributes: true, attributeFilter: ['data-card', 'data-pair'] });
      doc.addEventListener(PANEL_LAYOUT_EVENT, place);
      const stops = [ctx.bus.on('save:committed', draw), ctx.bus.on('settings:changed', draw), ctx.bus.on('layout:size-class', place), ctx.bus.on('pack:status', draw)];
      return () => {
        refresh = null;
        for (const stop of stops) stop();
        watch?.disconnect();
        changed.disconnect();
        doc.removeEventListener(PANEL_LAYOUT_EVENT, place);
        hud.remove();
      };
    },
  };
}
