/* Settings. Every control changes a real field: of the save (stored by the save loop), or of the device for
   the two listening modes. The panel is drawn again after each change and the focus is kept on the control.
   Star charts is the legacy game's one control for the orbit lines, the habitable zone and the chart labels
   together (celestial-frontier.html 2221-2222, its words and its hint; 26089-26094, the press, which asks for a
   save; 15973, off in a new game; 16790, off where a save does not say). The map draws the five things the legacy
   game's charts draw: the zone (7530), its name (7536-7539), the belt's name (7622), the orbit lines (7664) and the
   dashed comet shell at the system's edge (7643-7649). */
import type { SaveStateV2 } from '@cf/persistence';
import type { ExplorerNameOutcomeV1 } from '../explorer';
import type { UpdateControl } from '../offline';
import type { AudioAccessibilityModes } from '../sound';
import {
  DISPLAY_HEADINGS, capturePanelRefillFocus, displayText, localizeElement, onSheetChange, translate,
  type LocaleId, type Toast,
} from '../ui';
import { el, row } from './dom';
import { createNameplateView } from './nameplate';
import { createProtectView, type ProtectPorts } from './protect';
import { READ_ONLY_WORDS } from './read-only';
import type { ScreenDef } from './registry';
import { SETTINGS_CATALOG } from './strings';
import { createUpdateView } from './update';

/** The save fields Settings changes in this milestone. */
export type SettingsField = 'sndOn' | 'sfxVol' | 'motionMode' | 'chartsOn' | 'fsMode' | 'toneMode' | 'fontMode' | 'tipsOn' | 'nameHue';

export interface StatusFacts {
  build: string;
  /** `ok`: this page holds the save and stores the expedition. `held`: it writes nothing, under a hold or
   *  while another page holds the save. `reload-required`: it must reload first. */
  save: 'ok' | 'held' | 'reload-required';
  /** The number of the stored revision this page knows. */
  revision: number;
  packs: ReadonlyArray<{ name: string; state: 'ready' | 'standin' | 'refused' }>;
  /** How many packs the manifest lists: known from the start, before any pack is. Never fewer than `packs`. */
  packsListed: number;
  /** A line for each parts pack that was read and verified and that the catalogue then refused and left out: its
   *  name and why. */
  partsRefused: readonly string[];
  sheet: 'pack' | 'standin';
  /** How many different glyphs, icons and space elements were asked for and not found. */
  gaps: { glyphs: number; icons: number; elements: number };
  /** The gaps creature pictures showed, by kind (the gap's first word: `species`, `fallback`, `missing`...), each
   *  with how many different gaps of the kind there are; in the order shown. */
  creatureGaps: ReadonlyArray<{ kind: string; count: number }>;
}

export interface SettingsPorts {
  live(): SaveStateV2;
  /** True while this page cannot store a change to the expedition: a change is then refused in words. */
  readOnly(): boolean;
  /** A save field was changed: apply it and ask for it to be stored. */
  changed(field: SettingsField): void;
  listening: { get(): AudioAccessibilityModes; set(modes: AudioAccessibilityModes): void };
  /** Stores a new name for the explorer. */
  rename(raw: string): Promise<ExplorerNameOutcomeV1>;
  locale: LocaleId;
  protect: ProtectPorts;
  /** False under any write hold: Reset is then not offered. */
  mayReplace(): boolean;
  reset(): Promise<'reset' | 'refused'>;
  status(): StatusFacts;
  /** The offline and update control: null where the page has no offline shell. */
  update: UpdateControl | null;
  toast: Toast;
}

const SAVE_WORDS: Readonly<Record<StatusFacts['save'], string>> = {
  ok: 'Stored on this device', held: 'Protected: nothing is written', 'reload-required': 'Reload needed',
};
/** How many characters of a build's identity Status shows: enough to tell two builds of one version apart. */
const BUILD_ID_SHOWN = 8;
const buildWords = (build: string, id: string | null): string => (id === null ? build : `${build} · ${id.slice(0, BUILD_ID_SHOWN)}`);
/** What a pack that is not ready came to. A ready pack is counted, never named. */
const PACK_WORDS = { standin: 'stand-in', refused: 'refused' } as const;
/** How many packs that are not ready Status names one by one, the refused first; the rest are counted in a row. */
export const PACKS_NAMED = 8;
/** What the layout check's Status holds of art packs: a count of three figures, more packs not ready than are named,
 *  and among those the longest name a pack has. */
const FIXTURE_PACKS = { ready: 120, refused: ['interface', 'parts-shared'], standIn: ['parts-quadruped-medium-nearLimbs-flipper-fourwinged', ...Array.from({ length: 11 }, (_, i) => `species-quadruped-${i}`)] } as const;
const FOCUS_KEYS = ['data-set', 'data-value'] as const;
/** Ten kinds of gap a creature picture can show: what the layout check fills Status with. */
const GAP_KINDS = ['species', 'fallback', 'missing', 'attach', 'pose', 'scaffold', 'ramp', 'recipe', 'compose', 'frame'] as const;
/** What the layout check's Status says of a parts pack left out: a pack's name and the parser's longest kind of line. */
const FIXTURE_REFUSED = 'species-quadruped-2: part quadruped/headFeature/hornlet-sturdy/medium/v0 frame walk-3 line 182440: layer accent has 3 rows, frame has 14';

export function settingsScreen(ports: SettingsPorts): ScreenDef {
  let prepared: 'reset-confirm' | 'restore-confirm' | 'nameplate' | null = null;

  return {
    id: 'settings',
    dock: { icon: 'settings', label: 'Settings' },
    fixtures: [
      { id: 'settings', setup() { prepared = null; } },
      { id: 'settings-reset-confirm', setup() { prepared = 'reset-confirm'; } },
      { id: 'settings-restore-confirm', setup() { prepared = 'restore-confirm'; } },
      // Status with missing creature art of ten kinds: its rows are laid out filled, not only empty.
      // And with a parts pack the catalogue left out, in the parser's own words at the length they reach.
      { id: 'settings-gaps', setup(ctx) {
        prepared = null;
        for (const kind of GAP_KINDS) ctx.bus.emit('creature:gap', { key: kind, gap: `${kind}:placeholder` });
        ctx.bus.emit('creature:catalogue', { packs: 2, refused: [FIXTURE_REFUSED] });
      } },
      // Status with many art packs, most ready: one row counts them, and those not ready are named up to
      // PACKS_NAMED with the rest counted.
      { id: 'settings-packs', setup(ctx) {
        prepared = null;
        for (let i = 0; i < FIXTURE_PACKS.ready; i++) ctx.bus.emit('pack:status', { name: `species-fish-${i}`, state: 'ready', detail: null });
        for (const name of FIXTURE_PACKS.standIn) ctx.bus.emit('pack:status', { name, state: 'standin', detail: 'offline' });
        for (const name of FIXTURE_PACKS.refused) ctx.bus.emit('pack:status', { name, state: 'refused', detail: 'wrong-hash' });
      } },
      // The Nameplate rows unfolded with the name's editor open, six colours unlocked and four locked.
      { id: 'settings-nameplate', setup() { prepared = 'nameplate'; ports.live().stats = { ...ports.live().stats, bestRank: 5 }; } },
    ],
    title() {
      const heading = displayText(translate(SETTINGS_CATALOG, ports.locale, DISPLAY_HEADINGS.settings), { level: 2 });
      heading.dataset.l10nSkip = '';
      return heading;
    },
    mount(root, ctx) {
      let resetAsked = prepared === 'reset-confirm';
      let resetBusy = false;
      let live = true;
      const redraw = (): void => {
        if (!live) return;
        const restoreFocus = capturePanelRefillFocus(root, FOCUS_KEYS);
        draw();
        restoreFocus();
      };
      const statusHost = el('div', { class: 'status', 'data-set': 'status' });
      const protect = createProtectView(ports.protect, redraw);
      const update = ports.update === null ? null : createUpdateView(ports.update, ports.locale, root);
      if (prepared === 'restore-confirm') protect.showConfirm();

      const toggle = (key: string, label: string, on: boolean, flip: () => void, title: string | null = null): HTMLElement => {
        const b = el('button', { type: 'button', 'data-set': key, 'aria-label': label, 'aria-pressed': String(on), class: on ? 'on' : null, title }, on ? 'On' : 'Off');
        b.addEventListener('click', () => { flip(); redraw(); });
        return row(label, b);
      };
      const choice = <V extends string | number>(key: string, label: string, current: V, options: ReadonlyArray<readonly [V, string]>, pick: (value: V) => void): HTMLElement => {
        const group = el('span', { class: 'seg', role: 'group', 'aria-label': label });
        for (const [value, text] of options) {
          const b = el('button', { type: 'button', 'data-set': key, 'data-value': String(value), 'aria-pressed': String(current === value), class: current === value ? 'on' : null }, text);
          b.addEventListener('click', () => { pick(value); redraw(); });
          group.append(b);
        }
        return row(label, group);
      };
      /** True, with the game's words shown, when this page cannot store a change. */
      const refused = (): boolean => {
        if (!ports.readOnly()) return false;
        ports.toast.show(READ_ONLY_WORDS.title, READ_ONLY_WORDS.text, true);
        return true;
      };
      const set = <F extends SettingsField>(field: F, value: SaveStateV2[F]): void => {
        if (refused()) return;
        ports.live()[field] = value;
        ports.changed(field);
      };
      const nameplate = createNameplateView({
        live: ports.live, locale: ports.locale, toast: ports.toast, refused, rename: ports.rename,
        choose(index) { set('nameHue', index); redraw(); },
      }, redraw, root);
      if (prepared === 'nameplate') nameplate.open();
      prepared = null;

      function draw(): void {
        const save = ports.live();
        const listening = ports.listening.get();
        const volume = el('input', { type: 'range', min: '0', max: '100', value: String(Math.round(save.sfxVol * 100)), 'data-set': 'volume', 'aria-label': 'Sound volume' });
        volume.addEventListener('input', () => {
          set('sfxVol', Number(volume.value) / 100);
          volume.value = String(Math.round(ports.live().sfxVol * 100));
        });

        const reset = el('button', { type: 'button', 'data-set': 'reset', 'aria-expanded': String(resetAsked), 'aria-controls': 'setresetconfirm', disabled: !ports.mayReplace() }, 'Reset…');
        reset.addEventListener('click', () => { resetAsked = true; redraw(); root.querySelector<HTMLElement>('[data-set="reset-no"]')?.focus(); });
        const yes = el('button', { type: 'button', 'data-set': 'reset-yes', class: 'danger', disabled: resetBusy || !ports.mayReplace() }, 'Erase and start over');
        yes.addEventListener('click', () => {
          if (refused()) return;
          resetBusy = true;
          redraw();
          void ports.reset().then((outcome) => {
            resetBusy = false;
            if (outcome === 'refused') ports.toast.show('Reset unavailable', 'The save could not be replaced. Your expedition is unchanged.', true);
            redraw();
          });
        });
        const no = el('button', { type: 'button', 'data-set': 'reset-no' }, 'Cancel');
        no.addEventListener('click', () => { resetAsked = false; redraw(); root.querySelector<HTMLElement>('[data-set="reset"]')?.focus(); });

        root.replaceChildren(
          toggle('sound', 'Sound', save.sndOn, () => set('sndOn', !save.sndOn)),
          row('Volume', volume),
          toggle('mono', 'Mono audio', listening.mono, () => ports.listening.set({ ...listening, mono: !listening.mono }),
            'Both ears hear every sound (one earbud, one speaker). Saved on this device.'),
          toggle('soft', 'Reduced intensity', listening.reducedIntensity, () => ports.listening.set({ ...listening, reducedIntensity: !listening.reducedIntensity }),
            'Quieter, gentler sound with no sudden loud peaks. Saved on this device.'),
          choice('motion', 'Motion', save.motionMode, [[-1, 'Auto'], [0, 'Full'], [1, 'Reduced']], (v) => set('motionMode', v)),
          toggle('charts', 'Star charts', save.chartsOn, () => set('chartsOn', !save.chartsOn),
            'Orbit paths, the habitable zone and chart labels in system view. Off keeps the sky looking like a universe.'),
          choice('size', 'Text size', save.fsMode, [['', 'A'], ['fs-lg', 'A+'], ['fs-xl', 'A++']], (v) => set('fsMode', v)),
          choice('tone', 'Text tone', save.toneMode, [['', 'Soft'], ['tone-bright', 'Bright'], ['tone-max', 'Max']], (v) => set('toneMode', v)),
          choice('font', 'Font', save.fontMode, [['', 'Rounded'], ['font-sys', 'System'], ['font-mono', 'Mono']], (v) => set('fontMode', v)),
          // After Font and before Tooltips, where the legacy Settings has it (2212-2215).
          ...nameplate.render(),
          toggle('tips', 'Tooltips', save.tipsOn, () => set('tipsOn', !save.tipsOn), 'Short hints: hover on a computer, press and hold on a phone.'),
          ...protect.render(),
          row('Reset expedition', reset),
          el('div', { class: 'row confirm', id: 'setresetconfirm', role: 'group', 'aria-label': 'Confirm expedition reset', hidden: !resetAsked },
            el('span', { class: 'sub' }, 'Erase this whole expedition — discoveries, companions, Charters and Stardust — and start over? This cannot be undone.'),
            yes, no),
          ...(update === null ? [] : [update.element]),
          statusHost,
        );
        localizeElement(root, SETTINGS_CATALOG, ports.locale);
        drawStatus();
      }

      /** Status alone is drawn again when what it shows changes, so a control in use is never replaced. */
      function drawStatus(): void {
        const status = ports.status();
        const fact = (label: string, value: string, data: boolean): HTMLElement =>
          row(label, el('span', { class: 'row-value', 'data-l10n-skip': data }, value));
        // One row counts the packs, of all the manifest lists; only a pack that is not ready is named, the refused
        // before the absent, and past PACKS_NAMED of them the rest are counted: with several hundred packs Status
        // stays a few rows long. A count is one phrase: its numbers are data and its words the page's language.
        const data = (text: string): HTMLElement => el('span', { class: 'row-value', 'data-l10n-skip': true }, text);
        const words = (text: string): HTMLElement => el('span', { class: 'row-value' }, text);
        const figure = (count: number): HTMLElement => el('span', { 'data-l10n-skip': true }, String(count));
        const phrase = (...bits: Array<HTMLElement | string>): HTMLElement => el('span', { class: 'row-value' }, ...bits.flatMap((bit, i) => (i === 0 ? [bit] : [' ', bit])));
        const waiting = [...status.packs.filter((pack) => pack.state === 'refused'), ...status.packs.filter((pack) => pack.state === 'standin')];
        const packs = status.packsListed === 0
          ? [fact('Art packs', 'None listed', false)]
          : [
            row('Art packs', phrase(figure(status.packs.length - waiting.length), 'of', figure(status.packsListed), 'ready')),
            ...waiting.slice(0, PACKS_NAMED).map((pack) => row('', data(pack.name), words(PACK_WORDS[pack.state as 'standin' | 'refused']))),
            ...(waiting.length > PACKS_NAMED ? [row('', phrase(figure(waiting.length - PACKS_NAMED), 'more not ready'))] : []),
          ];
        const leftOut = status.partsRefused.map((line, i) => row(i === 0 ? 'Art left out' : '',
          el('span', { class: 'row-value', 'data-l10n-skip': true }, line)));
        const creatures = status.creatureGaps.length === 0
          ? [fact('Missing creature art', 'None', false)]
          : status.creatureGaps.map((gap, i) => row(i === 0 ? 'Missing creature art' : '',
            el('span', { class: 'row-value', 'data-l10n-skip': true }, gap.kind),
            el('span', { class: 'row-value', 'data-l10n-skip': true, 'data-gap-kind': gap.kind }, String(gap.count))));
        statusHost.replaceChildren(
          el('h3', {}, 'Status'),
          fact('Build', buildWords(status.build, ports.update?.buildId() ?? null), true),
          fact('Save', SAVE_WORDS[status.save], false),
          fact('Save revision', String(status.revision), true),
          ...packs,
          ...leftOut,
          fact('Interface art', status.sheet === 'pack' ? 'From the art pack' : 'Stand-in', false),
          fact('Missing letters', String(status.gaps.glyphs), true),
          fact('Missing icons', String(status.gaps.icons), true),
          fact('Missing map art', String(status.gaps.elements), true),
          ...creatures,
        );
        localizeElement(statusHost, SETTINGS_CATALOG, ports.locale);
      }

      draw();
      // What Status shows can change while the panel is open.
      const stops = [
        ...(['save:committed', 'save:reload-required', 'save:authority', 'pack:status', 'creature:catalogue', 'creature:gap'] as const).map((type) => ctx.bus.on(type, () => { if (live) drawStatus(); })),
        ...(['protect:persist', 'protect:backup', 'save:held'] as const).map((type) => ctx.bus.on(type, redraw)),
        // Another sheet came into use (once, when the interface pack loads): the icons of the rows are drawn from it.
        onSheetChange(redraw),
        ...(ports.update === null ? [] : [ports.update.onChange(() => { if (live) drawStatus(); })]),
      ];
      return () => {
        live = false;
        update?.stop();
        for (const stop of stops) stop();
      };
    },
  };
}
