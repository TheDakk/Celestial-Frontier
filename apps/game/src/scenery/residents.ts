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
   passed over for the next in the shuffle; none ever stands in another setting.

   THE SEA FLOOR is an IMPROVEMENT too (the legacy game drew its corals by code and stood no bottom animal). Under
   placement by setting the deep and the reef stand the animals of the water in the roster's order, three at most as
   before (`deepSetting`: a named species only when the water is its first medium): one whose media hold the ground
   too (it stands on a surface: `setting.ts`) on the kit's ground places, the sea floor; a swimmer on its water
   places; and the sea plants rooted on the bed on its flora places. A deck stands
   the animals whose media hold the air. Under the legacy rule all three are as the legacy game has them.

   ROOM is an IMPROVEMENT on the legacy game (`room.ts`), of placement by setting and of animals only: given each
   species' drawn box and the scene's size, an animal takes a free place of its kind where its box is wholly in the
   scene and in the way of no animal already stood (`inTheWay`); with no such place it is passed over and
   `room:<setting>` (on the sea floor `room:floor`) is said, once for each passed over. Plants are not part of it,
   either way: each stands on its flora place as it always has, and the painter draws all far to near. Under the
   legacy rule, or not given the boxes, each stands on the next free place, as before. A swimmer is never passed
   over for shallow water alone: it sits as deep as the water allows (`swimRows`), on the free water place that
   holds the most of it, and is passed over only where no place would hold a third of it.

   NEAR BIRDS STAND (the ruling from art trial 0756), for every species, named or generated: no species has a flight
   picture yet, and a flyer at rest on an air place stands feet down in the sky. Until `hasFlightPicture` says a
   species has one, an animal whose first medium is the air lives in the air only if its media hold nothing else: one
   that is also of the ground stands on the ground at rest, with a shadow; one also of the water and not of the
   ground is in the water. A generated flyer (an airborne row: `setting.ts`) is of the air and the ground.
   HOW MANY and the alert are the painted port's (`worldlife/residents.ts`): three on a wide or a medium view, one on
   a compact one; each plays the motion kit's `idle` and, every 6 to 14 seconds of its own, `alert`. Under reduced
   motion each stands at rest. */
import type { Catalogue } from '@cf/art-format';
import { GROWTH_FORMS, growthFormOf, recipeFor, resolveBody, seedShape } from '@cf/art-recipe';
import { inTheWater, swimRows, wadeRows, type ScenePlaces, type SceneSlot, type SlotKind } from '@cf/art-scene';
import type { SceneRoute } from '@cf/domain-landing';
import { hashInt, mulberry32 } from '@cf/domain-rand';
import { TEMPLATE_NAMES, buildTimeline, restingAction, type TemplateName } from '@cf/motion';
import { regionHasFauna } from './profile';
import { boxOf, fits, placedAt, rectAt, waterUnder, type Box, type Placed, type Standing } from './room';
import { PLACEMENT_RULE, deepSetting, hasFlightPicture, residentClass, residentMedia, residentSetting, standsInWater, type Genome, type ResidentClass, type ResidentSetting } from './setting';

export { PLACEMENT_RULE, hasFlightPicture, mediaOf, mediaSetting, residentClass, residentMedia, residentSetting, standsInWater } from './setting';
export type { Genome, ResidentClass, ResidentSetting } from './setting';

const REST = 'rest';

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

/** The kind of place a resident of each setting stands on. */
const SETTING_PLACES: Readonly<Record<ResidentSetting, SlotKind>> = Object.freeze({ land: 'ground', water: 'water', shore: 'shore', air: 'air' });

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

/** The plants the sea floor stands (the deep and the reef, under placement by setting): the first two sea plants of
 *  the roster whose growth form holds the bed (`GROWTH_FORMS`: a kelp column, a sea meadow, a reef mound; a raft
 *  floats and a bloom drifts, and neither is rooted there). An IMPROVEMENT: the legacy game drew its corals by code. */
export function pickSeaFlora(roster: readonly Genome[]): Genome[] {
  const rooted = (genome: Genome): boolean => {
    const form = growthFormOf(resolveBody(genome, seedShape(genome)));
    return form !== null && GROWTH_FORMS[form]?.hold === 'ground';
  };
  return roster.filter((genome) => genome['kingdom'] === 'flora' && Boolean(genome['aq']) && rooted(genome)).slice(0, FLORA_COUNT);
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
   *  fewer stand in the end than the view holds. `room:<setting>` for each
   *  animal passed over because no free place of its kind had room for its drawn box. */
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
  /** The scene's size and each species' drawn box at rest (null: it draws nothing): given both, a resident stands
   *  only where it has room (`room.ts`). */
  scene?: { readonly w: number; readonly h: number } | undefined;
  boxOf?: ((genome: Genome) => Box | null) | undefined;
  /** The rows of the scene's water band, or null, and where the scene covers the band (its ground plane): a resident
   *  of the water or the shore on a bank's place in the band stands part below the surface (the painter's rule). A
   *  wader's part below takes no room. A swimmer is drawn under water too, as deep as the water under the place
   *  holds; it takes the free place where the most of it is under, and none where less than a third would be. */
  band?: { readonly first: number; readonly last: number; readonly covered?: (x: number, y: number) => boolean } | null | undefined;
  /** The packs, for the body a named species is drawn on (`standsInWater`). Not given, a named species is read from its profile alone. */
  catalogue?: Pick<Catalogue, 'species'> | undefined;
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
  // Room: the boxes stood so far, and the first of the free places where a box is clear of them and of the edge.
  const rects: Placed[] = [];
  const banked = route === 'land' || route === 'island';
  const liquid = (input.water ?? 'liquid') === 'liquid';
  // Room is of placement by setting, and of animals: the legacy rule stands its picks as the legacy game did, and a
  // plant stands on its flora place as it always has (cut by the frame's side, it reads as framing).
  const roomy = (input.placement ?? PLACEMENT_RULE) === 'setting' && input.scene !== undefined && input.boxOf !== undefined;
  const boxFor = (genome: Genome, as: Resident['kind']): Box | null => (roomy && as === 'animal' ? input.boxOf!(genome) : null);
  /** How a box stands on a place facing one way: the rows of it under the surface (a swimmer's are drawn, and as many
   *  as the water under the place holds); and whether a swimmer is in the water there, a third of it at least. */
  const standing = (box: Box, slot: SceneSlot, setting: ResidentSetting, mirrored: boolean): { how: Standing; swims: boolean } => {
    const band = input.band ?? null;
    const wet = banked && liquid && (setting === 'water' || setting === 'shore') && band !== null && slot.ground >= band.first && slot.ground <= band.last;
    // In the air, and in the water off a bank, a place's row is a height: there is no far and near between two.
    if (!wet) return { how: { mirrored, ...(setting === 'air' || (!banked && setting === 'water') ? { flat: true } : {}) }, swims: true };
    if (setting !== 'water') return { how: { mirrored, sunk: wadeRows(box.h, 'shore') }, swims: true };
    const sunk = swimRows(box.h, waterUnder(band, slot, box.h));
    return { how: { mirrored, sunk, below: true }, swims: inTheWater(box.h, sunk) };
  };
  /** Takes the best of `free` with room for the genome out of it, and stands it there; undefined when none has. The
   *  best is the first, but for a swimmer: the one where the most of it is under water. */
  const take = (genome: Genome, free: SceneSlot[], as: Resident['kind'], setting: ResidentSetting, draw: () => number): Resident | undefined => {
    const box = boxFor(genome, as);
    let [at, most] = [box === null ? 0 : -1, -1];
    for (let i = 0; box !== null && i < free.length; i++) {
      // Facing is drawn after the place is taken: a place has room when the box fits facing either way.
      const ways = [false, true].map((mirrored) => standing(box, free[i]!, setting, mirrored));
      if (!ways.every(({ how, swims }) => swims && fits(box, free[i]!, rects, input.scene!, how))) continue;
      const under = Math.min(...ways.map(({ how }) => how.sunk ?? 0));
      if (under > most) [at, most] = [i, under];
      if (setting !== 'water') break;
    }
    if (at < 0) return undefined;
    const [slot] = free.splice(at, 1) as [SceneSlot];
    const stood = one(genome, slot, as, setting, draw);
    if (box !== null) rects.push(placedAt(box, slot, standing(box, slot, setting, stood.mirrored).how));
    return stood;
  };
  const stand = (genomes: readonly Genome[], kind: SlotKind, as: Resident['kind'], setting: ResidentSetting, draw: () => number): Resident[] => {
    const free = [...of(kind)];
    const stood: Resident[] = [];
    for (const genome of genomes) {
      if (free.length === 0) { gaps.push(`places:${kind}`); break; }
      const resident = take(genome, free, as, setting, draw);
      if (resident !== undefined) stood.push(resident);
    }
    return farToNear(stood);
  };
  /** Each animal the landing meets takes a free place of its own setting, until the view holds its count. `met` are
   *  the animals in the order it meets them; `settingOf` says where each lives, given whether a shore place is free. */
  const wadesOrSwims = (genome: Genome): boolean => standsInWater(genome, input.catalogue);
  const bySetting = (count: number, draw: () => number, met: readonly Genome[], settingOf: (genome: Genome, shore: boolean) => ResidentSetting): Resident[] => {
    // On a bank the water must be liquid for a place in it to be free; the deep and the reef are water whatever the world's is.
    const wet = liquid || !banked;
    const free: Record<ResidentSetting, SceneSlot[]> = { land: [...of('ground')], water: wet ? [...of('water')] : [], shore: wet ? [...of('shore')] : [], air: [...of('air')] };
    // Decided once for the landing, from the places free as it opens: when every shore place is taken a further
    // animal of the shore is passed over (none stands in another setting), and with no shore place free at all
    // (a kit that marks none, a frozen or dry river) each stands on the ground.
    const shore = free.shore.length > 0;
    const stood: Resident[] = [];
    const [lacking, taken, crowded] = [new Set<string>(), new Set<string>(), [] as string[]];
    for (const genome of met) {
      if (stood.length >= count) break;
      const setting = settingOf(genome, shore);
      // A body of the water that stands on a surface is of the shore, and where no shore place is free or has room
      // for it, of the water as a swimmer sits: it is not passed over while the water has a place.
      const settings: readonly ResidentSetting[] = setting === 'shore' && wadesOrSwims(genome) ? ['shore', 'water'] : [setting];
      let resident: Resident | undefined;
      let last = setting;
      for (const tried of settings) {
        last = tried;
        if (free[tried].length === 0) continue;
        resident = take(genome, free[tried], 'animal', tried, draw);
        if (resident !== undefined) break;
      }
      if (resident !== undefined) stood.push(resident);
      else if (free[last].length === 0) (of(SETTING_PLACES[last]).length === 0 ? lacking : taken).add(`places:${SETTING_PLACES[last]}`);
      else crowded.push(`room:${life.cls === 'aqua' && last === 'land' ? 'floor' : last}`);
    }
    gaps.push(...[...new Set([...lacking, ...(stood.length < count ? taken : [])])].sort(), ...crowded);
    return farToNear(stood);
  };
  const empty = (input.faunaFree ?? FAUNA_FREE_RULE) === 'none' && input.regionKey !== null && !regionHasFauna(input.regionKey);
  // The painted port's stream for a resident's facing and alert, by the world and the landing.
  const draw = mulberry32(hashInt(input.planetSeed, 0x5e51, input.salt) >>> 0);
  const life = SCENE_LIFE[route];
  const count = Math.min(RESIDENT_COUNT[input.sizeClass], LEGACY_MOST[life.cls]);
  const bySettingRule = (input.placement ?? PLACEMENT_RULE) === 'setting';
  const fauna = input.roster.filter((genome) => genome['kingdom'] === 'fauna');
  const holds = (genome: Genome, medium: 'ground' | 'water' | 'air'): boolean => residentMedia(genome, 'setting').includes(medium);
  const residents = empty ? []
    : !bySettingRule ? stand(pickResidents(input.roster, input.planetSeed, input.salt, route).slice(0, RESIDENT_COUNT[input.sizeClass]), life.places, 'animal', life.cls === 'aqua' ? 'water' : life.cls, draw)
      : life.cls === 'land' ? bySetting(count, draw, meetResidents(input.roster, input.planetSeed, input.salt), (genome, shore) => residentSetting(genome, shore, (input.flight ?? hasFlightPicture)(genome), input.catalogue))
        // The deep and the reef: the animals of the water in the roster's order (the legacy game does not shuffle
        // the deep), one that stands on a surface on the sea floor's ground places, a swimmer on the water places.
        : life.cls === 'aqua' ? bySetting(count, draw, fauna.filter((genome) => deepSetting(genome, input.catalogue) !== null), (genome) => deepSetting(genome, input.catalogue) ?? 'water')
          // A deck: the animals of the air, in the roster's order, on the air places.
          : bySetting(count, draw, fauna.filter((genome) => holds(genome, 'air')), () => 'air');
  const plants = !input.vegetation ? [] : bySettingRule && life.cls === 'aqua' ? pickSeaFlora(input.roster) : pickFlora(input.roster, route);
  const flora = stand(plants, 'flora', 'plant', 'land', mulberry32(hashInt(input.planetSeed, 0xf10a, input.salt) >>> 0));
  return Object.freeze({ residents: Object.freeze(residents), flora: Object.freeze(flora), gaps: Object.freeze(gaps) });
}

/**
 * A resident as the painter stands it, in the pose it is doing now: its picture in that pose, its picture at rest
 * (the shadow under it is measured from that, so it does not shift as the pose changes) and its setting. `picture`
 * gives a species' picture in a pose.
 */
export function stoodResident<P>(resident: Resident, pose: ResidentPose, picture: (genome: Genome, pose: string) => P): {
  readonly picture: P; readonly rest: P; readonly x: number; readonly ground: number; readonly mirrored: boolean; readonly kind: Resident['kind']; readonly setting: ResidentSetting;
  readonly name: string;
} {
  const { _earthName: named, seed } = resident.genome;
  return {
    picture: picture(resident.genome, pose.pose), rest: picture(resident.genome, REST), x: resident.place.x, ground: resident.place.ground,
    mirrored: pose.mirrored, kind: resident.kind, setting: resident.setting, name: typeof named === 'string' && named.length > 0 ? named : String(seed),
  };
}

/** A species' drawn box at rest, for the planner's room (`planResidents`): from the same picture the painter stands. */
export function residentBox(genome: Genome, picture: (genome: Genome, pose: string) => { readonly buffer: Parameters<typeof boxOf>[0] }): Box | null {
  return boxOf(picture(genome, REST).buffer);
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
