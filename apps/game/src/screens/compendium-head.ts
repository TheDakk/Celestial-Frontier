/* The head of the Compendium's sheet: the title on the kit's plate, the list's way back to the gallery beside it, and
   the sheet's own close control wearing the kit's button while the Compendium is shown. The sheet's head is the
   chrome's; what stands in it here is put there when the Compendium opens and taken away when it closes. */
import { COMPENDIUM_WORDS } from '../compendium';
import { icon, skin, titlePlate, translate, type LocaleId } from '../ui';
import { GALLERY_WORDS } from './compendium-gallery';
import { el } from './dom';
import { COMPENDIUM_CATALOG } from './strings';

export interface CompendiumHead {
  /** The list's way back to the gallery. */
  readonly back: HTMLElement;
  /** Shows the way back, or takes it out of sight. */
  showBack(shown: boolean): void;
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
  return {
    back,
    showBack(shown) { back.style.display = shown ? '' : 'none'; },
    dispose() {
      for (const one of worn) one.remove();
      closer?.classList.remove('kit', 'kit-press', 'kit-button');
      back.remove();
    },
  };
}
