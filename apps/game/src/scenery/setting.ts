/* The setting a creature lives in: the media it is of (the ground, the water, the air) and, from those, where in a
   scene it stands.

   ONE RULE FOR A GENERATED CREATURE (an IMPROVEMENT on the legacy game, under placement by setting): where it stands
   follows the body it is DRAWN with (`resolveBody`, the art recipe's: aquatic and airborne from the movement row and
   the habitat row of its genes, and the legs its body asks for). Aquatic gives the water, airborne the air, neither
   the ground. A creature drawn for the water that does not stand on a surface (a fish, a flippered swimmer, a
   tentacled, serpentine or gelatinous body) is never of the ground; one drawn for the water that DOES (`standsOnSurface`:
   on legs, or a family whose own shape stands on legs or a foot) is of the ground and the water: the shore. A flyer is of the air and, at rest, of the ground (near birds stand: art trial 0756). One both
   aquatic and airborne keeps the water and gains the air.

   A NAMED SPECIES KEEPS ITS OWN: where a name has a profile (the Earth animals do) the profile's media are that
   species' data, as its drawing is, and are read before the genes.

   The legacy game's name tests (`residentClass`) stay for the legacy game's picks and for the legacy rule. */
import { resolveBody, seedShape, standsOnSurface } from '@cf/art-recipe';
import { habOf, locoOf } from '@cf/domain-speciestraits';
import { earthFaunaMedia, type FaunaMedium } from '@cf/species-data';

export type Genome = Readonly<Record<string, unknown>>;
export type ResidentClass = 'land' | 'aqua' | 'air';
/** Where a resident lives in the scene. `shore`: at the near bank's waterline, part in the water. */
export type ResidentSetting = 'land' | 'water' | 'shore' | 'air';

/**
 * Where a land or a shore landing stands its residents. `setting`: each in its own setting, drawn from all the
 * world's animals (the improvement; Dakk's rule B of 2026-12-05). `legacy`: the legacy game's, the land class alone
 * and every one on a ground place. Both are built and tested; this line chooses.
 *
 * PLACEMENT ONLY. `legacy` gives the old game's picks on ground places, not the old game's picture: contact (the
 * shadow) and the scene's colour and soft outline are the painter's and apply under either value.
 */
export const PLACEMENT_RULE: 'setting' | 'legacy' = 'setting';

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

/** A named species' own media, where its name has a profile. */
function profileMedia(genome: Genome): readonly FaunaMedium[] | undefined {
  const name = genome['_earthName'];
  const media = typeof name === 'string' ? earthFaunaMedia(name) : undefined;
  return media !== undefined && media.length > 0 ? media : undefined;
}

/** The media of a generated creature, from the body it is drawn with (the rule at the head of this file). A genome is
 *  never changed in place, so its answer is kept: a landing asks it of every animal of the roster. */
const byGenes = new WeakMap<Genome, readonly FaunaMedium[]>();
function mediaByGenes(genome: Genome): readonly FaunaMedium[] {
  const held = byGenes.get(genome);
  if (held !== undefined) return held;
  const body = resolveBody(genome, seedShape(genome));
  const media: readonly FaunaMedium[] = !body.aquatic ? (body.airborne ? ['air', 'ground'] : ['ground'])
    : [...(standsOnSurface(body) ? ['ground', 'water'] as const : ['water'] as const), ...(body.airborne ? ['air'] as const : [])];
  byGenes.set(genome, media);
  return media;
}

/**
 * The media a creature lives in, never empty, in order (the first is its own): a named species' profile's, else
 * those its genes give. The rules that follow read the media alone, the same for every species whatever its origin.
 */
export function mediaOf(genome: Genome): ReadonlySet<FaunaMedium> {
  return new Set(profileMedia(genome) ?? mediaByGenes(genome));
}

/**
 * The media a landing reads for a species, in order. Under placement by setting, `mediaOf`. Under the legacy rule,
 * what stood before the one rule: its profile's where its name has one, else its legacy class's.
 */
export function residentMedia(genome: Genome, rule: typeof PLACEMENT_RULE = PLACEMENT_RULE): readonly FaunaMedium[] {
  return rule === 'setting' ? [...mediaOf(genome)] : profileMedia(genome) ?? CLASS_MEDIA[residentClass(genome)];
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

/**
 * Where a creature lives on a landing in the deep or on the reef, under placement by setting: `land` is the sea
 * floor (its media hold the ground and the water: it stands on a surface there), `water` a swimmer, null not of this
 * landing. A named species is of the deep only when the water is the FIRST of its own media (a Sea Spider, a Carp):
 * a Platypus, a Frog or a Duck goes into the water but does not live under it. A generated creature of the water is,
 * whatever the order of its media.
 */
export function deepSetting(genome: Genome): 'land' | 'water' | null {
  const own = profileMedia(genome);
  const media = own ?? mediaByGenes(genome);
  if (!media.includes('water') || (own !== undefined && media[0] !== 'water')) return null;
  return media.includes('ground') ? 'land' : 'water';
}
