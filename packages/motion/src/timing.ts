/*
 * The Motion Kit's timing table (its section 5), in whole milliseconds at mass class 1.00. Every duration is scaled by
 * the body's mass class, held in hundredths, with whole-number arithmetic: no fraction decides how long a pose is held,
 * so a timeline is the same numbers on every device. No clock is read here; the idle period comes from the
 * creature's seed.
 *
 * The numbers are the painted game's (its motion/timing.ts). The single-file game 1.8.9 has no timing for a creature's
 * poses. Two values there are fractions and are whole here: a mass class (0.70 is 70) and the smear (one frame of
 * sixty, 16.67 ms, is 17).
 */
import { mulberry32 } from '@cf/domain-rand';

export type MassClassName = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'titanic';
/** Each mass class as hundredths of the medium body's durations. */
export const MASS_CLASS: Readonly<Record<MassClassName, number>> = Object.freeze({ tiny: 70, small: 85, medium: 100, large: 120, huge: 140, titanic: 160 });
/** The game's size gene (FA_SIZE, 0 to 5) to its mass class. */
export const MASS_BY_SIZE_INDEX: readonly MassClassName[] = Object.freeze(['tiny', 'small', 'medium', 'large', 'huge', 'titanic']);
export const FRAME_RATE = Object.freeze({ desktop: 60, phone: 30 });

export type Phase = readonly [name: string, baseMs: number];
const phases = (...rows: [string, number][]): readonly Phase[] => Object.freeze(rows.map((row) => Object.freeze(row)));
/**
 * The ordered phases of each action. `idle` and `sway` loop on the creature's seeded period (idlePeriodMs); the row is
 * the period with no seed. `tame`, `feed` and the plant rows are the painted game's own; the kit's table has no row for them.
 */
export const ACTION_PHASES: Readonly<Record<string, readonly Phase[]>> = Object.freeze({
  idle: phases(['period', 3000]),
  alert: phases(['lift', 220]),
  approach: phases(['stride', 420]),
  melee: phases(['anticipation', 140], ['strike', 90], ['smear', 17], ['recovery', 260]),
  cast: phases(['rise', 180], ['hold', 120], ['release', 90], ['settle', 220]),
  hit: phases(['recoil', 110], ['stagger', 160], ['settle', 180]),
  dodge: phases(['out', 120], ['back', 160]),
  faint: phases(['fall', 520]),
  victory: phases(['rear', 210], ['toss', 150], ['settle', 240]),
  return: phases(['walk', 380]),
  tame: phases(['approach', 260], ['lower', 200], ['settle', 180]),
  feed: phases(['down', 160], ['chew', 120], ['chew2', 120], ['up', 180]),
  sway: phases(['period', 3000]),
  disturb: phases(['recoil', 120], ['settle', 260]),
  harvest: phases(['shake', 180], ['detach', 90], ['settle', 220]),
  grow: phases(['rise', 320], ['overshoot', 120], ['settle', 160]),
});
/** Both fighters hold still at the contact: 70 ms scaled by the attacker's mass, never above 140. */
export const HITSTOP = Object.freeze({ baseMs: 70, capMs: 140 });
export const FLASH = Object.freeze({ whiteFrames: 2, fadeMs: 120 });
export const SHAKE = Object.freeze({ amplitudePx: 6, ms: 180 });
export const DAMAGE_NUMBER = Object.freeze({ popMs: 90, popEase: 'back-out', riseMs: 420, fadeMs: 160 });
/** The timing bar eases out over the last tenth of its fill. */
export const TIMING_BAR = Object.freeze({ readyEasePercent: 10, ease: 'ease-out' });
export const IDLE_PERIOD = Object.freeze({ minMs: 2600, maxMs: 3400 });

/** A duration scaled by a mass in hundredths, to the nearest whole millisecond, a half rounded up. */
export function scaleMs(baseMs: number, massPercent: number): number {
  return Math.floor((baseMs * massPercent + 50) / 100);
}

/** How heavy a body is: its size gene (FA_SIZE, 0 to 5), or its mass class by name (a Guardian asks for `titanic`). */
export type BodyMass = number | MassClassName;

/** The mass, in hundredths, of a body of this size gene or mass class; anything else is refused. */
export function massOfSizeIndex(size: BodyMass): number {
  const name = typeof size === 'string' ? size : Number.isInteger(size) ? MASS_BY_SIZE_INDEX[size] : undefined;
  if (name === undefined || !Object.hasOwn(MASS_CLASS, name)) throw new RangeError(`timing: no mass class for size ${String(size)}`);
  return MASS_CLASS[name];
}

/** How long both fighters hold at a contact, by the attacker's mass in hundredths. */
export function hitstopMs(attackerMassPercent: number): number {
  return Math.min(scaleMs(HITSTOP.baseMs, attackerMassPercent), HITSTOP.capMs);
}

/** The phases of an action for a body of this size gene or mass class, each scaled by its mass. */
export function phaseDurations(action: string, sizeIndex: BodyMass): readonly Phase[] {
  const rows = Object.hasOwn(ACTION_PHASES, action) ? ACTION_PHASES[action] : undefined;
  if (rows === undefined) throw new Error(`timing: no phases for ${action}`);
  const mass = massOfSizeIndex(sizeIndex);
  return rows.map(([name, base]) => [name, scaleMs(base, mass)] as const);
}

/**
 * The period of a creature's resting loop: a whole number of milliseconds in the table's range, picked by its seed,
 * then scaled by its mass. Two creatures with different seeds rarely breathe in step.
 */
export function idlePeriodMs(seed: number, sizeIndex: BodyMass): number {
  const span = IDLE_PERIOD.maxMs - IDLE_PERIOD.minMs + 1;
  return scaleMs(IDLE_PERIOD.minMs + Math.floor(mulberry32(seed | 0)() * span), massOfSizeIndex(sizeIndex));
}
