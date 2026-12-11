/* The head of the Compendium's sheet: the title on the kit's plate, the list's way back to the gallery beside it, and
   the sheet's own close control wearing the kit's button while the Compendium is shown. The sheet's head is the
   chrome's; what stands in it here is put there when the Compendium opens and taken away when it closes.

   The close control is always whole on the screen: everything else in the head gives way before it. The way back
   goes to a row of its own under the plate; then the plate's words wrap; and a word still too long for the plate
   (one word cannot wrap) is lettered a whole multiple smaller, down to one, until it is whole. The stylesheet does the
   first two; the third is measured here, again whenever the head's size changes. */
import { COMPENDIUM_WORDS } from '../compendium';
import { icon, skin, titlePlate, translate, type LocaleId } from '../ui';
import { GALLERY_WORDS } from './compendium-gallery';
import { SHORT_SHEET_REM } from './compendium-list';
import { el } from './dom';
import { COMPENDIUM_CATALOG } from './strings';

export interface CompendiumHead {
  /** The list's way back to the gallery. */
  readonly back: HTMLElement;
  /** Shows the way back, or takes it out of sight. */
  showBack(shown: boolean): void;
  /** Draws the title and the way back's mark again: another sheet came into use. */
  redraw(): void;
  dispose(): void;
}

/** The title on its plate, and beside it the place of the list's way back to the gallery. */
export function compendiumTitle(locale: LocaleId): HTMLElement {
  return el('div', { class: 'codex-title-row' }, titlePlate(translate(COMPENDIUM_CATALOG, locale, COMPENDIUM_WORDS.title), 2), el('span', { class: 'codex-title-keys' }));
}

/** Dresses the head of the Compendium's sheet (`panel`; null on a page with no sheet about the screen). */
export function compendiumHead(panel: Element | null, locale: LocaleId, toGallery: () => void): CompendiumHead {
  // The sheet's own close control wears the kit's button while the Compendium is shown, beside its title's plate.
  const closer = panel?.querySelector<HTMLElement>(':scope > .sheet-head [data-pnx]') ?? null;
  const worn = closer === null ? [] : [skin('button-rest', 'rest'), skin('button-pressed', 'pressed'), skin('button-keyboard-focus', 'focus')];
  closer?.classList.add('kit', 'kit-press', 'kit-button');
  closer?.prepend(...worn);
  // The list's way back to the gallery stands in the sheet's head, beside the title: it takes no room from the
  // rows, and stays in reach while they scroll.
  const back = el('button', { type: 'button', class: 'kit kit-press kit-button codex-to-gallery', 'data-codex': 'gallery', 'aria-label': translate(COMPENDIUM_CATALOG, locale, GALLERY_WORDS.back) },
    skin('button-rest', 'rest'), skin('button-pressed', 'pressed'), skin('button-keyboard-focus', 'focus'), icon('back', { decorative: true }));
  back.addEventListener('click', toGallery);
  panel?.querySelector('.codex-title-keys')?.replaceChildren(back);
  const view = back.ownerDocument.defaultView;
  let plate = panel?.querySelector<HTMLElement>('.codex-title-row > .kit-title') ?? null;
  /** The title at the largest whole multiple, from its own down to one, at which no word of it is wider than its
   *  plate. On a short sheet (where the list's note stands after its rows) it is lettered smaller still where that
   *  keeps the way back on the plate's row: there a row of the head is worth more than the size of its letters.
   *  The size is chosen once for the sheet, from the widest head it must serve (the list's, with the way back): the
   *  title is of one size in the gallery, the list and the card, whichever of them shows the way back. */
  const fitTitle = (): void => {
    const title = plate?.querySelector<HTMLElement>('.kit-label-title') ?? null;
    if (plate === null || title === null || view === null || panel === null) return;
    const held = plate;
    // Measured with the way back in its place, and then shown or not as it was.
    const shownAs = back.style.display;
    back.style.display = '';
    title.style.removeProperty('--scale');
    const cut = (): boolean => title.clientWidth > 0 && title.scrollWidth > title.clientWidth + 0.5;
    const under = (): boolean => back.getBoundingClientRect().top >= held.getBoundingClientRect().bottom - 1;
    const set = (scale: number): void => { title.style.setProperty('--scale', String(scale)); };
    const fit = (): void => {
      let scale = Number(view.getComputedStyle(title).getPropertyValue('--scale')) || 1;
      while (scale > 1 && cut()) set(--scale);
      const short = panel.clientHeight <= SHORT_SHEET_REM * parseFloat(view.getComputedStyle(panel.ownerDocument.documentElement).fontSize);
      if (!short || !under()) return;
      for (let less = scale - 1; less >= 1; less--) { set(less); if (!under()) return; }
      set(scale);
    };
    fit();
    back.style.display = shownAs;
  };
  const sized = view === null || view.ResizeObserver === undefined || plate === null ? null : new view.ResizeObserver(fitTitle);
  if (plate !== null) sized?.observe(plate.closest('.sheet-head') ?? plate);
  fitTitle();
  return {
    back,
    showBack(shown) { back.style.display = shown ? '' : 'none'; fitTitle(); },
    redraw() {
      // The title's row is made again (the chrome may already have made one, without the way back), and the way back
      // seated in it; the close control's mark is the sheet's own to draw again (ui/panels.ts).
      const fresh = compendiumTitle(locale);
      const held = back.ownerDocument.activeElement === back;
      panel?.querySelector('.codex-title-row')?.replaceWith(fresh);
      plate = fresh.isConnected ? fresh.querySelector<HTMLElement>('.kit-title') : plate;
      back.querySelector(':scope > .icon')?.replaceWith(icon('back', { decorative: true }));
      if (fresh.isConnected) fresh.querySelector('.codex-title-keys')!.replaceChildren(back);
      if (held) back.focus({ preventScroll: true });
      fitTitle();
    },
    dispose() {
      sized?.disconnect();
      for (const one of worn) one.remove();
      closer?.classList.remove('kit', 'kit-press', 'kit-button');
      back.remove();
    },
  };
}
