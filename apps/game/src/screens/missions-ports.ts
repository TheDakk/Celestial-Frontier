/* The Missions screen's join: the board read from the stored save at the clock of active play, and the three
   presses, each settled through the save loop's door. The deposit list of a world is the world system's own
   (`worldDepositsAt`): the board and the send are handed the same one. */
import type { SaveStateV2, V5Extensions } from '@cf/persistence';
import { MISSION_FIRST_PICK, missionBoardV1, missionPageWayV1, missionWorldNamerV1, settleMissionClaimV1, settleMissionRecallV1, settleMissionSendV1, type CareDoor, type MissionPageWay } from '../care';
import type { LocaleId, Toast } from '../ui';
import { worldDepositsAt, worldDescriptorAt } from '../world';
import type { MissionsPorts } from './missions';
import { READ_ONLY_WORDS } from './read-only';

export interface MissionsJoin {
  /** The last stored state: its hold and Stardust (whether a claim fits) and its Compendium (the names). */
  stored(): SaveStateV2;
  /** The carriers of the save as they stand. */
  extensions(): V5Extensions;
  /** The clock of active play, in ms: the one time a mission knows. It holds still whenever play does. */
  activePlayMs(): number;
  /** The save loop's door for a product action. */
  door: CareDoor;
  readOnly(): boolean;
  /** Given the answer of every action settled here, under the action's name: it stops the page on an action that
   *  was stored otherwise than it was staged, and hands the answer back. */
  settled<O extends { readonly kind: string }>(action: string, outcome: O): O;
  /** The explorer's own names, and the committed ecology epoch: what the world system names a world from. */
  names(): ReadonlyArray<readonly [string, string]>;
  epoch(): number;
  /** Wall ms, for the save's own stamp of a write; no mission reads it. */
  wallNow(): number;
  toast: Toast;
  locale: LocaleId;
}

/** The Missions screen's ports, and what a Compendium page shows of the missions (`ofPage`). */
export function missionsPorts(join: MissionsJoin): MissionsPorts & { ofPage(pageId: string): MissionPageWay | null } {
  const { door } = join;
  /** A world's name, made by the function that makes its survey card's title (`describePlace`), asked from its address. */
  const worldNameOf = (address: Parameters<typeof worldDepositsAt>[0]): string | null => worldDescriptorAt(address, join.names(), join.epoch())?.title ?? null;
  return {
    locale: join.locale,
    board: (pick) => missionBoardV1({ extensions: join.extensions(), state: join.stored(), activePlayMs: join.activePlayMs(), depositsOf: worldDepositsAt, worldNameOf, pick }),
    ofPage: (pageId) => missionPageWayV1({ extensions: join.extensions(), state: join.stored(), activePlayMs: join.activePlayMs(), depositsOf: worldDepositsAt, worldNameOf, pick: MISSION_FIRST_PICK }, pageId),
    worldName: (worldKey, stored) => missionWorldNamerV1(join.extensions(), worldNameOf)(worldKey, stored),
    send: (input) => settleMissionSendV1({ door, depositsOf: worldDepositsAt }, { ...input, codecNow: join.wallNow() }).then((outcome) => join.settled('mission-send', outcome)),
    claim: (missionId) => settleMissionClaimV1({ door }, { missionId, codecNow: join.wallNow() }).then((outcome) => join.settled('mission-claim', outcome)),
    recall: (missionId) => settleMissionRecallV1({ door }, { missionId, codecNow: join.wallNow() }).then((outcome) => join.settled('mission-recall', outcome)),
    activePlayMs: join.activePlayMs,
    readOnly: join.readOnly,
    refuseReadOnly() { join.toast.show(READ_ONLY_WORDS.title, READ_ONLY_WORDS.text, true); },
  };
}
