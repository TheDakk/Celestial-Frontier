/* The Missions screen: the field slots, each mission away with Claim and Recall, the form that sends a companion
   with what is told before it leaves, the line that says what the last press did, and the mission Chronicle.

   Companion missions are Dakk's decision D13 (2026-09-25); the legacy game has none. This is the painted port's
   board (`apps/game/src/mission-board.ts`, 66-143, and what its `main.ts` said after a press, 9848-9930), element
   for element and in its order. Everything shown is the mission system's board (`care/mission-board.ts`), read
   from the stored save at the clock of active play; every word is that system's (`care/mission-notices.ts`).

   NAMED IMPROVEMENT (NI-1, Dakk, 2026-12-03): the board is a docked panel of its own. The painted port drew it
   inside one creature's page of the Compendium, beside Care & bond, though it serves every companion.

   Otherwise not as the painted port:
   - its heading "Missions" is the panel's title, and the Chronicle's heading stands one level under it;
   - the badge of a mission follows its row's dash on the row's own line, where the painted port's markup let it
     fall to the line of the buttons;
   - why a claim is refused is written under the row for every reason but "Still away." (the badge says that);
     the painted port wrote only the full hold and kept the rest for a tip, and had no word for a companion gone;
   - while a press settles the buttons keep their look and take no second press; the painted port greyed them
     for that moment. So the focus stays where it was. The last line is cleared when the press is taken, as there;
   - a board that cannot be read says so in the painted port's own sentence, where it drew nothing;
   - NAMED IMPROVEMENT (Dakk, 2026-12-04): a world is named as its survey card names it, resolved from the
     mission's world key when shown; the painted port showed the text the send stored ("World 133" for Earth);
   - a refused press says the board's words and never a code (`missionRefusedLine`);
   - a page that may not write refuses a press as every screen here does (`READ_ONLY_WORDS`).
   It has no timer: it is drawn when shown, after each press, and whenever the save is stored. */
import type { CompanionMissionLengthV1, CompanionMissionTypeV1 } from '@cf/domain-acquisition/missions-internal';
import {
  MISSION_FIRST_PICK, MISSION_LENGTH_NAMES, MISSION_TYPE_NAMES, MISSION_WORDS, missionClaimReason, missionRefusedLine, missionSendReason,
  type CareOutcome, type MissionBoard, type MissionClaimOutcomeV1, type MissionPick, type MissionRecallOutcomeV1, type MissionSendOutcomeV1,
} from '../care';
import { capturePanelRefillFocus, icon, localizeElement, onSheetChange, translate, type LocaleId } from '../ui';
import { el } from './dom';
import { MISSIONS_FIXTURES, missionsArrangement, type MissionsSample } from './missions-fixtures';
import { badgePieces, disclosurePieces, plain, returnPieces, rowPieces, rowTail, setOutPieces, slotsPieces, type Piece } from './missions-words';
import type { ScreenDef } from './registry';
import { MISSIONS_CATALOG } from './strings';

export interface MissionsPorts {
  /** The board of the stored save at the clock of active play, for what is chosen; null when it cannot be read. */
  board(pick: MissionPick): MissionBoard | null;
  send(input: Readonly<{ speciesId: string; type: CompanionMissionTypeV1; length: CompanionMissionLengthV1; worldKey: string }>): Promise<MissionSendOutcomeV1>;
  claim(missionId: string): Promise<MissionClaimOutcomeV1>;
  recall(missionId: string): Promise<MissionRecallOutcomeV1>;
  /** The name a mission's world is shown under: the world's own, by its key; the stored text when the key names no world. */
  worldName(worldKey: string, stored: string): string;
  /** The clock of active play, in ms: a send says how long it is until the return. */
  activePlayMs(): number;
  /** True while this page cannot store a change to the expedition: a press is then refused in words. */
  readOnly(): boolean;
  refuseReadOnly(): void;
  locale: LocaleId;
}

const FOCUS_KEYS = ['data-pick', 'data-claim', 'data-recall', 'data-send'] as const;
const TYPES = Object.keys(MISSION_TYPE_NAMES) as CompanionMissionTypeV1[];
const LENGTHS = Object.keys(MISSION_LENGTH_NAMES) as CompanionMissionLengthV1[];

/** The Missions screen, and the way a companion's own page chooses that companion on it. */
export type MissionsScreen = ScreenDef & { choose(creatureId: string): void };

export function missionsScreen(ports: MissionsPorts): MissionsScreen {
  // What is chosen, the last press's line and the Recall pressed once are the session's, as the painted port's
  // board kept them: they outlive the panel being closed.
  let pick: MissionPick = MISSION_FIRST_PICK;
  let message: readonly Piece[] | null = null;
  let armed: string | null = null;
  /** A press is settling: no other is taken until it has. */
  let pending = false;
  /** The state a fixture of the layout check shows in place of the expedition's. */
  let sample: MissionsSample | null = null;
  /** Draws the board that is shown now, if one is: a press may settle after its own panel was closed and opened again. */
  let redrawShown: () => void = () => undefined;

  return {
    id: 'missions',
    // The rest of what is chosen stays as it was left; a companion the board does not hold falls back to the first, as any
    // choice does. The board is not shown when this is called (one panel is open at a time): it is drawn as it opens.
    choose(creatureId) { pick = { ...pick, creatureId }; },
    dock: { icon: 'missions', label: MISSION_WORDS.heading },
    fixtures: MISSIONS_FIXTURES.map(({ id, sample: state }) => ({
      id, setup() { sample = state; message = state.message ?? null; armed = state.armed ?? null; pick = MISSION_FIRST_PICK; },
      arranged: (root, ctx) => missionsArrangement(root, ctx.sizeClass()),
    })),
    title: () => el('h2', {}, translate(MISSIONS_CATALOG, ports.locale, MISSION_WORDS.heading)),
    mount(root, ctx) {
      let live = true;
      /** The board last drawn: what Send sends. */
      let shown: MissionBoard | null = null;
      const show = (pieces: readonly Piece[]): Array<Node | string> => pieces.map((piece) => (piece.kind === 'icon' ? icon(piece.icon, { label: piece.label })
        : piece.kind === 'data' ? el('span', { 'data-l10n-skip': true }, piece.text) : piece.text));

      function draw(): void {
        const board = sample !== null ? sample.board : ports.board(pick);
        shown = board;
        if (board === null) {
          root.replaceChildren(el('div', { class: 'missions', 'data-missions': 'protected' }, el('p', { class: 'mission-why' }, missionSendReason('missions-protected'))));
          localizeElement(root, MISSIONS_CATALOG, ports.locale);
          return;
        }
        const { send } = board;
        // A choice the board no longer holds has fallen back to the first: what is chosen is what the board says.
        pick = { creatureId: send.creatureId, type: send.type, length: send.length, worldKey: send.worldKey };

        const rows = board.active.map((mission) => {
          const why = mission.claimRefusal === null ? null : missionClaimReason(mission.claimRefusal);
          const isArmed = armed === mission.missionId;
          // The row's last name and the dash after it stand with the badge: a row too long for its line breaks before
          // them, so the badge never stands alone under it.
          const [head, where] = rowTail(rowPieces(mission));
          return el('div', { class: 'mission-row', 'data-mission': mission.missionId },
            el('p', { class: 'mission-line' }, ...show(head),
              el('span', { class: 'mission-tail' }, el('span', { class: 'mission-where' }, ...show(where)),
                el('span', { class: 'mission-badge', 'data-badge': mission.status }, ...show(badgePieces(mission))))),
            el('div', { class: 'mission-acts' },
              el('button', { type: 'button', 'data-claim': mission.missionId, disabled: mission.claimRefusal !== null, title: why }, MISSION_WORDS.claim),
              el('button', { type: 'button', 'data-recall': mission.missionId, 'data-armed': String(isArmed), title: MISSION_WORDS.recallTip }, isArmed ? MISSION_WORDS.recallArmed : MISSION_WORDS.recall)),
            why === null || mission.claimRefusal === 'mission-not-ready' ? null : el('p', { class: 'mission-why', 'data-claim-why': mission.claimRefusal }, why));
        });

        /** One of the four pickers. An option that is a name of the expedition's is not the interface's to rewrite. */
        const picker = (name: keyof typeof MISSION_WORDS.pickers, options: ReadonlyArray<readonly [string, string]>, value: string | null, named: boolean): HTMLSelectElement => {
          const node = el('select', { 'data-pick': name, 'aria-label': MISSION_WORDS.pickers[name] });
          for (const [id, label] of options) {
            const option = el('option', { value: id, 'data-l10n-skip': named }, label);
            option.selected = id === value;
            node.append(option);
          }
          return node;
        };
        const sendWhy = send.refusal === null ? null : missionSendReason(send.refusal);
        const form = el('div', { class: 'mission-send' },
          el('div', { class: 'mission-pickers' },
            picker('companion', board.companions.map((one) => [one.creatureId, one.companion] as const), send.creatureId, true),
            picker('mission', TYPES.map((type) => [type, MISSION_TYPE_NAMES[type]] as const), send.type, false),
            picker('length', LENGTHS.map((length) => [length, MISSION_LENGTH_NAMES[length]] as const), send.length, false),
            picker('world', board.worlds.map((world) => [world.worldKey, world.worldName] as const), send.worldKey, true)),
          send.offer === null ? null : el('p', { class: 'mission-disclosure', 'data-disclosure': `${send.offer.type}:${send.offer.length}` }, ...show(disclosurePieces(send.offer, send.worldName))),
          el('button', { type: 'button', class: 'primary', 'data-send': true, disabled: send.refusal !== null, title: sendWhy }, MISSION_WORDS.send),
          sendWhy === null ? null : el('p', { class: 'mission-why', 'data-send-why': send.refusal }, sendWhy));

        const main = el('div', { class: 'missions-main' },
          el('p', { class: 'mission-slots', 'data-slots': String(board.slotsUsed) }, ...show(slotsPieces(board.slotsUsed, board.slots))),
          ...rows, form,
          message === null ? null : el('p', { class: 'mission-message', 'data-mission-message': true, role: 'status', 'aria-live': 'polite' }, ...show(message)));
        const chronicle = board.chronicle.length === 0 ? null : el('div', { class: 'mission-chronicle' },
          el('h3', {}, MISSION_WORDS.chronicle),
          ...board.chronicle.map((row) => el('p', { class: 'mission-log', 'data-log': row.missionId }, ...show(returnPieces(row, row.companion, row.companion !== MISSION_WORDS.companion)))));
        root.replaceChildren(el('div', { class: 'missions', 'data-missions': 'board' }, main, chronicle));
        localizeElement(root, MISSIONS_CATALOG, ports.locale);
      }

      const redraw = (): void => {
        if (!live) return;
        const doc = root.ownerDocument;
        const held = doc.activeElement !== null && doc.activeElement !== root && root.contains(doc.activeElement);
        const restoreFocus = capturePanelRefillFocus(root, FOCUS_KEYS);
        draw();
        restoreFocus();
        // A control that left the board, or can no longer be pressed, took the focus with it: the first that can be has it next.
        if (held && (doc.activeElement === null || doc.activeElement === doc.body)) root.querySelector<HTMLElement>('button:not(:disabled), select')?.focus({ preventScroll: true });
      };

      /** One press that would change the expedition: refused on a page that cannot write, never taken twice, and
       *  answered in words. */
      const act = async <Facts>(press: 'send' | 'claim' | 'recall', run: () => Promise<CareOutcome<Facts>>, said: (facts: Facts) => readonly Piece[]): Promise<void> => {
        if (pending) return;
        if (ports.readOnly()) { ports.refuseReadOnly(); return; }
        // The last line goes when a press is taken, as the painted port cleared it (its `mission-board.ts`, 89, 94, 130).
        pending = true;
        message = null;
        redraw();
        let outcome: CareOutcome<Facts> | null = null;
        try { outcome = await run(); } catch { /* said below, as the painted port said a fault */ }
        pending = false;
        armed = null;
        // An action stored otherwise than it was staged has stopped the page: it says so itself.
        message = outcome === null ? plain(MISSION_WORDS.unavailable)
          : outcome.kind === 'committed' ? said(outcome.facts)
            : outcome.kind === 'refused' ? plain(missionRefusedLine(press, outcome.detail)) : null;
        redrawShown();
      };

      const onClick = (event: Event): void => {
        const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button') : null;
        if (button === null || button.disabled || pending || !root.contains(button)) return;
        const { claim, recall } = button.dataset;
        if (claim !== undefined) {
          void act('claim', () => ports.claim(claim), (facts) => returnPieces({ ...facts.row, worldName: ports.worldName(facts.row.worldKey, facts.row.worldName) }, facts.name === '' ? MISSION_WORDS.companion : facts.name, facts.name !== ''));
        } else if (recall !== undefined) {
          // The first press asks; the second, on the same mission, recalls.
          if (armed !== recall) { armed = recall; redraw(); return; }
          void act('recall', () => ports.recall(recall), (facts) => returnPieces({ ...facts.row, worldName: ports.worldName(facts.row.worldKey, facts.row.worldName) }, facts.name === '' ? MISSION_WORDS.companion : facts.name, facts.name !== ''));
        } else if (button.hasAttribute('data-send')) {
          const send = shown?.send;
          if (send == null || send.speciesId === null || send.worldKey === null) return;
          const { speciesId, type, length, worldKey } = send;
          void act('send', () => ports.send({ speciesId, type, length, worldKey }), (facts) => setOutPieces(facts.name, facts.readyAtActivePlayMs, ports.activePlayMs()));
        }
      };
      const onChange = (event: Event): void => {
        const picked = event.target instanceof Element ? event.target.closest<HTMLSelectElement>('select[data-pick]') : null;
        if (picked === null) return;
        const name = picked.dataset['pick'];
        pick = name === 'companion' ? { ...pick, creatureId: picked.value }
          : name === 'mission' ? { ...pick, type: picked.value as CompanionMissionTypeV1 }
            : name === 'length' ? { ...pick, length: picked.value as CompanionMissionLengthV1 } : { ...pick, worldKey: picked.value };
        redraw();
      };
      root.addEventListener('click', onClick);
      root.addEventListener('change', onChange);
      draw();
      redrawShown = redraw;
      // The board shows what is stored: a mission that became ready, or one sent or claimed elsewhere, shows at the next save.
      const stop = ctx.bus.on('save:committed', redraw);
      // Its icons are the sheet's: another sheet in use, they are drawn again.
      const stopSheet = onSheetChange(redraw);
      return () => {
        live = false;
        stop();
        stopSheet();
        root.removeEventListener('click', onClick);
        root.removeEventListener('change', onChange);
        if (redrawShown === redraw) redrawShown = () => undefined;
        if (sample !== null) { sample = null; message = null; armed = null; pick = MISSION_FIRST_PICK; }
      };
    },
  };
}
