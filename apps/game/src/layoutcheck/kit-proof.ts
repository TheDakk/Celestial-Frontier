/* The proof of the interface kit: every piece bare, then every part of the kit in every state it has, on one sheet
   over the whole view. It is a state of the layout check (`npm run layout`), drawn by that check's page and never by
   the game: no screen wears the kit until it is built from it, and this is where the kit is seen and measured. */
import { PIECE_NAMES } from '@cf/art-interface';
import {
  button, catalog, countBadge, dockButton, listRow, nameplate, panel, rowRule, rowValue, scrollArea, searchField, skin, slider, switchControl, tab, tabs, tile,
  titlePlate, translate, viewFrame, viewingWindow, words, type LocaleId,
} from '../ui';

/** The proof drawn from the placeholder pieces of the test parts, and from no pieces at all (every one a stand-in). */
export const KIT_PROOF_FIXTURE = 'interface-kit';
export const KIT_BARE_FIXTURE = 'interface-kit-bare';

const WORDS = Object.freeze({
  proof: 'Interface kit proof', cadet: 'Cadet', search: 'Search', searchName: 'Search the kit proof', title: 'Compendium',
  kinds: 'Kind of life', all: 'All', fauna: 'Fauna', flora: 'Flora', fungi: 'Fungi', microbes: 'Microbes',
  civet: 'Civet', euglena: 'Euglena', notes: 'An omnivore of subterranean caverns, active only at night.',
  rest: 'Field notes', pressed: 'Pressed', chosen: 'Chosen', refused: 'Refused', why: 'Not yet surveyed', focus: 'Keyboard',
  sound: 'Sound', mono: 'Mono audio', volume: 'Volume', volumeName: 'Sound volume', motion: 'Motion', auto: 'Auto', on: 'On', off: 'Off',
  hybrids: 'Hybrids bred', atlas: 'Star Atlas', settings: 'Settings', missions: 'Missions',
});
export const KIT_PROOF_CATALOG = catalog('kit-proof', Object.values(WORDS));

const el = (tag: 'div' | 'span', attrs: Readonly<Record<string, string>>, ...children: Array<Node | null>): HTMLElement => {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children.filter((child): child is Node => child !== null));
  return node;
};
/** A flat block standing where a specimen or a scene will be drawn: the proof holds no art of its own. */
const block = (width: string, height: string, colour: string): HTMLElement => el('span', { style: `display:block;width:${width};height:${height};background:${colour}` });
const line = (style: string, ...children: Array<Node | null>): HTMLElement => el('div', { style: `display:flex;flex-wrap:wrap;align-items:center;${style}` }, ...children);
const art = (n: number): string => `calc(${n} * var(--kit-px))`;

/**
 * Draws the proof over everything in `host`, as a view of its own: a modal sheet that fills it, solid, inside the
 * frame of the whole view, scrolling under the kit's mark. First every piece of the shared list bare, stretched a
 * little past its own size, with nothing over it: a still of these is held to the rule pixel for pixel. Then every
 * part in each of its states: the pressed and the keyboard-held button are held in theirs for the eye, since no
 * finger or key is on them.
 */
export function mountKitProof(host: HTMLElement, locale: LocaleId): void {
  const say = (source: string): string => translate(KIT_PROOF_CATALOG, locale, source);
  const page = scrollArea();
  const held = (state: string, made: HTMLButtonElement): HTMLButtonElement => { made.dataset['kitShow'] = state; return made; };
  const search = searchField(say(WORDS.searchName), say(WORDS.search));
  const volume = slider(say(WORDS.volumeName), 70);
  page.body.append(
    // Stood on one line of tops: centred, pieces of unlike heights would start on half a device pixel.
    line(`gap:${art(3)};margin-bottom:${art(6)};align-items:flex-start`, ...PIECE_NAMES.map((name) => el('span', {
      class: 'kit-proof-piece', style: `position:relative;display:block;width:calc(var(--kp-${name}-nw) + ${art(7)});height:calc(var(--kp-${name}-nh) + ${art(5)})`,
    }, skin(name)))),
    line(`justify-content:space-between;gap:${art(8)}`, nameplate(say(WORDS.cadet), 'rank'), search.el),
    line(`justify-content:center;margin:${art(8)} 0`, titlePlate(say(WORDS.title), 2)),
    tabs(say(WORDS.kinds), tab(say(WORDS.all), { chosen: true }), tab(say(WORDS.fauna), { chosen: false, icon: 'paw' }), tab(say(WORDS.flora), { chosen: false, icon: 'flora' }),
      tab(say(WORDS.fungi), { chosen: false, icon: 'fungi' }), tab(say(WORDS.microbes), { chosen: false, icon: 'microbe' })),
    panel(
      viewingWindow(block('100%', art(120), '#2c4a5a'), say(WORDS.civet)),
      words(say(WORDS.notes)),
      line(`gap:${art(6)}`, button(say(WORDS.rest), { icon: 'compendium' }), held('pressed', button(say(WORDS.pressed))), button(say(WORDS.chosen), { chosen: true }),
        button(say(WORDS.refused), { refused: say(WORDS.why) }), held('focus', button(say(WORDS.focus)))),
    ),
    line(`gap:${art(6)};margin:${art(8)} 0;align-items:stretch`, tile(say(WORDS.civet), block(art(64), art(40), '#8a6a48'), { chosen: true }),
      tile(say(WORDS.euglena), block(art(40), art(24), '#c8483c'), { chosen: false })),
    panel(
      listRow(say(WORDS.sound), { icon: 'settings', end: switchControl(say(WORDS.sound), true, { on: say(WORDS.on), off: say(WORDS.off) }) }),
      listRow(say(WORDS.mono), { icon: 'settings', end: switchControl(say(WORDS.mono), false, { on: say(WORDS.on), off: say(WORDS.off) }) }),
      listRow(say(WORDS.volume), { icon: 'settings', end: volume.el }),
      rowRule(),
      listRow(say(WORDS.motion), { icon: 'settings', end: rowValue(say(WORDS.auto)), press: true }),
      line(`gap:${art(8)};margin-top:${art(8)}`, countBadge(19), words(say(WORDS.hybrids), 'span')),
    ),
    line(`gap:${art(4)};margin-top:${art(8)};align-items:stretch`, dockButton(say(WORDS.atlas), { icon: 'atlas', chosen: false, count: 0 }),
      dockButton(say(WORDS.title), { icon: 'compendium', chosen: true, count: 19 }), dockButton(say(WORDS.settings), { icon: 'settings', chosen: false }),
      dockButton(say(WORDS.missions), { icon: 'missions', chosen: false })),
  );
  page.el.style.cssText = `position:absolute;inset:${art(8)}`;
  const proof = el('div', {
    class: 'kit-proof', role: 'dialog', 'aria-modal': 'true', 'aria-label': say(WORDS.proof),
    style: 'position:absolute;inset:0;z-index:20;background:var(--cf-color-surface);font:var(--cf-type-body)/1.5 var(--ui)',
  }, page.el, viewFrame());
  host.append(proof);
}
