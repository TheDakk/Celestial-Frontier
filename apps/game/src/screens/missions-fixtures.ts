/* The states of the Missions screen the layout check draws: boards written out as the mission system gives them
   (`care/mission-board.ts`), so each state is drawn whatever the expedition of the page holds. The numbers are the
   mission table's own. */
import { COMPANION_MISSION_LORE_V1, MISSION_RATES_V1, type CompanionMissionLengthV1, type CompanionMissionTypeV1 } from '@cf/domain-acquisition/missions-internal';
import type { Arc5MissionLogRowV1 } from '@cf/persistence';
import type { MissionAway, MissionBoard, MissionCompanion, MissionOffer, MissionReturn, MissionWorld } from '../care';
import { returnPieces, type Piece } from './missions-words';

/** What a fixture shows: a board (null: one that cannot be read), the status line, and the mission whose Recall has
    been pressed once. */
export interface MissionsSample {
  readonly board: MissionBoard | null;
  readonly message?: readonly Piece[];
  readonly armed?: string;
}
type Refusal = MissionOffer['refusal'];

const TYPES: readonly CompanionMissionTypeV1[] = ['prospect', 'survey'];
const LENGTHS: readonly CompanionMissionLengthV1[] = ['short', 'standard', 'long'];
/** A companion's six offers; `trusted` unlocks Long, and `held` is why none of them can go. */
const offers = (trusted: boolean, held: Refusal = null): MissionOffer[] => TYPES.flatMap((type) => LENGTHS.map((length): MissionOffer => {
  const rate = MISSION_RATES_V1.lengths[length];
  const unlocked = trusted || rate.minBondLevel === 0;
  return { type, length, activeMinutes: rate.activeMinutes, woundChance: rate.woundChance, unlocked, refusal: held ?? (unlocked ? null : 'bond-too-low') };
}));
const companion = (n: number, name: string, trusted: boolean, held: Refusal = null): MissionCompanion =>
  ({ creatureId: `creature:${n}`, speciesId: `s${n}`, companion: name, offers: offers(trusted, held) });
const EARTH: MissionWorld = { worldKey: 'cf1:world:earth', worldName: 'Earth', hasDeposits: true };
const FAR: MissionWorld = { worldKey: 'cf1:world:far', worldName: 'World 3877631020', hasDeposits: false };
const away = (n: number, name: string, over: Partial<MissionAway> = {}): MissionAway => ({
  missionId: `mission:${n}`, creatureId: `creature:${n}`, speciesId: `s${n}`, companion: name, type: 'prospect', length: 'standard', worldName: 'Earth',
  status: 'away', remainingMinutes: 25, claimRefusal: 'mission-not-ready', ...over,
});
const ready = (n: number, name: string, over: Partial<MissionAway> = {}): MissionAway => away(n, name, { status: 'ready', remainingMinutes: 0, claimRefusal: null, ...over });
const returned = (n: number, name: string, over: Partial<Arc5MissionLogRowV1> = {}): MissionReturn => ({
  missionId: `mission:${n}`, creatureId: `creature:${n}`, type: 'prospect', length: 'short', worldKey: EARTH.worldKey, worldName: 'Earth', outcome: 'returned',
  materials: [['Fe', 2], ['Cu', 1]], stardust: 0, xp: 2, hurt: 0, loreIndex: null, memento: null, atActivePlayMs: n * 60_000, companion: name, ...over,
});

const PLATYPUS = 'Platypus';
const LONG_NAME = 'Greater Marsh-Dwelling Lanternback';
/** The longest of the eight lines a Survey can bring. */
const LONGEST_LORE = COMPANION_MISSION_LORE_V1.reduce((best, line, index) => (line.length > COMPANION_MISSION_LORE_V1[best]!.length ? index : best), 0);
/** The longest return there is: a Long Survey come home Injured, with Stardust, experience, its line and a memento. */
const WOUNDED = returned(9, LONG_NAME, {
  type: 'survey', length: 'long', worldName: FAR.worldName, worldKey: FAR.worldKey, materials: [], stardust: MISSION_RATES_V1.lengths.long.stardust,
  xp: MISSION_RATES_V1.lengths.long.xp, hurt: 0.35, loreIndex: LONGEST_LORE, memento: 'memento:mission:far',
});

function board(over: {
  active?: MissionAway[]; companions?: MissionCompanion[]; worlds?: MissionWorld[]; chronicle?: MissionReturn[];
  type?: CompanionMissionTypeV1; length?: CompanionMissionLengthV1;
}): MissionBoard {
  const active = over.active ?? [];
  const companions = over.companions ?? [companion(1, PLATYPUS, false), companion(2, LONG_NAME, true), companion(3, 'Civet', false)];
  const worlds = over.worlds ?? [EARTH, FAR];
  const [type, length] = [over.type ?? 'prospect', over.length ?? 'short'];
  const [first, world] = [companions[0] ?? null, worlds[0] ?? null];
  const offer = first?.offers.find((one) => one.type === type && one.length === length) ?? null;
  return {
    slotsUsed: active.length, slots: MISSION_RATES_V1.fieldSlots, active, companions, worlds, chronicle: over.chronicle ?? [],
    send: {
      creatureId: first?.creatureId ?? null, speciesId: first?.speciesId ?? null, type, length, worldKey: world?.worldKey ?? null, worldName: world?.worldName ?? null, offer,
      refusal: first === null || world === null || offer === null ? 'input-invalid' : offer.refusal,
    },
  };
}
/** The three companions: the first `gone` of them are away, and `held` is why the rest cannot go (null: they can). */
const three = (gone: number, held: Refusal = null): MissionCompanion[] => [PLATYPUS, LONG_NAME, 'Civet']
  .map((name, index) => companion(index + 1, name, index === 1, index < gone ? held ?? 'creature-assigned' : held));
const FAR_SURVEY = { type: 'survey', length: 'long', worldName: FAR.worldName } as const;

type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width'>;
/** What is wrong when a mission's badge stands alone on a line under its row, in words, or null: the row's last name
 *  and its dash stand on the badge's line, unless one line of the row cannot hold the three. */
export function badgeAlone(line: Rect | undefined, where: Rect | undefined, badge: Rect | undefined): string | null {
  if (line === undefined || where === undefined || badge === undefined) return 'a mission\'s row has no badge beside its last name';
  // The name and the badge wrap where one line cannot hold them: neither runs out past the end of the row's line.
  const past = Math.max(where.right, badge.right) - line.right;
  if (past > 1) return `a mission's last name and badge run ${Math.round(past)} px past the end of their row`;
  const under = badge.top >= where.bottom - 1;
  return under && where.width + badge.width + 8 <= line.width ? `a mission's badge stands alone on the line under its row, ${Math.round(badge.top - where.top)} px below the row's last name` : null;
}

/** How many lines the words of `el` stand on. */
function linesOf(el: Element): number {
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  // Where the page cannot say where its words stand, nothing is judged.
  return new Set([...(range.getClientRects?.() ?? [])].filter((box) => box.width > 0).map((box) => Math.round(box.top))).size;
}
/** What is wrong when a row's last name and its badge share a line that cannot hold them, each broken into a column of
 *  its own, in words, or null: side by side, each is on one line; where they need more, the badge goes under the name. */
export function tailSqueezed(beside: boolean, nameLines: number, badgeLines: number): string | null {
  return beside && (nameLines > 1 || badgeLines > 1) ? `a mission's last name and its badge are squeezed side by side, on ${nameLines} and ${badgeLines} lines` : null;
}
/** Both, of every mission row drawn under `root`: on the Missions board and on a companion's page of the Compendium. */
export function badgesAlone(root: ParentNode): string | null {
  for (const line of root.querySelectorAll('.mission-line')) {
    const [where, badge] = [line.querySelector('.mission-where'), line.querySelector('.mission-badge')];
    const [name, mark] = [where?.getBoundingClientRect(), badge?.getBoundingClientRect()];
    const wrong = badgeAlone(line.getBoundingClientRect(), name, mark)
      ?? (where === null || badge === null ? null : tailSqueezed(mark!.left >= name!.right - 1 && mark!.top < name!.bottom - 1, linesOf(where), linesOf(badge)));
    if (wrong !== null) return wrong;
  }
  return null;
}

/** What is wrong with the arrangement of a drawn board for this view, or null. The three authored layouts: on a
    compact view the panel is a sheet across the foot and the four pickers are stacked; on a medium view it is a
    sheet down the right side and the pickers stand two by two; on a wide view it stands beside the map, and from
    1,280 px the Chronicle stands beside the rest of the board, under it otherwise. On every view no badge stands
    alone under its row. */
export function missionsArrangement(root: HTMLElement, sizeClass: 'compact' | 'medium' | 'wide'): string | null {
  const view = root.ownerDocument.documentElement.clientWidth;
  const panel = root.closest('.panel')!.getBoundingClientRect();
  const sheet = panel.left <= 1 && panel.right >= view - 1;
  const side = panel.left > 1 && panel.right >= view - 1;
  if (sizeClass === 'compact' ? !sheet : !side) return `on a ${sizeClass} view the panel is ${sheet ? 'a sheet across the view' : side ? 'a sheet at the right side' : 'neither a foot sheet nor a side sheet'}`;
  if (sizeClass === 'wide' && panel.top > 1) return 'on a wide view the panel does not stand the full height beside the map';
  const lines = new Set([...root.querySelectorAll('.mission-pickers select')].map((picker) => Math.round(picker.getBoundingClientRect().top))).size;
  const wanted = sizeClass === 'compact' ? 4 : 2;
  if (lines !== 0 && lines !== wanted) return `the four pickers stand on ${lines} lines; a ${sizeClass} view has them on ${wanted}`;
  const alone = badgesAlone(root);
  if (alone !== null) return alone;
  const [main, chronicle] = [root.querySelector('.missions-main')?.getBoundingClientRect(), root.querySelector('.mission-chronicle')?.getBoundingClientRect()];
  if (main === undefined || chronicle === undefined) return null;
  const beside = chronicle.left >= main.right - 1;
  const roomy = sizeClass === 'wide' && view >= 1280;
  if (beside !== roomy) return roomy ? 'on a wide view of 1,280 px or more the Chronicle stands beside the board, and here it does not' : 'the Chronicle stands beside the board where it belongs under it';
  if (!beside && chronicle.top < main.bottom - 1) return 'the Chronicle does not stand under the board';
  return null;
}

export const MISSIONS_FIXTURES: ReadonlyArray<Readonly<{ id: string; sample: MissionsSample }>> = [
  { id: 'missions-new', sample: { board: board({ companions: [], worlds: [] }) } },
  { id: 'missions-ready-to-send', sample: { board: board({}) } },
  { id: 'missions-long-refused', sample: { board: board({ length: 'long' }) } },
  { id: 'missions-one-away', sample: { board: board({ active: [away(1, PLATYPUS)], companions: three(1) }) } },
  { id: 'missions-two-away-full', sample: { board: board({ active: [away(1, PLATYPUS), away(2, LONG_NAME, { ...FAR_SURVEY, remainingMinutes: 60 })], companions: three(2, 'slots-full') }) } },
  { id: 'missions-ready', sample: { board: board({ active: [ready(1, PLATYPUS), away(2, LONG_NAME, { ...FAR_SURVEY, remainingMinutes: 47 })], companions: three(2, 'slots-full') }) } },
  { id: 'missions-hold-full', sample: { board: board({ active: [ready(1, PLATYPUS, { claimRefusal: 'cargo-full' })], companions: three(1) }) } },
  { id: 'missions-recall-armed', sample: { board: board({ active: [away(1, PLATYPUS)], companions: three(1) }), armed: 'mission:1' } },
  { id: 'missions-companion-gone', sample: { board: board({ active: [ready(7, 'Companion', { speciesId: null, claimRefusal: 'creature-not-found' })] }) } },
  { id: 'missions-returned-wounded', sample: { board: board({ chronicle: [WOUNDED] }), message: returnPieces(WOUNDED, WOUNDED.companion) } },
  {
    id: 'missions-chronicle-five',
    sample: { board: board({ chronicle: [
      WOUNDED,
      returned(8, PLATYPUS, { length: 'long', materials: [['Fe', 12], ['Cu', 6]], xp: 8, hurt: 0.15, memento: 'memento:mission:earth' }),
      returned(7, 'Civet', { outcome: 'recalled', length: 'standard', materials: [], xp: 0 }),
      returned(6, PLATYPUS, { type: 'survey', length: 'standard', materials: [], stardust: 1, xp: 4, loreIndex: 0 }),
      returned(5, 'Civet'),
    ] }) },
  },
  { id: 'missions-protected', sample: { board: null } },
];
