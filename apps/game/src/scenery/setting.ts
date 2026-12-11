/* The setting a creature lives in: the media it is of (the ground, the water, the air) and, from those, where in a
   scene it stands.

   ONE RULE FOR A GENERATED CREATURE (an IMPROVEMENT on the legacy game, under placement by setting): where it stands
   follows the body it is DRAWN with (`resolveBody`, the art recipe's: aquatic and airborne from the movement row and
   the habitat row of its genes, and the legs its body asks for). Aquatic gives the water, airborne the air, neither
   the ground. A creature drawn for the water that does not stand on a surface (a fish, a flippered swimmer, a
   tentacled, serpentine or gelatinous body) is never of the ground; one drawn for the water that DOES (`standsOnSurface`:
   on legs, or a family whose own shape stands on legs or a foot) is of the ground and the water: the shore, and with
   no shore place free the water, never the dry ground. A flyer is of the air and, at rest, of the ground (near birds
   stand: art trial 0756). One both aquatic and airborne keeps the water and gains the air.

   A NAMED SPECIES KEEPS ITS OWN: where a name has a profile (the Earth animals do) the profile's media are that
   species' data, as its drawing is, and are read before the genes.

   The legacy game's name tests (`residentClass`) stay for the legacy game's picks and for the legacy rule. */
import type { Catalogue } from '@cf/art-format';
import { resolveBody, seedShape, speciesKeyOf, speciesStandsOnSurface, standsOnSurface } from '@cf/art-recipe';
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

/** What a generated creature's drawn body says (the rule at the head of this file): its media, and whether it is a
 *  body of the water that stands on a surface. A genome is never changed in place, so its answer is kept: a landing
 *  asks it of every animal of the roster. */
interface ByGenes { readonly media: readonly FaunaMedium[]; readonly stands: boolean }
const byGenes = new WeakMap<Genome, ByGenes>();
function readGenes(genome: Genome): ByGenes {
  const held = byGenes.get(genome);
  if (held !== undefined) return held;
  const body = resolveBody(genome, seedShape(genome));
  const stands = body.aquatic && standsOnSurface(body);
  const media: readonly FaunaMedium[] = !body.aquatic ? (body.airborne ? ['air', 'ground'] : ['ground'])
    : [...(stands ? ['ground', 'water'] as const : ['water'] as const), ...(body.airborne ? ['air'] as const : [])];
  const read = { media, stands };
  byGenes.set(genome, read);
  return read;
}
const mediaByGenes = (genome: Genome): readonly FaunaMedium[] => readGenes(genome).media;

/**
 * Whether a creature is of the water and drawn on a body that stands on a surface: bottom life in the deep, and on a
 * bank of the shore alone (with no shore place free it is passed over); never on dry ground. A generated creature: its
 * aquatic body stands (`standsOnSurface`). A named species: its profile says the water ALONE and the picture its
 * pack draws is of a body that stands (`speciesStandsOnSurface`: a starfish, a coral, a clam, a prawn); the packs
 * are read from `catalogue`, and without it or without the species' pack the profile alone is read. A named species
 * whose own media hold the ground is an animal of the land or of both, and this does not touch it.
 */
export function standsInWater(genome: Genome, catalogue?: Pick<Catalogue, 'species'>): boolean {
  const own = profileMedia(genome);
  if (own === undefined) return readGenes(genome).stands;
  if (own.length !== 1 || own[0] !== 'water' || catalogue === undefined) return false;
  const key = speciesKeyOf(genome);
  const species = key === null ? undefined : catalogue.species.get(key);
  return species !== undefined && speciesStandsOnSurface(species);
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
 * The setting a creature lives in. A body of the water that stands on a surface (`standsInWater`) lives at the shore,
 * whether or not the scene has a free shore place (the planner passes it over where there is none). Any other is read from its media (`residentMedia`): one of both the ground and the water lives
 * at the shore where the scene has a free shore place (`shore`), else on the ground; any other lives in the first
 * medium, but that one of the air with no flight picture (`flies` false) lives in the air only when its media hold
 * nothing else: also of the ground, it is on the ground; else also of the water, in the water.
 */
export function residentSetting(genome: Genome, shore: boolean, flies: boolean = hasFlightPicture(genome), catalogue?: Pick<Catalogue, 'species'>): ResidentSetting {
  // A body of the water that stands on a surface is of the shore alone: with no shore place free it is passed over,
  // never stood on dry ground and never sat in open water as a swimmer is.
  if (standsInWater(genome, catalogue)) return 'shore';
  return mediaSetting(residentMedia(genome), shore, flies);
}

/**
 * Where a creature lives on a landing in the deep or on the reef, under placement by setting: `land` is the sea
 * floor (its media hold the ground and the water: it stands on a surface there), `water` a swimmer, null not of this
 * landing. A named species is of the deep only when the water is the FIRST of its own media (a Sea Spider, a Carp):
 * a Platypus, a Frog or a Duck goes into the water but does not live under it. A generated creature of the water is,
 * whatever the order of its media. One of the water drawn on a body that stands on a surface (`standsInWater`: a
 * named Starfish or Clam, its profile's media the water alone) is of the floor.
 */
export function deepSetting(genome: Genome, catalogue?: Pick<Catalogue, 'species'>): 'land' | 'water' | null {
  if (standsInWater(genome, catalogue)) return 'land';
  const own = profileMedia(genome);
  const media = own ?? mediaByGenes(genome);
  if (!media.includes('water') || (own !== undefined && media[0] !== 'water')) return null;
  return media.includes('ground') ? 'land' : 'water';
}
