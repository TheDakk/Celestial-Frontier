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
