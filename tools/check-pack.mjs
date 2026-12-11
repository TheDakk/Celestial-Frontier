// Checks an art pack (palette, parts, scaffolds, fallbacks in the art text format) the way the renderer will use it.
// Usage: node tools/check-pack.mjs [--require-coverage] [--coverage-seeds=<first>-<last>] [--jobs=<n>] <pack.txt> [more.txt ...]
// (files are joined with a newline, then parsed). A file whose first directive is `scene` is a scenery kit: each such
// file is checked on its own by tools/check-scene.mjs, and never together with a part pack. Reads only the files given
// and writes nothing. A growth form (family `growth`: what a generated plant, fungus or microbe is drawn from) is
// checked by its own pass (growthFindings), and by none of the creature checks. Exit code 0 only when there is no error; a coverage gap (a generated creature or Guardian the pack cannot draw in full at rest) is no
// error unless --require-coverage is given. --jobs is the number of threads a part pack's scaffolds are checked on
// (1, as when it is not given: none but this one); the report is the same, byte for byte, at any number.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, parentPort, workerData } from 'node:worker_threads';

// The art packages import sibling .ts files without an extension: retry a failed specifier with .ts and /index.ts.
// (The same hook as tools/record-art-hashes.mjs; it only acts when plain resolution fails.)
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith('.')) throw error;
      const base = specifier.endsWith('.js') ? specifier.slice(0, -3) : specifier;
      for (const candidate of [base + '.ts', base + '/index.ts']) {
        try {
          return nextResolve(candidate, context);
        } catch {
          // try the next candidate
        }
      }
      throw error;
    }
  },
});

const { parseCatalogueText, fallbackKey, colourTable, EYE_COUNTS, LIMB_COUNTS, TIER_SIZE, LAYER_NAMES, MARK_SLOTS, IRIS_RAMP_COUNT, PATTERN_NAMES, SKIN_NAMES, PIXEL_BONE, PIXEL_CHARS, PIXEL_EYE, PIXEL_EYE_HIGHLIGHT, PIXEL_OUTLINE, BONE_RAMP } = await import('@cf/art-format');
const { buildRecipe, lacksEssentialPart, buildSpeciesRecipe, speciesIrisRamp, speciesBoneRamp, boneRampOf, eyeHighlightOf, shownRamps, planSpeciesParts, limbKind, EYELESS_HEAD, BACK_KIND_BY_SKIN, bodyOf, routeBody, resolveBody, planBodyParts, eyeKind, OWN_FAMILY_BY_BODY, GENE_LENGTHS, GROWTH_ALTERNATES, GROWTH_FAMILY, GROWTH_FORMS, GROWTH_MARKS, GROWTH_MARK_SITES, GROWTH_TEMPLATE, WING_KINDS } = await import('@cf/art-recipe');
const { assemble, compose, frameNameFor, paintMarks, poseEntryFor } = await import('@cf/art-compose');
const { guardianFor, makeGenome } = await import('@cf/domain-genome');
const { TEMPLATES } = await import('@cf/motion');
const { isSceneKitText, runSceneChecks } = await import('./check-scene.mjs');

/** The seven poses a generated scaffold needs: the motion kit's list for a body that strikes. */
export const REQUIRED_POSES = TEMPLATES.quadruped.requiredPoses;
/**
 * The attach points a generated torso needs, by family: the points the parts of planBodyParts hang from on the torso
 * (attachFor in the composer); a torso of a family not listed here takes the four-legged set. A torso also needs `wing`
 * once the pack holds a `wing-<its torso type>` of its family and tier, and `wing1` once it holds a `hindwing-<torso type>`.
 */
export const TORSO_POINTS_BY_FAMILY = Object.freeze(Object.fromEntries(Object.entries({
  quadruped: ['head', 'tail', 'back', 'far0', 'far1', 'far2', 'far3', 'near0', 'near1', 'near2', 'near3'],
  fish: ['head', 'tail', 'back'],
  crustacean: ['head', 'tail', 'back'],
  insect: ['head', 'back', 'far0', 'far1', 'far2', 'near0', 'near1', 'near2'],
  tentacled: ['tail', 'back'],
  serpent: ['eye0', 'back'],
  gelatinous: ['back'],
  radial: [],
}).map(([family, points]) => [family, Object.freeze(points)])));
const HEAD_POINTS = ['eye0', 'eye1', 'eye2', 'eye3', 'eye4', 'eye5', 'eye6', 'eye7'];
/**
 * Every leg-count attach name the composer can ask a torso for, with its leg count: `far<i>_<n>` and `near<i>_<n>`
 * for each non-zero leg count n, where the far side has n >> 1 legs and the near side the rest (as buildRecipe splits them).
 * Such a name is optional (the plain name is the fallback); a torso name ending in `_<digits>` that is not here is never used.
 */
const LEG_COUNT_POINTS = new Map(LIMB_COUNTS.filter((n) => n > 0).flatMap((n) => [
  ...Array.from({ length: n >> 1 }, (_, i) => [`far${i}_${n}`, n]),
  ...Array.from({ length: n - (n >> 1) }, (_, i) => [`near${i}_${n}`, n]),
]));
/** The eye indexes a creature drawing `eyes` eyes fills: one per eye, or 0 and 1 for the two pits of a creature with none. */
const eyesDrawn = (eyes) => (eyes === 0 ? 2 : eyes);
/** Every name with an eye count: `eye<i>_<n>`, on a head or a torso, checked against EYE_COUNT_POINTS. */
const EYE_COUNT_NAME = /^eye\d+_\d+$/;
/**
 * Every eye-count attach name the composer can ask a head (or a torso that carries the eyes) for, with its eye count:
 * `eye<i>_<n>` for each eye count n and each eye index i that count fills (eyesDrawn). Such a name is optional (the
 * plain name is the fallback); any other name of that form is never used.
 */
const EYE_COUNT_POINTS = new Map(EYE_COUNTS.flatMap((n) => Array.from({ length: eyesDrawn(n) }, (_, i) => [`eye${i}_${n}`, n])));
// The genes that give each tier: a size gene, and for the guardian tier the Guardian marker the game sets (apex).
const GENES_FOR_TIER = { small: { size: 0 }, medium: { size: 2 }, large: { size: 4 }, guardian: { size: 5, apex: 12 } };
const SHIFTS = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => [x, y]));
const HEAD_SHIFTS = SHIFTS.map((s) => ({ head: s, tail: [0, 0] }));
/** A named species has no seeded shift. */
const NO_SHIFT = [{ head: [0, 0], tail: [0, 0] }];
const TAIL_SHIFTS = SHIFTS.map((s) => ({ head: [0, 0], tail: s }));
const SHIFT_PAIRS = SHIFTS.flatMap((head) => SHIFTS.map((tail) => ({ head, tail })));
/** The nine head shifts, then the eight other tail shifts, each with the other part unshifted. */
const HEAD_OR_TAIL_SHIFTS = [...HEAD_SHIFTS, ...TAIL_SHIFTS.filter((s) => s.tail[0] !== 0 || s.tail[1] !== 0)];
// Each slot drawn in the label picture with its own value, so a detached region says which slot it is.
const SLOT_LABEL = { torso: 1, tail: 2, farLimbs: 3, nearLimbs: 4, head: 5, eyes: 10, back: 7, headFeature: 8, glow: 9, bodyFeature: 6, farWings: 11, nearWings: 12 };
/** The first per-part label of the hidden-part pictures: above every pixel value (0-28), so the composer's iris rewrite of 5-8 can never touch a label. */
const LABEL_BASE = 29;
const LABEL_SLOT = Object.fromEntries(Object.entries(SLOT_LABEL).map(([slot, v]) => [v, slot]));
/** The palette's iris ramp names, iris0 to iris10: one per theme, in THEME_NAMES order. */
const IRIS_RAMPS = Array.from({ length: IRIS_RAMP_COUNT }, (_, i) => `iris${i}`);
const FULL_EYES = EYE_COUNTS.indexOf(8); // eight eyes: every eye attach point
/** The base sample's skin: slick and wet, which asks for no back part, so the base pictures hold no back part. */
const BASE_SKIN = 3;
/** The pattern genes swept (every pattern but plain), the skin genes that ask for a back part, and translucent skin. */
const PATTERN_GENES = [1, 2, 3, 4, 5, 6, 7];
const BACK_SKINS = BACK_KIND_BY_SKIN.flatMap((kind, skin) => (kind === null ? [] : [skin]));
const TRANSLUCENT_SKIN = SKIN_NAMES.indexOf('translucent');
/** The pattern of a creature with a forced variant: patterned, so a forced part is painted and a variant with no layers is counted. */
const FORCED_PATTERN = 1;
/**
 * Hide ramp values are 1-12 (three ramps of four); a value's shade step is its position in its ramp, 0 darkest to 3 lightest.
 * Bone (21-24) and deep (25-28) are not hide: no mark or skin is painted on them, so a layer pixel over either is outside the drawn area, and the neck rule reads neither.
 */
const inRamp = (v) => v >= 1 && v <= 12;
const isBone = (v) => v >= PIXEL_BONE && v < PIXEL_BONE + 4;
/** The bone values as an artist writes them: `l to o`. */
const BONE_CHARS = `${PIXEL_CHARS[PIXEL_BONE]} to ${PIXEL_CHARS[PIXEL_BONE + 3]}`;
/** Whether any frame of the part draws a bone value, in its pixels or in a layer. */
const drawsBone = (part) => Object.values(part.frames).some((f) => f.pixels.some(isBone) || Object.values(f.layers ?? {}).some((layer) => layer.some(isBone)));
const shadeOf = (v) => (v - 1) & 3;
/** The fewest pixels a requested part must show; a part that draws fewer (a one-pixel eye) must show all of them. */
export const HIDDEN_MIN = 4;
/**
 * The least length that reads as a limb at real size, in pixels of the small canvas: a showing piece of a limb, or a tip
 * of a silhouette, shorter than this times the tier's scale (3, 6, 9 and 15 pixels from small to guardian) is a speck
 * beside the body, not a leg. It is a sixteenth of the canvas width at every tier.
 */
export const LIMB_REACH = 3;
/**
 * A head feature or back part stands out at rest when this many of its pixels stand out (partViews: clear of every other
 * part, or in a colour the parts beside it do not show): three times what any part must show. Such a feature is sunk in
 * a pose that keeps fewer than half of them (SUNK_SHARE): a horn laid flat on the head. A low ridge that clears the back
 * by a few pixels is no such feature: it gains and loses a pixel or two from pose to pose.
 */
const SUNK_REST = 3 * HIDDEN_MIN;
const SUNK_SHARE = 2;
/**
 * How much of the least length a tip must keep to be counted at all: two thirds. A limb that bends or turns a little
 * towards the viewer draws shorter and is still a limb; fewerTipPoses counts the tips of full length and all the tips
 * down to this, each against rest's.
 */
const TIP_SHORT = 2 / 3;
/** The pose a creature's eyes are shut in. In every other pose its eyes are held to rest's open eyes; in this one, to a lid. */
const SHUT_POSE = 'faint';
/**
 * A limb is not drawn in a pose when its frame there draws fewer than a quarter (UNDRAWN_SHARE) of the pixels its rest
 * frame draws, rest draws UNDRAWN_REST or more, and what it draws is shorter than a limb must show to be counted (the
 * least length, LIMB_REACH at its tier, or half the rest frame's length where that is less): a frame left empty, or a
 * pixel or two where rest has a leg. A limb folded under the body keeps few of its pixels and is still as long as a limb
 * (the least share among the named species is 24 in 100).
 */
const UNDRAWN_REST = 8;
const UNDRAWN_SHARE = 4;
/** A limb whose frame draws under a tenth of its rest frame's pixels is not drawn however long it is: a line where rest has a leg. */
const UNDRAWN_TRACE = 10;
/**
 * A piece of an eye part's frame that can be an eye (eyePieces) is one when it has at least a quarter (EYE_SHARE) of the
 * pixels of the largest such piece of the part's REST frame. The small far eye of a face turned away is one (one pixel
 * beside a near eye of four: the kinkajou's); a single pixel beside an eye of five or more is a stray pixel, and is none.
 */
const EYE_SHARE = 4;
/** The fewest pixels of one value that make a lid mark (a one-pixel eye part's one pixel is its mark). */
const LID_MARK = 2;
/** How far round a lid mark, each way, the pixels it is compared with lie. */
const LID_REACH = 2;
/**
 * The least difference that lets a lid be seen at real size: the CIELAB difference (the 1976 one: the distance between
 * two colours in L*a*b*) between a lid mark's colour and the colour a quarter of the way up the differences to every
 * drawn pixel within LID_REACH of it. Fitted to reviewers' verdicts on 101 faint poses of named species: at 32, 82 of
 * them are told as the reviewers told them.
 */
export const LID_CONTRAST = 32;
/** The difference given to two pixels of different values where the colours are not known (a generated creature), and to a mark with nothing round it: seen. */
const LID_FAR = 100;
/** A pose is listed for its outline spurs when it shows this many more than rest does. */
export const SPUR_EXCESS = 5;

/** The seeds shapedGenome tries, from 1. */
const SHAPE_SEEDS = 64;

export const SAMPLED =
  'each generated scaffold in every state its parts differ in (routeStates: land; airborne for a four-legged body, which ' +
  'adds sails or folds a winged body to two legs; aquatic for a winged body, with flippers and fins, and for a fish), ' +
  'every genome shaped to the scaffold\'s shape (shapedGenome, seeds 1 to ' + SHAPE_SEEDS + '). Per state: every head kind the pack holds x every ' +
  'tail kind the family asks for (t0 to t6 on a four-legged body; t2, t3, t5, t6 and no tail elsewhere; none where it has no tail) x every leg count ' +
  'the body draws, at eyes gene ' + FULL_EYES + ' (eight eyes: every eye point), plus every eye count for each head kind, in the first state; in a later ' +
  'state (which adds only parts hung from the torso) head and tail kinds paired in turn (each kind at least once) x every leg count; all plain with skin ' + BASE_SKIN +
  ' (no back part); every pose the scaffold defines. For each head kind (the first only in a later state) with the last tail, eight eyes and the most legs: one creature ' +
  'for each pattern gene ' + PATTERN_GENES.join(', ') + ' at full strength and one with translucent skin (' + TRANSLUCENT_SKIN + '), composed for ' +
  'their gaps only (marks and skin never change which pixels are drawn, so they are not checked for the edge, detachment or hidden parts, and their own ' +
  'seeded variants and shifts are not sampled for them), and one for each skin gene with a back part (' + BACK_SKINS.join(', ') + ') at the most ' +
  'legs and again at every leg count a legs= entry or a torso leg-count attach point of the scaffold is written for, and all of those again at every ' +
  'eye count but eight an eyes= entry of the scaffold or an eye-count attach point (eye<i>_<n>) of its heads or torsos is written for, in every pose at its own shift. ' +
  'Shift sweep (edge and detachment), at the fewest legs the body draws and again at every such leg count: every head kind alone (the tail part taken out) at ' +
  'its nine shifts, and head and tail kinds paired in turn (each kind at least once) at all 81 head x tail shift combinations in the first state, ' +
  'at the nine head shifts and then the nine tail shifts in a later one (it adds only parts hung from the torso). ' +
  'Every variant of a part type with more than one, forced into a patterned creature (pattern gene ' + FORCED_PATTERN + '), in every pose (a head or tail variant also at its nine shifts), ' +
  'also at every such leg count; a head or torso variant at each of those also at every such eye count. ' +
  'Every requested part must show ' + HIDDEN_MIN + ' pixels (all of its pixels if it draws fewer) in every one of these pictures. ' +
  'A marks: gap is also listed, as x0, for every frame a pose can show at any leg count that no sampled creature drew. ' +
  'A named species is composed on its own scaffold in every pose it defines, once (no seeded choices), and its head is checked at the neck against its own torso only; ' +
  'its parts take no part in the sampling above.';

/**
 * The families whose bodies draw their own limbs inside the torso frame, so that no part can be counted: a crab's legs,
 * an octopus's arms, an urchin's spines, a jelly's tentacles; a named species is of them by its template, which is one
 * of these names. Only these have their silhouette's tips counted: a fish, a
 * snake or a legless four-legged body has tips too (a snout, a tail, a fin), and none of them is a limb it can lose.
 */
export const TIP_FAMILIES = Object.freeze(['crustacean', 'tentacled', 'radial', 'gelatinous']);
/**
 * What the counting checks count, printed on the `counted:` line (a line of its own: the `composed:` line stays as it was).
 */
export const COUNTED =
  'Each sampled creature pose at its own shift (not the swept shifts; not the patterned or skinned creatures composed for their gaps). ' +
  'Covered eye: every eye a part draws (each separate piece of its frame, its closed frame included) must show at least half its pixels. ' +
  'Covered limb: every leg, flipper, wing and sails part must show one piece at least ' + LIMB_REACH + ' pixels long times its tier\'s scale (1, 2, 3, 5), ' +
  'or half as long as the limb where that is less; a near limb or a wing covered in rest, approach, windup, strike or recover is listed apart. ' +
  'Merged limbs: that piece must not lie edge to edge with one other limb of its sort, in the same colour of the finished picture, all the way along. ' +
  'Fewer limb tips (one line of counts): a body of a family that draws its own limbs (' + TIP_FAMILIES.join(', ') + '; a named species by its template) must show in every pose as many separate silhouette tips ' +
  'as at rest; a pose is listed when it shows fewer both of the tips at least ' + LIMB_REACH + ' pixels long times the scale and of all the tips two thirds as long. ' +
  'Sunk feature: a head feature or back part that stands out by ' + SUNK_REST + ' pixels or more at rest (pixels clear of every other part, or in a colour ramp no part beside it shows) must keep half of them in every pose.';
/**
 * What the pose measures measure, printed on the `measured:` line (a line of its own: the `counted:` line stays as it was).
 * Each compares a pose with rest, or the finished picture with itself, on the pictures the counting checks count.
 */
export const MEASURED =
  'Undrawn part: a leg, flipper, wing or sails part whose frame in a pose draws under a quarter of the pixels of its rest frame (rest drawing ' + UNDRAWN_REST + ' or more) and is shorter than a limb must show (' + LIMB_REACH + ' pixels times its tier\'s scale, or half the length of its rest frame where that is less), or draws under a tenth of them at any length, ' +
  'and an eye part that in a pose other than ' + SHUT_POSE + ' draws fewer eyes than at rest (an eye is a separate piece of the frame with at least a quarter of the pixels of the largest eye of the rest frame; smaller pieces are stray pixels, not counted. Where a piece draws the dark of the eye, a piece without it is no eye, nor is one larger than the largest piece that holds the highlight: a bill, a speck or a stripe drawn in the eye part). ' +
  'Closed eye missing: in ' + SHUT_POSE + ', an eye part that draws fewer lid marks (pieces of ' + LID_MARK + ' pixels or more; of one, where its smallest eye at rest is one pixel) than it has eyes at rest. Closed eye across: the same, where one lid mark is as long as the eyes at rest are spread, less a pixel: ' +
  'one lid drawn across them, listed and not judged. Where on the head a lid lies is not measured: the head is redrawn in ' + SHUT_POSE + ', and nothing in a pack says where its eye was. ' +
  'Closed eye unseen: in ' + SHUT_POSE + ', an eye part none of whose marks (showing pixels of one value, joined, ' + LID_MARK + ' or more; where it shows none, each joined piece of its showing pixels, held to the least seen of its values) differs by ' + LID_CONTRAST + ' from the pixels round it: the CIELAB difference to the drawn pixels within ' + LID_REACH + ' of the mark, ' +
  'taken a quarter of the way up from the least. The clearest mark decides, so a patch of face redrawn in the eye part can pass for a lid. A named species is measured in its own colours; a generated creature, whose colours are its genes\', only for a mark of the very same pixel value as those pixels. ' +
  'Pose spurs: single pixels standing out of the outline of the finished picture (a pixel joined by one side to a flat run of three, or a pixel on such a one-wide pixel), on any part but a limb or an eye, of a named species (a generated creature is not measured); a pose is listed when it shows ' + SPUR_EXCESS + ' or more above rest\'s count. ' +
  'A body that draws its limbs inside its torso frame (a crab, an octopus, an urchin, a jelly) has no limb part, so an undrawn limb cannot be measured on it.';

/** The slots whose missing part is information: a back part, a head feature, a wing (or sails), a body feature. */
const INFO_SLOTS = ['back', 'headFeature', 'farWings', 'nearWings', 'bodyFeature'];
/** Whether a limb kind is a flipper: the shared `flipper` or a build's own `flipper-<torso type>`. */
const isFlipper = (kind) => kind === 'flipper' || kind.startsWith('flipper-');

/**
 * Whether a gap is information rather than an error: a missing variant (`variant:`), a frame with no layer for the
 * creature's pattern (`marks:`), a translucent creature's torso frame with no `translucent` layer (`skin:`), a leg
 * role drawn with the shared leg (`role:`), a missing back part, head feature, wing,
 * sails or body feature (`missing:` of a part in slot back, headFeature, farWings, nearWings or bodyFeature), or a
 * missing flipper (in slot farLimbs or nearLimbs), or a creature drawn as its family's fallback because the pack lacks a
 * torso, a head or a limb it asks for (`fallback:<family>:missing-part`, counted beside the gap that names the part,
 * which keeps its own class). Every other gap is an error, a missing `t0` tail or `pit` eye and a fallback for any other reason (`fallback:<family>`) included.
 */
export function gapIsInfo(gap) {
  if (/^(variant|marks|skin|role):/.test(gap) || /^fallback:[^:]+:missing-part$/.test(gap)) return true;
  const m = /^missing:[^/]*\/([^/]*)\/([^/]*)\//.exec(gap);
  return m !== null && (INFO_SLOTS.includes(m[1]) || ((m[1] === 'farLimbs' || m[1] === 'nearLimbs') && isFlipper(m[2])));
}

/** A sampled genome's genes, as the report prints them. */
const genesText = (g) => `body ${g.body} loco ${g.loco} habitat ${g.habitat} size ${g.size}${g.apex === undefined ? '' : ` apex ${g.apex}`} head ${g.head} tail ${g.tail} limbs ${g.limbs} eyes ${g.eyes} skin ${g.skin} seed ${g.seed}`;

const countBy = (items, key) => {
  const out = {};
  for (const item of items) out[key(item)] = (out[key(item)] ?? 0) + 1;
  return out;
};

/** The movement and habitat genes of each state: grazers, gliders (airborne), swimmers (aquatic), all in the deep forest canopy. */
const STATE_GENES = { land: { loco: 0, habitat: 0 }, airborne: { loco: 3, habitat: 0 }, aquatic: { loco: 4, habitat: 0 } };
const OWN_FAMILIES = new Set(Object.values(OWN_FAMILY_BY_BODY));

/** Every `<family>/<torso>` a fauna genome reaches (generatedTorsos): a species key may not be the torso of its family. */
const GENERATED_TORSOS = generatedTorsos();

/**
 * What the head and eye parts of each family can be asked for, read from resolveBody over every route, shape and eye
 * gene: `eyes`, the most eyes a body of the family hangs from its head (a head part is shared by every shape of its
 * family, so a crustacean head serves the lobster's eyes though a crab's carries none); `pit`, whether a body of the
 * family asks for the two sensory pits (no eyes, or the eyeless head); `kinds`, the eye kind (eyeKind) of every eye
 * count a body of the family asks eye parts for.
 */
const EYES_BY_FAMILY = (() => {
  const out = new Map();
  for (const stateGenes of Object.values(STATE_GENES)) {
    for (let body = 0; body < 16; body++) {
      const { family, shapes } = routeBody({ body, ...stateGenes });
      for (let i = 0; i < shapes.length; i++) {
        for (let eyes = 0; eyes < EYE_COUNTS.length; eyes++) {
          const b = resolveBody({ kingdom: 'fauna', body, ...stateGenes, head: 0, eyes }, () => i);
          const known = out.get(family) ?? { eyes: 0, pit: false, kinds: new Set() };
          const onHead = b.head !== null && b.eyes !== null ? b.eyes : 0;
          if (b.eyes !== null) known.kinds.add(eyeKind(b.eyes));
          out.set(family, { eyes: Math.max(known.eyes, onHead), pit: known.pit || b.eyes === 0, kinds: known.kinds });
        }
      }
    }
  }
  return out;
})();

/** Whether a part is in the wing slots or the body feature slot, or is a flipper: the parts NEW_KINDS names. */
const isNewPart = (part) => part.slot === 'farWings' || part.slot === 'nearWings' || part.slot === 'bodyFeature' || ((part.slot === 'farLimbs' || part.slot === 'nearLimbs') && isFlipper(part.kind));

/**
 * The kinds a creature asks for in the wing slots and the body feature slot, and as flippers, each as
 * `<family>/<slot>/<kind>`: read from planBodyParts over every route (state, body gene, shape), once with a pack that
 * holds every part (the own kinds, `sails-<torso type>`) and once with a pack that holds none (the shared kinds a miss
 * names, `sails`, `flipper`). The other genes change none of these parts.
 */
const NEW_KINDS = (() => {
  const kinds = new Set();
  const holdsAll = { parts: { has: () => true } };
  const holdsNone = { parts: new Map() };
  const variants = { torso: 0, head: 0, tail: 0, limb: 0 };
  for (const stateGenes of Object.values(STATE_GENES)) {
    for (let body = 0; body < 16; body++) {
      const { shapes } = routeBody({ body, ...stateGenes });
      for (let i = 0; i < shapes.length; i++) {
        const b = resolveBody({ kingdom: 'fauna', body, ...stateGenes }, () => i);
        const asked = [
          ...planBodyParts(b, variants, () => () => 0, holdsAll).parts.map((p) => p.partId),
          ...planBodyParts(b, variants, () => () => 0, holdsNone).gaps.filter((g) => g.startsWith('missing:')).map((g) => g.slice('missing:'.length)),
        ];
        for (const id of asked) {
          const [family, slot, kind] = id.split('/');
          if (isNewPart({ slot, kind })) kinds.add(`${family}/${slot}/${kind}`);
        }
      }
    }
  }
  return kinds;
})();

/**
 * The states a routed scaffold `<family>/<torso>/<tier>` is sampled in, each with the first body gene (in gene order) that
 * routes to that family and shape there. A four-legged torso type on land and airborne, and aquatic where the body stays
 * four-legged (membranous, fourwinged); a fish shape aquatic only; an own-animal family on land only (its parts are the
 * same in every state). An id no genome reaches gives [].
 */
export function routeStates(scaffoldId) {
  const [family, torso, tier] = scaffoldId.split('/');
  const tierGenes = GENES_FOR_TIER[tier];
  if (tierGenes === undefined) return [];
  const states = [];
  for (const [state, stateGenes] of Object.entries(STATE_GENES)) {
    for (let body = 0; body < 16; body++) {
      const r = routeBody({ ...tierGenes, body, ...stateGenes });
      if (r.family !== family || !r.shapes.includes(torso)) continue;
      states.push({ state, genes: { ...tierGenes, body, ...stateGenes } });
      break;
    }
  }
  return OWN_FAMILIES.has(family) ? states.slice(0, 1) : states;
}

/**
 * The genome with the smallest seed from 1 to SHAPE_SEEDS for which bodyOf gives this family and torso, every other gene
 * kept; undefined when none does. The shape follows the seed alone, so every sampled genome is shaped by this.
 */
export function shapedGenome(genome, family, torso) {
  for (let seed = 1; seed <= SHAPE_SEEDS; seed++) {
    const shaped = { ...genome, seed };
    const b = bodyOf(shaped);
    if (b.family === family && b.torso === torso) return shaped;
  }
  return undefined;
}

/**
 * The genome checkPack samples for a scaffold: `genome` shaped to `family` and `torso` (shapedGenome), drawn at `tier`.
 * shapedGenome finds no seed for a shape the genome's animal does not have, and never looks at the tier, so either is a
 * failure line here, not a crash or a creature drawn on another scaffold.
 */
export function shapedFor(genome, family, torso, tier) {
  const shaped = shapedGenome(genome, family, torso);
  if (shaped === undefined) return { failure: `no seed from 1 to ${SHAPE_SEEDS} gives ${genesText(genome)} the shape ${family}/${torso}` };
  const drawn = bodyOf(shaped).tier;
  if (drawn !== tier) return { failure: `${genesText(shaped)} draws at tier ${drawn}, not ${tier}` };
  return { genome: shaped };
}

/** Every `<family>/<torso>` a fauna genome reaches on the routed path: every shape of every family a body gene routes to, in any state. */
export function generatedTorsos() {
  const out = new Set();
  for (const stateGenes of Object.values(STATE_GENES)) {
    for (let body = 0; body < 16; body++) {
      const r = routeBody({ body, ...stateGenes });
      for (const shape of r.shapes) out.add(`${r.family}/${shape}`);
    }
  }
  return out;
}

/** The seeds whose generated creatures the coverage walk asks the pack for, unless the caller names others. */
export const COVERAGE_SEEDS = Object.freeze({ first: 1, last: 2000 });
const TIER_ORDER = ['small', 'medium', 'large', 'guardian'];

/**
 * What the generator asks of the pack. For each seed from `first` to `last`: the fauna creature the game makes of it
 * (makeGenome at heat 1), and the Guardian of the world of that seed when the game gives that world one (guardianFor:
 * about one world in forty; the marker it stores with the genome, not a size gene, puts it at the guardian tier). Each
 * is built with no lineage and put in one of four counts of its family and tier. `noScaffold`: the pack holds no
 * scaffold `<family>/<torso>/<tier>` for it, so nothing but a fallback can be drawn (its parts are not looked at).
 * `missingPart`: the scaffold is there and at least one part it asks for is not (a `missing:` gap, named by the last id
 * tried); `fallsBack` counts those of them drawn as their family's fallback, because the missing part is a torso, a
 * head or a limb (lacksEssentialPart), where the others are drawn without the missing part. `composeGap`: scaffold and parts are there, and composing its rest pose meets a pose the scaffold lacks
 * (`pose:`) or a translucent skin its torso frame has no layer for (`skin:`). `full`: none of these. Each missing
 * scaffold, part and such gap is named once, with the creatures that met it.
 *
 * Outside the walk: Titans (a battle genome made for a placed world), bred creatures (a lineage), every pose but rest,
 * and the other gaps of composing (a `marks:` gap is listed for every frame by the report's own gap lines; a frame,
 * attach point or index the composer cannot find is an error of the sampled creatures).
 */
function coverageOf(catalogue, { first, last }) {
  const rows = new Map();
  const scaffolds = new Map();
  const parts = new Map();
  const gaps = new Map();
  let guardians = 0;
  const bump = (map, id) => map.set(id, (map.get(id) ?? 0) + 1);
  const ask = (genome) => {
    const recipe = buildRecipe(genome, [], catalogue);
    const key = `${recipe.family} ${recipe.tier}`;
    const row = rows.get(key) ?? { family: recipe.family, tier: recipe.tier, asked: 0, full: 0, noScaffold: 0, missingPart: 0, fallsBack: 0, composeGap: 0 };
    rows.set(key, row);
    row.asked++;
    if (!catalogue.scaffolds.has(recipe.scaffoldId)) {
      row.noScaffold++;
      bump(scaffolds, recipe.scaffoldId);
      return;
    }
    const missing = unique(recipe.gaps.filter((g) => g.startsWith('missing:')).map((g) => g.slice('missing:'.length)));
    for (const id of missing) bump(parts, id);
    if (missing.length > 0) {
      row.missingPart++;
      if (recipe.gaps.some(lacksEssentialPart)) row.fallsBack++;
      return;
    }
    const met = unique(assemble(recipe, 'rest', catalogue).gaps.filter((g) => g.startsWith('pose:') || g.startsWith('skin:')));
    for (const gap of met) bump(gaps, gap);
    if (met.length === 0) row.full++;
    else row.composeGap++;
  };
  for (let seed = first; seed <= last; seed++) {
    ask(makeGenome(seed, 'fauna', 1));
    const guardian = guardianFor(seed);
    if (guardian !== null) {
      guardians++;
      ask(guardian.genome);
    }
  }
  const named = (map) => [...map].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1));
  const byFamilyThenTier = (a, b) => (a.family === b.family ? TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) : a.family < b.family ? -1 : 1);
  const list = [...rows.values()].sort(byFamilyThenTier);
  const sum = (field) => list.reduce((n, row) => n + row[field], 0);
  return { first, last, asked: sum('asked'), guardians, full: sum('full'), noScaffold: sum('noScaffold'), missingPart: sum('missingPart'), fallsBack: sum('fallsBack'), composeGap: sum('composeGap'), rows: list, scaffolds: named(scaffolds), parts: named(parts), gaps: named(gaps) };
}

/**
 * Why a walk does not meet a requirement that every generated creature be drawn in full, or null when it does. A walk
 * that asked for no creature never meets it: nothing was shown to be drawn.
 */
export function coverageShortfall(coverage) {
  if (coverage.asked === 0) return 'the walk asked for no creature';
  if (coverage.full < coverage.asked) return `${coverage.asked - coverage.full} of ${coverage.asked} generated creatures cannot be drawn in full`;
  return null;
}

/** Whether a part is a named species' own torso, head or tail: kind `<key>` in the species' family and tier. */
function isSpeciesPart(catalogue, part) {
  if (part.slot !== 'torso' && part.slot !== 'head' && part.slot !== 'tail') return false;
  const s = catalogue.species.get(part.kind);
  return s !== undefined && s.family === part.family && s.tier === part.tier;
}

/** Gene values whose kind (`h3`, `t2`) has a part at this family and tier. (A species key is never such a kind: the parser refuses it.) */
function kindsFor(catalogue, scaffold, slot, letter, length) {
  const genes = new Set();
  for (const part of catalogue.parts.values()) {
    if (part.family !== scaffold.family || part.slot !== slot || part.tier !== scaffold.tier) continue;
    const m = new RegExp(`^${letter}(\\d+)$`).exec(part.kind);
    if (m && Number(m[1]) < length) genes.add(Number(m[1]));
  }
  return [...genes].sort((a, b) => a - b);
}

/** Part types (family, slot, kind, tier) with more than one variant in the pack, each with its part ids in variant order. */
function variantsByType(catalogue) {
  const groups = new Map();
  for (const part of catalogue.parts.values()) {
    const key = `${part.family}/${part.slot}/${part.kind}/${part.tier}`;
    const known = groups.get(key);
    if (known) known.parts.push(part);
    else groups.set(key, { family: part.family, slot: part.slot, kind: part.kind, tier: part.tier, parts: [part] });
  }
  return [...groups.values()].filter((g) => g.parts.length > 1).map((g) => ({ ...g, ids: g.parts.sort((a, b) => a.variant - b.variant).map((p) => p.id) }));
}

/** A frame without its layers: a copy whose pixels are coded must never be painted, or a mark would read as a code. */
const unlayered = ({ layers: _layers, ...frame }) => frame;

/** detachedSlots' two lists, a number for each pixel, kept from call to call: it is read for every picture. */
let REGION = new Int32Array(0);
let SPREAD = new Int32Array(0);
/**
 * 4-connected regions of the pixels that are neither transparent (0) nor outline (16), in a picture whose pixels say
 * which slot drew them (slotPicture: pixel value = slot label). Returns the slots found outside the main region (the
 * one holding the most torso pixels, else the largest), or null when the picture is one region.
 */
export function detachedSlots(buffer) {
  const { w, pixels } = buffer;
  const n = pixels.length;
  if (REGION.length < n) { REGION = new Int32Array(n); SPREAD = new Int32Array(n); }
  /** The region of each pixel, counted from 1; 0 for a pixel in none yet. */
  const region = REGION.fill(0, 0, n);
  const stack = SPREAD;
  const sizes = [];
  const torso = [];
  const torsoLabel = SLOT_LABEL.torso;
  for (let start = 0; start < n; start++) {
    const v = pixels[start];
    if (v === 0 || v === 16 || region[start] !== 0) continue;
    const id = sizes.length + 1;
    let size = 0;
    let torsoCount = 0;
    let top = 0;
    stack[top++] = start;
    region[start] = id;
    while (top > 0) {
      const i = stack[--top];
      size++;
      if (pixels[i] === torsoLabel) torsoCount++;
      const x = i % w;
      // the four pixels side by side with it, in the order left, right, up, down
      for (let side = 0; side < 4; side++) {
        const j = side === 0 ? (x > 0 ? i - 1 : -1) : side === 1 ? (x < w - 1 ? i + 1 : -1) : side === 2 ? i - w : i + w;
        if (j < 0 || j >= n || region[j] !== 0) continue;
        const u = pixels[j];
        if (u === 0 || u === 16) continue;
        region[j] = id;
        stack[top++] = j;
      }
    }
    sizes.push(size);
    torso.push(torsoCount);
  }
  if (sizes.length <= 1) return null;
  let main = 0;
  for (let r = 1; r < sizes.length; r++) {
    if (torso[r] > torso[main] || (torso[r] === torso[main] && sizes[r] > sizes[main])) main = r;
  }
  const off = new Set();
  for (let i = 0; i < n; i++) if (region[i] !== 0 && region[i] !== main + 1) off.add(LABEL_SLOT[pixels[i]] ?? String(pixels[i]));
  return Object.keys(SLOT_LABEL).filter((slot) => off.has(slot));
}

/** The pixels a frame draws (0 for no frame), counted once a frame: the checks ask for it for every picture. */
const DRAWN = new WeakMap();
function drawnIn(frame) {
  if (frame === undefined) return 0;
  let n = DRAWN.get(frame);
  if (n === undefined) {
    n = frame.pixels.reduce((m, v) => (v === 0 ? m : m + 1), 0);
    DRAWN.set(frame, n);
  }
  return n;
}

/**
 * The frame a recipe part shows in a pose, chosen by the composer's own rule (assemble: the scaffold's pose, else its
 * rest pose, else no entry; poseEntryFor, frameNameFor): its name, and the frame itself, undefined when the part does
 * not hold it (a pose entry that names no frame of the part falls back to `rest`, and a part may lack that too: the
 * composer then draws nothing and gives a `frame:` gap). The one place the checks choose a part's frame.
 */
function frameShownIn(part, rp, recipe, pose, catalogue) {
  const scaffold = catalogue.scaffolds.get(recipe.scaffoldId);
  const poses = scaffold === undefined ? {} : scaffold.poses;
  const held = Object.hasOwn(poses, pose) ? poses[pose] : Object.hasOwn(poses, 'rest') ? poses['rest'] : undefined;
  const name = frameNameFor(part, poseEntryFor(held === undefined ? [] : held.entries, rp.slot, rp.index, recipe.legs, recipe.eyes));
  return { name, frame: Object.hasOwn(part.frames, name) ? part.frames[name] : undefined };
}

/**
 * The pixels a recipe part can owe in a pose: the drawn (non-zero) count of its rest frame (else its first frame), and
 * no more than the frame it shows in that pose draws (frameShownIn). So a posed frame smaller than rest (a closed eye) owes
 * only what it draws, and a posed frame larger than rest owes no more than rest: eyes built of several parts laid over
 * one another show less of each than it draws. 0 when the part has no frame.
 */
function drawnCount(part, rp, recipe, pose, catalogue) {
  const rest = drawnIn(Object.hasOwn(part.frames, 'rest') ? part.frames['rest'] : part.frames[Object.keys(part.frames)[0]]);
  const { frame } = frameShownIn(part, rp, recipe, pose, catalogue);
  return frame === undefined ? rest : Math.min(rest, drawnIn(frame));
}

/**
 * A copy of the catalogue and recipe in which the recipe's part number k (from 0) has its own part id and is drawn
 * as `mode(k)` says: 'label' draws every pixel as k + LABEL_BASE, 'blank' draws nothing (the part keeps its place, so the
 * parts that hang from it still land where they do), 'real' draws the part as it is, 'x' and 'y' draw each pixel as its
 * own column or row in the frame plus one (so a picture says which frame pixel landed where; frames up to 254 pixels).
 * Every mode but 'real' drops the frame's layers, so no mark is painted over a code. The skin rule needs no layer, so
 * a copy with no 'real' part also has skin null: no code is stepped by a shade. A copy with a 'real' part keeps the
 * recipe's skin, so its real parts are drawn as in the real picture (hiddenParts compares the two); such a copy mixes
 * 'real' only with 'blank', which draws nothing. Frames are made once per id.
 */
export function numberedCopy(recipe, catalogue, cache, mode) {
  const parts = new Map();
  let real = false;
  const numbered = recipe.parts.map((rp, k) => {
    const how = mode(k);
    if (how === 'real') real = true;
    const id = `${rp.partId}#${k}#${how}`;
    const part = catalogue.parts.get(rp.partId);
    if (part !== undefined) {
      let made = cache.get(id);
      if (made === undefined) {
        const frames = Object.create(null);
        for (const name of Object.keys(part.frames)) {
          const f = part.frames[name];
          const value = how === 'x' ? (i) => (i % f.w) + 1 : how === 'y' ? (i) => (i - (i % f.w)) / f.w + 1 : () => k + LABEL_BASE;
          frames[name] = how === 'real' ? f : { ...unlayered(f), pixels: f.pixels.map((v, i) => (v === 0 || how === 'blank' ? 0 : value(i))) };
        }
        made = { ...part, id, frames };
        cache.set(id, made);
      }
      parts.set(id, made);
    }
    return { ...rp, partId: id };
  });
  return { recipe: { ...recipe, parts: numbered, skin: real ? recipe.skin : null }, catalogue: { ...catalogue, parts } };
}

/**
 * A recipe's label picture (numberedCopy with every part as 'label': each pixel says which part is seen there) with
 * each pixel as the label of that part's slot (SLOT_LABEL): the unfinished picture by slot, which detachedSlots reads.
 * The label picture is drawn with skin null and without layers, so no label is stepped by a shade or painted over.
 */
function slotPicture({ w, h, pixels }, recipe) {
  const labels = recipe.parts.map((rp) => SLOT_LABEL[rp.slot]);
  const slots = new Uint8Array(pixels.length);
  for (let i = 0; i < pixels.length; i++) if (pixels[i] !== 0) slots[i] = labels[pixels[i] - LABEL_BASE];
  return { w, h, pixels: slots };
}

/**
 * Parts the recipe requests that show fewer than HIDDEN_MIN visible pixels (or fewer than they draw, when that is
 * less) in the unfinished picture: the picture compared with the same recipe minus that part, pixel by pixel. The
 * unfinished picture is used so that the outline a part adds is not counted. Returns [{ partId, visible, needed }].
 * A part that draws nothing owes nothing, except an eye, which owes one pixel.
 *
 * The same answer, with fewer pictures: removing part k changes only pixels where k is drawn last, so a part on top
 * at fewer than `needed` pixels is hidden. A pixel where k is on top and is the only part drawn there always changes.
 * For the other parts still in doubt (set D), one picture with every part of D blanked gives what lies under k
 * wherever no other part of D lies under it; only a part still short of `needed` after that is assembled without it.
 */
function hiddenParts(recipe, pose, catalogue, cache, seen) {
  const n = recipe.parts.length;
  // An eye must show: an eye part that draws nothing (an eye kind's included) still owes one pixel, so it is reported.
  const needed = recipe.parts.map((rp) => { const part = catalogue.parts.get(rp.partId); return part === undefined ? 0 : Math.max(rp.slot === 'eyes' ? 1 : 0, Math.min(HIDDEN_MIN, drawnCount(part, rp, recipe, pose, catalogue))); });
  const all = numberedCopy(recipe, catalogue, cache, () => 'label');
  const topBuffer = assemble(all.recipe, pose, all.catalogue).buffer;
  const top = topBuffer.pixels;
  const bottom = assemble({ ...all.recipe, parts: [...all.recipe.parts].reverse() }, pose, all.catalogue).buffer.pixels;
  if (seen !== undefined) seen(topBuffer, bottom);
  const onTop = new Int32Array(n + LABEL_BASE);
  const alone = new Int32Array(n + LABEL_BASE);
  for (let i = 0; i < top.length; i++) {
    const t = top[i];
    if (t === 0) continue;
    onTop[t]++;
    if (t === bottom[i]) alone[t]++;
  }
  const doubt = new Uint8Array(n + LABEL_BASE);
  let doubts = 0;
  for (let k = 0; k < n; k++) if (needed[k] > 0 && alone[k + LABEL_BASE] < needed[k] && onTop[k + LABEL_BASE] >= needed[k]) { doubt[k + LABEL_BASE] = 1; doubts++; }

  const sure = new Int32Array(n + LABEL_BASE);
  let full;
  if (doubts > 0) {
    full = assemble(recipe, pose, catalogue).buffer.pixels;
    const under = numberedCopy(recipe, catalogue, cache, (k) => (doubt[k + LABEL_BASE] === 1 ? 'blank' : 'real'));
    const beneath = assemble(under.recipe, pose, under.catalogue).buffer.pixels;
    const onlyDoubt = numberedCopy(recipe, catalogue, cache, (k) => (doubt[k + LABEL_BASE] === 1 ? 'label' : 'blank'));
    const lowestDoubt = assemble({ ...onlyDoubt.recipe, parts: [...onlyDoubt.recipe.parts].reverse() }, pose, onlyDoubt.catalogue).buffer.pixels;
    for (let i = 0; i < top.length; i++) {
      const t = top[i];
      if (t !== 0 && doubt[t] === 1 && lowestDoubt[i] === t && full[i] !== beneath[i]) sure[t]++;
    }
  }

  const hidden = [];
  for (let k = 0; k < n; k++) {
    if (needed[k] === 0 || alone[k + LABEL_BASE] >= needed[k] || sure[k + LABEL_BASE] >= needed[k]) continue;
    let visible = 0;
    if (onTop[k + LABEL_BASE] > 0) {
      full ??= assemble(recipe, pose, catalogue).buffer.pixels;
      const without = assemble({ ...recipe, parts: recipe.parts.filter((_, i) => i !== k) }, pose, catalogue).buffer.pixels;
      for (let i = 0; i < full.length && visible < needed[k]; i++) if (full[i] !== without[i]) visible++;
    }
    if (visible < needed[k]) hidden.push({ partId: recipe.parts[k].partId, visible, needed: needed[k] });
  }
  return hidden;
}

// ---- Counting eyes and limbs: what a player can count in a picture at real size. ----

/** The slots whose parts are limbs: legs and flippers, wings and sails. */
const LIMB_SLOTS = ['farLimbs', 'nearLimbs', 'farWings', 'nearWings'];
/** The slots whose parts stand on the body: a horn, a crest, a plume, a ridge. */
const FEATURE_SLOTS = ['headFeature', 'back'];
/** Whether two limb slots hold the same sort of limb: a leg merges with a leg, a wing with a wing. */
const sameSortOfLimb = (a, b) => a.endsWith('Wings') === b.endsWith('Wings');
/** How many times the small canvas each tier's canvas is, each way (1, 2, 3, 5): lengths in a picture scale by this. */
const TIER_SCALE = Object.freeze(Object.fromEntries(Object.entries(TIER_SIZE).map(([tier, [w]]) => [tier, Math.round(w / TIER_SIZE.small[0])])));
/** The poses a creature stands in: every pose but hit and faint, where a limb is tucked or folded on purpose. */
const STANDING_POSES = ['rest', 'approach', 'windup', 'strike', 'recover'];
/** The levels a counting check's findings can be reported at. */
const LEVELS = ['error', 'warning', 'info'];
/**
 * The level of each counting check's findings in the report: `error` fails the pack, `warning` and `info` never do.
 * coveredNearLimb is an error: a near leg or flipper, or any wing or sails, with no piece long enough showing while
 * the creature stands (STANDING_POSES). Nothing covers a near limb but the head or a wing, so it is always a fault, and
 * no accepted pack has one. An undrawn limb is an error too, of a named species or a generated creature: a limb left
 * out of a pose. Every other finding is information today: the accepted packs have findings of each, so an
 * error or a warning would stop every art run. A level is raised here, by the owner's word, once the packs are clean of
 * that finding. checkPack's `countLevels` option sets a level for one call.
 * coveredLimb is every covered limb that is not a coveredNearLimb: a far leg in any pose, any limb when hit or faint.
 */
export const COUNT_LEVELS = Object.freeze({
  coveredEye: 'info', coveredNearLimb: 'error', coveredLimb: 'info', mergedLimbs: 'info', fewerTips: 'info', sunkFeature: 'info',
  // the pose measures (MEASURED), each with a level for the named species and one for the generated creatures (an
  // undrawn part also for a limb and for an eye; pose spurs are measured on named species only)
  undrawnLimbSpecies: 'error', undrawnLimbGenerated: 'error', undrawnEyeSpecies: 'info', undrawnEyeGenerated: 'info',
  lidMissingSpecies: 'info', lidMissingGenerated: 'info', lidAcrossSpecies: 'info', lidAcrossGenerated: 'info',
  lidUnseenSpecies: 'info', lidUnseenGenerated: 'info', poseSpursSpecies: 'info',
});
/** Which of the two covered-limb checks a covered limb is a finding of. */
const coveredLimbCheck = (found) => (found.slot !== 'farLimbs' && STANDING_POSES.includes(found.pose) ? 'coveredNearLimb' : 'coveredLimb');
/** Which check a finding of a pose measure is a finding of: the measure's for a named species, or for a generated creature. */
const measureCheck = (measure) => (found) => `${measure}${found.genome.species === undefined ? 'Generated' : 'Species'}`;
/** Which of the four undrawn-part checks an undrawn part is a finding of: a limb's or an eye's, of a species or generated. */
const undrawnCheck = (found) => measureCheck(found.slot === 'eyes' ? 'undrawnEye' : 'undrawnLimb')(found);
const [lidMissingCheck, lidAcrossCheck, lidUnseenCheck] = ['lidMissing', 'lidAcross', 'lidUnseen'].map(measureCheck);
/** Pose spurs are measured on named species only: every finding is of the one check. */
const poseSpursCheck = () => 'poseSpursSpecies';

/**
 * What the counting checks need of a frame, read once a frame: `span`, the longer side of the box round its drawn pixels
 * (0 when it draws nothing); `pieces`, its separate drawn pieces (pixels joined side to side or corner to corner), each
 * the list of its pixel indexes in the frame, in reading order of their first pixel. An eye part that draws several eyes
 * draws each as a piece.
 */
const FRAME_SHAPES = new WeakMap();
function frameShape(frame) {
  let shape = FRAME_SHAPES.get(frame);
  if (shape !== undefined) return shape;
  const extent = drawnExtent(frame);
  const { w, pixels } = frame;
  const seen = new Uint8Array(pixels.length);
  const pieces = [];
  for (let start = 0; start < pixels.length; start++) {
    if (pixels[start] === 0 || seen[start] === 1) continue;
    const piece = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const i = stack.pop();
      piece.push(i);
      const x = i % w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = i + dy * w + dx;
        if (x + dx < 0 || x + dx >= w || j < 0 || j >= pixels.length || pixels[j] === 0 || seen[j] === 1) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    pieces.push(piece);
  }
  shape = { span: extent === null ? 0 : Math.max(extent[2] - extent[0], extent[3] - extent[1]) + 1, pieces };
  FRAME_SHAPES.set(frame, shape);
  return shape;
}

/** The longer side of the box round some pixels of a frame `w` wide, given by their indexes; 0 for none. */
function sideOf(indexes, w) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const i of indexes) {
    const x = i % w;
    const y = (i - x) / w;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return x1 < x0 ? 0 : Math.max(x1 - x0, y1 - y0) + 1;
}

/**
 * The pieces of an eye part's frame that can be eyes. An artist draws other things in an eye part: a row of pixels
 * along a bill, specks of plumage, a stripe behind the eye. Where a piece of the frame draws the dark of the eye
 * (PIXEL_EYE), only such pieces can be eyes (a frame with none is a pit or a blind eye, and every piece of it can); and
 * where one of those holds the highlight, none larger than the largest that does: a far eye is drawn smaller than the
 * near one and without its highlight, a larger piece without one is a marking in the eye's colour.
 */
function eyePieces(frame) {
  const holds = (piece, value) => piece.some((i) => frame.pixels[i] === value);
  const { pieces } = frameShape(frame);
  const dark = pieces.filter((piece) => holds(piece, PIXEL_EYE));
  if (dark.length === 0) return pieces;
  const lit = Math.max(0, ...dark.filter((piece) => holds(piece, PIXEL_EYE_HIGHLIGHT)).map((piece) => piece.length));
  return lit === 0 ? dark : dark.filter((piece) => piece.length <= lit);
}

/**
 * An eye part's frame in a pose against its rest frame, read once for each pair of frames. An eye is a piece of a frame
 * that can be one (eyePieces) with at least a quarter of the pixels of the largest such piece of the REST frame
 * (EYE_SHARE): the one yardstick for both frames. `restEyes` and `eyes`: the eyes the rest frame and this frame draw. `lids`: the lid marks this frame draws,
 * its pieces of LID_MARK pixels or more (or as many as the smallest eye at rest, when that is less: a lid is a line, and
 * has fewer pixels than the eye it closes). `restSide`: the longer side of the box round all the eyes at rest;
 * `lidSide`: that of the longest lid mark. `framePieces`: the separate pieces this frame draws, of any size.
 */
const EYES_AGAINST_REST = new WeakMap();
function eyesAgainstRest(rest, frame) {
  let known = EYES_AGAINST_REST.get(frame);
  if (known === undefined) { known = new WeakMap(); EYES_AGAINST_REST.set(frame, known); }
  let found = known.get(rest);
  if (found !== undefined) return found;
  const largest = Math.max(0, ...eyePieces(rest).map((piece) => piece.length));
  const isEye = (piece) => largest > 0 && piece.length * EYE_SHARE >= largest;
  const restEyes = eyePieces(rest).filter(isEye);
  const lidLeast = Math.min(LID_MARK, ...restEyes.map((piece) => piece.length));
  const lids = frameShape(frame).pieces.filter((piece) => piece.length >= lidLeast);
  found = {
    restEyes: restEyes.length, eyes: eyePieces(frame).filter(isEye).length, lids: lids.length, framePieces: frameShape(frame).pieces.length,
    restSide: sideOf(restEyes.flat(), rest.w), lidSide: Math.max(0, ...lids.map((piece) => sideOf(piece, frame.w))),
  };
  known.set(rest, found);
  return found;
}

/** The colour 0xRRGGBB in CIELAB (D65), as [L*, a*, b*]. */
function labOf(colour) {
  const linear = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [linear((colour >>> 16) & 255), linear((colour >>> 8) & 255), linear(colour & 255)];
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [x, y, z] = [f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/**
 * How two pixel values of a named species' finished picture differ, as shown: the CIELAB difference of their colours in
 * the species' own colour table (its ramps, its bone ramp, its eye highlight; a species has no theme tint).
 */
function speciesDiffer(recipe, catalogue) {
  const { table } = colourTable(catalogue.palette, shownRamps(recipe, catalogue));
  const labs = table.map(labOf);
  return (a, b) => { const p = labs[a]; const q = labs[b]; return p === undefined || q === undefined ? LID_FAR : Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
}
/**
 * How two pixel values differ where the colours are not known: a generated creature is drawn in the ramps of its genes
 * and the tint of its theme, so only one thing holds in every colouring: two pixels of one value are one colour.
 */
const valuesDiffer = (a, b) => (a === b ? 0 : LID_FAR);

/**
 * How clearly a closed eye shows: the best of its marks. `own` are the pixel indexes of the picture that are the eye
 * part's, `finished` the finished picture's pixels, `differ` how two of its pixel values differ. A mark is a group of
 * the part's showing pixels of one value, joined side to side or corner to corner, LID_MARK or more of them (a part
 * showing fewer has its one group). A part that shows no such mark (a lid of two pixels in two shades, a pixel here and
 * one there) has each joined piece of its showing pixels for a mark, whatever its values and its size. A mark's contrast
 * is its difference to the drawn pixels within LID_REACH of it that are not its own (the outline and the part's other
 * pixels among them), a quarter of the way up from the least: a lid may run into a dark stripe at one end and be seen,
 * and one whose colour is all round it is not. A mark of several values is seen as its least seen value is: a lid half
 * in the face's own tone reads as half a lid. 0 when nothing shows.
 */
export function lidContrast(own, w, h, finished, differ) {
  const part = new Set(own);
  /** The part's showing pixels in joined groups: each of one value, or of any. */
  const groups = (oneValue) => {
    const done = new Set();
    const found = [];
    for (const start of own) {
      if (done.has(start)) continue;
      const group = [start];
      done.add(start);
      for (let q = 0; q < group.length; q++) {
        const i = group[q];
        const x = i % w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * w + dx;
          if (x + dx < 0 || x + dx >= w || j < 0 || j >= w * h || done.has(j) || !part.has(j) || (oneValue && finished[j] !== finished[start])) continue;
          done.add(j);
          group.push(j);
        }
      }
      found.push(group);
    }
    return found;
  };
  let marks = groups(true).filter((mark) => mark.length >= Math.min(LID_MARK, own.length));
  if (marks.length === 0) marks = groups(false);
  let best = 0;
  for (const mark of marks) {
    const mine = new Set(mark);
    const round = new Set();
    for (const i of mark) {
      const x = i % w;
      const y = (i - x) / w;
      for (let ny = Math.max(0, y - LID_REACH); ny <= y + LID_REACH && ny < h; ny++) {
        for (let nx = Math.max(0, x - LID_REACH); nx <= x + LID_REACH && nx < w; nx++) {
          const j = ny * w + nx;
          if (!mine.has(j) && finished[j] !== 0) round.add(j);
        }
      }
    }
    const seen = [...new Set(mark.map((i) => finished[i]))].map((value) => {
      const differences = [...round].map((j) => differ(value, finished[j])).sort((a, b) => a - b);
      return differences.length === 0 ? LID_FAR : differences[differences.length >> 2];
    });
    best = Math.max(best, Math.min(...seen));
  }
  return best;
}

/**
 * The single pixels that stand out of a finished picture's outline, counted on the parts `counts(label)` allows (`top`
 * is the label picture: which part is seen at each pixel; a pixel no part labels counts). The silhouette is every pixel
 * the parts drew: all but the empty ones and the outline the finishing pass put round them. A spur is a silhouette pixel
 * joined by one side only, with nothing beyond it or beside it, that stands on a flat run of three (a bristle on a back),
 * or on a one-wide pixel that itself stands on such a run (a spike two long). A whisker, a claw or a spine is counted
 * too, in rest as in a pose: the measure is a pose's count against rest's (SPUR_EXCESS).
 */
export function outlineSpurs({ w, h, pixels: top }, finished, counts = () => true) {
  const drawn = (x, y) => x >= 0 && y >= 0 && x < w && y < h && finished[y * w + x] !== 0 && finished[y * w + x] !== PIXEL_OUTLINE;
  let spurs = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!drawn(x, y) || !counts(top[y * w + x])) continue;
    // the one side it is joined by: (bx, by) points into the body, (sx, sy) along the edge
    let [bx, by, joined] = [0, 0, 0];
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) if (drawn(x + dx, y + dy)) { bx = dx; by = dy; joined++; }
    if (joined !== 1) continue;
    const [sx, sy] = [by, bx];
    if (drawn(x - bx, y - by) || drawn(x - bx + sx, y - by + sy) || drawn(x - bx - sx, y - by - sy)) continue;
    const flat = (px, py) => drawn(px + sx, py + sy) && drawn(px - sx, py - sy);
    const [ux, uy] = [x + bx, y + by];
    if (flat(ux, uy) || (!drawn(ux + sx, uy + sy) && !drawn(ux - sx, uy - sy) && drawn(ux + bx, uy + by) && flat(ux + bx, uy + by))) spurs++;
  }
  return spurs;
}

/**
 * The colour ramp of a pixel value of a picture: 0 to 2 the hide's three (1-4, 5-8, 9-12), 3 the eye, highlight, glow and
 * outline values (13-16), 4 the iris (17-20), 5 bone (21-24), 6 deep (25-28). Two pixels of one ramp are shades of one
 * colour.
 */
const rampOf = (v) => (v - 1) >> 2;

/**
 * Where part k's frame landed: the canvas position of its pixel 0,0, read from a picture of that part alone (every
 * other part keeps its place and draws nothing): the left and top of what it drew there, less the left and top of what
 * the frame draws. Right unless the canvas edge cuts the part's left or top (an edge error of its own). [0, 0] when
 * nothing of it lands on the canvas. (frameOrigin reads coded pixel values, which the composer rewrites in an eye part.)
 */
function landedAt(recipe, k, pose, catalogue, cache, frame) {
  const only = numberedCopy(recipe, catalogue, cache, (i) => (i === k ? 'label' : 'blank'));
  const { w, pixels } = assemble(only.recipe, pose, only.catalogue).buffer;
  let [left, top] = [Infinity, Infinity];
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] === 0) continue;
    left = Math.min(left, i % w);
    top = Math.min(top, (i - (i % w)) / w);
  }
  if (left === Infinity) return [0, 0];
  const extent = drawnExtent(frame);
  return [left - (extent[0] + frame.anchor[0]), top - (extent[1] + frame.anchor[1])];
}

/**
 * What each eye, limb and feature part of a recipe shows in one picture. `top` is the recipe's label picture
 * (numberedCopy with every part as 'label': each pixel says which part is drawn last there, so is the one seen).
 * `bottom`, when given, is the same picture with the parts stacked in reverse (which part is drawn first there), and
 * `finished`, when given, the pixels of the finished picture (compose) of the same recipe and pose.
 * For each part in the eyes slot, a limb slot (LIMB_SLOTS) or a feature slot (FEATURE_SLOTS) whose frame for this pose the
 * part holds (frameShownIn; a part without it is left out: its `frame:` gap names it): `drawn`, the pixels that frame
 * draws, and `span`, the longer side of the box round them; `shown`, how many pixels of the picture are its own.
 * A feature also has `stands`, the pixels by which it stands out: those that lie where no other part is drawn at all
 * (with `bottom`: there it makes the silhouette) and, with `finished`, those over another part in a colour ramp (rampOf)
 * that no part beside the feature shows: a pale shell on the hide stands out, a horn of the hide's own colour laid flat
 * on the head does not.
 * A limb also has `reach`, the longer side of the box round its largest piece still showing (pieces joined side to side
 * or corner to corner), 0 when nothing shows; and `touch`, for each other limb whose showing pixels lie edge to edge with
 * its own, the number of such pixel pairs: with `finished`, only the pairs whose two pixels have the same value in the
 * finished picture, where nothing but the player's guess tells the two limbs apart.
 * An eye has `pieces`: for each separate piece its frame draws (each eye of a part that draws several), `drawn` and
 * `shown`. `cache` is numberedCopy's; the place a frame of several pieces lands is read once for each head, torso, pose
 * and shift (landedAt).
 * Against rest (the pose measures, MEASURED), for an eye and a limb whose part holds the frame it shows at rest:
 * `restDrawn`, the pixels that frame draws (a limb also `restSpan`, the longer side of the box round them). An eye also has `shut` (the pose is SHUT_POSE), `eyes` and `restEyes`, `lids`,
 * `lidSide`, `restSide` and `framePieces` (eyesAgainstRest), and in SHUT_POSE with `finished`, `lid`: how clearly its closed eye shows
 * (lidContrast, by `differ`: how two pixel values of the finished picture differ; valuesDiffer when not given).
 */
export function partViews(recipe, pose, catalogue, top, bottom, finished, cache = new Map(), differ = valuesDiffer) {
  const { w, h, pixels } = top;
  const views = [];
  /** 1 an eye, 2 a limb, 3 a feature, by label. */
  const sort = new Uint8Array(recipe.parts.length + LABEL_BASE);
  const viewOf = new Array(recipe.parts.length + LABEL_BASE);
  recipe.parts.forEach((rp, k) => {
    const kind = rp.slot === 'eyes' ? 1 : LIMB_SLOTS.includes(rp.slot) ? 2 : FEATURE_SLOTS.includes(rp.slot) ? 3 : 0;
    const part = catalogue.parts.get(rp.partId);
    if (part === undefined || kind === 0) return;
    const { name, frame } = frameShownIn(part, rp, recipe, pose, catalogue);
    if (frame === undefined) return;
    const view = { k, slot: rp.slot, index: rp.index, partId: rp.partId, frame: name, drawn: drawnIn(frame), span: frameShape(frame).span, shown: 0 };
    if (kind === 3) Object.assign(view, { stands: 0, over: [], beside: 0 });
    if (kind === 2) Object.assign(view, { reach: 0, touch: new Map() });
    // against rest: the frame the part shows at rest, when it holds one
    const rest = kind === 3 ? undefined : frameShownIn(part, rp, recipe, 'rest', catalogue).frame;
    if (rest !== undefined) {
      view.restDrawn = drawnIn(rest);
      if (kind === 2) view.restSpan = frameShape(rest).span;
      if (kind === 1) Object.assign(view, { shut: pose === SHUT_POSE, ...eyesAgainstRest(rest, frame) });
    }
    if (kind === 1 && pose === SHUT_POSE && finished !== undefined) view.own = [];
    sort[k + LABEL_BASE] = kind;
    viewOf[k + LABEL_BASE] = view;
    views.push(view);
  });
  if (views.length === 0) return views;
  const seen = new Uint8Array(pixels.length);
  const stack = [];
  for (let start = 0; start < pixels.length; start++) {
    const t = pixels[start];
    if (sort[t] === 0) continue;
    const view = viewOf[t];
    view.shown++;
    if (view.own !== undefined) view.own.push(start);
    if (sort[t] === 3) {
      // a feature: a pixel of it stands out where it is clear; one over another part is kept, with the colours beside the feature
      if (bottom !== undefined && bottom[start] === t) view.stands++;
      else view.over.push(start);
      if (finished !== undefined) {
        const x = start % w;
        for (const j of [x > 0 ? start - 1 : -1, x < w - 1 ? start + 1 : -1, start - w, start + w]) {
          if (j >= 0 && j < pixels.length && pixels[j] !== 0 && pixels[j] !== t) view.beside |= 1 << rampOf(finished[j]);
        }
      }
    }
    if (sort[t] !== 2 || seen[start] === 1) continue;
    // a limb: this piece of it, and what it touches
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    seen[start] = 1;
    stack.push(start);
    while (stack.length > 0) {
      const i = stack.pop();
      const x = i % w;
      const y = (i - x) / w;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const j = i + dy * w + dx;
          if ((dx === 0 && dy === 0) || nx < 0 || nx >= w || j < 0 || j >= pixels.length) continue;
          const u = pixels[j];
          if (u === t) { if (seen[j] === 0) { seen[j] = 1; stack.push(j); } continue; }
          // edge to edge with another limb: each pair is met once from each side, so count it from one
          if ((dx === 0) !== (dy === 0) && sort[u] === 2 && u > t && (finished === undefined || finished[i] === finished[j])) {
            view.touch.set(u - LABEL_BASE, (view.touch.get(u - LABEL_BASE) ?? 0) + 1);
            viewOf[u].touch.set(t - LABEL_BASE, (viewOf[u].touch.get(t - LABEL_BASE) ?? 0) + 1);
          }
        }
      }
    }
    view.reach = Math.max(view.reach, x1 - x0 + 1, y1 - y0 + 1);
  }
  // A feature's pixel over another part stands out when it is in a colour ramp no part beside the feature shows.
  for (const view of views) {
    if (view.over === undefined) continue;
    if (finished !== undefined) for (const i of view.over) if ((view.beside & (1 << rampOf(finished[i]))) === 0) view.stands++;
    delete view.over;
    delete view.beside;
  }
  // Each eye by piece: a frame of one piece is the whole part; a frame of several is read piece by piece where it landed.
  for (const view of views) {
    if (view.slot !== 'eyes') continue;
    if (view.own !== undefined) {
      view.lid = lidContrast(view.own, w, h, finished, differ);
      delete view.own;
    }
    const rp = recipe.parts[view.k];
    const frame = catalogue.parts.get(rp.partId).frames[view.frame];
    const { pieces } = frameShape(frame);
    if (pieces.length <= 1) { view.pieces = [{ drawn: view.drawn, shown: view.shown }]; continue; }
    const host = (slot) => recipe.parts.find((p) => p.slot === slot)?.partId ?? '';
    const key = `origin:${recipe.scaffoldId}|${pose}|${recipe.shift.head}|${recipe.legs}|${recipe.eyes}|${host('torso')}|${host('head')}|${rp.partId}|${rp.index}|${rp.at?.host ?? ''}`;
    let origin = cache.get(key);
    if (origin === undefined) { origin = landedAt(recipe, view.k, pose, catalogue, cache, frame); cache.set(key, origin); }
    view.pieces = pieces.map((piece) => {
      let shown = 0;
      for (const i of piece) {
        const x = origin[0] + (i % frame.w);
        const y = origin[1] + (i - (i % frame.w)) / frame.w;
        if (x >= 0 && x < w && y >= 0 && y < h && pixels[y * w + x] === view.k + LABEL_BASE) shown++;
      }
      return { drawn: piece.length, shown };
    });
  }
  return views;
}

/**
 * What the part counting checks find in one picture, from its views (partViews) at the picture's tier.
 * `eyes`: each piece of an eye part (each eye it draws) that shows fewer than half its pixels, rounded up: the rest lies
 * under another part, or off the canvas. An eye is small, and it reads as an eye by its whole shape (the dark of it, its
 * highlight, its rim); half of one is a mark on the face. A closed frame is held to the same measure, so a lid must show
 * too. `piece` counts from 1 among `pieces`.
 * `limbs`: each limb whose largest piece still showing is shorter than `LIMB_REACH` at this tier (or than half the limb's
 * own length, when that is less: a short limb with its top under the body is still that limb): however many pixels show,
 * no piece of it is long enough to read as a limb.
 * `merged`: each limb not covered whose showing piece lies edge to edge with one other limb of its sort (leg with leg,
 * wing with wing) at as many places as the piece is long (the places partViews counts: with a finished picture, those
 * in one colour): all the way along it there is no gap and no shade between them, so the two read as one thicker limb.
 * A pair is listed once, under the limb with the shorter piece.
 * And the pose measures (MEASURED), for the views that carry a rest frame (partViews):
 * `undrawn`: each limb whose frame draws under a quarter of its rest frame's pixels (UNDRAWN_SHARE, UNDRAWN_REST) and is
 * shorter than a limb must show (the least length, or half its rest frame's where that is less), or draws under a
 * tenth of them (UNDRAWN_TRACE) at any length, and
 * each eye part that, in a pose its eyes are open in, draws fewer eyes than at rest.
 * `lidMissing` and `lidAcross`: each eye part that when shut draws fewer lid marks than it has eyes at rest; it is
 * `lidAcross` when its longest lid mark is as long as the eyes at rest are spread, less a pixel (one lid across them).
 * `lidUnseen`: each eye part that when shut draws a lid and shows it, with no mark differing by LID_CONTRAST from the
 * pixels round it.
 */
export function countFindings(views, tier) {
  const least = LIMB_REACH * TIER_SCALE[tier];
  const found = { eyes: [], limbs: [], merged: [], undrawn: [], lidMissing: [], lidAcross: [], lidUnseen: [] };
  const needOf = (v) => Math.min(least, Math.ceil(v.span / 2));
  const covered = (v) => v.reach < needOf(v);
  const byK = new Map(views.map((v) => [v.k, v]));
  for (const v of views) {
    if (v.slot === 'eyes') {
      v.pieces.forEach((piece, at) => {
        const needed = Math.ceil(piece.drawn / 2);
        if (piece.shown < needed) found.eyes.push({ partId: v.partId, index: v.index, piece: at + 1, pieces: v.pieces.length, shown: piece.shown, drawn: piece.drawn, needed });
      });
      if (v.restEyes === undefined) continue;
      const eye = { slot: v.slot, index: v.index, partId: v.partId, frame: v.frame };
      if (!v.shut) {
        if (v.eyes < v.restEyes) found.undrawn.push({ ...eye, drawn: v.drawn, restDrawn: v.restDrawn, eyes: v.eyes, restEyes: v.restEyes });
        continue;
      }
      if (v.lids < v.restEyes) {
        const across = v.lids > 0 && v.restEyes > 1 && v.lidSide >= v.restSide - 1;
        (across ? found.lidAcross : found.lidMissing).push({ ...eye, lids: v.lids, restEyes: v.restEyes, lidSide: v.lidSide, restSide: v.restSide, drawn: v.drawn, framePieces: v.framePieces });
      }
      if (v.lid !== undefined && v.lids > 0 && v.shown > 0 && v.lid < LID_CONTRAST) found.lidUnseen.push({ ...eye, contrast: Math.floor(v.lid), needed: LID_CONTRAST });
      continue;
    }
    if (!LIMB_SLOTS.includes(v.slot)) continue;
    if (v.restDrawn !== undefined && v.restDrawn >= UNDRAWN_REST && (v.drawn * UNDRAWN_TRACE < v.restDrawn || (v.drawn * UNDRAWN_SHARE < v.restDrawn && v.span < Math.min(least, Math.ceil(v.restSpan / 2))))) {
      found.undrawn.push({ slot: v.slot, index: v.index, partId: v.partId, frame: v.frame, drawn: v.drawn, restDrawn: v.restDrawn });
    }
    if (covered(v)) {
      found.limbs.push({ slot: v.slot, index: v.index, partId: v.partId, reach: v.reach, needed: needOf(v), shown: v.shown, drawn: v.drawn });
      continue;
    }
    for (const [k, touch] of v.touch) {
      const other = byK.get(k);
      if (!sameSortOfLimb(v.slot, other.slot) || touch < v.reach) continue;
      // the other limb's piece is merged into this one just as well: the pair goes under the shorter piece, then the earlier part
      const mutual = !covered(other) && touch >= other.reach;
      if (mutual && (other.reach < v.reach || (other.reach === v.reach && other.k < v.k))) continue;
      found.merged.push({ slot: v.slot, index: v.index, partId: v.partId, withSlot: other.slot, withIndex: other.index, touch, reach: v.reach });
    }
  }
  return found;
}

/**
 * The poses in which a silhouette shows fewer limb tips than at rest, from each pose's tip lengths (silhouetteTips at the
 * least length `TIP_SHORT` allows). Like is counted with like, twice: the tips of full length (`least` pixels), and all
 * the tips counted (two thirds as long and more). A pose is listed only when it shows fewer by both counts: a tip that
 * only shortened across the least length changes one count and not the other, and a limb that is gone changes both.
 * Each listing gives the pose, its full-length tips and rest's.
 */
export function fewerTipPoses(lengthsByPose, least) {
  const count = (lengths) => ({ long: lengths.filter((length) => length >= least).length, all: lengths.length });
  if (!lengthsByPose.has('rest')) return [];
  const rest = count(lengthsByPose.get('rest'));
  const fewer = [];
  for (const [pose, lengths] of lengthsByPose) {
    const here = count(lengths);
    if (here.long < rest.long && here.all < rest.all) fewer.push({ pose, tips: here.long, rest: rest.long, allTips: here.all, allRest: rest.all });
  }
  return fewer;
}

/**
 * The separate tips a silhouette shows: the ends a player can count (legs, arms, claws, feelers, a tail), whichever part
 * drew them. Every drawn pixel of the picture is silhouette. From the pixel deepest inside it (farthest from the
 * background), every pixel gets its distance walked inside the silhouette: a step to a neighbour side by side counts 1,
 * a step corner to corner 1.5, so a walk is about as long whichever way it runs. A tip is a place where that distance
 * peaks; its length is how far the walk must come back from the peak before it meets a branch that goes farther (the
 * longest branch is measured back to the start), which for a limb is about its length beyond the body. Tips shorter
 * than `minLength` are not counted: a bump, a claw's notch. Two limbs drawn side by side with no gap between them are
 * one branch, and so one tip; a limb drawn across the body, inside the silhouette, is none. Returns the count, the pixel
 * index of each tip's peak and, beside it, each tip's length in pixels.
 * A picture that draws nothing has none; silhouette the walk never reaches (a detached piece) is not counted.
 */
export function silhouetteTips({ w, h, pixels }, minLength) {
  const n = w * h;
  // distance to the background, city-block, two passes; the canvas border is beside background
  const depth = new Int32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    depth[i] = pixels[i] === 0 ? 0 : Math.min(x > 0 ? depth[i - 1] : 0, y > 0 ? depth[i - w] : 0) + 1;
  }
  let core = -1;
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (pixels[i] !== 0) depth[i] = Math.min(depth[i], (x < w - 1 ? depth[i + 1] : 0) + 1, (y < h - 1 ? depth[i + w] : 0) + 1);
  }
  for (let i = 0; i < n; i++) if (depth[i] > 0 && (core < 0 || depth[i] > depth[core])) core = i;
  if (core < 0) return { count: 0, tips: [], lengths: [] };
  /** Calls `each` with every neighbour of pixel i inside the canvas, and whether it is corner to corner. */
  const around = (i, each) => {
    const x = i % w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = i + dy * w + dx;
      if ((dx !== 0 || dy !== 0) && x + dx >= 0 && x + dx < w && j >= 0 && j < n) each(j, dx !== 0 && dy !== 0);
    }
  };
  // The walk, in half pixels (2 side by side, 3 corner to corner): the nearest unsettled pixel is settled next, from a
  // list for each distance. `order` holds the reached pixels nearest first.
  const far = new Int32Array(n).fill(-1);
  const best = new Int32Array(n).fill(0x7fffffff);
  const order = [];
  const lists = [[core]];
  best[core] = 0;
  for (let d = 0; d < lists.length; d++) {
    const list = lists[d];
    if (list === undefined) continue;
    for (const i of list) {
      if (far[i] >= 0 || best[i] !== d) continue;
      far[i] = d;
      order.push(i);
      around(i, (j, corner) => {
        const next = d + (corner ? 3 : 2);
        if (pixels[j] === 0 || far[j] >= 0 || next >= best[j]) return;
        best[j] = next;
        (lists[next] ??= []).push(j);
      });
    }
  }
  // Walked backwards (farthest first), each pixel joins the branches already met beside it; where two branches meet,
  // the one whose peak is nearer ends there.
  const root = new Int32Array(n).fill(-1);
  const find = (i) => { while (root[i] !== i) { root[i] = root[root[i]]; i = root[i]; } return i; };
  const peak = new Int32Array(n);
  const tips = [];
  const lengths = [];
  const tip = (at, halves) => { if (halves >= minLength * 2) { tips.push(at); lengths.push(halves / 2); } };
  for (let q = order.length - 1; q >= 0; q--) {
    const i = order[q];
    root[i] = i;
    peak[i] = i;
    around(i, (j) => {
      if (root[j] < 0) return;
      const a = find(i);
      const b = find(j);
      if (a === b) return;
      const [keep, end] = far[peak[a]] >= far[peak[b]] ? [a, b] : [b, a];
      tip(peak[end], far[peak[end]] - far[i]);
      root[end] = keep;
    });
  }
  tip(peak[find(core)], far[peak[find(core)]]);
  return { count: tips.length, tips, lengths };
}

/** For an unfinished picture: a drawn pixel on the border or next to it, where the finished picture's outline would touch the edge. */
function nearEdge({ w, h, pixels }) {
  for (let x = 0; x < w; x++) for (const y of [0, 1, h - 2, h - 1]) if (pixels[y * w + x] !== 0) return true;
  for (let y = 0; y < h; y++) for (const x of [0, 1, w - 2, w - 1]) if (pixels[y * w + x] !== 0) return true;
  return false;
}

function touchesEdge({ w, h, pixels }) {
  for (let x = 0; x < w; x++) if (pixels[x] !== 0 || pixels[(h - 1) * w + x] !== 0) return true;
  for (let y = 0; y < h; y++) if (pixels[y * w] !== 0 || pixels[y * w + w - 1] !== 0) return true;
  return false;
}

/** The drawn (non-zero) extent of a frame, relative to its anchor: [left, top, right, bottom], or null when it draws nothing. */
function drawnExtent(frame) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < frame.pixels.length; i++) {
    if (frame.pixels[i] === 0) continue;
    const x = i % frame.w;
    const y = (i - x) / frame.w;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 < 0) return null;
  return [x0 - frame.anchor[0], y0 - frame.anchor[1], x1 - frame.anchor[0], y1 - frame.anchor[1]];
}

// ---- A named species on a scaffold of its own (kind `<key>`): what its pack is held to. ----

/**
 * The poses a scaffold of this template needs: the motion kit's list for that body (@cf/motion TEMPLATES, the one table
 * of pose lists by template: a gastropod never winds up or strikes, a plant is disturbed, harvested and grows); for a
 * template the kit does not name, the seven of REQUIRED_POSES.
 */
const posesOfTemplate = (template) => (Object.hasOwn(TEMPLATES, template) ? TEMPLATES[template].requiredPoses : REQUIRED_POSES);

/** The named species drawn on a scaffold (`<family>/<key>/<tier>`), or undefined for a generated scaffold. */
function speciesOfScaffold(catalogue, scaffold) {
  const s = catalogue.species.get(scaffold.id.split('/')[1]);
  return s !== undefined && s.family === scaffold.family && s.tier === scaffold.tier ? s : undefined;
}

/** The poses a scaffold lacks, as one problem line, or none: a species scaffold is held to its template's poses, any other to the seven. */
function missingPoses(catalogue, scaffold) {
  const species = speciesOfScaffold(catalogue, scaffold);
  const needed = species === undefined ? REQUIRED_POSES : posesOfTemplate(species.template);
  const missing = needed.filter((p) => !Object.hasOwn(scaffold.poses, p));
  if (missing.length === 0) return [];
  const why = species === undefined ? '' : ` (species ${species.key}, template ${species.template}, needs ${needed.join(', ')})`;
  return [`scaffold ${scaffold.id}: missing pose ${missing.join(', ')}${why}`];
}

/**
 * The attach points a species' own torso or head needs: those the parts planSpeciesParts asks for hang from. Torso: `head`
 * when it has one, `tail` when it has one, its legs, `wing` once the pack holds a wing of its own, `back` once it holds a
 * back part or a body feature of its own, and with no head the eyes (`eye0` and up). Head: its eyes, and `feature` once
 * the pack holds a head feature of its own; the head of a species with no head is asked for by nothing and needs none.
 */
function speciesPoints(catalogue, species, part) {
  const holds = (slot) => catalogue.parts.has(`${species.family}/${slot}/${species.key}/${species.tier}/v0`);
  const eyes = HEAD_POINTS.slice(0, species.eyes);
  if (part.slot === 'head') return species.head ? [...eyes, ...(holds('headFeature') ? ['feature'] : [])] : [];
  if (part.slot !== 'torso') return [];
  return [
    ...(species.head ? ['head'] : []),
    ...(species.tail ? ['tail'] : []),
    ...(holds('farWings') || holds('nearWings') ? ['wing'] : []),
    ...(holds('back') || holds('bodyFeature') ? ['back'] : []),
    ...speciesLegPoints(species.legs),
    ...(species.head ? [] : eyes),
  ];
}

/** Whether a wing or body feature is a species' own: kind `<key>` of a species of its family and tier, which asks for it (planSpeciesParts). */
const isSpeciesOwnPart = (catalogue, part) => {
  const s = catalogue.species.get(part.kind);
  return (part.slot === 'farWings' || part.slot === 'nearWings' || part.slot === 'bodyFeature') && s !== undefined && s.family === part.family && s.tier === part.tier;
};

/** A head or head feature named for a species with no head (`head=0`): nothing asks for it. One line per such part. */
function headlessParts(catalogue) {
  const lines = [];
  for (const part of catalogue.parts.values()) {
    if (part.slot !== 'head' && part.slot !== 'headFeature') continue;
    const s = catalogue.species.get(part.kind);
    if (s === undefined || s.family !== part.family || s.tier !== part.tier || s.head) continue;
    lines.push(`part ${part.id}: no creature asks for it: species ${s.key} has no head (head=0)`);
  }
  return lines;
}

/**
 * Every family the generator makes creatures of, whatever the pack holds: the fauna families a body gene routes to
 * (GENERATED_TORSOS, from routeBody) and the family of each kingdom outside fauna (resolveBody: the kingdom's own name).
 * A seed can ask for a creature of any of these at any size, and compose throws where the stand-in is missing.
 */
const GENERATED_FAMILIES = new Set([
  ...[...GENERATED_TORSOS].map((id) => id.split('/')[0]),
  ...['flora', 'fungi', 'microbe'].map((kingdom) => resolveBody({ kingdom }, () => 0).family),
]);

/**
 * The sizes a family needs a stand-in (fallback) at. A family that holds only species (the generator makes no creature
 * of it, GENERATED_FAMILIES, and it has a species) needs one at each size it uses: the sizes of its species, its
 * scaffolds and its parts. `species` names the species of that size. Any other family needs one at every size the pack
 * has parts or scaffolds for (`packTiers`), with `species` null.
 */
function standInTiers(catalogue, family, packTiers) {
  const species = [...catalogue.species.values()].filter((s) => s.family === family);
  if (GENERATED_FAMILIES.has(family) || species.length === 0) return packTiers.map((tier) => ({ tier, species: null }));
  const things = [...catalogue.scaffolds.values(), ...catalogue.parts.values()].filter((x) => x.family === family);
  const used = new Set([...species, ...things].map((x) => x.tier));
  return packTiers.filter((tier) => used.has(tier)).map((tier) => ({ tier, species: species.filter((s) => s.tier === tier).map((s) => s.key) }));
}

// ---- End of the named species block. ----

/**
 * Fallback problems: a fallback whose frame, anchored at the canvas centre or at the origin of a scaffold of its family
 * and tier (where compose draws it), does not fit its tier's canvas with a pixel to spare for the outline; and each
 * family present in the pack that has no fallback at a tier it needs one at (standInTiers).
 */
function fallbackProblems(catalogue) {
  const problems = [];
  for (const [key, id] of catalogue.fallbacks) {
    const [family, tier] = key.split('/');
    const [w, h] = TIER_SIZE[tier];
    const extent = drawnExtent(catalogue.parts.get(id).frames['rest']);
    const fits = ([x, y]) => extent === null || (x + extent[0] >= 1 && y + extent[1] >= 1 && x + extent[2] <= w - 2 && y + extent[3] <= h - 2);
    if (!fits([w >> 1, h >> 1])) problems.push(`fallback ${family} ${tier}: part ${id} does not fit the ${w}x${h} canvas when centred`);
    for (const scaffold of catalogue.scaffolds.values()) {
      if (scaffold.family === family && scaffold.tier === tier && !fits(scaffold.origin)) {
        problems.push(`fallback ${family} ${tier}: part ${id} does not fit the ${w}x${h} canvas at the origin of scaffold ${scaffold.id}`);
      }
    }
  }
  const things = [...catalogue.parts.values(), ...catalogue.scaffolds.values()];
  const tiers = Object.keys(TIER_SIZE).filter((t) => things.some((x) => x.tier === t));
  const families = [...new Set([...things.map((x) => x.family), ...[...catalogue.fallbacks.keys()].map((k) => k.split('/')[0])])];
  for (const family of families) {
    for (const { tier, species } of standInTiers(catalogue, family, tiers)) {
      if (catalogue.fallbacks.has(fallbackKey(family, tier))) continue;
      problems.push(`family ${family} has no fallback at ${tier}${species === null ? '' : ` (it holds only species, and needs one stand-in at each size it uses; at this one: ${species.join(', ') || 'no species, only parts'})`}`);
    }
  }
  return problems;
}

/** Per spot value (1-15) in a `spots` layer, the number of 4-connected blobs of that value; [value, blobs] for each value in more than one. */
function splitSpots(layer, w) {
  const seen = new Uint8Array(layer.length);
  const blobs = new Array(16).fill(0);
  const stack = [];
  for (let start = 0; start < layer.length; start++) {
    const v = layer[start];
    if (v === 0 || seen[start] === 1) continue;
    blobs[v]++;
    seen[start] = 1;
    stack.push(start);
    while (stack.length > 0) {
      const i = stack.pop();
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= layer.length || seen[j] === 1 || layer[j] !== v) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
  }
  return blobs.flatMap((n, v) => (n > 1 ? [[v, n]] : []));
}

/** Layer problems of one frame: layer pixels where the frame draws no ramp value (1-12), and spot values split into several blobs. */
function layerProblems(where, frame) {
  const problems = [];
  const layers = frame.layers ?? {};
  for (const name of LAYER_NAMES) {
    if (!Object.hasOwn(layers, name)) continue;
    const layer = layers[name];
    let outside = 0;
    for (let i = 0; i < layer.length; i++) if (layer[i] !== 0 && !inRamp(frame.pixels[i])) outside++;
    if (outside > 0) problems.push(`${where}: layer ${name} has ${outside} pixels outside the drawn area`);
    if (name === 'spots') for (const [v, n] of splitSpots(layer, frame.w)) problems.push(`${where}: spot value ${v} is in ${n} blobs`);
  }
  return problems;
}

/** The eye count given where the entry of a slot other than `eyes` is looked up: only an eyes entry carries one, so it is never read. */
const NO_EYE_COUNT = 0;
/** The limbs a creature with `legs` legs draws on each side: far n >> 1, near the rest (as buildRecipe splits them). */
const sideCount = (slot, legs) => (slot === 'farLimbs' ? legs >> 1 : legs - (legs >> 1));
/** The plain leg attach points a creature with `legs` legs hangs its legs from. */
const speciesLegPoints = (legs) => [...Array.from({ length: sideCount('farLimbs', legs) }, (_, i) => `far${i}`), ...Array.from({ length: sideCount('nearLimbs', legs) }, (_, i) => `near${i}`)];

/**
 * Every `marks:<part id>:<frame>` gap a scaffold's creatures can meet, read from the catalogue without composing: for
 * each mark slot, leg count, index the slot has at that count and pose, the frame each part the composer could ask
 * for there would show (poseEntryFor, frameNameFor), when that frame has no layer serving some pattern. The parts are
 * those of the scaffold's family, tier and slot: the torso of its own kind, heads h0 to h9, tails t0 to t6, limbs
 * of the leg role at that index, or the shared leg when the pack has no v0 of that role on that side, a winged build's
 * flippers (at no legs), and its wings or a four-legged build's sails. No species part is
 * among them: a species key is never a head or tail kind (the parser refuses it) nor a torso type (a structure error).
 */
function marksGapsOf(catalogue, scaffold, torsoKind) {
  const found = new Set();
  const own = [...catalogue.parts.values()].filter((p) => p.family === scaffold.family && p.tier === scaffold.tier);
  const roleHeld = (slot, kind) => own.some((p) => p.slot === slot && p.kind === kind && p.variant === 0);
  const unserved = new Map();
  const lacksLayer = (frame) => {
    let lacks = unserved.get(frame);
    if (lacks === undefined) {
      lacks = PATTERN_NAMES.slice(1).some((pattern) => paintMarks(frame, pattern, 2, 0, []) === null);
      unserved.set(frame, lacks);
    }
    return lacks;
  };
  // A wing slot's kinds by index: a winged torso type's WING_KINDS (`<wing>-<torso type>`); any other four-legged torso
  // type's sails in nearWings at index 0 (its own `sails-<torso type>` when the pack holds it at v0, else the shared `sails`).
  const winged = scaffold.family === 'quadruped' && Object.hasOwn(WING_KINDS, torsoKind) ? WING_KINDS[torsoKind] : undefined;
  const wingKinds = (slot) => scaffold.family !== 'quadruped' ? []
    : winged !== undefined ? winged.map((wing) => `${wing}-${torsoKind}`)
      : slot === 'nearWings' ? [roleHeld(slot, `sails-${torsoKind}`) ? `sails-${torsoKind}` : 'sails'] : [];
  // A winged build in water has no legs but two flippers at near-limb indexes 0 and 1: its own `flipper-<torso type>`
  // when the pack holds it at v0, else the shared `flipper`.
  const flipper = winged === undefined ? null : roleHeld('nearLimbs', `flipper-${torsoKind}`) ? `flipper-${torsoKind}` : 'flipper';
  for (const slot of MARK_SLOTS) {
    const limb = slot === 'farLimbs' || slot === 'nearLimbs';
    const wing = slot === 'farWings' || slot === 'nearWings';
    const wings = wing ? wingKinds(slot) : [];
    for (const legs of LIMB_COUNTS) {
      const flippers = limb && legs === 0 && slot === 'nearLimbs' && flipper !== null;
      const indexes = flippers ? 2 : limb ? sideCount(slot, legs) : wing ? wings.length : 1;
      for (let index = 0; index < indexes; index++) {
        const role = limb ? limbKind(index, legs) : '';
        // a build's own legs (`<role>-<torso type>`) are drawn in place of the shared role
        const kinds = flippers ? [flipper] : !limb ? null : roleHeld(slot, `${role}-${torsoKind}`) ? [`${role}-${torsoKind}`] : roleHeld(slot, role) ? [role] : [role, 'leg'];
        const parts = own.filter((p) => p.slot === slot && (
          slot === 'torso' ? p.kind === torsoKind
            : slot === 'head' ? /^h\d$/.test(p.kind)
              : slot === 'tail' ? /^t[0-6]$/.test(p.kind)
                : wing ? p.kind === wings[index]
                  : kinds !== null && kinds.includes(p.kind)));
        if (parts.length === 0) continue;
        for (const pose of Object.values(scaffold.poses)) {
          const entry = poseEntryFor(pose.entries, slot, index, legs, NO_EYE_COUNT);
          for (const part of parts) {
            const name = frameNameFor(part, entry);
            if (Object.hasOwn(part.frames, name) && lacksLayer(part.frames[name])) found.add(`marks:${part.id}:${name}`);
          }
        }
      }
    }
  }
  return found;
}

/**
 * Problems a reader can see without composing: attach points (a generated torso needs its family's points and its wing
 * points, see TORSO_POINTS_BY_FAMILY; head kind hN needs `feature` once the pack has a head
 * feature drawn for it, kind `<feature>-hN`, of its family and tier; a torso's leg-count names and a head's or torso's
 * eye-count names must be ones the composer can ask for; a species torso and head need only the points the species uses), layers, the palette's iris ramps (some
 * but not all eleven), species (a key that is a torso type, a ramp the palette lacks; its iris is `<key>-iris` when present, else `iris<n>`), the bone ramp (`bone`, or a species' `<key>-bone`) when a part draws bone values, poses and their leg-count
 * and eye-count entries, contact points, fallbacks.
 */
function structureProblems(catalogue) {
  const problems = [];
  /** The eye points a head part needs: its family's eye count of them (two for the eyeless head's pits, when it has any). */
  const headEyePoints = (part) => {
    const eyes = EYES_BY_FAMILY.get(part.family)?.eyes ?? HEAD_POINTS.length;
    return HEAD_POINTS.slice(0, part.kind === `h${EYELESS_HEAD}` ? Math.min(2, eyes) : eyes);
  };
  const fallbackParts = new Set(catalogue.fallbacks.values());
  const featured = new Set([...catalogue.parts.values()].filter((p) => p.slot === 'headFeature' && p.kind.includes('-')).map((p) => `${p.family}/${p.tier}/${p.kind.slice(p.kind.lastIndexOf('-') + 1)}`));
  const wingParts = new Set([...catalogue.parts.values()].filter((p) => p.slot === 'farWings' || p.slot === 'nearWings').map((p) => `${p.family}/${p.tier}/${p.kind}`));
  /**
   * The points a generated torso needs: its family's (TORSO_POINTS_BY_FAMILY; the four-legged set for a family not
   * listed there), then `wing` and `wing1` once the pack holds its wings.
   */
  const torsoPoints = (part) => [
    ...(TORSO_POINTS_BY_FAMILY[part.family] ?? TORSO_POINTS_BY_FAMILY.quadruped),
    ...(wingParts.has(`${part.family}/${part.tier}/wing-${part.kind}`) ? ['wing'] : []),
    ...(wingParts.has(`${part.family}/${part.tier}/hindwing-${part.kind}`) ? ['wing1'] : []),
  ];
  for (const part of catalogue.parts.values()) {
    const frames = Object.keys(part.frames);
    if (!MARK_SLOTS.includes(part.slot) && frames.some((name) => part.frames[name].layers !== undefined)) problems.push(`part ${part.id}: layers on a slot that takes no marks`);
    for (const name of frames) problems.push(...layerProblems(`part ${part.id} frame ${name}`, part.frames[name]));
    if (part.slot === 'torso' || part.slot === 'head') {
      for (const name of frames) {
        for (const point of Object.keys(part.frames[name].attach)) {
          if (EYE_COUNT_NAME.test(point)) {
            if (!EYE_COUNT_POINTS.has(point)) problems.push(`part ${part.id} frame ${name}: attach point ${point} is for an eye count that never uses it`);
            continue;
          }
          if (part.slot !== 'torso' || !/_\d+$/.test(point) || LEG_COUNT_POINTS.has(point)) continue;
          if (/^(far|near)\d+_\d+$/.test(point)) problems.push(`part ${part.id} frame ${name}: attach point ${point} is for a leg count that never uses it`);
          else problems.push(`part ${part.id} frame ${name}: attach point ${point} is never used: only far<i>_<n> and near<i>_<n> take a leg count`);
        }
      }
    }
    // A head needs the eye points its family hangs from a head (EYES_BY_FAMILY; all eight for a family not listed there),
    // and the eyeless head none: it carries two pits on eye0 and eye1 where its family has eye points.
    // Only the plain leg and eye points are required: they are the fallback.
    // A species torso and head need only the points the species uses (speciesPoints).
    const species = isSpeciesPart(catalogue, part) ? catalogue.species.get(part.kind) : undefined;
    const feature = part.slot === 'head' && featured.has(`${part.family}/${part.tier}/${part.kind}`) ? ['feature'] : [];
    const required = species !== undefined
      ? speciesPoints(catalogue, species, part)
      : part.slot === 'torso' && !fallbackParts.has(part.id) ? torsoPoints(part) : part.slot === 'head' ? [...headEyePoints(part), ...feature] : [];
    if (required.length === 0) continue;
    for (const name of frames) {
      const missing = required.filter((p) => !Object.hasOwn(part.frames[name].attach, p));
      if (missing.length > 0) problems.push(`part ${part.id} frame ${name}: missing attach point ${missing.join(', ')}`);
    }
  }
  // A palette with none of the iris ramps is the old format (information, see checkPack). With some, every one of the
  // eleven must be there: a missing one would draw every creature of its theme with a black iris.
  if (IRIS_RAMPS.some((name) => Object.hasOwn(catalogue.palette.ramps, name))) {
    for (const name of IRIS_RAMPS) if (!Object.hasOwn(catalogue.palette.ramps, name)) problems.push(`palette: missing iris ramp ${name}`);
  }
  // Bone: a ramp the palette needs only when a part draws bone values. A species' own parts (kind `<key>` or
  // `<role>-<key>`) are shown in `<key>-bone` when the palette holds it (speciesBoneRamp); every other part in `bone`.
  const hasRamp = (name) => Object.hasOwn(catalogue.palette.ramps, name);
  const speciesOwn = new Set();
  for (const species of catalogue.species.values()) {
    if (GENERATED_TORSOS.has(`${species.family}/${species.key}`)) problems.push(`species ${species.key}: key is a torso type of ${species.family}`);
    // The iris: the species' own `<key>-iris` when the palette holds it, else `iris<n>` (speciesIrisRamp).
    for (const ramp of [species.key, `${species.key}-accent`, `${species.key}-under`, speciesIrisRamp(species.key, species.iris, catalogue)]) {
      if (!hasRamp(ramp)) problems.push(`species ${species.key}: palette has no ramp ${ramp}`);
    }
    const drawn = planSpeciesParts(species, catalogue).parts.map((rp) => catalogue.parts.get(rp.partId));
    for (const part of drawn) if (part.kind === species.key || part.kind.endsWith(`-${species.key}`)) speciesOwn.add(part.id);
    const boned = drawn.find(drawsBone);
    const ramp = speciesBoneRamp(species.key, catalogue);
    if (boned !== undefined && !hasRamp(ramp)) {
      problems.push(`species ${species.key}: palette has no ramp ${ramp}: part ${boned.id} draws bone values (${BONE_CHARS}), which would show black; add 'ramp ${BONE_RAMP} <four colour numbers, dark to light>' or 'ramp ${species.key}-bone ...'`);
    }
  }
  const boned = [...catalogue.parts.values()].filter((part) => !speciesOwn.has(part.id) && drawsBone(part));
  if (boned.length > 0 && !hasRamp(BONE_RAMP)) {
    problems.push(`palette: no ramp ${BONE_RAMP}: ${boned.length === 1 ? '1 part draws' : `${boned.length} parts draw`} bone values (${BONE_CHARS}), which would show black, e.g. part ${boned[0].id}; add 'ramp ${BONE_RAMP} <four colour numbers, dark to light>'`);
  }
  for (const scaffold of catalogue.scaffolds.values()) {
    problems.push(...missingPoses(catalogue, scaffold));
    for (const [poseId, pose] of Object.entries(scaffold.poses)) {
      for (const e of pose.entries) {
        // Only an eyes entry carries an eye count (the parser's rule).
        if (e.eyes !== undefined && e.index >= eyesDrawn(e.eyes)) problems.push(`scaffold ${scaffold.id} pose ${poseId}: entry eyes ${e.index} eyes=${e.eyes} is for an eye that count never draws`);
        if (e.legs === undefined || (e.slot !== 'farLimbs' && e.slot !== 'nearLimbs') || e.index < sideCount(e.slot, e.legs)) continue;
        problems.push(`scaffold ${scaffold.id} pose ${poseId}: entry ${e.slot} ${e.index} legs=${e.legs} is for a leg that count never draws`);
      }
    }
    if (Object.hasOwn(scaffold.poses, 'strike') && scaffold.poses['strike'].contact === undefined) {
      problems.push(`scaffold ${scaffold.id}: pose strike has no contact point`);
    }
  }
  problems.push(...fallbackProblems(catalogue));
  return problems;
}

/** The frame a part of a slot other than `eyes` shows in a pose, chosen by the composer's own rule (poseEntryFor, frameNameFor). */
function frameShown(scaffold, poseId, slot, index, legs, part) {
  return frameNameFor(part, poseEntryFor(scaffold.poses[poseId].entries, slot, index, legs, NO_EYE_COUNT));
}

/** Where part k of a recipe lands: the canvas position of its frame's pixel 0,0, read from its 'x' and 'y' coded pictures. */
export function frameOrigin(recipe, k, pose, catalogue, cache) {
  const at = (axis) => {
    const coded = numberedCopy(recipe, catalogue, cache, (i) => (i === k ? axis : 'blank'));
    const { w, pixels } = assemble(coded.recipe, pose, coded.catalogue).buffer;
    for (let i = 0; i < pixels.length; i++) if (pixels[i] !== 0) return (axis === 'x' ? i % w : (i - (i % w)) / w) - (pixels[i] - 1);
    return 0;
  };
  return [at('x'), at('y')];
}

/**
 * The neck rule (spec, section 5): where a head meets a torso, the pixels on each side of the join are within one shade
 * step of each other. Checked on the parts as drawn: before marks and skin, before the outline and shading. For each leg count,
 * each pose, each head and each of the nine head shifts, the torso alone (once per leg count and pose) and the head alone
 * are assembled at their real places (the head is placed on the torso, then the torso is left undrawn). A join pair is a
 * head pixel and a 4-adjacent torso pixel the head does not cover, both ramp values (1-12); it breaks the rule when their
 * shade steps (position in the ramp, so pixels of different ramps compare by position) differ by more than one.
 * `shifts` are the head shifts tried (a named species has none). Returns, per head id with a breach: { pixels: distinct
 * offending head pixels, counted in the head frame's own coordinates (frame, x, y); cases: the (pose, shift, leg count)
 * cases with a breach; example: the first breaching pair, each pixel in its own part's frame coordinates }.
 */
export function neckJoins(catalogue, scaffold, torsoId, headIds, legCounts, recipeFor, cache, shifts = HEAD_SHIFTS) {
  const found = new Map();
  const torsoPart = catalogue.parts.get(torsoId);
  for (const legs of legCounts) {
    const base = recipeFor(LIMB_COUNTS.indexOf(legs));
    const pairOf = (headId) => ({
      ...base,
      parts: [{ slot: 'torso', index: 0, partId: torsoId, source: 'own' }, { slot: 'head', index: 0, partId: headId, source: 'own' }],
      marking: { ...base.marking, pattern: 0 },
      skin: null,
    });
    for (const pose of Object.keys(scaffold.poses)) {
      const torsoOnly = numberedCopy(pairOf(headIds[0]), catalogue, cache, (k) => (k === 0 ? 'real' : 'blank'));
      const tp = assemble(torsoOnly.recipe, pose, torsoOnly.catalogue).buffer.pixels;
      let torsoAt;
      for (const headId of headIds) {
        const headPart = catalogue.parts.get(headId);
        const two = pairOf(headId);
        for (const shift of shifts) {
          const headOnly = numberedCopy({ ...two, shift }, catalogue, cache, (k) => (k === 0 ? 'blank' : 'real'));
          const { w, pixels: hp } = assemble(headOnly.recipe, pose, headOnly.catalogue).buffer;
          let headAt;
          let breach = false;
          for (let i = 0; i < hp.length; i++) {
            const hv = hp[i];
            if (!inRamp(hv)) continue;
            const x = i % w;
            for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
              if (j < 0 || j >= hp.length || hp[j] !== 0 || !inRamp(tp[j])) continue;
              if (Math.abs(shadeOf(hv) - shadeOf(tp[j])) <= 1) continue;
              breach = true;
              headAt ??= frameOrigin({ ...two, shift }, 1, pose, catalogue, cache);
              torsoAt ??= frameOrigin(two, 0, pose, catalogue, cache);
              const local = (k, [ox, oy]) => `${(k % w) - ox},${(k - (k % w)) / w - oy}`;
              const headFrame = frameShown(scaffold, pose, 'head', 0, legs, headPart);
              let entry = found.get(headId);
              if (entry === undefined) {
                entry = { pixels: new Set(), cases: 0, example: `head ${headFrame} ${local(i, headAt)} value ${hv} beside torso ${frameShown(scaffold, pose, 'torso', 0, legs, torsoPart)} ${local(j, torsoAt)} value ${tp[j]}` };
                found.set(headId, entry);
              }
              entry.pixels.add(`${headFrame} ${local(i, headAt)}`);
            }
          }
          if (breach) found.get(headId).cases++;
        }
      }
    }
  }
  return headIds.filter((id) => found.has(id)).map((id) => { const f = found.get(id); return { head: id, pixels: f.pixels.size, cases: f.cases, example: f.example }; });
}

/** The lists of a report that each scaffold's findings are added to, in catalogue order. */

// ---- Growth forms (family `growth`): what a generated plant, fungus or microbe is drawn from. ----
// The contract is written at the top of packages/art-recipe/src/growth.ts; this pass holds a pack to it. No creature
// check reads the growth family (withoutGrowth): its parts have no head, legs or seven poses, and no animal asks for them.

/** The catalogue without the growth family's parts, scaffolds and fallback lines: what every check of creatures reads. */
function withoutGrowth(catalogue) {
  const keep = (map) => new Map([...map].filter(([, x]) => x.family !== GROWTH_FAMILY));
  const fallbacks = new Map([...catalogue.fallbacks].filter(([key]) => key.split('/')[0] !== GROWTH_FAMILY));
  return { ...catalogue, parts: keep(catalogue.parts), scaffolds: keep(catalogue.scaffolds), fallbacks };
}

/** What each slot of a growth form holds, the values it is drawn in (first to last) and the ramp those show. */
const GROWTH_LAYERS = Object.freeze({
  torso: Object.freeze({ name: 'support', first: 9, last: 12, ramp: 'underside' }),
  bodyFeature: Object.freeze({ name: 'foliage', first: 1, last: 4, ramp: 'primary' }),
  back: Object.freeze({ name: 'mark stamp', first: 5, last: 8, ramp: 'accent' }),
});
const GROWTH_POSES = TEMPLATES[GROWTH_TEMPLATE].requiredPoses;
const MARK_SITE = /^mark(\d+)$/;

/**
 * What the growth pass finds in a pack: `problems`, each an error line; `forms`, the forms it holds (a form at a tier
 * counts once); `pictures`, the pictures composed. A pack with nothing of the growth family has none of any.
 *
 * Names: a part is a support (`torso`) or foliage (`bodyFeature`) of a known form at v0 or v1, or a mark stamp (`back`)
 * named fruit, flower or spore at v0; a scaffold is of a known form; the family takes no fallback line.
 * Drawing: each layer in its own values only (GROWTH_LAYERS), a `rest` frame, no mark layers.
 * A support frame: the point `back`, then mark sites numbered from `mark0` without a break, eight at most, and no other
 * point; every frame the same number of sites as `rest`, which is the frame the game counts them on.
 * A form at a tier: its scaffold with the plant's four poses; its support at v0 (without it the game draws the
 * fallback, whatever else the pack holds); foliage for each support, and no foliage without one. v0 alone is whole.
 * A tier with any form: the three mark stamps. The palette: the ramps a generated plant's colour genes name.
 * Then each form, tier and alternate is composed in every pose of its scaffold, bare and with each mark on every site:
 * no gap, nothing at the canvas edge, and the foliage and every stamp showing (HIDDEN_MIN pixels, or all it draws if
 * fewer): foliage or a site that lands off the canvas, or a stamp under another, is named. A support may lie wholly
 * under its foliage.
 */
export function growthFindings(catalogue) {
  const parts = [...catalogue.parts.values()].filter((p) => p.family === GROWTH_FAMILY);
  const scaffolds = [...catalogue.scaffolds.values()].filter((sc) => sc.family === GROWTH_FAMILY);
  const fallbacks = [...catalogue.fallbacks.keys()].filter((key) => key.split('/')[0] === GROWTH_FAMILY);
  const problems = [];
  let pictures = 0;
  for (const key of fallbacks) problems.push(`fallback ${GROWTH_FAMILY} ${key.split('/')[1]}: the growth family takes no fallback: a plant whose form is missing draws its kingdom's (flora, fungi, microbe)`);
  if (parts.length === 0 && scaffolds.length === 0) return { problems, forms: 0, pictures };

  const isForm = (name) => Object.hasOwn(GROWTH_FORMS, name);
  const formNames = Object.keys(GROWTH_FORMS).join(', ');
  const char = (v) => PIXEL_CHARS[v];
  /** The mark sites of a frame: how many are numbered from mark0 without a break, and every number it names. */
  const sitesOf = (frame) => {
    const named = Object.keys(frame.attach).map((n) => MARK_SITE.exec(n)).filter((m) => m !== null).map((m) => Number(m[1])).sort((a, b) => a - b);
    let run = 0;
    while (named.includes(run)) run++;
    return { run, named };
  };
  const forms = new Map(); // `<form>/<tier>` in the order first met
  const meet = (form, tier) => { if (!forms.has(`${form}/${tier}`)) forms.set(`${form}/${tier}`, { form, tier }); };

  for (const part of parts) {
    const layer = GROWTH_LAYERS[part.slot];
    if (layer === undefined) {
      problems.push(`part ${part.id}: a growth form has no part in slot ${part.slot}: its support is in torso, its foliage in bodyFeature, the mark stamps in back`);
      continue;
    }
    if (part.slot === 'back') {
      if (!GROWTH_MARKS.includes(part.kind)) problems.push(`part ${part.id}: no plant bears a mark named '${part.kind}' (${GROWTH_MARKS.join(', ')})`);
      else if (part.variant !== 0) problems.push(`part ${part.id}: a mark stamp is asked for at v0 only`);
    } else if (!isForm(part.kind)) problems.push(`part ${part.id}: no growth form is named '${part.kind}' (${formNames})`);
    else if (part.variant >= GROWTH_ALTERNATES) problems.push(`part ${part.id}: a growth form has the alternates v0 and v1 only`);
    else meet(part.kind, part.tier);
    if (!Object.hasOwn(part.frames, 'rest')) problems.push(`part ${part.id}: no frame rest`);
    const restSites = part.slot === 'torso' && Object.hasOwn(part.frames, 'rest') ? sitesOf(part.frames['rest']).run : null;
    for (const [name, frame] of Object.entries(part.frames)) {
      const where = `part ${part.id} frame ${name}`;
      const bad = frame.pixels.find((v) => v !== 0 && (v < layer.first || v > layer.last));
      if (bad !== undefined) problems.push(`${where}: draws value ${char(bad)}: a ${layer.name} is drawn in the ${layer.ramp} values ${char(layer.first)} to ${char(layer.last)} only`);
      if (frame.layers !== undefined) problems.push(`${where}: a growth form takes no mark layers`);
      if (part.slot !== 'torso') continue;
      if (!Object.hasOwn(frame.attach, 'back')) problems.push(`${where}: missing attach point back (where the foliage's anchor goes)`);
      const { run, named } = sitesOf(frame);
      if (named.length > run) {
        problems.push(`${where}: mark sites must be numbered from mark0 without a break: it has ${named.map((n) => `mark${n}`).join(', ')} and lacks mark${run}, and the game stops at the first number missing`);
      } else if (run > GROWTH_MARK_SITES) problems.push(`${where}: ${run} mark sites: a support carries ${GROWTH_MARK_SITES} at most (mark0 to mark${GROWTH_MARK_SITES - 1})`);
      else if (restSites !== null && run !== restSites) problems.push(`${where}: ${run} mark sites, frame rest has ${restSites}: the game counts the sites on rest, so every frame needs the same`);
      const unused = Object.keys(frame.attach).filter((n) => n !== 'back' && !MARK_SITE.test(n));
      if (unused.length > 0) problems.push(`${where}: attach point ${unused.join(', ')} is never used: a support carries back and mark0 to mark${GROWTH_MARK_SITES - 1}`);
    }
  }
  for (const scaffold of scaffolds) {
    const form = scaffold.id.split('/')[1];
    if (!isForm(form)) {
      problems.push(`scaffold ${scaffold.id}: no growth form is named '${form}' (${formNames})`);
      continue;
    }
    meet(form, scaffold.tier);
    const missing = GROWTH_POSES.filter((pose) => !Object.hasOwn(scaffold.poses, pose));
    if (missing.length > 0) problems.push(`scaffold ${scaffold.id}: missing pose ${missing.join(', ')} (a growth form is held to the plant's poses: ${GROWTH_POSES.join(', ')})`);
  }

  const id = (slot, kind, tier, variant) => `${GROWTH_FAMILY}/${slot}/${kind}/${tier}/v${variant}`;
  const alternates = Array.from({ length: GROWTH_ALTERNATES }, (_, v) => v);
  for (const { form, tier } of forms.values()) {
    const what = `growth form ${form} at ${tier}`;
    if (!catalogue.scaffolds.has(`${GROWTH_FAMILY}/${form}/${tier}`)) problems.push(`${what}: no scaffold ${GROWTH_FAMILY}/${form}/${tier}: the game draws the fallback`);
    if (!catalogue.parts.has(id('torso', form, tier, 0))) problems.push(`${what}: no support at v0 (${id('torso', form, tier, 0)}): the game draws the fallback, whatever else of the form the pack holds`);
    for (const v of alternates) {
      const [support, foliage] = [catalogue.parts.has(id('torso', form, tier, v)), catalogue.parts.has(id('bodyFeature', form, tier, v))];
      if (support && !foliage) problems.push(`${what}: its support at v${v} has no foliage (${id('bodyFeature', form, tier, v)})`);
      if (foliage && !support) problems.push(`${what}: its foliage at v${v} has no support (${id('torso', form, tier, v)}): nothing asks for it`);
    }
  }
  const tiers = Object.keys(TIER_SIZE).filter((tier) => [...forms.values()].some((f) => f.tier === tier));
  for (const tier of tiers) {
    for (const mark of GROWTH_MARKS) {
      if (!catalogue.parts.has(id('back', mark, tier, 0))) problems.push(`growth marks at ${tier}: no stamp ${id('back', mark, tier, 0)}: a plant that bears ${mark} there shows none`);
    }
  }
  if (forms.size > 0) {
    const ramps = Array.from({ length: GENE_LENGTHS.color }, (_, n) => [`c${n}`, `c${n}-under`]).flat();
    const lacking = ramps.filter((name) => !Object.hasOwn(catalogue.palette.ramps, name));
    if (lacking.length > 0) problems.push(`palette: no ramp ${lacking.join(', ')}: a generated plant of that colour would show black (check a growth form together with the palette file)`);
  }

  // Composed: each form, tier and alternate, in every pose, bare and with each mark the pack holds on every site.
  const found = new Map(); // a finding once, with how many pictures met it and the first of them
  const note = (key, text, picture) => {
    const known = found.get(key);
    if (known === undefined) found.set(key, { text, picture, count: 1 });
    else known.count++;
  };
  const drawn = (frame) => frame.pixels.reduce((n, v) => n + (v === 0 ? 0 : 1), 0);
  const differing = (a, b) => a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
  // A plain plant's recipe at the tier, built from a catalogue with no growth form: only its tier and neutral fields are used.
  const bare = { ...catalogue, parts: new Map(), scaffolds: new Map() };
  for (const { form, tier } of forms.values()) {
    const scaffold = catalogue.scaffolds.get(`${GROWTH_FAMILY}/${form}/${tier}`);
    if (scaffold === undefined) continue;
    const base = buildRecipe({ kingdom: 'flora', ...GENES_FOR_TIER[tier] }, [], bare);
    for (const v of alternates) {
      const support = catalogue.parts.get(id('torso', form, tier, v));
      if (support === undefined || !Object.hasOwn(support.frames, 'rest')) continue;
      const what = `growth form ${form} at ${tier} v${v}`;
      const layers = [{ slot: 'torso', index: 0, partId: support.id, source: 'own' }];
      if (catalogue.parts.has(id('bodyFeature', form, tier, v))) layers.push({ slot: 'bodyFeature', index: 0, partId: id('bodyFeature', form, tier, v), source: 'own' });
      const sites = sitesOf(support.frames['rest']).run;
      for (const mark of [null, ...GROWTH_MARKS.filter((m) => catalogue.parts.has(id('back', m, tier, 0)))]) {
        const stamps = mark === null ? [] : Array.from({ length: Math.min(sites, GROWTH_MARK_SITES) }, (_, site) => ({ slot: 'back', index: site, partId: id('back', mark, tier, 0), source: 'own', at: { host: 'torso', point: `mark${site}` } }));
        if (mark !== null && stamps.length === 0) continue;
        const recipe = { ...base, scaffoldId: scaffold.id, template: GROWTH_TEMPLATE, parts: [...layers, ...stamps] };
        for (const pose of Object.keys(scaffold.poses)) {
          const picture = `pose ${pose}${mark === null ? ', no marks' : `, ${mark} on every site`}`;
          let out;
          try {
            out = compose(recipe, pose, catalogue);
          } catch (error) {
            note(`${what} compose`, `${what}: compose failed: ${error instanceof Error ? error.message : String(error)}`, picture);
            continue;
          }
          pictures++;
          for (const gap of out.gaps) note(`${what} gap ${gap}`, `${what}: gap ${gap}`, picture);
          if (touchesEdge(out.buffer)) note(`${what} edge`, `${what}: touches the canvas edge: every drawn pixel must be 2 pixels from it`, picture);
          const whole = assemble(recipe, pose, catalogue).buffer.pixels;
          // Each layer on the support is counted by what the picture loses without it. The support itself may lie
          // wholly under its foliage (the base of a mat), so it is not counted.
          recipe.parts.forEach((rp, k) => {
            if (k === 0) return;
            const part = catalogue.parts.get(rp.partId);
            if (part === undefined || !Object.hasOwn(part.frames, 'rest')) return;
            const without = assemble({ ...recipe, parts: recipe.parts.filter((_, j) => j !== k) }, pose, catalogue).buffer.pixels;
            const visible = differing(whole, without);
            const need = Math.min(HIDDEN_MIN, drawn(part.frames['rest']));
            if (visible >= need) return;
            if (rp.slot === 'bodyFeature') note(`${what} foliage`, `${what}: its foliage (${rp.partId}) shows ${visible} of the ${need} pixels it must: it lands off the canvas`, picture);
            else note(`${what} site ${rp.index}`, `${what}: the stamp on mark site mark${rp.index} shows ${visible} of the ${need} pixels it must: the site lies off the canvas or under another stamp`, picture);
          });
        }
      }
    }
  }
  for (const { text, picture, count } of found.values()) problems.push(`${text} (in ${count} ${count === 1 ? 'picture' : 'pictures'}, e.g. ${picture})`);
  return { problems, forms: forms.size, pictures };
}

const FOUND_LISTS = ['edge', 'detached', 'hidden', 'coveredEyes', 'coveredLimbs', 'mergedLimbs', 'fewerTips', 'sunkFeatures', 'undrawnParts', 'missingLids', 'acrossLids', 'unseenLids', 'poseSpurs', 'unreachable', 'neck'];

/**
 * What every scaffold's check reads of a catalogue, made once: the species drawn on each scaffold (a species with no
 * scaffold is not in it), the part types with more than one variant, the parts as a list, and the cache of numbered
 * frames (numberedCopy) and of the places frames land (partViews).
 */
function samplingKit(catalogue) {
  const speciesByScaffold = new Map();
  for (const species of catalogue.species.values()) {
    const id = `${species.family}/${species.key}/${species.tier}`;
    if (catalogue.scaffolds.has(id)) speciesByScaffold.set(id, species);
  }
  // A species part type with more than one variant is never forced: no generated creature draws it (the forced pass skips
  // a type its creature does not reach), and a species draws v0 only.
  return { speciesByScaffold, variantGroups: variantsByType(catalogue), parts: [...catalogue.parts.values()], numberedFrames: new Map() };
}

/**
 * What checking one scaffold finds: a named species' one recipe, or a generated scaffold's sampled creatures (SAMPLED).
 * Each list of FOUND_LISTS, the counts of `counted`, `composed` and `variants`; `gaps`, each gap its creatures met with
 * how many poses met it, in the order first met; `unmet`, the marks: gaps to list at 0 where no creature met them; `failures`, the compose
 * errors and sampling failures. It reads the catalogue and `kit` (samplingKit) and nothing of any other scaffold's
 * findings, so the scaffolds can be checked in any order, on any thread, and their findings added in catalogue order
 * (checkPack) make the same report.
 */
function scaffoldFindings(catalogue, scaffold, { speciesByScaffold, variantGroups, parts, numberedFrames }) {
  const gapCounts = new Map();
  const unmet = [];
  const [edge, detached, hidden, coveredEyes, coveredLimbs, mergedLimbs, fewerTips, sunkFeatures, undrawnParts, missingLids, acrossLids, unseenLids, poseSpurs, unreachable, neck] = FOUND_LISTS.map(() => []);
  const counted = { pictures: 0, eyes: 0, limbs: 0, features: 0, silhouettes: 0 };
  const failed = new Set();
  let composed = 0;
  let variants = 0;
  const found = () => ({ gaps: [...gapCounts], unmet, edge, detached, hidden, coveredEyes, coveredLimbs, mergedLimbs, fewerTips, sunkFeatures, undrawnParts, missingLids, acrossLids, unseenLids, poseSpurs, unreachable, neck, counted, failures: [...failed], composed, variants });
  const poses = Object.keys(scaffold.poses);
  // Whether this is a body that draws its own limbs (TIP_FAMILIES): a named species by the template it is drawn on (its
  // family may be one of species only, `earth-tentacled`), a generated creature by its family.
  const tipped = TIP_FAMILIES.includes(speciesOfScaffold(catalogue, scaffold)?.template ?? scaffold.family);

  /** Composes one recipe in one pose, counting its gaps; a compose error is recorded and gives undefined. */
  const composeOnce = (recipe, pose) => {
    let out;
    try {
      out = compose(recipe, pose, catalogue);
    } catch (error) {
      failed.add(`${error instanceof Error ? error.message : String(error)} (needed by ${scaffold.id})`);
      return undefined;
    }
    composed++;
    // A fallback drawn because the pack lacks a part the creature cannot be drawn without is counted apart from one drawn for any other reason.
    const lacks = out.gaps.some(lacksEssentialPart);
    for (const gap of out.gaps) {
      const key = lacks && gap.startsWith('fallback:') ? `${gap}:missing-part` : gap;
      gapCounts.set(key, (gapCounts.get(key) ?? 0) + 1);
    }
    return out;
  };
  /** Composes one recipe in every pose for its gaps and compose failures only. */
  const gapsOnly = (recipe) => { for (const pose of poses) composeOnce(recipe, pose); };
  /** Composes one recipe in every pose: gaps, edge and connectivity at its own shift, then at each extra shift pair. */
  const check = (genome, recipe, shiftPairs, variant) => {
    /** The tip lengths of this creature's silhouette by pose, when it is a body that draws its own limbs. */
    const tipsByPose = new Map();
    /** For each head feature and back part (by its place in the recipe), the pixels it stands out by (partViews), by pose. */
    const clearByPose = new Map();
    /** The outline spurs of each pose's finished picture, on every part but a limb or an eye: of a named species only. */
    const spursByPose = new Map();
    const spurParts = genome.species === undefined ? null : recipe.parts.map((rp) => !LIMB_SLOTS.includes(rp.slot) && rp.slot !== 'eyes');
    // A named species is one fixed look: its closed eye is measured in its own colours. A generated creature's are its genes'.
    const differ = genome.species === undefined ? valuesDiffer : speciesDiffer(recipe, catalogue);
    const least = LIMB_REACH * TIER_SCALE[recipe.tier];
    for (const pose of poses) {
      const out = composeOnce(recipe, pose);
      if (out === undefined) continue;
      const where = variant === undefined ? { scaffold: scaffold.id, genome, pose } : { scaffold: scaffold.id, genome, pose, variant };
      if (touchesEdge(out.buffer)) edge.push(where);
      /** Counts the eyes and limbs of the picture at the creature's own shift, from the label pictures the hidden parts are read from. */
      const count = (top, bottom) => {
        const own = detachedSlots(slotPicture(top, recipe));
        if (own) detached.push({ ...where, shift: recipe.shift, off: own });
        const views = partViews(recipe, pose, catalogue, top, bottom, out.buffer.pixels, numberedFrames, differ);
        const found = countFindings(views, recipe.tier);
        for (const e of found.eyes) coveredEyes.push({ ...where, ...e });
        for (const l of found.limbs) coveredLimbs.push({ ...where, ...l });
        for (const m of found.merged) mergedLimbs.push({ ...where, ...m });
        for (const u of found.undrawn) undrawnParts.push({ ...where, ...u });
        for (const l of found.lidMissing) missingLids.push({ ...where, ...l });
        for (const l of found.lidAcross) acrossLids.push({ ...where, ...l });
        for (const l of found.lidUnseen) unseenLids.push({ ...where, ...l });
        if (spurParts !== null) spursByPose.set(pose, outlineSpurs(top, out.buffer.pixels, (label) => label < LABEL_BASE || spurParts[label - LABEL_BASE] !== false));
        counted.pictures++;
        for (const v of views) {
          if (v.slot === 'eyes') counted.eyes += v.pieces.length;
          else if (LIMB_SLOTS.includes(v.slot)) counted.limbs++;
          else {
            counted.features++;
            if (!clearByPose.has(v.k)) clearByPose.set(v.k, { view: v, clear: new Map() });
            clearByPose.get(v.k).clear.set(pose, v.stands);
          }
        }
        // A body that draws its own limbs: count its silhouette's tips.
        if (!tipped) return;
        tipsByPose.set(pose, silhouetteTips(top, Math.ceil(least * TIP_SHORT)).lengths);
        counted.silhouettes++;
      };
      const showing = (shifted, seen) => {
        for (const h of hiddenParts(shifted, pose, catalogue, numberedFrames, seen)) hidden.push({ ...where, shift: shifted.shift, ...h });
      };
      showing(recipe, count);
      for (const shift of shiftPairs) {
        const shifted = { ...recipe, shift };
        showing(shifted, (top) => {
          if (nearEdge(top)) edge.push({ ...where, shift });
          const off = detachedSlots(slotPicture(top, shifted));
          if (off) detached.push({ ...where, shift, off });
        });
      }
    }
    const creature = { scaffold: scaffold.id, genome, ...(variant === undefined ? {} : { variant }) };
    for (const fewer of fewerTipPoses(tipsByPose, least)) fewerTips.push({ ...creature, ...fewer });
    // A pose with outline spurs rest has not: only the count is compared, since each pose is drawn apart.
    const restSpurs = spursByPose.get('rest');
    for (const [pose, spurs] of spursByPose) {
      if (restSpurs !== undefined && spurs - restSpurs >= SPUR_EXCESS) poseSpurs.push({ ...creature, pose, spurs, rest: restSpurs });
    }
    // A feature that stands out at rest must stand out in every pose: lying flat on the body in the body's own
    // colours it still shows its pixels (the hidden-part rule passes it) and no player sees it.
    for (const { view, clear } of clearByPose.values()) {
      const rest = clear.get('rest');
      if (rest === undefined || rest < SUNK_REST) continue;
      for (const [pose, here] of clear) {
        if (here * SUNK_SHARE < rest) sunkFeatures.push({ ...creature, pose, slot: view.slot, index: view.index, partId: view.partId, stands: here, rest });
      }
    }
  };

  const states = routeStates(scaffold.id);
  if (states.length === 0) {
    // A named species: its one recipe in every pose (gaps, edge, detached and hidden parts, compose failures; it has no
    // shift), and its head at the neck against its own torso, at its own leg count.
    const species = speciesByScaffold.get(scaffold.id);
    if (species === undefined) {
      unreachable.push(`scaffold ${scaffold.id}: no fauna genome resolves to it, so the renderer never uses it`);
      return found();
    }
    const recipe = buildSpeciesRecipe(species.key, catalogue);
    check({ species: species.key }, recipe, []);
    const torso = recipe.parts.find((p) => p.slot === 'torso');
    const head = recipe.parts.find((p) => p.slot === 'head');
    if (torso !== undefined && head !== undefined) {
      for (const n of neckJoins(catalogue, scaffold, torso.partId, [head.partId], [species.legs], () => recipe, numberedFrames, NO_SHIFT)) {
        neck.push({ head: n.head, torso: torso.partId, pixels: n.pixels, cases: n.cases, example: n.example });
      }
    }
    return found();
  }
  const torsoKind = scaffold.id.split('/')[1];
  const heads = kindsFor(catalogue, scaffold, 'head', 'h', 10);
  const someHeads = heads.length > 0 ? heads : [0];

  // The leg counts this scaffold draws differently: each a legs= entry of one of its poses or a leg-count attach name
  // on one of its torsos is written for.
  // The eye counts it draws differently, likewise: each an eyes= entry of one of its poses, or an eye-count attach name
  // on one of its torsos or on a head of its family and tier (a species' own head aside), is written for.
  const legCounts = new Set();
  const eyeCounts = new Set();
  for (const pose of Object.values(scaffold.poses)) {
    for (const e of pose.entries) {
      if (e.legs !== undefined) legCounts.add(e.legs);
      if (e.eyes !== undefined) eyeCounts.add(e.eyes);
    }
  }
  // And each count the pack draws as its eye kind: a drawing of its own, met by every part the eyes can meet.
  for (const n of EYE_COUNTS) if (catalogue.parts.has(`${scaffold.family}/eyes/${eyeKind(n)}/${scaffold.tier}/v0`)) eyeCounts.add(n);
  for (const part of catalogue.parts.values()) {
    if (part.family !== scaffold.family || part.tier !== scaffold.tier) continue;
    const torso = part.slot === 'torso' && part.kind === torsoKind;
    if (!torso && (part.slot !== 'head' || isSpeciesPart(catalogue, part))) continue;
    for (const frame of Object.values(part.frames)) {
      for (const point of Object.keys(frame.attach)) {
        if (torso && LEG_COUNT_POINTS.has(point)) legCounts.add(LEG_COUNT_POINTS.get(point));
        if (EYE_COUNT_POINTS.has(point)) eyeCounts.add(EYE_COUNT_POINTS.get(point));
      }
    }
  }

  /** The recipe the neck join reads its marking and shift from, at a limbs gene: the first state's (set below). */
  let neckRecipe;
  // Each state the scaffold is drawn in (routeStates): land, airborne where it adds sails or folds the legs of a winged
  // body, aquatic where a winged body takes flippers and fins. Every sampled genome is shaped (shapedGenome).
  for (const [stateIndex, { genes }] of states.entries()) {
    const route = routeBody(genes);
    const shapeAt = route.shapes.indexOf(torsoKind);
    /** The body of this scaffold's shape in this state, with these genes. */
    const bodyWith = (g) => resolveBody({ kingdom: 'fauna', ...genes, head: 0, tail: 0, limbs: 0, eyes: 0, ...g }, () => shapeAt);
    /** For each distinct value the body gives `field` as `gene` runs over its values, the first gene value that gives it. */
    const firstGenes = (gene, length, field) => {
      const found = new Map();
      for (let v = 0; v < length; v++) { const value = bodyWith({ [gene]: v })[field]; if (!found.has(value)) found.set(value, v); }
      return found;
    };
    // Tails: tail gene 0 (the stub tail t0 on a four-legged body, no tail elsewhere), then every tail kind the pack holds
    // that the family asks for (t1 to t6 on a four-legged body; t2, t3, t5 and t6 on a fish, a tentacled body or a
    // crustacean; none on the others). `realTails` are the genes of those that ask for a tail part.
    const tails = [0, ...kindsFor(catalogue, scaffold, 'tail', 't', 7).filter((k) => k !== 0 && bodyWith({ tail: k }).tail === k)];
    const realTails = tails.filter((g) => bodyWith({ tail: g }).tail !== null);
    const lastTail = realTails.length > 0 ? realTails[realTails.length - 1] : tails[0];
    // Leg counts the body draws: limbs genes 0-5 that give different counts (a winged body airborne has two; in water none).
    const limbBy = firstGenes('limbs', LIMB_COUNTS.length, 'limbs');
    const limbGenes = [...limbBy.values()];
    const fullLimbs = limbBy.get(Math.max(...limbBy.keys()));
    const noLimbs = limbBy.get(Math.min(...limbBy.keys()));
    const eyeBy = firstGenes('eyes', EYE_COUNTS.length, 'eyes');
    const eyeGenes = [...eyeBy.values()];
    /**
     * The eyes genes a creature is drawn at wherever its eyes can meet a part the eye-count sweep below does not vary:
     * the full count (every plain eye point), then each other eye count in eyeCounts this body draws.
     */
    const eyeSet = [FULL_EYES, ...[...eyeBy].filter(([count, gene]) => eyeCounts.has(count) && count !== bodyWith({ eyes: FULL_EYES }).eyes).map(([, gene]) => gene)];
    /** The limbs gene of each leg count in legCounts this body draws, beside `first`. */
    const countGenes = (first) => [first, ...[...legCounts].sort((x, y) => x - y).map((n) => LIMB_COUNTS.indexOf(n)).filter((g) => g !== first && bodyWith({ limbs: g }).limbs === LIMB_COUNTS[g])];

    /**
     * The genome and recipe of a creature of this scaffold: the state's genes, the given ones, shaped to this scaffold's
     * shape. A genome no seed shapes, or one at another tier, is a failure line, not a crash; it gives undefined.
     */
    const sample = (head, tail, limbs, eyes, pattern = 0, skin = BASE_SKIN) => {
      const wanted = { kingdom: 'fauna', seed: 1, ...genes, head, tail, limbs, eyes, pattern, skin, color: 0, accent: 0, lumin: false };
      const shaped = shapedFor(wanted, scaffold.family, torsoKind, scaffold.tier);
      if (shaped.failure !== undefined) {
        failed.add(`${shaped.failure} (needed by ${scaffold.id})`);
        return undefined;
      }
      return { genome: shaped.genome, recipe: buildRecipe(shaped.genome, [], catalogue) };
    };
    const checkSample = (head, tail, limbs, eyes, pattern, skin, shiftPairs = []) => {
      const one = sample(head, tail, limbs, eyes, pattern, skin);
      if (one !== undefined) check(one.genome, one.recipe, shiftPairs);
    };
    neckRecipe ??= (limbs) => sample(someHeads[0], lastTail, limbs, FULL_EYES)?.recipe ?? buildRecipe({ kingdom: 'fauna', ...genes }, [], catalogue);

    // Gaps, edge and own-shift connectivity: in the first state, every head x every tail x every leg count at eight eyes,
    // plus every eye count for each head. A later state adds only parts that hang from the torso (sails, wings,
    // flippers, fins) and may fold the legs, so there head and tail kinds are paired in turn (each kind at least once)
    // at every leg count the body draws there.
    const creatures = new Map();
    const add = (head, tail, limbs, eyes) => creatures.set(`${head} ${tail} ${limbs} ${eyes}`, [head, tail, limbs, eyes]);
    if (stateIndex === 0) {
      for (const head of someHeads) {
        for (const tail of tails) for (const limbs of limbGenes) add(head, tail, limbs, FULL_EYES);
        for (const eyes of eyeGenes) add(head, lastTail, fullLimbs, eyes);
      }
    } else {
      for (let i = 0; i < Math.max(someHeads.length, tails.length); i++) {
        for (const limbs of limbGenes) add(someHeads[i % someHeads.length], tails[i % tails.length], limbs, FULL_EYES);
      }
    }
    for (const [head, tail, limbs, eyes] of creatures.values()) checkSample(head, tail, limbs, eyes);

    // Marks, skins, back parts and head features: for each head kind with the last tail and eight eyes, one creature at
    // the most legs for each pattern gene but plain and one with translucent skin (on the base skin otherwise), and one
    // for each skin gene that has a back part (plain) at the most legs and again at each of those leg counts (a legs=
    // entry can move or swap the back part), and each of those again at each eye count in eyeSet (eyes laid out for
    // their count are drawn over the head and its features, and over the back part; and this is where such an eye
    // count meets a leg count drawn differently). A patterned or translucent creature is composed for its gaps only: marks
    // and skin never change which pixels are drawn, so its edge, connectivity and hidden parts are those of the same
    // parts unpainted. A later state's added parts hang from the torso, away from the head, so it takes the first head
    // kind only.
    for (const head of stateIndex === 0 ? someHeads : someHeads.slice(0, 1)) {
      for (const pattern of PATTERN_GENES) {
        const one = sample(head, lastTail, fullLimbs, FULL_EYES, pattern);
        if (one !== undefined) gapsOnly(one.recipe);
      }
      const translucent = sample(head, lastTail, fullLimbs, FULL_EYES, 0, TRANSLUCENT_SKIN);
      if (translucent !== undefined) gapsOnly(translucent.recipe);
      for (const skin of BACK_SKINS) for (const limbs of countGenes(fullLimbs)) for (const eyes of eyeSet) checkSample(head, lastTail, limbs, eyes, 0, skin);
    }

    // Shift sweep, with the fewest legs (more parts only add pixels, so none is the strictest case), then again at each
    // of those leg counts (a legs= entry can move a head or tail): every head alone at its nine shifts (the tail part
    // taken out of the recipe: tail gene 0 is the stub tail t0 on a four-legged body), then head and tail kinds paired
    // in turn (every head and every tail kind at least once) at all 81 combinations of the nine head shifts and nine
    // tail shifts, so a head and tail moving in opposite directions are composed. A later state adds only parts that hang
    // from the torso, which can hide a shifted head or tail but never part one from the other, so there each pair is
    // composed at the nine head shifts and then the nine tail shifts. A body with no head part has no head to shift.
    for (const limbs of countGenes(noLimbs)) {
      for (const head of someHeads) {
        const one = sample(head, tails[0], limbs, FULL_EYES);
        if (one === undefined) continue;
        const alone = { ...one.recipe, parts: one.recipe.parts.filter((p) => p.slot !== 'tail') };
        check(one.genome, alone, alone.parts.some((p) => p.slot === 'head') ? HEAD_SHIFTS : []);
      }
      for (let i = 0; i < Math.max(someHeads.length, realTails.length) && realTails.length > 0; i++) {
        checkSample(someHeads[i % someHeads.length], realTails[i % realTails.length], limbs, FULL_EYES, 0, BASE_SKIN, stateIndex === 0 ? SHIFT_PAIRS : HEAD_OR_TAIL_SHIFTS);
      }
    }

    // Every variant of every part type with more than one: build a patterned creature that uses the type, then compose
    // a copy of its recipe with that slot's part id replaced by the variant's. The swapped part keeps its mark: a mark is
    // keyed by slot and index, never by part id, so it is the mark buildRecipe gives a creature that picked that variant.
    // A head or tail variant also at its nine shifts. Limb variants at the most legs, the others with the fewest; each
    // also at every leg count in legCounts, since those draw the creature differently; a head or torso variant (the
    // parts that carry eye points) at each of those also at every eye count in eyeSet.
    for (const group of variantGroups) {
      if (group.family !== scaffold.family || group.tier !== scaffold.tier) continue;
      if (group.slot === 'torso' && scaffold.id !== `${group.family}/${group.kind}/${group.tier}`) continue;
      const head = group.slot === 'head' ? Number(group.kind.slice(1)) : someHeads[0];
      const tail = group.slot === 'tail' ? Number(group.kind.slice(1)) : lastTail;
      for (const limbs of countGenes(group.slot === 'farLimbs' || group.slot === 'nearLimbs' ? fullLimbs : noLimbs)) {
        for (const eyes of group.slot === 'head' || group.slot === 'torso' ? eyeSet : [FULL_EYES]) {
          const one = sample(head, tail, limbs, eyes, FORCED_PATTERN);
          if (one === undefined) continue;
          const shiftPairs = group.slot === 'head' ? HEAD_SHIFTS : group.slot === 'tail' ? TAIL_SHIFTS : [];
          for (const id of group.ids) {
            const parts = one.recipe.parts.map((p) => (p.slot === group.slot && group.ids.includes(p.partId) ? { ...p, partId: id } : p));
            if (!parts.some((p) => p.partId === id)) continue; // the creature does not reach this type (e.g. a head kind beyond the gene range)
            variants++;
            check(one.genome, { ...one.recipe, parts }, shiftPairs, id);
          }
        }
      }
    }
  }

  // marks: gaps to list with count 0 (printed x0) where no sampled creature of any scaffold met them: every frame a pose
  // can show at any leg count.
  unmet.push(...marksGapsOf(catalogue, scaffold, torsoKind));

  // The neck join: every head of this family and tier with every variant of this scaffold's torso, at four legs and at
  // every leg count a legs= entry for the torso or the head names.
  const neckLegs = [4, ...new Set(Object.values(scaffold.poses).flatMap((pose) => pose.entries.filter((e) => e.legs !== undefined && e.legs !== 4 && (e.slot === 'torso' || e.slot === 'head')).map((e) => e.legs)))];
  const ofScaffold = (slot) => parts.filter((p) => p.family === scaffold.family && p.slot === slot && p.tier === scaffold.tier && (slot !== 'torso' || p.kind === torsoKind) && !isSpeciesPart(catalogue, p));
  const neckHeads = ofScaffold('head').map((p) => p.id);
  for (const torso of ofScaffold('torso')) {
    if (neckHeads.length === 0) break;
    for (const n of neckJoins(catalogue, scaffold, torso.id, neckHeads, neckLegs, neckRecipe, numberedFrames)) {
      neck.push({ head: n.head, torso: torso.id, pixels: n.pixels, cases: n.cases, example: n.example });
    }
  }
  return found();
}

/**
 * Checks one pack text. Pure: reads nothing, writes nothing.
 * A parser error ends the check. Otherwise: a summary, the distinct gaps met while composing the sampled
 * creatures of every scaffold (variant:, marks:, role: and a missing back part, head feature, wing, sails, body feature
 * or flipper are information, see gapIsInfo), creatures touching the canvas edge, creatures
 * whose picture is not one 4-connected region (outline ignored), and structural problems.
 * And the counting checks, on each sampled creature pose at its own shift (COUNTED says what each holds a pack to;
 * partViews, countFindings, silhouetteTips, fewerTipPoses), each reported at its level (COUNT_LEVELS, or the
 * `countLevels` option for one call, which refuses a check or a level that does not exist).
 *
 * `options.sample`, when given, chooses the generated scaffolds whose creatures are sampled (by scaffold id); the others
 * are not composed (no gaps, edge, detachment, hidden parts, marks: x0 lines or neck joins of theirs). Everything about
 * the pack as a whole is checked as without it: the summary, structure, names, palette, fallbacks, unreachable parts and
 * scaffolds, and every named species. Without it every scaffold is sampled, as the command line does. It lets a test
 * check a large pack in parts that together sample every scaffold once. A report that left a scaffold out lists the
 * ids left out in `partial` (null when none was), and formatReport says so on its first line.
 */
export function checkPack(text, options = {}) {
  const levels = levelsOf(options);
  let catalogue;
  try {
    catalogue = parseCatalogueText(text);
  } catch (error) {
    return { ok: false, parseError: error instanceof Error ? error.message : String(error), summary: null, sampled: SAMPLED, partial: null, composed: 0, variants: 0, gaps: [], edge: [], detached: [], hidden: [], coveredEyes: [], coveredLimbs: [], mergedLimbs: [], fewerTips: [], sunkFeatures: [], counted: { pictures: 0, eyes: 0, limbs: 0, features: 0, silhouettes: 0 }, undrawnParts: [], missingLids: [], acrossLids: [], unseenLids: [], poseSpurs: [], countLevels: { ...COUNT_LEVELS }, structure: [], unreachable: [], failures: [], neck: [], info: [], coverage: null, growth: { forms: 0, pictures: 0 } };
  }
  return reportOf(catalogue, options, levels, scaffoldFindings);
}

/**
 * The threads the command line checks the scaffolds on unless --jobs says: one, so no thread is started. Each further
 * thread parses and holds the whole pack, and a run of one species pack has one scaffold and nothing to share out:
 * more threads are for the full run of every pack, asked for by --jobs.
 */
export const DEFAULT_JOBS = 1;

/**
 * checkPack, with the scaffolds checked on `jobs` threads: this one and `jobs` - 1 more, each of which parses the pack
 * text itself. Every thread takes the next scaffold not yet taken, by its place in the catalogue (one counter all of
 * them share), and finds what checkPack would find of it (scaffoldFindings). The report is made as checkPack makes it,
 * from each scaffold's findings added in catalogue order once all have been found: which thread checked a scaffold, and
 * when, changes nothing in it. With one job, one scaffold, a pack that does not parse or the `sample` option (a function
 * no thread can be handed), it is checkPack itself.
 */
export async function checkPackOnThreads(text, options = {}, jobs = DEFAULT_JOBS) {
  const levels = levelsOf(options);
  let catalogue;
  try {
    catalogue = parseCatalogueText(text);
  } catch {
    return checkPack(text, options);
  }
  // The creature scaffolds only: the growth family is checked by its own pass, in reportOf.
  const creatures = withoutGrowth(catalogue);
  const scaffolds = [...creatures.scaffolds.values()];
  const threads = options.sample === undefined ? Math.min(jobs, scaffolds.length) : 1;
  if (threads <= 1) return reportOf(catalogue, options, levels, scaffoldFindings);
  const found = new Array(scaffolds.length);
  /** The place in the catalogue of the next scaffold to check: each thread adds one and takes what it was. */
  const next = new Int32Array(new SharedArrayBuffer(4));
  const workers = Array.from({ length: threads - 1 }, () => new Worker(new URL(import.meta.url), { workerData: { checkPackNext: next } }));
  try {
    const others = workers.map((worker) => new Promise((resolve, reject) => {
      worker.on('message', (answer) => { if (answer === null) resolve(); else found[answer.at] = answer.found; });
      // a thread that fails, or stops before it has said it has no more to take, fails the check: never a report of part of the pack
      worker.on('error', (error) => reject(new Error(`a thread failed: ${error instanceof Error ? error.message : String(error)}`)));
      worker.on('exit', (code) => reject(new Error(`a thread stopped before its scaffolds were checked (exit code ${code})`)));
      worker.postMessage(text);
    }));
    const kit = samplingKit(creatures);
    for (let at = Atomics.add(next, 0, 1); at < scaffolds.length; at = Atomics.add(next, 0, 1)) found[at] = scaffoldFindings(creatures, scaffolds[at], kit);
    await Promise.all(others);
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
  return reportOf(catalogue, options, levels, (_catalogue, _scaffold, _kit, at) => found[at]);
}

/** The levels of a call: COUNT_LEVELS with the `countLevels` option over it. Only a check and a level that exist, so a misspelt one is refused, never read as information. */
function levelsOf(options) {
  for (const [check, level] of Object.entries(options.countLevels ?? {})) {
    if (!Object.hasOwn(COUNT_LEVELS, check)) throw new RangeError(`countLevels: no counting check '${check}' (${Object.keys(COUNT_LEVELS).join(', ')})`);
    if (!LEVELS.includes(level)) throw new RangeError(`countLevels: no level '${String(level)}' for ${check} (${LEVELS.join(', ')})`);
  }
  return { ...COUNT_LEVELS, ...(options.countLevels ?? {}) };
}

/** checkPack's report of a parsed pack at these levels, with each scaffold's findings taken from `findingsOf` (the catalogue, the scaffold, the kit, its place in the catalogue). */
function reportOf(whole, options, countLevels, findingsOf) {
  const sampled = options.sample ?? (() => true);
  const parts = [...whole.parts.values()];
  // Every creature check reads the pack without its growth forms; they have their own pass (growthFindings).
  const catalogue = withoutGrowth(whole);
  const growth = growthFindings(whole);
  const summary = {
    parts: parts.length,
    byFamily: countBy(parts, (p) => p.family),
    bySlot: countBy(parts, (p) => p.slot),
    byTier: countBy(parts, (p) => p.tier),
    scaffolds: whole.scaffolds.size,
    fallbacks: whole.fallbacks.size,
    species: catalogue.species.size,
    // One more than the highest colour number the palette defines, 0 with none: what this line has said since the
    // colours were a list by number. It is the count of the colours only where they are numbered from 0 with no gap.
    colours: [...catalogue.palette.colours.keys()].reduce((most, number) => Math.max(most, number + 1), 0),
    ramps: Object.keys(catalogue.palette.ramps).length,
  };
  const gapCounts = new Map();
  const edge = [];
  const detached = [];
  const hidden = [];
  const coveredEyes = [];
  const coveredLimbs = [];
  const mergedLimbs = [];
  const fewerTips = [];
  const sunkFeatures = [];
  const counted = { pictures: 0, eyes: 0, limbs: 0, features: 0, silhouettes: 0 };
  const undrawnParts = [];
  const missingLids = [];
  const acrossLids = [];
  const unseenLids = [];
  const poseSpurs = [];
  const unreachable = [];
  const neck = [];
  const failed = new Set();
  /** Generated scaffolds the `sample` option left out, in catalogue order. */
  const skipped = [];
  let composed = 0;

  // A leg part is asked for as `leg`, as a role, or as a role on a torso type that has a scaffold at its tier. Any other
  // name is never drawn: most likely a misspelt build.
  // An eye part is asked for as `eye`, as `pit` in a family whose bodies ask for sensory pits (EYES_BY_FAMILY), as the
  // eye kind of an eye count a body of its family has (`eye-<count>` at v0: the one eye drawn for that count), or by
  // the named species whose key it carries (same family and tier).
  for (const part of catalogue.parts.values()) {
    if (part.slot !== 'eyes' || part.kind === 'eye' || (part.kind === 'pit' && EYES_BY_FAMILY.get(part.family)?.pit === true)) continue;
    if (part.variant === 0 && EYES_BY_FAMILY.get(part.family)?.kinds.has(part.kind) === true) continue;
    const s = catalogue.species.get(part.kind);
    if (s === undefined || s.family !== part.family || s.tier !== part.tier) unreachable.push(`part ${part.id}: no creature asks for an eye named '${part.kind}' (eye, pit where the family has sensory pits, or the key of a species of this family and tier)`);
  }
  for (const part of catalogue.parts.values()) {
    if ((part.slot !== 'farLimbs' && part.slot !== 'nearLimbs') || isFlipper(part.kind)) continue;
    const [role, ...rest] = part.kind.split('-');
    const type = rest.join('-');
    const named = part.kind === 'leg' || ((role === 'fore' || role === 'hind' || role === 'mid') && (rest.length === 0 || catalogue.scaffolds.has(`${part.family}/${type}/${part.tier}`)));
    if (!named) unreachable.push(`part ${part.id}: no creature asks for a leg named '${part.kind}' (leg, fore, hind, mid, or one of those with -<torso type> for a torso type that has a scaffold at this tier)`);
  }
  // A wing, sails, body feature or flipper is asked for by the kind planBodyParts names (NEW_KINDS); one named for a torso
  // type or fish shape (`<kind>-<type>`) only where that type has a scaffold at its tier. A species' own is asked for by the species.
  for (const part of catalogue.parts.values()) {
    if (!isNewPart(part) || isSpeciesOwnPart(catalogue, part)) continue;
    const type = part.kind.includes('-') ? part.kind.slice(part.kind.indexOf('-') + 1) : null;
    const named = NEW_KINDS.has(`${part.family}/${part.slot}/${part.kind}`) && (type === null || catalogue.scaffolds.has(`${part.family}/${type}/${part.tier}`));
    if (!named) unreachable.push(`part ${part.id}: no creature asks for a ${part.slot} part named '${part.kind}'`);
  }
  unreachable.push(...headlessParts(catalogue));

  // A species is drawn on scaffold <family>/<key>/<tier>; without it the species is never drawn.
  for (const species of catalogue.species.values()) {
    const id = `${species.family}/${species.key}/${species.tier}`;
    if (!catalogue.scaffolds.has(id)) unreachable.push(`species ${species.key}: no scaffold ${id}`);
  }

  // Each scaffold's findings (scaffoldFindings), added in catalogue order.
  const kit = samplingKit(catalogue);
  const lists = { edge, detached, hidden, coveredEyes, coveredLimbs, mergedLimbs, fewerTips, sunkFeatures, undrawnParts, missingLids, acrossLids, unseenLids, poseSpurs, unreachable, neck };
  let variants = 0;
  [...catalogue.scaffolds.values()].forEach((scaffold, at) => {
    // A generated scaffold the `sample` option leaves out is not checked; a named species' always is.
    if (routeStates(scaffold.id).length > 0 && !sampled(scaffold.id)) {
      skipped.push(scaffold.id);
      return;
    }
    const found = findingsOf(catalogue, scaffold, kit, at);
    for (const [gap, count] of found.gaps) gapCounts.set(gap, (gapCounts.get(gap) ?? 0) + count);
    for (const gap of found.unmet) if (!gapCounts.has(gap)) gapCounts.set(gap, 0);
    for (const name of FOUND_LISTS) for (const item of found[name]) lists[name].push(item);
    for (const key of Object.keys(counted)) counted[key] += found.counted[key];
    for (const failure of found.failures) failed.add(failure);
    composed += found.composed;
    variants += found.variants;
  });

  const gaps = [...gapCounts].map(([gap, count]) => ({ gap, count, error: !gapIsInfo(gap) }));
  const structure = [...structureProblems(catalogue), ...growth.problems];
  const failures = [...failed];
  const info = [];
  // A palette with no iris ramp is the old format: information. With some, every one must be there (structureProblems).
  if (!IRIS_RAMPS.some((name) => Object.hasOwn(catalogue.palette.ramps, name))) {
    info.push(`palette has no iris ramps (iris0 to iris${IRIS_RAMP_COUNT - 1}): eyes show no iris colour`);
  }
  // Each list of findings with the check each of its findings is of: none may be of a check whose level is error.
  const counts = [
    [coveredEyes, () => 'coveredEye'], [coveredLimbs, coveredLimbCheck], [mergedLimbs, () => 'mergedLimbs'], [fewerTips, () => 'fewerTips'], [sunkFeatures, () => 'sunkFeature'],
    [undrawnParts, undrawnCheck], [missingLids, lidMissingCheck], [acrossLids, lidAcrossCheck], [unseenLids, lidUnseenCheck], [poseSpurs, poseSpursCheck],
  ];
  const countsOk = counts.every(([list, check]) => list.every((found) => countLevels[check(found)] !== 'error'));
  const ok = gaps.every((g) => !g.error) && edge.length === 0 && detached.length === 0 && hidden.length === 0 && countsOk && structure.length === 0 && unreachable.length === 0 && failures.length === 0;
  const partial = skipped.length === 0 ? null : skipped;
  return { ok, parseError: null, summary, sampled: SAMPLED, partial, composed, variants, gaps, edge, detached, hidden, coveredEyes, coveredLimbs, mergedLimbs, fewerTips, sunkFeatures, counted, undrawnParts, missingLids, acrossLids, unseenLids, poseSpurs, countLevels, structure, unreachable, failures, neck, info, coverage: coverageOf(catalogue, options.coverage ?? COVERAGE_SEEDS), growth: { forms: growth.forms, pictures: growth.pictures } };
}

const compact = (record) => Object.entries(record).map(([k, v]) => `${k} ${v}`).join(', ');

const pair = ([x, y]) => `${x},${y}`;
const shiftText = (s) => `head ${pair(s.head)} tail ${pair(s.tail)}`;
const example = (e) => `${e.genome.species !== undefined ? `species ${e.genome.species}` : genesText(e.genome)} pose ${e.pose}${e.shift === undefined ? '' : ` shift ${shiftText(e.shift)}`}${e.variant === undefined ? '' : ` with variant ${e.variant}`}`;
const unique = (values) => [...new Set(values)];

/** Items grouped by key, in first-seen order. */
function group(items, keys) {
  const groups = new Map();
  for (const item of items) {
    for (const k of keys(item)) {
      const known = groups.get(k);
      if (known) known.push(item);
      else groups.set(k, [item]);
    }
  }
  return groups;
}

/** The report as plain text: one line per distinct finding, grouped so a large pack stays readable. */
export function formatReport(report) {
  if (report.parseError !== null) return `check-pack: FAIL\nerror: parse: ${report.parseError}\n`;
  const s = report.summary;
  const lines = [
    `parts: ${s.parts} (by family: ${compact(s.byFamily)}; by slot: ${compact(s.bySlot)}; by tier: ${compact(s.byTier)})`,
    `scaffolds: ${s.scaffolds}, fallbacks: ${s.fallbacks}, species: ${s.species}, palette colours: ${s.colours}, ramps: ${s.ramps}`,
    `composed: ${report.composed} creature poses (${report.variants} forced variants). Sampled: ${report.sampled}`,
  ];
  // Only a pack that holds growth forms has the line: every other pack's report is as it was.
  if (report.growth.forms > 0) lines.push(`growth: ${report.growth.forms} growth forms (a form at a tier counts once), composed in ${report.growth.pictures} pictures: each alternate in every pose of its scaffold, bare and with each mark on every site`);
  for (const g of report.gaps) lines.push(`${g.error ? 'error' : 'info'}: gap ${g.gap} (x${g.count})`);
  for (const p of report.info) lines.push(`info: ${p}`);
  for (const [scaffold, items] of group(report.edge, (e) => [e.scaffold])) {
    const first = items[0];
    lines.push(`error: touches the canvas edge on ${scaffold} in ${items.length} creature poses (poses: ${unique(items.map((e) => e.pose)).join(', ')}), e.g. ${example(first)}`);
  }
  // Eyes and head features sit on the head: when the head is off the body they go with it and are not reported again.
  const offSlots = (d) => d.off.filter((slot) => !((slot === 'eyes' || slot === 'headFeature') && d.off.includes('head')));
  for (const [key, items] of group(report.detached, (d) => offSlots(d).map((slot) => `${slot} on ${d.scaffold}`))) {
    const slot = key.slice(0, key.indexOf(' '));
    const perPose = [...group(items, (d) => [d.pose])].map(([pose, cases]) => {
      if (slot !== 'head' && slot !== 'tail') return pose;
      const shifts = unique(cases.map((d) => pair(d.shift[slot]))).sort();
      return `${pose} [${shifts.length === SHIFTS.length ? 'all nine' : shifts.join(' ')}]`;
    });
    const label = slot === 'head' || slot === 'tail' ? `poses with ${slot} shifts` : 'poses';
    const first = items[0];
    lines.push(`error: detached ${key} in ${items.length} creature poses (${label}: ${perPose.join('; ')}), e.g. ${example(first)}`);
  }
  for (const [key, items] of group(report.hidden, (d) => [`${d.partId} on ${d.scaffold}`])) {
    const perPose = [...group(items, (d) => [d.pose])].map(([pose, cases]) => `${pose} [${unique(cases.map((d) => shiftText(d.shift))).length} shifts]`);
    const first = items[0];
    lines.push(`error: hidden part ${key} in ${items.length} creature poses (${perPose.join('; ')}), e.g. ${example(first)}: shows ${first.visible} of ${first.needed} pixels`);
  }
  // The counting checks, each at its own level (the report's countLevels), one line per part and scaffold, the poses named.
  const levels = report.countLevels;
  const posesIn = (items) => `in ${items.length} creature poses (poses: ${unique(items.map((d) => d.pose)).join(', ')})`;
  const c0 = report.counted;
  const near = report.coveredLimbs.filter((d) => coveredLimbCheck(d) === 'coveredNearLimb').length;
  lines.push(`counted: ${c0.pictures} pictures, ${c0.eyes} eyes, ${c0.limbs} limbs, ${c0.features} head features and back parts, ${c0.silhouettes} silhouettes; found ${report.coveredEyes.length} covered eyes, ${report.coveredLimbs.length} covered limbs (${near} a near limb or a wing while standing), ${report.mergedLimbs.length} merged limbs, ${report.fewerTips.length} poses with fewer limb tips, ${report.sunkFeatures.length} sunk features. Counted: ${COUNTED}`);
  for (const [key, items] of group(report.coveredEyes, (d) => [`${d.partId} (eye ${d.index}${d.pieces > 1 ? `, piece ${d.piece} of ${d.pieces}` : ''}) on ${d.scaffold}`])) {
    const first = items[0];
    lines.push(`${levels.coveredEye}: covered eye ${key} ${posesIn(items)}, e.g. ${example(first)}: shows ${first.shown} of the ${first.drawn} pixels it draws, needs ${first.needed}`);
  }
  // A covered limb is listed at its check's level: a near limb or a wing while the creature stands, or any other.
  for (const [key, items] of group(report.coveredLimbs, (d) => [`${coveredLimbCheck(d)} ${d.slot} ${d.index} (${d.partId}) on ${d.scaffold}`])) {
    const first = items[0];
    const check = key.slice(0, key.indexOf(' '));
    lines.push(`${levels[check]}: covered limb${check === 'coveredNearLimb' ? ' (near or wing, standing)' : ''} ${key.slice(check.length + 1)} ${posesIn(items)}, e.g. ${example(first)}: its largest piece showing is ${first.reach} pixels long (${first.shown} of its ${first.drawn} pixels show), needs ${first.needed}`);
  }
  for (const [key, items] of group(report.mergedLimbs, (d) => [`${d.slot} ${d.index} and ${d.withSlot} ${d.withIndex} on ${d.scaffold}`])) {
    const first = items[0];
    lines.push(`${levels.mergedLimbs}: merged limbs ${key} ${posesIn(items)}, e.g. ${example(first)}: the piece of ${first.slot} ${first.index} showing, ${first.reach} pixels long, lies edge to edge with ${first.withSlot} ${first.withIndex} in one colour at ${first.touch} places`);
  }
  // Fewer limb tips is one line of counts, never a line a scaffold: a silhouette says that tips went, not which limb, and
  // most of what it finds is a limb drawn shorter or beside its neighbour. The findings are in the report (fewerTips).
  if (report.fewerTips.length > 0) {
    const perScaffold = [...group(report.fewerTips, (d) => [d.scaffold])].map(([scaffold, items]) => `${scaffold} ${items.length} (${unique(items.map((d) => d.pose)).join(', ')})`);
    lines.push(`${levels.fewerTips}: fewer limb tips than rest in ${report.fewerTips.length} creature poses on ${perScaffold.length} scaffolds: ${perScaffold.join('; ')}`);
  }
  for (const [key, items] of group(report.sunkFeatures, (d) => [`${d.slot} ${d.index} (${d.partId}) on ${d.scaffold}`])) {
    const first = items[0];
    lines.push(`${levels.sunkFeature}: sunk feature ${key} ${posesIn(items)}, e.g. ${example(first)}: stands out by ${first.stands} pixels, ${first.rest} at rest, needs half of that`);
  }
  // The pose measures (MEASURED), each at its own level (a scaffold is a named species' or generated, so every finding of
  // a line is of one check), one line per part and scaffold, the poses named.
  lines.push(`measured: found ${report.undrawnParts.length} undrawn parts, ${report.missingLids.length} closed eyes missing, ${report.acrossLids.length} closed eyes across, ${report.unseenLids.length} closed eyes unseen, ${report.poseSpurs.length} poses with spurs. Measured: ${MEASURED}`);
  for (const [key, items] of group(report.undrawnParts, (d) => [`${d.slot} ${d.index} (${d.partId}) on ${d.scaffold}`])) {
    const first = items[0];
    const eyes = first.restEyes === undefined ? '' : `${first.eyes} of the ${first.restEyes} eyes it draws at rest, `;
    lines.push(`${levels[undrawnCheck(first)]}: undrawn part ${key} ${posesIn(items)}, e.g. ${example(first)}: frame ${first.frame} draws ${eyes}${first.drawn} pixels, ${first.restDrawn} at rest`);
  }
  for (const [check, name, list] of [[lidMissingCheck, 'missing', report.missingLids], [lidAcrossCheck, 'across', report.acrossLids]]) {
    for (const [key, items] of group(list, (d) => [`${d.partId} (eye ${d.index}) on ${d.scaffold}`])) {
      const first = items[0];
      lines.push(`${levels[check(first)]}: closed eye ${name} ${key} ${posesIn(items)}, e.g. ${example(first)}: frame ${first.frame} draws ${first.lids} lid marks (${first.drawn} pixels in ${first.framePieces} pieces) for the ${first.restEyes} eyes it draws at rest, the longest ${first.lidSide} pixels long, the eyes spread over ${first.restSide}`);
    }
  }
  for (const [key, items] of group(report.unseenLids, (d) => [`${d.partId} (eye ${d.index}) on ${d.scaffold}`])) {
    const first = items[0];
    lines.push(`${levels[lidUnseenCheck(first)]}: closed eye unseen ${key} ${posesIn(items)}, e.g. ${example(first)}: its clearest mark differs by ${first.contrast} from the pixels round it, needs ${first.needed}`);
  }
  for (const [scaffold, items] of group(report.poseSpurs, (d) => [d.scaffold])) {
    const first = items.reduce((most, d) => (d.spurs - d.rest > most.spurs - most.rest ? d : most));
    lines.push(`${levels[poseSpursCheck(first)]}: pose spurs on ${scaffold} ${posesIn(items)}, e.g. ${example(first)}: ${first.spurs} single pixels stand out of its outline, ${first.rest} at rest`);
  }
  for (const p of report.structure) lines.push(`error: ${p}`);
  for (const p of report.unreachable) lines.push(`error: ${p}`);
  for (const p of report.failures) lines.push(`error: compose failed: ${p}`);
  for (const n of report.neck) lines.push(`warning: neck join ${n.head} on ${n.torso}: ${n.pixels} head pixels more than one shade step from the torso beside them, in ${n.cases} pose shifts, e.g. ${n.example}`);
  const c = report.coverage;
  lines.push(`coverage: seeds ${c.first} to ${c.last} as the generator makes them, and the Guardians of the worlds of those seeds, each composed at rest (no Titan, no bred creature): ${c.asked} creatures (${c.guardians} Guardians), ${c.full} drawn in full, ${c.noScaffold} with no scaffold, ${c.missingPart} with a part missing (${c.fallsBack} of them drawn as the fallback), ${c.composeGap} with a pose or skin gap`);
  for (const r of c.rows) lines.push(`coverage: ${r.family} ${r.tier}: ${r.asked} asked, ${r.full} in full, ${r.noScaffold} no scaffold, ${r.missingPart} part missing (${r.fallsBack} drawn as the fallback), ${r.composeGap} pose or skin gap`);
  for (const m of c.scaffolds) lines.push(`coverage: no scaffold ${m.id} (x${m.count})`);
  for (const m of c.parts) lines.push(`coverage: missing part ${m.id} (x${m.count})`);
  for (const m of c.gaps) lines.push(`coverage: gap ${m.id} (x${m.count})`);
  const errors = lines.filter((l) => l.startsWith('error:')).length;
  const n = report.partial?.length ?? 0;
  const partial = n === 0 ? '' : ` (partial: ${n} scaffold${n === 1 ? '' : 's'} not sampled)`;
  return `check-pack: ${report.ok ? 'OK' : `FAIL (${errors} distinct errors)`}${partial}\n${lines.join('\n')}\n`;
}

// A thread of checkPackOnThreads: it parses the pack text it is sent, then takes scaffold after scaffold off the shared
// counter and answers each with its place in the catalogue and its findings; null says it has no more to take.
if (parentPort !== null && workerData?.checkPackNext !== undefined) {
  parentPort.once('message', (text) => {
    const catalogue = withoutGrowth(parseCatalogueText(text));
    const scaffolds = [...catalogue.scaffolds.values()];
    const kit = samplingKit(catalogue);
    const next = workerData.checkPackNext;
    for (let at = Atomics.add(next, 0, 1); at < scaffolds.length; at = Atomics.add(next, 0, 1)) parentPort.postMessage({ at, found: scaffoldFindings(catalogue, scaffolds[at], kit) });
    parentPort.postMessage(null);
  });
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith('--'));
  const flags = args.filter((a) => a.startsWith('--'));
  const range = flags.map((f) => /^--coverage-seeds=(\d+)-(\d+)$/.exec(f)).find((m) => m !== null);
  const jobs = flags.map((f) => /^--jobs=(\d+)$/.exec(f)).find((m) => m !== null);
  const known = (f) => f === '--require-coverage' || /^--coverage-seeds=\d+-\d+$/.test(f) || /^--jobs=[1-9]\d*$/.test(f);
  const usage = 'usage: node tools/check-pack.mjs [--require-coverage] [--coverage-seeds=<first>-<last>] [--jobs=<n>] <pack.txt> [more.txt ...]';
  if (files.length === 0 || !flags.every(known)) {
    console.error(usage);
    process.exit(2);
  }
  // One range of 32-bit seeds, first to last: anything else is refused, never walked as something it does not say.
  const refused = flags.filter((f) => f.startsWith('--coverage-seeds=')).length > 1 ? '--coverage-seeds is given twice'
    : !range ? null
      : Number(range[1]) > Number(range[2]) ? `${range[0]} names no seed: the first is after the last`
        : Number(range[2]) > 0xffffffff ? `${range[0]} names a seed above ${0xffffffff}` : null;
  if (refused !== null) {
    console.error(`check-pack: ${refused}\n${usage}`);
    process.exit(2);
  }
  let texts;
  try {
    texts = files.map((f) => readFileSync(f, 'utf8'));
  } catch (error) {
    console.error(`check-pack: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
  // A scenery kit is one file and is checked by the scenery checker; it is never joined to a part pack.
  const scenes = texts.filter(isSceneKitText);
  if (scenes.length > 0) {
    if (scenes.length !== texts.length) {
      console.error(`check-pack: a scenery kit is checked on its own, not with a part pack\n${usage}`);
      process.exit(2);
    }
    process.exit(runSceneChecks(scenes) ? 0 : 1);
  }
  const text = texts.join('\n');
  let report;
  try {
    report = await checkPackOnThreads(text, range ? { coverage: { first: Number(range[1]), last: Number(range[2]) } } : {}, jobs ? Number(jobs[1]) : DEFAULT_JOBS);
  } catch (error) {
    console.error(`check-pack: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
  process.stdout.write(formatReport(report));
  const shortfall = flags.includes('--require-coverage') && report.coverage !== null ? coverageShortfall(report.coverage) : null;
  if (shortfall !== null) console.error(`check-pack: coverage required: ${shortfall}`);
  process.exit(report.ok && shortfall === null ? 0 : 1);
}
