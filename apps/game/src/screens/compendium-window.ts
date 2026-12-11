/* The chosen specimen's window in the Compendium's gallery: the specimen standing in the scene of its home world,
   under its name on a plate; then what its card says first (the rarity's word, its realm and its world), the line
   its row of the list says, and two buttons: its field notes (the card), and the way back to its world.

   The scene is the landing's own, by day (`compendium-scene.ts`): one art pixel of it to a kit pixel, never scaled.
   The specimen is drawn over it by the specimen rule (`specimenArt`), at the largest whole scale its room allows,
   its feet on the scene's place. With no scene (a hybrid, a species with no world, a world that is not found, no
   kit loaded) the window is its plain night fill, and the specimen stands in it all the same.

   The way back is the card's (LEGACY celestial-frontier.html, v1.8.9, 15258-15260, 15337-15347): absent for a
   hybrid and for a species with no world, in the same words. The window itself is new: a named improvement. */
import { COMPENDIUM_WORDS, cardOrigin, specimenArt, type CompendiumPage } from '../compendium';
import { paintPixels } from '../platform/canvas';
import { button, hideVisually, label, translate, viewingWindow, words, type LabelTone, type LocaleId } from '../ui';
import type { GalleryModel, GalleryOn, GalleryWindow } from './compendium-gallery';
import type { SpecimenFoot, SpecimenScene } from './compendium-scene';
import { el } from './dom';
import { COMPENDIUM_CATALOG } from './strings';

/** The largest window, in the kit's art pixels: the scene's own size. */
export const WINDOW_MOST = Object.freeze({ w: 480, h: 270 });
/** The most room the specimen is given in the window: a tile's on a phone, so it stands as large there as in its tile. */
export const WINDOW_SPECIMEN = Object.freeze({ w: 192, h: 108 });

export interface WindowPorts {
  picture(genome: Readonly<Record<string, unknown>>): HTMLCanvasElement;
  /** The scene of the species' home world, at most this large, with the shadow of a specimen this wide; null where there is none. */
  scene(page: CompendiumPage, size: { readonly w: number; readonly h: number }, foot?: SpecimenFoot): SpecimenScene | null;
  locale: LocaleId;
}

const kit = (n: number): string => `calc(${n} * var(--kit-px))`;

/** Words in a line with a dot between them: each a label, the dot a mark for the eye and a word for a reader. */
function dotted(parts: readonly (string | { readonly word: string; readonly rarity: number })[], tone: LabelTone, attrs: Readonly<Record<string, string>>): HTMLElement {
  const line = el('p', { ...attrs, 'data-l10n-skip': true });
  parts.forEach((part, i) => {
    if (i > 0) {
      const said = el('span', {}, ' · ');
      hideVisually(said);
      line.append(el('span', { class: 'codex-dot', 'aria-hidden': 'true' }), said);
    }
    line.append(typeof part === 'string' ? label(part, { tone }) : label(part.word, { rarity: part.rarity }));
  });
  return line;
}

/** The framed window alone: the specimen in its scene, in a room of `room` art pixels at most, under its name on a
 *  plate: in ink in the gallery, in its rarity's colour on the card (LEGACY 15028), whose portrait this is too. */
export function specimenFrame(page: CompendiumPage, ports: WindowPorts, room: { readonly w: number; readonly h: number }, named: 'ink' | 'rarity'): HTMLElement {
  const [w, h] = [Math.max(48, Math.min(Math.floor(room.w), WINDOW_MOST.w)), Math.max(48, Math.min(Math.floor(room.h), WINDOW_MOST.h))];
  // An even width, so the specimen's middle is on a whole pixel.
  const space = { w: Math.min(w - 16, WINDOW_SPECIMEN.w) & ~1, h: Math.min(h - 12, WINDOW_SPECIMEN.h) };
  const specimen = specimenArt(ports.picture(page.genome), space);
  specimen.classList.add('codex-window-specimen');
  const [wide, high] = [Number(specimen.dataset['wide']) || 0, Number(specimen.dataset['high']) || 0];
  const scene = ports.scene(page, { w, h }, wide > 0 ? { wide, kind: page.kind === 'Fauna' ? 'animal' : 'plant' } : undefined);
  const stand = scene?.stand ?? { x: w >> 1, ground: h - 1 - Math.min(12, h >> 3) };
  Object.assign(specimen.style, { position: 'absolute', left: kit(stand.x - space.w / 2), bottom: kit(h - 1 - stand.ground) });
  const stage = el('div', { class: 'codex-window-stage', 'data-scene': scene === null ? 'none' : scene.kit, 'data-shadow': scene?.shadow === true ? 'true' : null });
  // The stage shows its foot: where the sheet is short the gallery takes rows from its head, never under what the
  // specimen needs (its own height, the ground under it, and a little sky).
  stage.style.setProperty('--codex-window-h', String(h));
  stage.style.setProperty('--codex-window-min', String(Math.min(h, high + (h - 1 - stand.ground) + 10)));
  if (scene !== null) {
    const canvas = el('canvas', { class: 'codex-window-scene', 'aria-hidden': 'true' });
    paintPixels(canvas, { w: scene.w, h: scene.h, pixels: scene.pixels }, scene.colours);
    Object.assign(canvas.style, { width: kit(scene.w), height: kit(scene.h), imageRendering: 'pixelated' });
    stage.append(canvas);
  }
  stage.append(specimen);
  const framed = named === 'rarity' && page.tier !== null ? viewingWindow(stage, page.name, page.tier) : viewingWindow(stage, page.name);
  framed.classList.add('codex-window-frame');
  framed.style.width = kit(w);
  return framed;
}

/** The window of one species, in a room of `room` art pixels at most. */
export function specimenWindow(page: CompendiumPage, ports: WindowPorts, room: { readonly w: number; readonly h: number }): HTMLElement {
  const said = (source: string): string => translate(COMPENDIUM_CATALOG, ports.locale, source);
  const framed = specimenFrame(page, ports, room, 'ink');
  const travel = page.where === null || page.hybrid ? null : button(page.from, { icon: 'world' });
  if (travel !== null) {
    const tip = `${said(COMPENDIUM_WORDS.travel.tip)} ${page.from}`;
    for (const [name, value] of [['data-gallery', 'travel'], ['aria-label', tip], ['title', tip]] as const) travel.setAttribute(name, value);
  }
  const notes = button(said(COMPENDIUM_WORDS.notes.key), { icon: 'compendium' });
  notes.setAttribute('data-gallery', 'card');
  const sentence = words(page.desc);
  sentence.classList.add('codex-window-desc');
  sentence.setAttribute('data-l10n-skip', '');
  sentence.setAttribute('data-sel', 'codex-window-desc');
  return el('section', { class: 'codex-window', 'data-sel': 'codex-window', 'data-id': page.id, 'data-l10n-skip': true, 'aria-label': page.name },
    framed,
    dotted([...(page.rarity === null || page.tier === null ? [] : [{ word: said(page.rarity.name), rarity: page.tier }]), ...cardOrigin(page).split(' · ')], 'cyan', { class: 'codex-window-origin', 'data-sel': 'codex-window-origin' }),
    sentence,
    el('div', { class: 'codex-window-keys' }, notes, travel));
}

/** The gallery's window: the chosen specimen's, in the room the gallery has for it. */
export function compendiumWindow(ports: WindowPorts): GalleryWindow {
  return (model: GalleryModel, _on: GalleryOn, room) => {
    const page = model.pages.find((one) => one.id === model.chosenId);
    return page === undefined ? null : specimenWindow(page, ports, room);
  };
}
