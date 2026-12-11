/* The survey card: what a selected body is, in the game's own words. Its title, subtitle and rows come from the
   body's descriptor; what stands below its head is drawn by `survey-card.ts`. The card is drawn again after each
   press that changes what it shows, and the focus stays on the control pressed.

   A press goes to the join through `CardPorts`: the Atlas row, Land and the two folds the save remembers. The
   fold of the roster is the session's: open for one place at a time, by the card's id, and not stored (LEGACY
   celestial-frontier.html `_lifeExpanded` 13115, 14281-14288). */
import type { Descriptor } from '@cf/domain-descriptors';
import { capturePanelRefillFocus, icon, localizeElement, mountScrollCue, onSheetChange, type LocaleId } from '../ui';
import { el } from './dom';
import { SURVEY_CATALOG } from './strings';
import { drawSurveyCard, type CardAction, type SurveyCardFacts } from './survey-card';

export type { CardAction } from './survey-card';
export type CardPress = 'add' | 'del' | 'fav' | 'home' | 'land';

export interface CardPorts {
  /** What the join knows of the card's place, read each time the card is drawn. */
  facts(descriptor: Descriptor): Omit<SurveyCardFacts, 'lifeOpen'>;
  /** A press of the Atlas row or of Land. The card is drawn again when the answer settles. */
  press(act: CardPress, descriptor: Descriptor): Promise<void> | void;
  /** A press of the environment's fold (1) or the census's (2). */
  fold(bit: 1 | 2): void;
  locale: LocaleId;
}

export interface SelectionCard {
  readonly el: HTMLElement;
  readonly open: boolean;
  /** The descriptor shown; null while the card is closed. */
  readonly shown: Descriptor | null;
  /** Shows the card of a descriptor. `opener` takes the focus back when the card is closed by its own controls. */
  show(descriptor: Descriptor, action: CardAction | null, opener: HTMLElement | null): void;
  /** Draws the open card again when what the join knows of its place has changed, keeping the focus where it is. */
  refresh(): void;
  hide(restoreFocus?: boolean): void;
  /** Gives the focus to the card's action, or to its close control when it has none. */
  focusPrimary(): void;
}

/** The ports of a card that knows nothing of the expedition: its rows alone. */
const NO_PORTS: CardPorts = {
  facts: () => ({ atlas: null, world: null, discover: null, rosterLine: null, cardExpand: 0 }),
  press() {}, fold() {}, locale: 'en',
};
const FOCUS_KEYS = ['data-key', 'data-fold', 'data-survey-close'] as const;

export function createSelectionCard(host: HTMLElement, onChange: () => void = () => undefined, ports: CardPorts = NO_PORTS): SelectionCard {
  const card = el('aside', { class: 'card', 'aria-label': 'Survey card', 'aria-hidden': 'true', 'data-panel-boundary': true, hidden: true });
  host.append(card);
  // The card lives as long as the map: its cue is never given up.
  mountScrollCue(card);
  let opener: HTMLElement | null = null;
  let shown: { d: Descriptor; action: CardAction | null } | null = null;
  /** The id of the one card whose roster stands unfolded. */
  let lifeExpanded: string | null = null;
  /** What the join knew when the card was last drawn, as text. */
  let drawn = '';
  const factsOf = (d: Descriptor): SurveyCardFacts => ({ ...ports.facts(d), lifeOpen: typeof d.logId === 'string' && lifeExpanded === d.logId });

  const draw = (): void => {
    if (shown === null) return;
    const { d, action } = shown;
    const facts = factsOf(d);
    drawn = JSON.stringify(facts);
    const close = el('button', { type: 'button', class: 'panel-close', 'data-survey-close': true, 'aria-label': 'Close Survey card' }, icon('close', { decorative: true }));
    // A world of the system in view is named by its biome (LEGACY 14135).
    const sub = el('div', { 'data-sel': 'sub', 'data-l10n-skip': true }, facts.world?.biome?.name ?? d.sub ?? '');
    if (d.badge) sub.append(' · ', el('b', { 'data-sel': 'badge' }, d.badge));
    card.replaceChildren(
      el('div', { class: 'survey-head' }, el('h2', { 'data-sel': 'title', 'data-l10n-skip': true }, d.title), close),
      sub,
      ...drawSurveyCard(d, action, facts),
    );
    localizeElement(card, SURVEY_CATALOG, ports.locale);
  };
  const redraw = (): void => {
    if (shown === null) return;
    const restoreFocus = capturePanelRefillFocus(card, FOCUS_KEYS);
    draw();
    restoreFocus();
    onChange();
  };
  // Another sheet came into use: the open card's marks (its close mark, its folds' arrows, its danger mark) are the
  // old sheet's drawings, so it is drawn again. The card lives as long as the map, and so does this.
  onSheetChange(redraw);

  const hide = (restoreFocus = false): void => {
    if (card.hidden) return;
    card.hidden = true;
    card.setAttribute('aria-hidden', 'true');
    card.replaceChildren();
    shown = null;
    const back = opener;
    opener = null;
    if (restoreFocus && back?.isConnected) back.focus();
    onChange();
  };
  card.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const current = shown;
    if (target === null || current === null) return;
    if (target.closest('[data-survey-close]')) { hide(true); return; }
    const fold = target.closest<HTMLElement>('[data-fold]')?.dataset['fold'];
    if (fold === 'life') { lifeExpanded = lifeExpanded === current.d.logId ? null : current.d.logId ?? null; redraw(); return; }
    if (fold === '1' || fold === '2') { ports.fold(fold === '1' ? 1 : 2); redraw(); return; }
    const act = target.closest<HTMLElement>('[data-act]')?.dataset['act'];
    if (act === 'travel') current.action?.run();
    else if (act === 'add' || act === 'del' || act === 'fav' || act === 'home' || act === 'land') {
      // The card may have closed, or show another place, by the time the press settles.
      void Promise.resolve(ports.press(act, current.d)).then(() => { if (shown === current) redraw(); });
    }
  });

  return {
    el: card,
    get open() { return !card.hidden; },
    get shown() { return shown?.d ?? null; },
    show(d, travel, from) {
      shown = { d, action: travel };
      opener = from;
      draw();
      card.hidden = false;
      card.setAttribute('aria-hidden', 'false');
      onChange();
    },
    refresh() { if (shown !== null && JSON.stringify(factsOf(shown.d)) !== drawn) redraw(); },
    hide,
    focusPrimary() {
      (card.querySelector<HTMLElement>('[data-act="travel"]') ?? card.querySelector<HTMLElement>('[data-survey-close]'))?.focus();
    },
  };
}
