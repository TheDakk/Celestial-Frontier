import { partId } from '@cf/art-format';
import type { Catalogue } from '@cf/art-format';
import type { Body } from './route';
import type { RecipePart } from './recipe';
import { wrap } from './resolve';
import { pick } from './streams';

/*
 * Growth forms: how a generated plant, fungus or microbe is drawn from parts. A growth form is one habit of growth
 * (a broad tree, a mat, a stalk and cap) drawn once, in layers, and coloured and varied by rule for every seed.
 *
 * The pack's side of it, all in the part format as it is (no new directive, slot or layer name):
 * - Family `growth`, shared by the three kingdoms; the recipe's own family stays the kingdom, so its fallback is the
 *   kingdom's, as before.
 * - Support (trunk, bough, cane, stalk, holdfast): `growth/torso/<form>/<tier>/v<alternate>`, drawn in the underside
 *   values 9 to 12. Its anchor is where the form holds on (GROWTH_FORMS: the root on the ground, the hold above, the
 *   waterline, or its middle when adrift). It carries the attach point `back` (where the foliage's anchor goes) and
 *   the mark sites `mark0` to `mark7`, as many as the drawing has, numbered from 0 without a break.
 * - Foliage (leaf masses, caps, blades, the body of a mat): `growth/bodyFeature/<form>/<tier>/v<alternate>`, drawn
 *   in the primary values 1 to 4, stacked over the support.
 * - Marks: one small stamp for each mark kind and tier, shared by every form, `growth/back/<fruit|flower|spore>/<tier>/v0`,
 *   drawn in the accent values 5 to 8, its anchor placed on each mark site the seed bears, over the foliage.
 * - Scaffold `growth/<form>/<tier>` with the plant poses (rest, disturb, harvest, grow), its origin where the
 *   support's anchor goes on the canvas.
 * - A mark site is a point in the support frame's own coordinates and may lie outside the frame (above a trunk, where
 *   the crown is): a coordinate may be negative. Marks follow the support: a pose that shows another support frame
 *   moves them by that frame's own sites; a pose that moves only the foliage leaves them where they were.
 * - Alternates v0 and v1 (GROWTH_ALTERNATES): two arrangements of the same form. The layers of one alternate are
 *   drawn together, so the foliage is asked for at the alternate the support was found at.
 * - Tiers are the size tiers every part has; the size gene picks one, as for an animal.
 * A form the pack does not hold at the tier (no v0 support, or no scaffold) is not planned at all: the recipe is then
 * the one it always was, and the composer draws the kingdom's fallback and notes `fallback:<kingdom>`.
 */

/** The family every growth form's parts and scaffolds belong to. */
export const GROWTH_FAMILY = 'growth';
/** The template a growth form's recipe carries: the plant's poses (rest, disturb, harvest, grow) and its sway. */
export const GROWTH_TEMPLATE = 'plant';
/** The arrangements of one form a seed chooses between: v0 and v1. */
export const GROWTH_ALTERNATES = 2;
/** The most mark sites a support may carry (`mark0` to `mark7`): a pose entry's index goes no higher. */
export const GROWTH_MARK_SITES = 8;
/** Of three seeds, how many bear a mark on any one site. */
const SITE_BORNE = 2;
const SITE_ODDS = 3;

export type GrowthMark = 'fruit' | 'flower' | 'spore';
export const GROWTH_MARKS: readonly GrowthMark[] = Object.freeze(['fruit', 'flower', 'spore']);

/**
 * Where a form holds on, which is where its support's anchor is: `ground` its root on the ground (or the bed of a
 * sea), `hanging` its hold above it, `floating` the waterline, `drifting` its middle, adrift in air or water.
 */
export type GrowthHold = 'ground' | 'hanging' | 'floating' | 'drifting';

/** One growth form: where it holds on, and whether its marks are always spores (a cap's gills, a puffball's dust). */
export interface GrowthForm { hold: GrowthHold; spores: boolean }

const form = (hold: GrowthHold, spores = false): GrowthForm => Object.freeze({ hold, spores });

/** Every growth form, by the name its parts carry as their kind. Part of renderer version 1. */
export const GROWTH_FORMS: Readonly<Record<string, GrowthForm>> = Object.freeze({
  'broad-tree': form('ground'),        // a forked trunk under a wide crown
  'tiered-conifer': form('ground'),    // one straight trunk, tiers that narrow upward
  'fan-cane': form('ground'),          // canes from one root, a leaf fan at each tip
  'blade-thicket': form('ground'),     // narrow blades rising together
  'barrel-succulent': form('ground'),  // ribbed fleshy bodies sitting on the ground
  'stalk-cap': form('ground', true),   // a stalk under an overhanging cap
  'frond-rosette': form('ground'),     // arching fronds from a ground crown
  'ground-mat': form('ground'),        // a low carpet, crust or film
  'crystal-cluster': form('ground'),   // faceted spires from one base
  'hanging-vine': form('hanging'),     // strands let down from a hold above
  'shelf-bracket': form('ground', true), // brackets stepping up a host
  'puff-globe': form('ground', true),  // round bodies resting on the ground
  'thread-web': form('ground', true),  // threads spreading from a knot
  'kelp-column': form('ground'),       // tall streamers from a holdfast on the bed
  'sea-meadow': form('ground'),        // a bed of short ribbon blades
  'reef-mound': form('ground'),        // a lumpy, branching colony
  'float-raft': form('floating'),      // a tangle riding the surface
  'drift-veil': form('drifting'),      // a hanging veil or banner, adrift
  'cell-swarm': form('drifting'),      // scattered motes
});

/**
 * The growth form of each growth kind: the kind is the `form` gene read against the kingdom's own table (FLORA_FORM,
 * AQ_FLORA_FORM, AIR_FLORA_FORM, FUNGI_FORM, MICROBE_FORM in the game; Body.form and Body.floraTable here), and each
 * line below is in that table's order. The gene's range is the table's length, so every value has a form.
 * Part of renderer version 1.
 */
export const GROWTH_FORM_BY_KIND: Readonly<Record<'land' | 'aquatic' | 'aerial' | 'fungi' | 'microbe', readonly string[]>> = Object.freeze({
  // fern-analogues, fungal forests, lichen mats, reed thickets, bioluminescent groves, crystalline growths,
  // moss carpets, canopy vines, bladder-leafed shrubs, spore-towers, sail-leafed trees, mirror-bark giants,
  // tube-stalk gardens, balloon-pods, razor-grass plains, cushion-scrub, umbrella-canopy titans, glass-needle thickets
  land: Object.freeze([
    'frond-rosette', 'stalk-cap', 'ground-mat', 'blade-thicket', 'broad-tree', 'crystal-cluster',
    'ground-mat', 'hanging-vine', 'fan-cane', 'stalk-cap', 'broad-tree', 'tiered-conifer',
    'blade-thicket', 'barrel-succulent', 'blade-thicket', 'ground-mat', 'broad-tree', 'blade-thicket',
  ]),
  // kelp towers, seagrass meadows, reef-builder colonies, sargassum rafts, bioluminescent bloom fields, tube-garden banks
  aquatic: Object.freeze(['kelp-column', 'sea-meadow', 'reef-mound', 'float-raft', 'cell-swarm', 'kelp-column']),
  // aeroplankton veils, drift-spore banners, cloud-garden colonies
  aerial: Object.freeze(['drift-veil', 'drift-veil', 'float-raft']),
  // mushroom forests, shelf-fungus terraces, puffball fields, lantern-cap groves, mycelial webs, spore-tower colonies,
  // creeping mats, crystal-fungus clusters, mold plains
  fungi: Object.freeze(['stalk-cap', 'shelf-bracket', 'puff-globe', 'stalk-cap', 'thread-web', 'stalk-cap', 'ground-mat', 'crystal-cluster', 'ground-mat']),
  // photosynthetic mats, chemosynthetic films, iron-oxidizing slime, sulfur-eating colonies, radiation-resistant crusts,
  // bioluminescent plankton, methane-eating mats, acid-pool biofilms, magnetotactic swarms, silica-shelled diatom blooms,
  // purple sulfur films, snow-algae crusts
  microbe: Object.freeze([
    'ground-mat', 'ground-mat', 'ground-mat', 'cell-swarm', 'ground-mat', 'cell-swarm',
    'ground-mat', 'ground-mat', 'cell-swarm', 'cell-swarm', 'ground-mat', 'ground-mat',
  ]),
});

/** The growth form a body grows as; null for an animal. */
export function growthFormOf(b: Pick<Body, 'kingdom' | 'form' | 'floraTable'>): string | null {
  if (b.kingdom === 'fauna') return null;
  const table = GROWTH_FORM_BY_KIND[b.kingdom === 'flora' ? b.floraTable : b.kingdom];
  return table[b.form] ?? null;
}

/** The length of the game's FLORA_DETAIL table, which the `detail` gene indexes (a test holds the two together). */
export const FLORA_DETAIL_LENGTH = 10;
/** The `detail` gene values of a plant that flowers: 'flowering only once a decade', 'glowing to lure pollinators'. */
const FLOWERING_DETAILS: readonly number[] = [5, 8];
/** The `detail` gene value of a plant 'releasing spore-clouds at dusk'. */
const SPORING_DETAIL = 2;

/**
 * The marks a body bears, or null for none. A form whose marks are spores bears spores. Any other plant: flowers or
 * spores where its `detail` gene says so, else fruit when it is luminous (`lumin`), else none. Any other fungus or
 * microbe (the game gives them no gene of this kind): spores when luminous, else none.
 */
export function growthMarkOf(b: Pick<Body, 'kingdom' | 'glow'>, formName: string, genome: Readonly<Record<string, unknown>>): GrowthMark | null {
  if (GROWTH_FORMS[formName]?.spores === true) return 'spore';
  if (b.kingdom === 'flora') {
    const detail = wrap(genome['detail'], FLORA_DETAIL_LENGTH);
    if (FLOWERING_DETAILS.includes(detail)) return 'flower';
    if (detail === SPORING_DETAIL) return 'spore';
    return b.glow ? 'fruit' : null;
  }
  return b.glow ? 'spore' : null;
}

/** A planned growth form: the scaffold it stands on, its parts in the order they are stacked, and the gaps met. */
export interface GrowthPlan { scaffoldId: string; parts: RecipePart[]; gaps: string[] }

/**
 * The parts of a generated plant, fungus or microbe, or null when it is an animal or the catalogue does not hold its
 * growth form at its tier (its support at v0 and its scaffold): the caller then builds the recipe it always built.
 *
 * The alternate is one draw of the stream `growth-alternate`; a support the pack lacks at v1 is taken at v0 with a
 * `variant:` gap. The foliage is asked for at the alternate the support was found at; a missing one is a `missing:`
 * gap and is left out. Marks (growthMarkOf): for each mark site the support's `rest` frame carries, in order, one
 * draw of the stream `growth-mark-<site>`; a site that bears one gets the mark's stamp at the back index of the
 * site, hung from that site. A stamp the pack lacks is one `missing:` gap. The sites are counted from `mark0` and stop
 * at the first number the frame lacks: the pack checker refuses a support whose numbering has a break.
 */
export function planGrowthParts(
  b: Body,
  genome: Readonly<Record<string, unknown>>,
  stream: (name: string) => () => number,
  catalogue: Catalogue,
): GrowthPlan | null {
  const formName = growthFormOf(b);
  if (formName === null) return null;
  const scaffoldId = `${GROWTH_FAMILY}/${formName}/${b.tier}`;
  const support = (variant: number): string => partId(GROWTH_FAMILY, 'torso', formName, b.tier, variant);
  if (!catalogue.parts.has(support(0)) || !catalogue.scaffolds.has(scaffoldId)) return null;

  const parts: RecipePart[] = [];
  const gaps: string[] = [];
  const asked = pick(stream('growth-alternate'), GROWTH_ALTERNATES);
  const alternate = catalogue.parts.has(support(asked)) ? asked : 0;
  if (alternate !== asked) gaps.push(`variant:${support(asked)}`);
  parts.push({ slot: 'torso', index: 0, partId: support(alternate), source: 'own' });

  const foliage = partId(GROWTH_FAMILY, 'bodyFeature', formName, b.tier, alternate);
  if (catalogue.parts.has(foliage)) parts.push({ slot: 'bodyFeature', index: 0, partId: foliage, source: 'own' });
  else gaps.push(`missing:${foliage}`);

  const mark = growthMarkOf(b, formName, genome);
  const stamp = mark === null ? null : partId(GROWTH_FAMILY, 'back', mark, b.tier, 0);
  const held = stamp !== null && catalogue.parts.has(stamp);
  if (stamp !== null && !held) gaps.push(`missing:${stamp}`);
  if (stamp === null || !held) return { scaffoldId, parts, gaps };
  const sites = catalogue.parts.get(support(alternate))?.frames['rest']?.attach ?? {};
  for (let site = 0; site < GROWTH_MARK_SITES && Object.hasOwn(sites, `mark${site}`); site++) {
    const borne = pick(stream(`growth-mark-${site}`), SITE_ODDS) < SITE_BORNE;
    if (borne) parts.push({ slot: 'back', index: site, partId: stamp, source: 'own', at: { host: 'torso', point: `mark${site}` } });
  }
  return { scaffoldId, parts, gaps };
}
