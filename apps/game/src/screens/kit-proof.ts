/* The proof of the interface kit: every part of the kit in every state it has, on one sheet over the whole view.
   It is a state of the layout check (`npm run layout`), drawn by that check's page and never by the game: no screen
   wears the kit until it is built from it, and this is where the kit is seen and measured before then. */
import { catalog, translate, type LocaleId } from '../ui';
import { el } from './dom';
import {
  button, countBadge, dockButton, listRow, nameplate, panel, rowRule, rowValue, scrollArea, searchField, slider, switchControl, tab, tabs, tile,
  titlePlate, viewFrame, viewingWindow,
} from './kit';

/** The id of the proof among the states of the layout check. */
export const KIT_PROOF_FIXTURE = 'interface-kit';

const WORDS = Object.freeze({
  proof: 'Interface kit proof', cadet: 'Cadet', search: 'Search', searchName: 'Search the kit proof', title: 'Compendium',
  kinds: 'Kind of life', all: 'All', fauna: 'Fauna', flora: 'Flora', fungi: 'Fungi', microbes: 'Microbes',
  civet: 'Civet', euglena: 'Euglena', notes: 'An omnivore of subterranean caverns, active only at night.',
  rest: 'Field notes', pressed: 'Pressed', chosen: 'Chosen', refused: 'Refused', focus: 'Keyboard',
  sound: 'Sound', mono: 'Mono audio', volume: 'Volume', volumeName: 'Sound volume', motion: 'Motion', auto: 'Auto', on: 'On', off: 'Off',
  hybrids: 'Hybrids bred', atlas: 'Star Atlas', settings: 'Settings', missions: 'Missions',
});
export const KIT_PROOF_CATALOG = catalog('kit-proof', Object.values(WORDS));

/** A flat block standing where a specimen or a scene will be drawn: the proof holds no art of its own. */
const block = (width: string, height: string, colour: string): HTMLElement =>
  el('span', { style: `display:block;width:${width};height:${height};background:${colour}` });
const line = (style: string, ...children: Array<Node | null>): HTMLElement => el('div', { style: `display:flex;flex-wrap:wrap;align-items:center;${style}` }, ...children);

/**
 * Draws the proof over everything in `host`, as a view of its own: a modal sheet that fills it, solid, inside the
 * frame of the whole view, scrolling under the kit's mark. Every part is there in each of its states: the pressed
 * and the keyboard-held button are held in theirs for the eye, since no finger or key is on them.
 */
export function mountKitProof(host: HTMLElement, locale: LocaleId): void {
  const say = (source: string): string => translate(KIT_PROOF_CATALOG, locale, source);
  const page = scrollArea();
  const held = (state: string, made: HTMLButtonElement): HTMLButtonElement => { made.dataset['kitShow'] = state; return made; };
  const search = searchField(say(WORDS.searchName), say(WORDS.search));
  page.body.append(
    line('justify-content:space-between;gap:8px', nameplate(say(WORDS.cadet), 'rank'), search.el),
    line('justify-content:center;margin:8px 0', titlePlate(say(WORDS.title), 2)),
    tabs(say(WORDS.kinds), tab(say(WORDS.all), { chosen: true }), tab(say(WORDS.fauna), { chosen: false, icon: 'paw' }), tab(say(WORDS.flora), { chosen: false, icon: 'flora' }),
      tab(say(WORDS.fungi), { chosen: false, icon: 'fungi' }), tab(say(WORDS.microbes), { chosen: false, icon: 'microbe' })),
    panel(
      viewingWindow(block('100%', '120px', '#2c4a5a'), say(WORDS.civet)),
      el('p', { style: 'margin:8px 0;color:var(--cf-color-text)' }, say(WORDS.notes)),
      line('gap:6px', button(say(WORDS.rest), { icon: 'compendium' }), held('pressed', button(say(WORDS.pressed))), button(say(WORDS.chosen), { chosen: true }),
        button(say(WORDS.refused), { refused: true }), held('focus', button(say(WORDS.focus)))),
    ),
    line('gap:6px;margin:8px 0;align-items:stretch', tile(say(WORDS.civet), block('64px', '40px', '#8a6a48'), { chosen: true }), tile(say(WORDS.euglena), block('40px', '24px', '#c8483c'), { chosen: false })),
    panel(
      listRow(say(WORDS.sound), { icon: 'settings', end: switchControl(say(WORDS.sound), true, { on: say(WORDS.on), off: say(WORDS.off) }) }),
      listRow(say(WORDS.mono), { icon: 'settings', end: switchControl(say(WORDS.mono), false, { on: say(WORDS.on), off: say(WORDS.off) }) }),
      listRow(say(WORDS.volume), { icon: 'settings', end: slider(say(WORDS.volumeName), 70) }),
      rowRule(),
      listRow(say(WORDS.motion), { icon: 'settings', end: rowValue(say(WORDS.auto)), press: true }),
      line('gap:8px;margin-top:8px', countBadge(19), el('span', { style: 'color:var(--cf-color-text)' }, say(WORDS.hybrids))),
    ),
    line('gap:4px;margin-top:8px;align-items:stretch', dockButton(say(WORDS.atlas), { icon: 'atlas', chosen: false, count: 0 }),
      dockButton(say(WORDS.title), { icon: 'compendium', chosen: true, count: 19 }), dockButton(say(WORDS.settings), { icon: 'settings', chosen: false }),
      dockButton(say(WORDS.missions), { icon: 'missions', chosen: false })),
  );
  page.el.style.cssText = 'position:absolute;inset:8px';
  host.append(el('div', {
    class: 'kit-proof', role: 'dialog', 'aria-modal': 'true', 'aria-label': say(WORDS.proof),
    style: 'position:absolute;inset:0;z-index:20;background:var(--cf-color-surface);font:var(--cf-type-body)/1.5 var(--ui)',
  }, page.el, viewFrame()));
}
