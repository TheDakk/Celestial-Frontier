/*
 * The body templates: which poses a pack drawn on that body must hold, which it may, and the actions it plays. A named
 * species says its template on its pack line; a generated creature's template is its family.
 */
import { FAUNA_ACTIONS, GASTROPOD_ACTIONS, PLANT_ACTIONS, type PoseBeat } from './actions';

export const TEMPLATE_NAMES = Object.freeze(['quadruped', 'biped-bird', 'gastropod', 'radial', 'crustacean', 'serpent', 'insect', 'fish', 'tentacled', 'gelatinous', 'plant'] as const);
export type TemplateName = (typeof TEMPLATE_NAMES)[number];
export interface MotionTemplate {
  readonly requiredPoses: readonly string[];
  readonly optionalPoses: readonly string[];
  readonly actions: Readonly<Record<string, readonly PoseBeat[]>>;
}

const SEVEN: readonly string[] = Object.freeze(['rest', 'approach', 'windup', 'strike', 'recover', 'hit', 'faint']);
const NEW_POSES: readonly string[] = Object.freeze(['alert', 'cast', 'dodge', 'victory', 'tame', 'feed']);
const STRIKER: MotionTemplate = Object.freeze({ requiredPoses: SEVEN, optionalPoses: NEW_POSES, actions: FAUNA_ACTIONS });

export const TEMPLATES: Readonly<Record<TemplateName, MotionTemplate>> = Object.freeze({
  quadruped: STRIKER,
  'biped-bird': STRIKER,
  gastropod: Object.freeze({ requiredPoses: Object.freeze(['rest', 'approach', 'recover', 'hit', 'faint']), optionalPoses: NEW_POSES, actions: GASTROPOD_ACTIONS }),
  radial: STRIKER,
  crustacean: STRIKER,
  serpent: STRIKER,
  insect: STRIKER,
  fish: STRIKER,
  tentacled: STRIKER,
  gelatinous: STRIKER,
  plant: Object.freeze({ requiredPoses: Object.freeze(['rest', 'disturb', 'harvest', 'grow']), optionalPoses: Object.freeze([]), actions: PLANT_ACTIONS }),
});

/** The looping action a body of this template plays when nothing else is happening. */
export function restingAction(template: TemplateName): 'idle' | 'sway' {
  return template === 'plant' ? 'sway' : 'idle';
}
