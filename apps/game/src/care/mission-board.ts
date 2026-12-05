/* The mission board, as data: everything the Missions screen shows, read from the stored save at a point of
   active play. Nothing is written and no element is made; a screen draws from this.

   Companion missions are Dakk's decision D13 (2026-09-25); the legacy game has none. Ported from the painted
   port: its board projection (`packages/persistence/src/arc5-missions.ts`, 331-367), which stood on the second
   ownership model, and the choice its screen made of what Send would send (`apps/game/src/mission-board.ts`,
   57, 105-106, 118-122, 141). Here the companions are read from the carrier the game plays on (`ownership.ts`).

   The board shows the field slots; each mission away, as Away with its minutes of play left (rounded up) or as
   Ready, and why a claim would be refused; each companion's six offers, with the wound chance told before a send
   and why that send would be refused; the worlds landed on; what is chosen to send; and the Chronicle's latest
   returns. Nothing sealed is on the board before the companion is home: a mission away shows no material, no
   Stardust, no wound and no line. The device's clock never enters: `activePlayMs` is the play the save has
   committed, handed in, and the same save at the same point of play gives the same board on every device.

   The companions stand in the carrier's order, as the painted port listed them. Not as the painted port: a
   choice the board no longer holds falls back to the first before the offers are made, not after; and a mission
   whose companion the Compendium no longer holds (or holds on another errand) says its claim is refused, where
   the painted port offered a claim that could only fail: such a mission can be recalled, and that frees its
   slot. Why a claim is refused is asked of the claim's own gate (`missionClaimRefusalV1`), so the board and a
   press cannot disagree. The ownership is read once for a board, however many missions are ready: the gate is
   handed the one read. */
import { SCENE_OWNERSHIP_ADDRESS_RESOLVER, type CreatureInstanceV1 } from '@cf/domain-acquisition';
import {
  MISSION_RATES_V1, companionMissionOffersV1,
  type CompanionMissionLengthV1, type CompanionMissionOfferV1, type CompanionMissionTypeV1,
} from '@cf/domain-acquisition/missions-internal';
import {
  arc5MissionDispatchGateV1, arc5MissionWorldsV1, readArc4Ownership, readArc5MissionsV1, readWorldIdentity,
  type Arc5MissionDepositsOfV1, type Arc5MissionDispatchRefusalV1, type Arc5MissionLogRowV1,
  type SaveStateV2, type V5Extensions,
} from '@cf/persistence';
import type { CanonicalCF1WorldAddress } from '@cf/scene';
import { MISSION_WORDS } from './mission-notices';
import { missionClaimRefusalV1, type MissionClaimRefusalV1 } from './mission-return-action';
import { compendiumId, compendiumRow } from './ownership';

/** A world's own name, as the world system names it (the function the survey card's title passes through); null when it cannot be had. */
export type MissionWorldNameOf = (address: CanonicalCF1WorldAddress) => string | null;
/** How a mission's world is named where it is SHOWN: by its key, through the world system's own name for it. The
    mission record keeps the name the send wrote (the painted port's: the explorer's own name, or "World" and its
    seed) and nothing here changes it; that stored text is shown only when the key is of no world the save knows or
    the world cannot be named. NAMED IMPROVEMENT (Dakk, 2026-12-04): the painted port showed the stored text. */
export function missionWorldNamerV1(extensions: V5Extensions, worldNameOf: MissionWorldNameOf): (worldKey: string, stored: string) => string {
  const identity = readWorldIdentity(extensions);
  const known = new Map(identity.kind === 'loaded' ? identity.state.records.map((record) => [record.key as string, record.address] as const) : []);
  return (worldKey, stored) => {
    const address = known.get(worldKey);
    if (address === undefined) return stored;
    let name: string | null = null;
    try { name = worldNameOf(address); } catch { name = null; }
    return name === null || name === '' ? stored : name;
  };
}

/** The returns the Chronicle shows: the latest five of the 24 the record keeps. */
export const MISSION_CHRONICLE_SHOWN = 5;

/** What is chosen to send. A companion or a world not chosen yet, or no longer on the board, is the first. */
export interface MissionPick {
  readonly creatureId: string | null;
  readonly type: CompanionMissionTypeV1;
  readonly length: CompanionMissionLengthV1;
  readonly worldKey: string | null;
}
/** The choice of a board just opened: a Short Prospect, the first companion, the first world. */
export const MISSION_FIRST_PICK: MissionPick = Object.freeze({ creatureId: null, type: 'prospect', length: 'short', worldKey: null });

export interface MissionAway {
  readonly missionId: string;
  readonly creatureId: string;
  /** The companion's page in the Compendium; null when the Compendium no longer holds it. */
  readonly speciesId: string | null;
  readonly companion: string;
  readonly type: CompanionMissionTypeV1;
  readonly length: CompanionMissionLengthV1;
  readonly worldName: string;
  readonly status: 'away' | 'ready';
  /** Minutes of play until it is ready, rounded up; 0 when it is. */
  readonly remainingMinutes: number;
  /** Why a claim pressed now would be refused; null when it would pay. */
  readonly claimRefusal: MissionClaimRefusalV1 | null;
}
/** One of a companion's six offers: its minutes, the wound chance told before the send, and why a send to the
    world chosen would be refused now (null when it would go). */
export type MissionOffer = CompanionMissionOfferV1 & Readonly<{ refusal: Arc5MissionDispatchRefusalV1 | null }>;
export interface MissionCompanion {
  readonly creatureId: string;
  readonly speciesId: string;
  readonly companion: string;
  readonly offers: readonly MissionOffer[];
}
export interface MissionWorld { readonly worldKey: string; readonly worldName: string; readonly hasDeposits: boolean }
/** What Send would send, and why it would be refused. */
export interface MissionSend {
  readonly creatureId: string | null;
  readonly speciesId: string | null;
  readonly type: CompanionMissionTypeV1;
  readonly length: CompanionMissionLengthV1;
  readonly worldKey: string | null;
  readonly worldName: string | null;
  /** The offer chosen, for the disclosure; null when no companion is chosen. */
  readonly offer: MissionOffer | null;
  readonly refusal: Arc5MissionDispatchRefusalV1 | null;
}
/** One return of the Chronicle: the record's row, its world named as it is shown, and the companion's name. */
export type MissionReturn = Arc5MissionLogRowV1 & Readonly<{ companion: string }>;
export interface MissionBoard {
  readonly slotsUsed: number;
  readonly slots: number;
  readonly active: readonly MissionAway[];
  readonly companions: readonly MissionCompanion[];
  readonly worlds: readonly MissionWorld[];
  readonly send: MissionSend;
  /** The latest returns, newest first. */
  readonly chronicle: readonly MissionReturn[];
}

export interface MissionBoardInput {
  readonly extensions: V5Extensions;
  /** The last stored state: its hold and Stardust (whether a claim fits) and its Compendium (the names). */
  readonly state: Pick<SaveStateV2, 'cargo' | 'essence' | 'stats' | 'codex'>;
  /** The active play the save has committed, in milliseconds. */
  readonly activePlayMs: number;
  /** A landed world's deposit list, from the game's own world rules. */
  readonly depositsOf: Arc5MissionDepositsOfV1;
  /** A world's name as the rest of the game shows it; null when the world system cannot name it. */
  readonly worldNameOf: MissionWorldNameOf;
  readonly pick: MissionPick;
}

/** The board of this save at this point of active play; null when the mission record or the Compendium cannot be
    read (a damaged record is never shown as an empty board). */
export function missionBoardV1(input: MissionBoardInput): MissionBoard | null {
  const { extensions, state, activePlayMs, pick } = input;
  const missions = readArc5MissionsV1(extensions);
  const owned = readArc4Ownership(extensions, SCENE_OWNERSHIP_ADDRESS_RESOLVER);
  if (missions.kind !== 'loaded' || owned.kind !== 'loaded' || owned.state.mode !== 'current') return null;
  // From here the ownership is read and current, so the claim's own gate (which raises when it is not) answers.
  const ownership = owned.state;

  // A world's deposit list is asked once, by the board's own list of worlds and by the gate alike.
  const deposits = new Map<string, readonly string[]>();
  const depositsOf: Arc5MissionDepositsOfV1 = (address) => {
    let held = deposits.get(address.key);
    if (held === undefined) { held = Object.freeze([...input.depositsOf(address)]); deposits.set(address.key, held); }
    return held;
  };
  const worldName = missionWorldNamerV1(extensions, input.worldNameOf);
  const worlds: readonly MissionWorld[] = Object.freeze(arc5MissionWorldsV1(extensions, depositsOf)
    .map((world) => Object.freeze({ worldKey: world.worldKey, worldName: worldName(world.worldKey, world.worldName), hasDeposits: world.deposits.length > 0 })));

  const names = new Map(state.codex.map(([id, entry]) => [id, entry.name]));
  const nameOf = (creature: CreatureInstanceV1): string => names.get(compendiumId(creature.genome.seed)) ?? MISSION_WORDS.companion;
  const known = (creatureId: string): Readonly<{ speciesId: string | null; companion: string }> => {
    const creature = ownership.creatures.find((row) => row.creatureId === creatureId);
    if (creature === undefined) return { speciesId: null, companion: MISSION_WORDS.companion };
    return { speciesId: compendiumId(creature.genome.seed), companion: nameOf(creature) };
  };

  const active = missions.state.active.map((mission): MissionAway => Object.freeze({
    missionId: mission.missionId, creatureId: mission.creatureId, ...known(mission.creatureId),
    type: mission.type, length: mission.length, worldName: worldName(mission.worldKey, mission.worldName),
    status: activePlayMs >= mission.readyAtActivePlayMs ? 'ready' : 'away',
    remainingMinutes: Math.max(0, Math.ceil((mission.readyAtActivePlayMs - activePlayMs) / 60_000)),
    claimRefusal: missionClaimRefusalV1({ extensions, state, missionId: mission.missionId, activePlayMs, ownership }),
  }));

  const world = worlds.find((row) => row.worldKey === pick.worldKey) ?? worlds[0] ?? null;
  // One gate for the whole board: the save is read once, not once for each offer of each companion.
  const refusalOf = arc5MissionDispatchGateV1(extensions, depositsOf);
  const companions = ownership.creatures.filter((row) => row.genome.exhibit !== true).map((creature): MissionCompanion => Object.freeze({
    creatureId: creature.creatureId, speciesId: compendiumId(creature.genome.seed), companion: nameOf(creature),
    offers: Object.freeze(companionMissionOffersV1(creature).map((offer): MissionOffer => Object.freeze({
      ...offer,
      refusal: world === null ? 'world-not-landed' : refusalOf({
        creatureId: creature.creatureId, creature, type: offer.type, length: offer.length, worldKey: world.worldKey, activePlayMs }),
    }))),
  }));

  const companion = companions.find((row) => row.creatureId === pick.creatureId) ?? companions[0] ?? null;
  const offer = companion?.offers.find((row) => row.type === pick.type && row.length === pick.length) ?? null;
  // NAMED IMPROVEMENT (Dakk, 2026-12-04): with a companion to send and no world landed on, Send says to land on
  // one; the painted port's screen said "Choose a companion, a mission and a world." with no world to choose.
  const refusal: Arc5MissionDispatchRefusalV1 | null = companion === null ? 'input-invalid'
    : world === null ? 'world-not-landed'
    : pick.type === 'prospect' && !world.hasDeposits ? 'world-has-no-deposits'
      : offer === null ? 'input-invalid' : offer.refusal;

  return Object.freeze({
    slotsUsed: missions.state.active.length,
    slots: MISSION_RATES_V1.fieldSlots,
    active: Object.freeze(active),
    companions: Object.freeze(companions),
    worlds,
    send: Object.freeze({
      creatureId: companion?.creatureId ?? null, speciesId: companion?.speciesId ?? null, type: pick.type, length: pick.length,
      worldKey: world?.worldKey ?? null, worldName: world?.worldName ?? null, offer, refusal,
    }),
    chronicle: Object.freeze(missions.state.log.slice(0, MISSION_CHRONICLE_SHOWN).map((row): MissionReturn => Object.freeze({ ...row, worldName: worldName(row.worldKey, row.worldName), companion: known(row.creatureId).companion }))),
  });
}

/** What a Compendium page shows of the missions: the companion its button chooses on the board, and the mission
    of a creature of the page's species while one is away. */
export interface MissionPageWay {
  readonly creatureId: string;
  readonly away: MissionAway | null;
}
/** The way to the missions from the Compendium page `pageId`, where the painted port gave one: it drew its board
    on the page of a species when the expedition holds ANY creature of that species and genome (its `main.ts`,
    4195, 9794-9801; `companion-care-panel.ts`, 41), on no page of a plant, a fungus or a microbe, and on none
    while the board cannot be read.

    Not as the painted port, each a NAMED IMPROVEMENT that follows from the button choosing a companion (NI-1):
    - the painted port chose none. Here, of the species' creatures the board can list, in the carrier's order (the
      board's own), the first that is not away on a mission is chosen; when all are away, the first;
    - a species whose every creature is an exhibit has no way: the board lists no exhibit, so there is none to
      choose. The painted port drew its board there, on another companion.
    The row is the mission of the first of the species' creatures that is on one. */
export function missionPageWayV1(input: MissionBoardInput, pageId: string): MissionPageWay | null {
  const board = missionBoardV1(input);
  const owned = readArc4Ownership(input.extensions, SCENE_OWNERSHIP_ADDRESS_RESOLVER);
  if (board === null || owned.kind !== 'loaded') return null;
  const species = compendiumRow(owned.state, pageId)?.species ?? null;
  if (species === null) return null;
  const awayOf = (creatureId: string): MissionAway | null => board.active.find((mission) => mission.creatureId === creatureId) ?? null;
  const mine = owned.state.creatures.filter((row) => row.speciesId === species.speciesId && row.genomeIdentity === species.genomeIdentity);
  const listed = mine.filter((row) => board.companions.some((one) => one.creatureId === row.creatureId));
  const chosen = listed.find((row) => awayOf(row.creatureId) === null) ?? listed[0];
  if (chosen === undefined) return null;
  return Object.freeze({ creatureId: chosen.creatureId, away: mine.map((row) => awayOf(row.creatureId)).find((mission) => mission !== null) ?? null });
}
