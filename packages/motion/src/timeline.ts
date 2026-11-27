/*
 * A timeline: the frames of one action of one creature, each a pose name with the millisecond it starts and how long it
 * is held. Built from the action table and the timing table alone; the caller's clock plays it and never changes it.
 */
import { idlePeriodMs, phaseDurations, type BodyMass } from './timing';
import { TEMPLATES, restingAction, type TemplateName } from './templates';

export interface TimelineFrame {
  readonly pose: string;
  readonly startMs: number;
  readonly holdMs: number;
  /** The frame that lands: hit, effect, sound and number fire at its start. */
  readonly contact: boolean;
  /** Drawn flipped left to right. */
  readonly mirrored: boolean;
}
export interface Timeline {
  readonly frames: readonly TimelineFrame[];
  /** `pose:<name>` for each pose the action asked for that the pack does not hold, in the order met, each once. */
  readonly gaps: readonly string[];
}

const REST = 'rest';

/**
 * Ordered frames for one action of one creature: pose names with start and hold in whole milliseconds, mass applied.
 * `held` is the poses the creature's pack holds. A pose it lacks is shown as the beat's stand-in, or as rest when
 * there is none or the pack lacks that too, and counted in `gaps`. Reduced motion keeps rest and the contact only: the
 * action takes as long and lands at the same moment. With a `seed`, the resting loop (idle, or a plant's sway) lasts
 * that creature's own period. `sizeIndex` is the size gene, 0 to 5, or a mass class by name. An action the template
 * does not have, a template that is not one, and a size that is neither are refused.
 */
export function buildTimeline(
  template: TemplateName, action: string, sizeIndex: BodyMass, held: ReadonlySet<string>, reducedMotion: boolean, seed?: number,
): Timeline {
  const body = Object.hasOwn(TEMPLATES, template) ? TEMPLATES[template] : undefined;
  if (body === undefined) throw new Error(`motion: no template ${String(template)}`);
  const beats = Object.hasOwn(body.actions, action) ? body.actions[action] : undefined;
  if (beats === undefined) throw new Error(`motion: ${template} has no action ${action}`);
  const phases = seed !== undefined && action === restingAction(template)
    ? [['period', idlePeriodMs(seed, sizeIndex)] as const]
    : phaseDurations(action, sizeIndex);

  const gaps: string[] = [];
  const lacks = (pose: string): boolean => {
    if (held.has(pose)) return false;
    if (!gaps.includes(`pose:${pose}`)) gaps.push(`pose:${pose}`);
    return true;
  };
  const frames: TimelineFrame[] = [];
  let startMs = 0;
  for (let i = 0; i < beats.length; i++) {
    const beat = beats[i]!;
    const from = phases.findIndex(([name]) => name === beat.phase);
    const next = beats[i + 1];
    const to = next === undefined ? phases.length : phases.findIndex(([name]) => name === next.phase);
    let holdMs = 0;
    for (let p = from; p < to; p++) holdMs += phases[p]![1];

    const contact = beat.contact === true;
    let pose = beat.pose;
    if (lacks(pose)) {
      pose = beat.fallback !== undefined && !lacks(beat.fallback) ? beat.fallback : REST;
      if (pose === REST) lacks(REST);
    }
    let mirrored = beat.mirrored === true;
    if (reducedMotion && !contact) {
      pose = REST;
      mirrored = false;
    }
    const last = frames[frames.length - 1];
    if (last !== undefined && !last.contact && !contact && last.pose === pose && last.mirrored === mirrored) {
      frames[frames.length - 1] = { ...last, holdMs: last.holdMs + holdMs };
    } else frames.push({ pose, startMs, holdMs, contact, mirrored });
    startMs += holdMs;
  }
  return { frames, gaps };
}
