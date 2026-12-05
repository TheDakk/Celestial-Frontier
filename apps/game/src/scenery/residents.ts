/* The world's own creatures and plants that stand in a landing's scene: which, where, and what each is doing.

   WHICH is the legacy game's (LEGACY 1.8.9, main.js `openLandingVista` 11078-11127):
   - the world's fauna are classed by how they move and where they live: swimmers, flyers, and the rest on land
     (`clsOf` 11078-11083);
   - on the land and the shore the land fauna are shuffled by a stream of the world's seed and the landing's own
     salt, `mulberry32(hashInt(seed, 0x5EED, salt + 7))`, and the first three stand (11108, 11110-11113): another
     landing meets other locals;
   - the deep and the reef swim the first three swimmers in the roster's order (11146), and a gas world's deck flies
     its first two flyers (11118-11119): neither is shuffled;
   - the plants are the first two land plants of the roster (11127).
   The legacy game also meant to stand first the animals whose family belongs to the region rolled (11109-11112), but
   reads the family list from a row that has none (the list is the biome profile's), so that never happens: not
   ported. Whether a region whose profile lists no fauna family stands none is `FAUNA_FREE_RULE` below.

   WHERE is the scenery kit's: each stands on a place the kit marks for its kind, in the order the world takes them.
   HOW MANY and the alert are the painted port's (`worldlife/residents.ts`): three on a wide or a medium view, one on
   a compact one; each plays the motion kit's `idle` and, every 6 to 14 seconds of its own, `alert`. Under reduced
   motion each stands at rest. */
import type { Catalogue } from '@cf/art-format';
import { recipeFor } from '@cf/art-recipe';
import type { SceneSlot, SlotKind } from '@cf/art-scene';
import type { SceneRoute } from '@cf/domain-landing';
import { hashInt, mulberry32 } from '@cf/domain-rand';
import { habOf, locoOf } from '@cf/domain-speciestraits';
import { TEMPLATE_NAMES, buildTimeline, restingAction, type TemplateName } from '@cf/motion';
import { regionHasFauna } from './profile';

export type Genome = Readonly<Record<string, unknown>>;
export type ResidentClass = 'land' | 'aqua' | 'air';

/** How many creatures stand in a scene, by the view (the painted port's desktop 3, phone 1). */
export const RESIDENT_COUNT = Object.freeze({ compact: 1, medium: 3, wide: 3 });
/** The most the legacy game stands of each kind, whatever the view. */
const LEGACY_MOST: Readonly<Record<ResidentClass, number>> = Object.freeze({ land: 3, aqua: 3, air: 2 });
/** The most plants (LEGACY 11127). */
export const FLORA_COUNT = 2;
/** A resident looks up every 6 to 14 seconds of its own (the painted port's RESIDENT_ALERT). */
export const RESIDENT_ALERT = Object.freeze({ minGapMs: 6000, maxGapMs: 14000 });

/**
 * What a region whose biome profile lists no fauna family stands. `legacy`: the world's animals, as everywhere (the
 * legacy game stands and offers them in every region; Dakk's ruling of 2026-11-27, until the fauna filter's design is
 * decided). `none`: no resident at all, the rule the fauna filter's design proposes. Both are built and tested; this
 * line chooses.
 */
export const FAUNA_FREE_RULE: 'legacy' | 'none' = 'legacy';

/** How a creature gets about, as the legacy landing classes it (11078-11083). */
export function residentClass(genome: Genome): ResidentClass {
  const loco = locoOf(genome as Record<string, unknown>);
  const habitat = habOf(genome as Record<string, unknown>);
  if (/swim|filter|current/.test(loco) || /open ocean|sea shallows|vent fields/.test(habitat)) return 'aqua';
  if (/glider|floater|drift/.test(loco) || /cloud decks/.test(habitat)) return 'air';
  return 'land';
}

/** The kind of creature each scene shows, and the kind of place it stands on. */
const SCENE_LIFE: Readonly<Record<SceneRoute, { readonly cls: ResidentClass; readonly places: SlotKind }>> = Object.freeze({
  land: { cls: 'land', places: 'ground' }, island: { cls: 'land', places: 'ground' },
  reef: { cls: 'aqua', places: 'water' }, abyss: { cls: 'aqua', places: 'water' }, deck: { cls: 'air', places: 'air' },
});

/** The creatures of the roster a landing by this route shows, in the order they take their places: at most three
 *  (two on a deck). `roster` is every species of the world; `salt` is the landing's own (`landingSalt`). */
export function pickResidents(roster: readonly Genome[], planetSeed: number, salt: number, route: SceneRoute): Genome[] {
  const { cls } = SCENE_LIFE[route];
  const of = roster.filter((genome) => genome['kingdom'] === 'fauna' && residentClass(genome) === cls);
  if (cls === 'land') {
    const draw = mulberry32(hashInt(planetSeed, 0x5eed, salt + 7) >>> 0);
    for (let i = of.length - 1; i > 0; i--) {
      const j = (draw() * (i + 1)) | 0;
      const held = of[i]!;
      of[i] = of[j]!;
      of[j] = held;
    }
  }
  return of.slice(0, LEGACY_MOST[cls]);
}

/** The plants a land or a shore scene stands: the first two land plants of the roster. */
export function pickFlora(roster: readonly Genome[], route: SceneRoute): Genome[] {
  if (route !== 'land' && route !== 'island') return [];
  return roster.filter((genome) => genome['kingdom'] === 'flora' && !genome['aq'] && !genome['af']).slice(0, FLORA_COUNT);
}

export interface Resident {
  readonly genome: Genome;
  readonly kind: 'animal' | 'plant';
  /** The place it stands on, in the scene's own pixels: its column and the row its feet rest on. */
  readonly place: { readonly x: number; readonly ground: number };
  /** Faces left. */
  readonly mirrored: boolean;
  /** How often it looks up, in whole milliseconds; 0 for a plant. */
  readonly alertEveryMs: number;
}
export interface ResidentPlan {
  /** Far to near: the order they are drawn in. */
  readonly residents: readonly Resident[];
  readonly flora: readonly Resident[];
  /** `places:<kind>` when the scene marks fewer places than there are residents to stand. */
  readonly gaps: readonly string[];
}

/** Who stands where in one landing's scene. `places` are the scene's own (`ComposedScene.slots`). */
export function planResidents(input: Readonly<{
  roster: readonly Genome[];
  planetSeed: number;
  salt: number;
  route: SceneRoute;
  regionKey: string | null;
  sizeClass: keyof typeof RESIDENT_COUNT;
  places: Readonly<Record<SlotKind, readonly SceneSlot[]>>;
  /** The world has plant life to draw (the card's Life row). */
  vegetation: boolean;
  faunaFree?: typeof FAUNA_FREE_RULE;
}>): ResidentPlan {
  const { route, places } = input;
  const gaps: string[] = [];
  const stand = (genomes: readonly Genome[], kind: SlotKind, as: Resident['kind'], draw: () => number): Resident[] => {
    const stood = genomes.slice(0, places[kind].length).map((genome, i): Resident => Object.freeze({
      genome, kind: as, place: Object.freeze({ x: places[kind][i]!.x, ground: places[kind][i]!.ground }),
      mirrored: draw() < 0.5,
      alertEveryMs: as === 'plant' ? 0 : RESIDENT_ALERT.minGapMs + Math.floor(draw() * (RESIDENT_ALERT.maxGapMs - RESIDENT_ALERT.minGapMs)),
    }));
    if (stood.length < genomes.length) gaps.push(`places:${kind}`);
    return stood.sort((a, b) => a.place.ground - b.place.ground);
  };
  const empty = (input.faunaFree ?? FAUNA_FREE_RULE) === 'none' && input.regionKey !== null && !regionHasFauna(input.regionKey);
  const picked = empty ? [] : pickResidents(input.roster, input.planetSeed, input.salt, route).slice(0, RESIDENT_COUNT[input.sizeClass]);
  // The painted port's stream for a resident's facing and alert, by the world and the landing.
  const draw = mulberry32(hashInt(input.planetSeed, 0x5e51, input.salt) >>> 0);
  const residents = stand(picked, SCENE_LIFE[route].places, 'animal', draw);
  const flora = stand(input.vegetation ? pickFlora(input.roster, route) : [], 'flora', 'plant', mulberry32(hashInt(input.planetSeed, 0xf10a, input.salt) >>> 0));
  return Object.freeze({ residents: Object.freeze(residents), flora: Object.freeze(flora), gaps: Object.freeze(gaps) });
}

export interface ResidentPose {
  /** The pose its picture is drawn in. */
  readonly pose: string;
  readonly mirrored: boolean;
  /** `pose:<name>` for each pose the action asked for that its pack lacks. */
  readonly gaps: readonly string[];
}
const isTemplate = (name: string): name is TemplateName => (TEMPLATE_NAMES as readonly string[]).includes(name);
const REST = 'rest';

/** What a resident is doing `ms` after the scene opened: its resting loop, and for the length of the motion kit's
 *  `alert` at the start of each of its alert periods, that. Never throws: a body the kit has no template for rests. */
export function residentPose(resident: Resident, catalogue: Catalogue, ms: number, reducedMotion: boolean): ResidentPose {
  const still: ResidentPose = { pose: REST, mirrored: resident.mirrored, gaps: [] };
  let template: string;
  let held: ReadonlySet<string>;
  try {
    const recipe = recipeFor(resident.genome, [], catalogue);
    template = recipe.template ?? recipe.family;
    held = new Set(Object.keys(catalogue.scaffolds.get(recipe.scaffoldId)?.poses ?? {}));
  } catch {
    return still;
  }
  if (!isTemplate(template)) return still;
  const size = resident.genome['size'];
  const mass = typeof size === 'number' && Number.isInteger(size) && size >= 0 && size <= 5 ? size : 'medium';
  const resting = restingAction(template);
  const alerting = resting === 'idle' && !reducedMotion && resident.alertEveryMs > 0;
  const action = alerting ? buildTimeline(template, 'alert', mass, held, false) : null;
  const local = alerting ? ((ms % resident.alertEveryMs) + resident.alertEveryMs) % resident.alertEveryMs : 0;
  const frame = action?.frames.find((one) => local >= one.startMs && local < one.startMs + one.holdMs)
    ?? buildTimeline(template, resting, mass, held, reducedMotion, Number(resident.genome['seed']) | 0).frames[0];
  return { pose: frame?.pose ?? REST, mirrored: resident.mirrored !== (frame?.mirrored ?? false), gaps: action?.gaps ?? [] };
}
