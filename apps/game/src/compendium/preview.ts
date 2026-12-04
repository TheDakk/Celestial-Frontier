/* The picture of a species at rest, as the motion kit plays it: the poses of its resting loop, each for as long as
   the kit says.

   A page shows its creature doing what a body does when nothing else is happening: `idle`, or a plant's `sway`
   (`restingAction`). The kit builds the loop from the creature's own template, size and seed; this module only
   asks it, and names the pose of each frame for the picture to be drawn in. The list draws the first frame of the
   same loop, so a species' picture in the list and on its card is one picture.

   A resting loop of the kit is one held pose today (`rest`), so the card's picture stands still and no clock is
   asked for; the loop's period is carried for the day the kit names more beats. Under reduced motion the kit
   keeps `rest` alone, as for every action.

   The painted port's `living-species-preview.ts` (1,109 lines) animated a painted portrait by moving its parts on
   a clock of its own, with its own budget, leases and frame scheduler. None of that is carried: the pixel game's
   motion is the kit's poses, and the pictures' budget is the picture cache's. */
import type { Catalogue } from '@cf/art-format';
import { recipeFor } from '@cf/art-recipe';
import { TEMPLATE_NAMES, buildTimeline, restingAction, type TemplateName } from '@cf/motion';

export interface PreviewFrame {
  /** The pose the picture is drawn in. */
  readonly pose: string;
  /** How long it is held, in whole milliseconds. */
  readonly holdMs: number;
  /** Drawn flipped left to right. */
  readonly mirrored: boolean;
}
export interface RestingPreview {
  /** The action played; null for a creature the kit has no template for, which is shown at rest. */
  readonly action: 'idle' | 'sway' | null;
  /** At least one. */
  readonly frames: readonly PreviewFrame[];
}

const REST: PreviewFrame = Object.freeze({ pose: 'rest', holdMs: 0, mirrored: false });
const STILL: RestingPreview = Object.freeze({ action: null, frames: Object.freeze([REST]) });
const isTemplate = (name: string): name is TemplateName => (TEMPLATE_NAMES as readonly string[]).includes(name);

/** The resting loop of this creature. Never throws: a genome no recipe can be made of, and a body the kit has no
 *  template for, are shown at rest. A pose the creature's pack lacks is the picture's own gap, counted where it is drawn. */
export function restingPreview(genome: Readonly<Record<string, unknown>>, lineage: readonly string[], catalogue: Catalogue, reducedMotion: boolean): RestingPreview {
  let template: string;
  let held: ReadonlySet<string>;
  try {
    const recipe = recipeFor(genome, lineage, catalogue);
    template = recipe.template ?? recipe.family;
    held = new Set(Object.keys(catalogue.scaffolds.get(recipe.scaffoldId)?.poses ?? {}));
  } catch {
    return STILL;
  }
  if (!isTemplate(template)) return STILL;
  const size = genome['size'];
  const action = restingAction(template);
  const timeline = buildTimeline(template, action, typeof size === 'number' && Number.isInteger(size) && size >= 0 && size <= 5 ? size : 'medium', held, reducedMotion, Number(genome['seed']) | 0);
  return Object.freeze({
    action,
    frames: Object.freeze(timeline.frames.map((frame) => Object.freeze({ pose: frame.pose, holdMs: frame.holdMs, mirrored: frame.mirrored }))),
  });
}
