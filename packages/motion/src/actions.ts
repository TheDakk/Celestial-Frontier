/*
 * The action table: for each action, the poses shown in order, each from the start of a phase of that action's timing
 * (ACTION_PHASES) until the next beat begins. A pose is a name a pack's scaffold holds; nothing here knows a joint.
 *
 * The seven poses every striking body has are rest, approach, windup, strike, recover, hit and faint. Six more are
 * optional (alert, cast, dodge, victory, tame, feed): a beat for one names the pose shown when the pack lacks it, and
 * buildTimeline counts the gap.
 */

export interface PoseBeat {
  /** The pose shown. */
  readonly pose: string;
  /** The phase of the action's timing at whose start this pose appears. */
  readonly phase: string;
  /** The pose shown when the pack lacks `pose`: given for an optional pose, never for a required one. */
  readonly fallback?: string;
  /** The beat that lands: hit, effect, sound and number fire at its start. */
  readonly contact?: true;
  /** Shown flipped left to right. */
  readonly mirrored?: true;
}

type ActionTable = Readonly<Record<string, readonly PoseBeat[]>>;
const table = (actions: Record<string, PoseBeat[]>): ActionTable =>
  Object.freeze(Object.fromEntries(Object.entries(actions).map(([name, beats]) => [name, Object.freeze(beats.map((beat) => Object.freeze(beat)))])));

/** The actions of a body that strikes. */
export const FAUNA_ACTIONS: ActionTable = table({
  idle: [{ pose: 'rest', phase: 'period' }],
  approach: [{ pose: 'approach', phase: 'stride' }],
  melee: [{ pose: 'windup', phase: 'anticipation' }, { pose: 'strike', phase: 'strike', contact: true }, { pose: 'recover', phase: 'recovery' }],
  hit: [{ pose: 'hit', phase: 'recoil' }],
  faint: [{ pose: 'faint', phase: 'fall' }],
  alert: [{ pose: 'alert', phase: 'lift', fallback: 'rest' }],
  cast: [{ pose: 'windup', phase: 'rise' }, { pose: 'cast', phase: 'hold', fallback: 'windup' }, { pose: 'recover', phase: 'settle' }],
  dodge: [{ pose: 'dodge', phase: 'out', fallback: 'recover' }, { pose: 'recover', phase: 'back' }],
  victory: [{ pose: 'victory', phase: 'rear', fallback: 'rest' }],
  tame: [{ pose: 'tame', phase: 'approach', fallback: 'approach' }],
  feed: [{ pose: 'feed', phase: 'down', fallback: 'approach' }],
  // The walk back is the approach, facing the other way: there is timing for it and no pose of its own.
  return: [{ pose: 'approach', phase: 'walk', mirrored: true }],
});

/** A snail's actions: it has no windup and no strike, so it has no melee, and its cast rises from rest. */
export const GASTROPOD_ACTIONS: ActionTable = table({
  ...Object.fromEntries(Object.entries(FAUNA_ACTIONS).filter(([name]) => name !== 'melee').map(([name, beats]) => [name, [...beats]])),
  cast: [{ pose: 'cast', phase: 'rise', fallback: 'rest' }, { pose: 'recover', phase: 'settle' }],
});

/** A plant's actions: it sways where an animal idles. */
export const PLANT_ACTIONS: ActionTable = table({
  sway: [{ pose: 'rest', phase: 'period' }],
  disturb: [{ pose: 'disturb', phase: 'recoil' }],
  harvest: [{ pose: 'harvest', phase: 'shake' }],
  grow: [{ pose: 'grow', phase: 'rise' }],
});

/** The actions the Motion Kit names that have no poses, each with its reason. */
export const NOT_ANIMATED: Readonly<Record<string, string>> = Object.freeze({
  travel: 'The Motion Kit marks travel "later" (a resident walking the scene at idle tempo) and the painted game has no code for it.',
});
