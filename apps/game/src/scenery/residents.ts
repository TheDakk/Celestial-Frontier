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

   PLACEMENT BY SETTING is an IMPROVEMENT on the legacy game (Dakk's rule B of 2026-12-05), switched by
   `PLACEMENT_RULE` below. The legacy game shows only the land class on a land or a shore landing, every one on the
   ground: a sea urchin stood on dry soil and no flyer was ever seen. Under the improvement such a landing draws its
   residents by the same seeded shuffle from ALL the world's animals, and each stands in its own setting: on the
   ground, in the water, at the shore (part in the water) or in the air. One with no free place of its setting is
   passed over for the next in the shuffle; none ever stands in another setting. The deep, the reef and a deck are
   as the legacy game has them under either rule.

   NEAR BIRDS STAND (the ruling from art trial 0756), for every species, named or generated: no species has a flight
   picture yet, and a flyer at rest on an air place stands feet down in the sky. Until `hasFlightPicture` says a
   species has one, an animal whose first medium is the air lives in the air only if its media hold nothing else: one
   that is also of the ground stands on the ground at rest, with a shadow; one also of the water and not of the
   ground is in the water. A generated flyer (the legacy air class) is of the air and the ground.
   HOW MANY and the alert are the painted port's (`worldlife/residents.ts`): three on a wide or a medium view, one on
   a compact one; each plays the motion kit's `idle` and, every 6 to 14 seconds of its own, `alert`. Under reduced
   motion each stands at rest. */
import type { Catalogue } from '@cf/art-format';
import { recipeFor } from '@cf/art-recipe';
import type { ScenePlaces, SceneSlot, SlotKind } from '@cf/art-scene';
import type { SceneRoute } from '@cf/domain-landing';
import { hashInt, mulberry32 } from '@cf/domain-rand';
import { habOf, locoOf } from '@cf/domain-speciestraits';
import { TEMPLATE_NAMES, buildTimeline, restingAction, type TemplateName } from '@cf/motion';
import { earthFaunaMedia, type FaunaMedium } from '@cf/species-data';
import { regionHasFauna } from './profile';

export type Genome = Readonly<Record<string, unknown>>;
const REST = 'rest';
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

/**
 * Where a land or a shore landing stands its residents. `setting`: each in its own setting, drawn from all the
 * world's animals (the improvement; Dakk's rule B of 2026-12-05). `legacy`: the legacy game's, the land class alone
 * and every one on a ground place. Both are built and tested; this line chooses.
 *
 * PLACEMENT ONLY. `legacy` gives the old game's picks on ground places, not the old game's picture: contact (the
 * shadow) and the scene's colour and soft outline are the painter's and apply under either value.
 */
export const PLACEMENT_RULE: 'setting' | 'legacy' = 'setting';
/** Where a resident lives in the scene. `shore`: at the near bank's waterline, part in the water. */
export type ResidentSetting = 'land' | 'water' | 'shore' | 'air';
/** The kind of place a resident of each setting stands on. */
const SETTING_PLACES: Readonly<Record<ResidentSetting, SlotKind>> = Object.freeze({ land: 'ground', water: 'water', shore: 'shore', air: 'air' });

/** How a creature gets about, as the legacy landing classes it (11078-11083). */
export function residentClass(genome: Genome): ResidentClass {
  const loco = locoOf(genome as Record<string, unknown>);
  const habitat = habOf(genome as Record<string, unknown>);
  if (/swim|filter|current/.test(loco) || /open ocean|sea shallows|vent fields/.test(habitat)) return 'aqua';
  if (/glider|floater|drift/.test(loco) || /cloud decks/.test(habitat)) return 'air';
  return 'land';
}

/**
 * Whether a species has a picture of itself in flight, to be shown on an air place. None has one today: every pack
 * holds standing poses only. The flight-shape work switches this on for the species it draws, and nothing else
 * changes then: a flyer with a flight picture lives in the air (`residentSetting`).
 */
export function hasFlightPicture(_genome: Genome): boolean {
  return false;
}

/** The media of each legacy class, for a species with no profile of its own: a flyer is of the air and, at rest, of the ground. */
const CLASS_MEDIA: Readonly<Record<ResidentClass, readonly FaunaMedium[]>> = Object.freeze({ land: ['ground'], aqua: ['water'], air: ['air', 'ground'] });

/**
 * The media a species lives in, in order: its profile's where its name has one (the Earth animals do), else its
 * legacy class's. The rules that follow read the media alone, the same for every species whatever its origin.
 */
export function residentMedia(genome: Genome): readonly FaunaMedium[] {
  const name = genome['_earthName'];
  const media = typeof name === 'string' ? earthFaunaMedia(name) : undefined;
  return media !== undefined && media.length > 0 ? media : CLASS_MEDIA[residentClass(genome)];
}

/** The setting of an animal of these media, in order (at least one): see `residentSetting`. */
export function mediaSetting(media: readonly FaunaMedium[], shore: boolean, flies: boolean): ResidentSetting {
  if (media.includes('ground') && media.includes('water')) return shore ? 'shore' : 'land';
  if (media[0] === 'air' && !flies) return media.includes('ground') ? 'land' : media.includes('water') ? 'water' : 'air';
  return media[0] === 'ground' || media[0] === undefined ? 'land' : media[0];
}

/**
 * The setting a creature lives in, read from its media (`residentMedia`): one of both the ground and the water lives
 * at the shore where the scene has a free shore place (`shore`), else on the ground; any other lives in the first
 * medium, but that one of the air with no flight picture (`flies` false) lives in the air only when its media hold
 * nothing else: also of the ground, it is on the ground; else also of the water, in the water.
 */
export function residentSetting(genome: Genome, shore: boolean, flies: boolean = hasFlightPicture(genome)): ResidentSetting {
  return mediaSetting(residentMedia(genome), shore, flies);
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
  if (cls === 'land') shuffle(of, planetSeed, salt);
  return of.slice(0, LEGACY_MOST[cls]);
}

/** The legacy landing's shuffle (11108), in place: the stream of the world's seed and the landing's own salt. */
function shuffle(of: Genome[], planetSeed: number, salt: number): void {
  const draw = mulberry32(hashInt(planetSeed, 0x5eed, salt + 7) >>> 0);
  for (let i = of.length - 1; i > 0; i--) {
    const j = (draw() * (i + 1)) | 0;
    const held = of[i]!;
    of[i] = of[j]!;
    of[j] = held;
  }
}

/** Every animal of the roster in the order a land or a shore landing meets them under placement by setting: the
 *  legacy shuffle, over all the world's animals and not the land class alone. */
export function meetResidents(roster: readonly Genome[], planetSeed: number, salt: number): Genome[] {
  const of = roster.filter((genome) => genome['kingdom'] === 'fauna');
  shuffle(of, planetSeed, salt);
  return of;
}

/** The plants a land or a shore scene stands: the first two land plants of the roster. */
export function pickFlora(roster: readonly Genome[], route: SceneRoute): Genome[] {
  if (route !== 'land' && route !== 'island') return [];
  return roster.filter((genome) => genome['kingdom'] === 'flora' && !genome['aq'] && !genome['af']).slice(0, FLORA_COUNT);
}

export interface Resident {
  readonly genome: Genome;
  readonly kind: 'animal' | 'plant';
  /** Where it lives in the scene: the setting of the place it stands on. */
  readonly setting: ResidentSetting;
  /** The place it stands on, in the scene's own pixels: its column and the row its feet rest on (in the water and at
   *  the shore, the row of the water's surface on it). */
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
  /** `places:<kind>` when the scene marks fewer places than there are residents to stand. Under placement by
   *  setting: a kind the scene marks NO place of, when a species the landing met needed one (the kit lacks them,
   *  and it is said whether or not the view filled); and a kind whose places were all taken or not free, only when
   *  fewer stand in the end than the view holds. */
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
  places: ScenePlaces;
  /** The world has plant life to draw (the card's Life row). */
  vegetation: boolean;
  /** The scene's water (the scene request's): where it is frozen or gone no place in the water or at the shore is
   *  free. Liquid when not said. */
  water?: 'liquid' | 'frozen' | 'none';
  faunaFree?: typeof FAUNA_FREE_RULE;
  placement?: typeof PLACEMENT_RULE;
  /** Whether a species has a flight picture: `hasFlightPicture` when not given. */
  flight?: (genome: Genome) => boolean;
}>): ResidentPlan {
  const { route, places } = input;
  const gaps: string[] = [];
  const of = (kind: SlotKind): readonly SceneSlot[] => places[kind] ?? [];
  const one = (genome: Genome, slot: SceneSlot, as: Resident['kind'], setting: ResidentSetting, draw: () => number): Resident => Object.freeze({
    genome, kind: as, setting, place: Object.freeze({ x: slot.x, ground: slot.ground }),
    mirrored: draw() < 0.5,
    alertEveryMs: as === 'plant' ? 0 : RESIDENT_ALERT.minGapMs + Math.floor(draw() * (RESIDENT_ALERT.maxGapMs - RESIDENT_ALERT.minGapMs)),
  });
  const farToNear = (stood: Resident[]): Resident[] => stood.sort((a, b) => a.place.ground - b.place.ground);
  const stand = (genomes: readonly Genome[], kind: SlotKind, as: Resident['kind'], setting: ResidentSetting, draw: () => number): Resident[] => {
    const stood = genomes.slice(0, of(kind).length).map((genome, i) => one(genome, of(kind)[i]!, as, setting, draw));
    if (stood.length < genomes.length) gaps.push(`places:${kind}`);
    return farToNear(stood);
  };
  /** Each animal the landing meets takes the next free place of its own setting, until the view holds its count. */
  const bySetting = (count: number, draw: () => number): Resident[] => {
    const liquid = (input.water ?? 'liquid') === 'liquid';
    const free: Record<ResidentSetting, SceneSlot[]> = { land: [...of('ground')], water: liquid ? [...of('water')] : [], shore: liquid ? [...of('shore')] : [], air: [...of('air')] };
    // Decided once for the landing, from the places free as it opens: when every shore place is taken a further
    // animal of the shore is passed over (none stands in another setting), and with no shore place free at all
    // (a kit that marks none, a frozen or dry river) each stands on the ground.
    const shore = free.shore.length > 0;
    const stood: Resident[] = [];
    const [lacking, taken] = [new Set<string>(), new Set<string>()];
    for (const genome of meetResidents(input.roster, input.planetSeed, input.salt)) {
      if (stood.length >= count) break;
      const setting = residentSetting(genome, shore, (input.flight ?? hasFlightPicture)(genome));
      const slot = free[setting].shift();
      if (slot !== undefined) stood.push(one(genome, slot, 'animal', setting, draw));
      else (of(SETTING_PLACES[setting]).length === 0 ? lacking : taken).add(`places:${SETTING_PLACES[setting]}`);
    }
    gaps.push(...[...new Set([...lacking, ...(stood.length < count ? taken : [])])].sort());
    return farToNear(stood);
  };
  const empty = (input.faunaFree ?? FAUNA_FREE_RULE) === 'none' && input.regionKey !== null && !regionHasFauna(input.regionKey);
  // The painted port's stream for a resident's facing and alert, by the world and the landing.
  const draw = mulberry32(hashInt(input.planetSeed, 0x5e51, input.salt) >>> 0);
  const life = SCENE_LIFE[route];
  const count = Math.min(RESIDENT_COUNT[input.sizeClass], LEGACY_MOST[life.cls]);
  const residents = empty ? []
    : life.cls === 'land' && (input.placement ?? PLACEMENT_RULE) === 'setting' ? bySetting(count, draw)
      : stand(pickResidents(input.roster, input.planetSeed, input.salt, route).slice(0, RESIDENT_COUNT[input.sizeClass]), life.places, 'animal', life.cls === 'aqua' ? 'water' : life.cls, draw);
  const flora = stand(input.vegetation ? pickFlora(input.roster, route) : [], 'flora', 'plant', 'land', mulberry32(hashInt(input.planetSeed, 0xf10a, input.salt) >>> 0));
  return Object.freeze({ residents: Object.freeze(residents), flora: Object.freeze(flora), gaps: Object.freeze(gaps) });
}

/**
 * A resident as the painter stands it, in the pose it is doing now: its picture in that pose, its picture at rest
 * (the shadow under it is measured from that, so it does not shift as the pose changes) and its setting. `picture`
 * gives a species' picture in a pose.
 */
export function stoodResident<P>(resident: Resident, pose: ResidentPose, picture: (genome: Genome, pose: string) => P): {
  readonly picture: P; readonly rest: P; readonly x: number; readonly ground: number; readonly mirrored: boolean; readonly kind: Resident['kind']; readonly setting: ResidentSetting;
} {
  return {
    picture: picture(resident.genome, pose.pose), rest: picture(resident.genome, REST), x: resident.place.x, ground: resident.place.ground,
    mirrored: pose.mirrored, kind: resident.kind, setting: resident.setting,
  };
}

export interface ResidentPose {
  /** The pose its picture is drawn in. */
  readonly pose: string;
  readonly mirrored: boolean;
  /** `pose:<name>` for each pose the action asked for that its pack lacks. */
  readonly gaps: readonly string[];
}
const isTemplate = (name: string): name is TemplateName => (TEMPLATE_NAMES as readonly string[]).includes(name);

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
