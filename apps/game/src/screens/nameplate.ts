/* The nameplate, and the Nameplate rows of Settings: the explorer's name and the colour of the plate.

   LEGACY celestial-frontier.html, v1.8.9:
   - the plate: the mark, the name and the rank on the plate's colour (`renderRank` 16320, `_paintPlate` 16289-16305);
     the mark is the drawn icon `rank`, not a character of a font;
   - Settings has the row "Nameplate" with "Customize" (2214), which opens the Nameplate menu (26146-26150): the
     plate as it will look, "Change name", the colours, and the note under them (24660-24681);
   - a colour that is unlocked is chosen by a press and stored as a setting (24689);
   - "Change name" asks for the name (`askExplorerName` 24576-24589): the field starts from the name held, Save is
     offered while something of the typed name would be kept (24647), Enter saves a name that is not blank (24646),
     a name with nothing left of it is refused in words (24605-24612), Cancel and Escape close the dialog alone
     (24641-24644, 5772-5777), and a saved name is welcomed (24634).

   The legacy game drew the menu and the name dialog as two boxes over the page. Here they are rows of Settings,
   as the painted port has them (`nameplate-settings.ts`, `explorer-name-settings.ts`): the menu unfolds under its
   row and the name is edited in place. The legacy plate is also the opener of the character sheet (26792), a
   screen of a later task: the plate here takes no press. The first naming of a new expedition (the title card,
   17029, 26854) is the opening of Field Training and is not built here. */
import type { SaveStateV2 } from '@cf/persistence';
import { EXPLORER_NAME_MAX, NAMEPLATE_MARK, NAMEPLATE_WORDS, cleanExplorerName, nameplateOf, type ExplorerNameOutcomeV1, type Nameplate, type NameplateChoice } from '../explorer';
import { icon, translate, type LocaleId, type Toast } from '../ui';
import { el, row } from './dom';
import { SETTINGS_CATALOG } from './strings';

/** Paints an element as the plate, or as one of its colours: the colour and its ink, or the foil. */
export function paintPlate(target: HTMLElement, plate: Pick<Nameplate, 'hue' | 'iridescent' | 'ink'> | Pick<NameplateChoice, 'hue' | 'iridescent'>): void {
  target.dataset.foil = String(plate.iridescent);
  target.style.backgroundColor = plate.hue ?? '';
  target.style.borderColor = plate.hue ?? '';
  target.style.color = ('ink' in plate ? plate.ink : null) ?? '';
}

/** Writes a plate: its drawn mark, which a reader does not hear, then its words. */
function writePlate(target: HTMLElement, words: string): void {
  target.replaceChildren(icon(NAMEPLATE_MARK, { decorative: true }), words);
}

/** The plate itself, drawn from the save; `refresh` draws it again. The words are the explorer's: data. */
export function createNameplate(live: () => SaveStateV2): { el: HTMLElement; refresh(): void } {
  const plate = el('div', { class: 'nameplate', 'data-l10n-skip': true });
  const refresh = (): void => {
    const now = nameplateOf(live());
    plate.hidden = now === null;
    if (now === null) return;
    writePlate(plate, now.line);
    paintPlate(plate, now);
  };
  refresh();
  return { el: plate, refresh };
}

export interface NameplateViewPorts {
  live(): SaveStateV2;
  locale: LocaleId;
  toast: Toast;
  /** True, with the game's words shown, when this page cannot store a change. */
  refused(): boolean;
  /** Stores a new name for the explorer. */
  rename(raw: string): Promise<ExplorerNameOutcomeV1>;
  /** Makes this colour the plate's and asks for it to be stored; -1 is Auto. */
  choose(index: number): void;
}

const WELCOME = Object.freeze({ title: 'Welcome,', text: 'The frontier is yours. Your name rides on everything you discover and share.' });
const NO_NAME = 'Those characters can’t ride in a name — try letters, numbers or an emoji.';

/** The Nameplate rows of Settings. `redraw` is called whenever they have changed and must be drawn again; `root`
 *  is where they are drawn, for the focus. */
export function createNameplateView(ports: NameplateViewPorts, redraw: () => void, root: HTMLElement): { /** Unfolds the rows with the name's editor open: what the layout check draws. */ open(): void; render(): HTMLElement[] } {
  let open = false;
  let editing = false;
  let refusedName = false;
  let busy = false;
  const words = (source: string): string => translate(SETTINGS_CATALOG, ports.locale, source);
  const focus = (key: string): void => { root.querySelector<HTMLElement>(`[data-set="${key}"]`)?.focus(); };

  const save = async (raw: string): Promise<void> => {
    if (busy || ports.refused()) return;
    busy = true;
    const outcome = await ports.rename(raw);
    busy = false;
    if (outcome.kind === 'empty') {
      refusedName = true;
      redraw();
      focus('nameplate-name');
      return;
    }
    if (outcome.kind !== 'committed' && outcome.kind !== 'current') return;
    editing = false;
    refusedName = false;
    redraw();
    focus('nameplate-rename');
    ports.toast.show(`${words(WELCOME.title)} ${outcome.name}`, words(WELCOME.text));
  };
  const close = (): void => { editing = false; refusedName = false; redraw(); focus('nameplate-rename'); };

  const editor = (): HTMLElement => {
    // The field starts from the name held; a name of "Explorer" is no name yet, and starts it empty (LEGACY 24578).
    const held = ports.live().explorerName;
    const input = el('input', {
      type: 'text', 'data-set': 'nameplate-name', maxlength: String(EXPLORER_NAME_MAX), placeholder: 'Your explorer name', 'aria-label': 'Your explorer name',
      spellcheck: 'false', autocomplete: 'off', value: held === NAMEPLATE_WORDS.unnamed ? '' : held,
    });
    const ok = el('button', { type: 'button', 'data-set': 'nameplate-save', disabled: cleanExplorerName(input.value) === '' }, 'Save name');
    const cancel = el('button', { type: 'button', 'data-set': 'nameplate-cancel' }, 'Cancel');
    // Save is offered for the cleaned name: a field of characters no name keeps offers nothing.
    input.addEventListener('input', () => { ok.disabled = cleanExplorerName(input.value) === ''; });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && input.value.trim() !== '') { event.preventDefault(); void save(input.value); }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    });
    ok.addEventListener('click', () => { void save(input.value); });
    cancel.addEventListener('click', close);
    return el('div', { class: 'row confirm nameplate-editor', 'data-set': 'nameplate-editor', role: 'group', 'aria-label': 'Change your explorer name' },
      el('b', {}, 'Change your explorer name'),
      el('span', { class: 'sub' }, 'What shall the stars call you?'),
      input,
      ...(refusedName ? [el('p', { class: 'sub nameplate-error', role: 'alert', 'data-set': 'nameplate-error' }, NO_NAME)] : []),
      ok, cancel);
  };

  const swatch = (choice: NameplateChoice): HTMLElement => {
    const button = el('button', {
      type: 'button', class: 'plate', 'data-set': 'plate', 'data-value': String(choice.index), 'aria-pressed': String(choice.selected), disabled: !choice.unlocked,
    }, choice.index < 0 ? NAMEPLATE_WORDS.auto : choice.unlocked ? null : icon('lock', { decorative: true }));
    if (choice.index < 0) {
      button.title = NAMEPLATE_WORDS.autoTip;
    } else {
      // A rank's name is the game's own word, kept as it is; the tip of a locked one adds how it unlocks.
      button.title = choice.unlocked ? choice.name : `${choice.name} ${words(NAMEPLATE_WORDS.locked)}`;
      button.setAttribute('aria-label', button.title);
      button.dataset.l10nSkip = '';
      paintPlate(button, choice);
    }
    button.addEventListener('click', () => { ports.choose(choice.index); });
    return button;
  };

  return {
    open() { open = true; editing = true; },
    render() {
      const plate = nameplateOf(ports.live());
      const customize = el('button', {
        type: 'button', 'data-set': 'nameplate', 'aria-expanded': String(open), 'aria-controls': 'setnameplate', title: 'Change your explorer name and pick your nameplate color.',
      }, 'Customize');
      customize.addEventListener('click', () => { open = !open; if (!open) { editing = false; refusedName = false; } redraw(); });
      const menu = el('div', { class: 'nameplate-menu', id: 'setnameplate', 'data-set': 'nameplate-menu', role: 'group', 'aria-label': 'Nameplate', hidden: !open || plate === null });
      if (open && plate !== null) {
        const preview = el('span', { class: 'nameplate', 'data-set': 'nameplate-preview', 'data-l10n-skip': true });
        writePlate(preview, plate.preview);
        paintPlate(preview, plate);
        const rename = el('button', { type: 'button', 'data-set': 'nameplate-rename', 'aria-expanded': String(editing) }, '✎ Change name');
        rename.addEventListener('click', () => {
          editing = !editing;
          refusedName = false;
          redraw();
          focus(editing ? 'nameplate-name' : 'nameplate-rename');
        });
        menu.append(
          el('div', { class: 'row' }, preview, rename),
          ...(editing ? [editor()] : []),
          row('Plate color', el('span', { class: 'plates', role: 'group', 'aria-label': 'Plate color' }, ...plate.choices.map(swatch))),
          el('p', { class: 'sub' }, 'Colours unlock as you climb the ranks; the iridescent foil arrives at Eternal Frontier.'),
        );
      }
      return [row('Nameplate', customize), menu];
    },
  };
}
