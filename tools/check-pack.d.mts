import type { Catalogue, Part, Scaffold } from '@cf/art-format';
import type { Recipe } from '@cf/art-recipe';

export interface CheckedCreature {
  scaffold: string;
  /** The genome sampled, or `{ species: <key> }` for a named species. */
  genome: Record<string, unknown>;
  pose: string;
  /** Set when the creature was composed with a forced variant: that variant's part id. */
  variant?: string;
  /** Set when the finding came from the shift sweep. */
  shift?: { head: readonly [number, number]; tail: readonly [number, number] };
}
export interface DetachedCreature extends CheckedCreature {
  shift: { head: readonly [number, number]; tail: readonly [number, number] };
  /** Slots drawn outside the body's 4-connected region (farWings, farLimbs, tail, torso, bodyFeature, back, nearWings, nearLimbs, head, headFeature, eyes, glow). */
  off: string[];
}
export interface HiddenPart extends CheckedCreature {
  shift: { head: readonly [number, number]; tail: readonly [number, number] };
  /** The requested part that shows too little, compared with the same recipe minus that part. */
  partId: string;
  /** Pixels that change when the part is removed (counted up to `needed`). */
  visible: number;
  /** HIDDEN_MIN, or the part's own drawn pixel count when that is smaller. */
  needed: number;
}
/** An eye (one separate piece of an eye part's frame: a part may draw several eyes) that shows fewer than half its pixels in a pose (its closed frame included), at the creature's own shift. */
export interface CoveredEye extends CheckedCreature {
  partId: string;
  /** The eye part's index among the creature's eye parts. */
  index: number;
  /** Which piece of the part's frame, from 1 in reading order, of `pieces`. */
  piece: number;
  pieces: number;
  /** Pixels of the picture that are the piece's own. */
  shown: number;
  /** Pixels the piece draws in the frame the part shows in this pose. */
  drawn: number;
  /** Half of `drawn`, rounded up. */
  needed: number;
}
/** A limb (a leg, flipper, wing or sails part) no showing piece of which is long enough to read as a limb, at the creature's own shift. */
export interface CoveredLimb extends CheckedCreature {
  slot: string;
  index: number;
  partId: string;
  /** The longer side of the box round its largest piece still showing; 0 when nothing shows. */
  reach: number;
  /** LIMB_REACH times the tier's scale, or half the limb's own length (rounded up) when that is less. */
  needed: number;
  shown: number;
  drawn: number;
}
/** A limb whose showing piece lies edge to edge with another limb of its sort, in one colour of the finished picture, all the way along: the two read as one. */
export interface MergedLimbs extends CheckedCreature {
  slot: string;
  index: number;
  partId: string;
  withSlot: string;
  withIndex: number;
  /** Pixel pairs, one of each limb, side by side, both of one value in the finished picture. */
  touch: number;
  /** The length of the piece of `slot` `index` that shows. */
  reach: number;
}
/** A pose in which the silhouette of a body that draws its own limbs (TIP_FAMILIES) shows fewer separate tips than at rest, by both counts. */
export interface FewerTips extends CheckedCreature {
  /** Tips of full length (LIMB_REACH times the tier's scale) in the pose, and at rest. */
  tips: number;
  rest: number;
  /** All the tips counted (two thirds as long and more) in the pose, and at rest. */
  allTips: number;
  allRest: number;
}
/** A head feature or back part that stands out at rest (12 pixels or more clear of every other part, or in a colour ramp no part beside it shows) and keeps under half of them in this pose: it lies in the body, where its pixels show and it does not. */
export interface SunkFeature extends CheckedCreature {
  slot: string;
  index: number;
  partId: string;
  /** The pixels it stands out by, in the pose and at rest. */
  stands: number;
  rest: number;
}
/** A limb or an eye a pose does not draw: a limb whose frame draws under a quarter of its rest frame's pixels and is shorter than a limb must show, or an eye part that in an open-eyed pose draws fewer eyes than at rest. */
export interface UndrawnPart extends CheckedCreature {
  slot: string;
  index: number;
  partId: string;
  /** The name of the frame shown in the pose. */
  frame: string;
  /** The pixels that frame draws, and the pixels the rest frame draws. */
  drawn: number;
  restDrawn: number;
  /** An eye part: the eyes the frame draws and the eyes the rest frame draws (pieces with at least a quarter of the pixels of the rest frame's largest). */
  eyes?: number;
  restEyes?: number;
}
/** An eye part that when shut (the faint pose) draws fewer lid marks than it has eyes at rest. Listed as a lid across when its longest mark is as long as the eyes at rest are spread, less a pixel; else as a missing lid. */
export interface ClosedEyeLids extends CheckedCreature {
  slot: string;
  index: number;
  partId: string;
  frame: string;
  lids: number;
  restEyes: number;
  /** The longer side of the box round the longest lid mark, and of the box round all the eyes at rest. */
  lidSide: number;
  restSide: number;
  /** All the frame draws: its pixels, and its separate pieces of any size. */
  drawn: number;
  framePieces: number;
}
/** An eye part whose closed eye shows no mark that differs enough from the pixels round it in the finished picture. */
export interface UnseenLid extends CheckedCreature {
  slot: string;
  index: number;
  partId: string;
  frame: string;
  /** The contrast of its clearest mark (lidContrast), rounded down, and the least that is seen (LID_CONTRAST). */
  contrast: number;
  needed: number;
}
/** A pose of a named species whose finished picture shows SPUR_EXCESS or more single-pixel outline spurs above rest's count (outlineSpurs, limbs and eyes left out). */
export interface PoseSpurs extends CheckedCreature {
  spurs: number;
  rest: number;
}
/** What one eye, limb or feature part shows in a picture (partViews). */
export interface PartView {
  /** The part's place in the recipe. */
  k: number;
  slot: string;
  index: number;
  partId: string;
  /** The name of the frame it shows in the pose. */
  frame: string;
  drawn: number;
  span: number;
  shown: number;
  /** A feature: the pixels it stands out by: those where no other part is drawn (with the `bottom` picture), and with the finished picture those in a colour ramp no part beside it shows. */
  stands?: number;
  /** A limb: the length of its largest showing piece, and the places it touches each other limb (by part number). */
  reach?: number;
  touch?: Map<number, number>;
  /** An eye: each separate piece of its frame. */
  pieces?: { drawn: number; shown: number }[];
  /** An eye or a limb whose part holds a rest frame: the pixels that frame draws; a limb also the longer side of the box round them. */
  restDrawn?: number | undefined;
  restSpan?: number | undefined;
  /** An eye, against its rest frame: whether the pose is the one its eyes are shut in; the eyes this frame and the rest frame draw; the lid marks this frame draws; the longer side of the longest lid mark and of the box round the eyes at rest. */
  shut?: boolean;
  eyes?: number;
  restEyes?: number;
  lids?: number;
  lidSide?: number;
  restSide?: number;
  framePieces?: number;
  /** An eye when shut, with a finished picture: how clearly its closed eye shows (lidContrast). */
  lid?: number;
}
export interface PackSummary {
  parts: number;
  byFamily: Record<string, number>;
  bySlot: Record<string, number>;
  byTier: Record<string, number>;
  scaffolds: number;
  fallbacks: number;
  /** Named species (catalogue `species` lines). */
  species: number;
  /** One more than the highest colour number the palette defines, 0 with none. */
  colours: number;
  ramps: number;
}
/** A head and torso pairing whose neck join breaks the one-shade-step rule in at least one pose, head shift and leg count. A warning: never changes `ok`. */
export interface NeckJoin {
  head: string;
  torso: string;
  /** Distinct head pixels, in the head frame's own coordinates (frame, x, y), more than one shade step from a torso pixel beside them in some case. */
  pixels: number;
  /** Cases (pose, head shift, leg count) with at least one such pixel. */
  cases: number;
  /** The first breaching pair, each pixel in its own part's frame coordinates: `head <frame> x,y value v beside torso <frame> x,y value v`. */
  example: string;
}
export interface PackReport {
  ok: boolean;
  parseError: string | null;
  summary: PackSummary | null;
  sampled: string;
  /** The generated scaffolds (by id, in catalogue order) the `sample` option left out, so `sampled` does not hold for them; null when every scaffold was sampled (and on a parse failure). formatReport adds `(partial: N scaffolds not sampled)` to its first line. */
  partial: string[] | null;
  /** Creature poses composed (SAMPLED says which); a shift is drawn as a label picture and not counted. */
  composed: number;
  /** Forced variants composed, in every pose: one patterned creature per variant of a part type with more than one, plus one more per extra leg count the scaffold names (legs= entries, torso leg-count attach points) and, for a head or torso variant, per extra eye count it names (eyes= entries, eye-count attach points), in each state the scaffold is sampled in. */
  variants: number;
  /**
   * Distinct gaps met while composing, each with how many creature poses met it. `error` is false for information
   * (gapIsInfo): `variant:`, `marks:`, `skin:` (a translucent creature's torso frame with no `translucent` layer), `role:`, and `missing:` of a part in slot back, headFeature, farWings, nearWings or
   * bodyFeature, or of a flipper (`flipper`, `flipper-<torso type>`) in slot farLimbs or nearLimbs; every other gap is an error, a missing `t0` or `pit` included.
   * A `marks:` gap with count 0 (printed x0) was met by no sampled creature: it is read from the catalogue, for a frame
   * some pose can show at some leg count with no layer serving some pattern.
   */
  gaps: { gap: string; count: number; error: boolean }[];
  edge: CheckedCreature[];
  detached: DetachedCreature[];
  /** Requested parts that show too few pixels in a composed pose and shift. */
  hidden: HiddenPart[];
  /** The counting checks (COUNTED says what each holds a pack to, `countLevels` its level): eyes half covered, limbs with no piece long enough showing (coveredNearLimb and coveredLimb), limbs merged with a neighbour, poses with fewer silhouette tips than rest, features sunk in the body. */
  coveredEyes: CoveredEye[];
  coveredLimbs: CoveredLimb[];
  mergedLimbs: MergedLimbs[];
  fewerTips: FewerTips[];
  sunkFeatures: SunkFeature[];
  /** The pose measures (MEASURED says what each measures, `countLevels` its level): limbs and eyes a pose does not draw, closed eyes with fewer lids than eyes (missing, or one lid across), closed eyes not seen, poses with outline spurs rest lacks. */
  undrawnParts: UndrawnPart[];
  missingLids: ClosedEyeLids[];
  acrossLids: ClosedEyeLids[];
  unseenLids: UnseenLid[];
  poseSpurs: PoseSpurs[];
  /** What the counting checks measured: pictures (each sampled creature pose at its own shift), the eyes in them (each piece of each eye part), the limb parts, the head features and back parts, and the silhouettes of bodies that draw their own limbs. */
  counted: { pictures: number; eyes: number; limbs: number; features: number; silhouettes: number };
  /** The level each counting check's findings were reported at: COUNT_LEVELS, with the `countLevels` option over it. */
  countLevels: Record<CountCheck, CountLevel>;
  structure: string[];
  unreachable: string[];
  /** Distinct compose errors (a missing fallback) and sampling failures (shapedFor), each naming the scaffold that needed it. */
  failures: string[];
  /** Neck join warnings, one per head and torso pairing that breaks the rule. */
  neck: NeckJoin[];
  /** Information about the pack that is not a fault, each printed as an `info:` line (a palette with no iris ramps). */
  info: string[];
  /** What the generator asks of the pack (see PackCoverage); null on a parse failure. Never changes `ok`. */
  coverage: PackCoverage | null;
  /** The growth pass (growthFindings): the growth forms the pack holds (a form at a tier counts once) and the pictures composed of them. Its problems are lines of `structure`. */
  growth: { forms: number; pictures: number };
}
/** The counts of one family and tier, or of the whole walk: every creature asked for is in exactly one of the four. */
export interface CoverageCounts {
  asked: number;
  /** Creatures whose scaffold and every part the pack holds, and whose rest pose composes with no pose or skin gap. */
  full: number;
  /** Creatures whose scaffold `<family>/<torso>/<tier>` the pack lacks; their parts are not looked at. */
  noScaffold: number;
  /** Creatures whose scaffold is there and at least one part is not. */
  missingPart: number;
  /** Those of `missingPart` drawn as their family's fallback: the missing part is a torso, a head or a limb (a leg or a flipper). The others are drawn without the part. */
  fallsBack: number;
  /** Creatures whose scaffold and parts are there, and whose rest pose meets a `pose:` or a `skin:` gap. */
  composeGap: number;
}
/**
 * The generated fauna creatures of seeds `first` to `last` (makeGenome at heat 1) and the Guardians of the worlds of
 * those seeds (guardianFor, where it gives one), each built with no lineage and composed at rest, counted by whether
 * the pack can draw them with no fallback. `scaffolds`, `parts` and `gaps` name each missing scaffold, part (by the
 * last id tried) and pose or skin gap once with the creatures that met it, most met first. Titans, bred creatures and
 * every pose but rest are outside the walk.
 */
export interface PackCoverage extends CoverageCounts {
  first: number;
  last: number;
  /** How many of the creatures asked for are Guardians. */
  guardians: number;
  /** By family, then tier from small up. */
  rows: (CoverageCounts & { family: string; tier: string })[];
  scaffolds: { id: string; count: number }[];
  parts: { id: string; count: number }[];
  gaps: { id: string; count: number }[];
}
export const REQUIRED_POSES: readonly string[];
export const SAMPLED: string;
export const HIDDEN_MIN: number;
/** The least length that reads as a limb, in pixels of the small canvas; times the tier's scale (1, 2, 3, 5) at each tier. */
export const LIMB_REACH: number;
/** A counting check, and the level its findings are reported at: `error` fails the pack, `warning` and `info` never do. coveredNearLimb: a near limb or a wing covered in rest, approach, windup, strike or recover; coveredLimb: every other covered limb. */
export type CountCheck = 'coveredEye' | 'coveredNearLimb' | 'coveredLimb' | 'mergedLimbs' | 'fewerTips' | 'sunkFeature'
  | 'undrawnLimbSpecies' | 'undrawnLimbGenerated' | 'undrawnEyeSpecies' | 'undrawnEyeGenerated' | 'lidMissingSpecies' | 'lidMissingGenerated'
  | 'lidAcrossSpecies' | 'lidAcrossGenerated' | 'lidUnseenSpecies' | 'lidUnseenGenerated' | 'poseSpursSpecies';
export type CountLevel = 'error' | 'warning' | 'info';
/** The level of each counting check's findings. */
export const COUNT_LEVELS: Readonly<Record<CountCheck, CountLevel>>;
/** What each eye, limb and feature part of a recipe shows in its label picture `top` (numberedCopy, every part as 'label'); `bottom` the same stacked in reverse, `finished` the finished picture's pixels; `differ`, how two pixel values of the finished picture differ (a closed eye is measured by it; by value alone when not given). */
export function partViews(recipe: Recipe, pose: string, catalogue: Catalogue, top: { w: number; h: number; pixels: Uint8Array }, bottom?: Uint8Array, finished?: Uint8Array, cache?: Map<string, Part>, differ?: (a: number, b: number) => number): PartView[];
/** What the part counting checks find in one picture's views at a tier: covered eyes (by piece), covered limbs, merged limbs; and the pose measures: undrawn limbs and eyes, closed eyes with too few lids (missing, or one across), closed eyes unseen. */
export function countFindings(views: readonly PartView[], tier: string): {
  eyes: { partId: string; index: number; piece: number; pieces: number; shown: number; drawn: number; needed: number }[];
  limbs: { slot: string; index: number; partId: string; reach: number; needed: number; shown: number; drawn: number }[];
  merged: { slot: string; index: number; partId: string; withSlot: string; withIndex: number; touch: number; reach: number }[];
  undrawn: { slot: string; index: number; partId: string; frame: string; drawn: number; restDrawn: number; eyes?: number; restEyes?: number }[];
  lidMissing: { slot: string; index: number; partId: string; frame: string; lids: number; restEyes: number; lidSide: number; restSide: number; drawn: number; framePieces: number }[];
  lidAcross: { slot: string; index: number; partId: string; frame: string; lids: number; restEyes: number; lidSide: number; restSide: number; drawn: number; framePieces: number }[];
  lidUnseen: { slot: string; index: number; partId: string; frame: string; contrast: number; needed: number }[];
};
/** The least contrast (lidContrast) at which a closed eye is taken as seen. */
export const LID_CONTRAST: number;
/** How clearly a closed eye shows: the best contrast of its marks (pixels `own` of the finished picture, of one value, joined), each against the drawn pixels within two of it by `differ`, a quarter of the way up from the least. */
export function lidContrast(own: readonly number[], w: number, h: number, finished: Uint8Array, differ: (a: number, b: number) => number): number;
/** How many more outline spurs than rest list a pose. */
export const SPUR_EXCESS: number;
/** The single pixels standing out of a finished picture's outline, on the parts `counts(label)` allows (`top` is the label picture). */
export function outlineSpurs(top: { w: number; h: number; pixels: Uint8Array }, finished: Uint8Array, counts?: (label: number) => boolean): number;
/** What the pose measures measure, as the `measured:` line prints it. */
export const MEASURED: string;
/** The poses that show fewer limb tips than rest by both counts (tips at least `least` long, and all the tips given), from each pose's tip lengths. */
export function fewerTipPoses(lengthsByPose: ReadonlyMap<string, readonly number[]>, least: number): { pose: string; tips: number; rest: number; allTips: number; allRest: number }[];
/** The families whose bodies draw their own limbs: the only ones whose silhouette tips are counted. */
export const TIP_FAMILIES: readonly string[];
/** What the counting checks count, as the `counted:` line prints it. */
export const COUNTED: string;
/** The separate tips of a picture's silhouette at least `minLength` long, and the pixel index of each tip's end. */
export function silhouetteTips(buffer: { w: number; h: number; pixels: Uint8Array }, minLength: number): { count: number; tips: number[]; lengths: number[] };
/** The attach points a generated torso needs, by family (a family not listed needs the quadruped's). Plus `wing` and `wing1` once the pack holds the torso type's wings. */
export const TORSO_POINTS_BY_FAMILY: Readonly<Record<string, readonly string[]>>;
/** Whether a gap is information rather than an error (see PackReport.gaps). */
export function gapIsInfo(gap: string): boolean;
/** The slots found outside the main region of a picture whose pixels say which slot drew them (pixel value = slot label); null when it is one 4-connected region. */
export function detachedSlots(buffer: { w: number; h: number; pixels: Uint8Array }): string[] | null;
/** Options of checkPack. `sample`: the generated scaffolds (by id) whose creatures are sampled; every one when absent. Whole-pack checks run either way. `coverage`: the seeds of the coverage walk; COVERAGE_SEEDS when absent. `countLevels`: the level of a counting check for this call, over COUNT_LEVELS; a check or a level that does not exist throws a RangeError. */
export interface CheckOptions { sample?: (scaffoldId: string) => boolean; coverage?: { first: number; last: number }; countLevels?: Partial<Record<CountCheck, CountLevel>> }
/** The seeds the coverage walk covers by default. */
export const COVERAGE_SEEDS: { readonly first: number; readonly last: number };
/** Why a walk does not meet a requirement that every generated creature be drawn in full (a walk that asked for none never meets it); null when it does. */
export function coverageShortfall(coverage: PackCoverage): string | null;
export function checkPack(text: string, options?: CheckOptions): PackReport;
/**
 * The growth pass: what a pack's growth forms (family `growth`, what a generated plant, fungus or microbe is drawn from)
 * break of their contract, each an error line, with the forms held and the pictures composed. No creature check reads
 * the growth family.
 */
export function growthFindings(catalogue: Catalogue): { problems: string[]; forms: number; pictures: number };
/** The threads the command line checks the scaffolds on unless --jobs says. */
export const DEFAULT_JOBS: number;
/** checkPack, with the scaffolds checked on up to `jobs` threads: the same report, whichever thread checks which scaffold and when. One job, one scaffold, a pack that does not parse or the `sample` option give checkPack itself. */
export function checkPackOnThreads(text: string, options?: CheckOptions, jobs?: number): Promise<PackReport>;
/** How numberedCopy draws a part: by its slot label, not at all, as it is, or each pixel as its frame column or row plus one. */
export type NumberedMode = 'label' | 'blank' | 'real' | 'x' | 'y';
/** A copy of the recipe and catalogue with part k drawn as `mode(k)` says; skin null unless some part is drawn 'real'. */
export function numberedCopy(recipe: Recipe, catalogue: Catalogue, cache: Map<string, Part>, mode: (k: number) => NumberedMode): { recipe: Recipe; catalogue: Catalogue };
/** The canvas position of part k's frame pixel 0,0 in a pose, read from coded pictures. */
export function frameOrigin(recipe: Recipe, k: number, pose: string, catalogue: Catalogue, cache: Map<string, Part>): [number, number];
/** Neck join breaches of each head on a torso (see NeckJoin), with marks and skin left off. */
export function neckJoins(catalogue: Catalogue, scaffold: Scaffold, torsoId: string, headIds: readonly string[], legCounts: readonly number[], recipeFor: (limbs: number) => Recipe, cache: Map<string, Part>, shifts?: readonly { head: readonly [number, number]; tail: readonly [number, number] }[]): NeckJoin[];
/** The states a generated scaffold `<family>/<torso>/<tier>` is sampled in, each with its tier, body and state genes; [] when no genome reaches it (a species scaffold, or an unreachable one). */
export function routeStates(scaffoldId: string): { state: 'land' | 'airborne' | 'aquatic'; genes: Record<string, unknown> }[];
/** The genome with the smallest seed from 1 to 64 for which bodyOf gives this family and torso, every other gene kept; else undefined. */
export function shapedGenome(genome: Record<string, unknown>, family: string, torso: string): Record<string, unknown> | undefined;
/** The genome checkPack samples: shaped (shapedGenome) and drawn at `tier`; else the failure line checkPack reports. */
export function shapedFor(genome: Record<string, unknown>, family: string, torso: string, tier: string): { genome: Record<string, unknown>; failure?: undefined } | { genome?: undefined; failure: string };
/** Every `<family>/<torso>` a fauna genome reaches on the routed path. */
export function generatedTorsos(): Set<string>;
export function formatReport(report: PackReport): string;
