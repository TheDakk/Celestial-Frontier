/* A Compendium page as the list and the specimen card read it: the stored row, and what the genome says of the
   species.

   LEGACY celestial-frontier.html, v1.8.9:
   - a page is its stored row and what `describeSpecies` and the realm rules say of its genome (`_storeSpecies`
     14790-14795): the line of the list, the diet, the notes, the realm, the role, the biome and the modifiers;
   - the list's row (`spCard` 15250-15282): the realm's icon and the name, a dot until the page has been opened, the
     scout's tag, the wound's word when it is wounded, the line and the diet, the biome and the role, four modifiers
     at most, then the rarity's word and either "Hybrid · gen N" or the kind and where it was first catalogued;
   - the card's line under the name (15050-15052): the rarity's word, then "Hybrid · generation N" or the realm
     and the world;
   - the field notes (`speciesDetails` 14947-14966): nine rows for a beast, its size alone for anything else, then
     its glow and its generation when it has them; the fold's digest is the size and the habitat (15066-15069);
   - the five stats and Power (15108-15116): each bar is the stat against 110, Power the total against 420;
   - what an empty Compendium says (15223-15226) and the note above the list with the rarest find (15237-15241).
   Where the legacy game drew an emoji the page names an icon. No clock and no random value. */
import { battleStats, STAT_HUES, STAT_NAMES } from '@cf/domain-combatcore';
import { classifyRealm, describeSpecies, ecologyRole, realmBiome, realmModifiers, type Genome } from '@cf/domain-genome';
import type { CodexEntry } from '@cf/persistence';
import { FA_BEHAVIOR, FA_DIET, FA_HABITAT, FA_LIFE, FA_METAB, FA_REPRO, FA_SENSE, FA_SIZE, FA_TEMPER } from '@cf/domain-speciestraits';
import type { IconName } from '../ui';
import { projectDisplayRarity, type DisplayRarityView } from './rarity';
import { codexShelfLabelV1 } from './shelves';

export interface CompendiumPage {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  /** The precise realm; the kind where the genome names none. */
  readonly realm: string;
  /** The raw tier, 0 to 14; null for a species with no grade. */
  readonly tier: number | null;
  readonly rarity: DisplayRarityView | null;
  readonly hybrid: boolean;
  readonly gen: number;
  /** The world it was first catalogued on, and the place to travel back to; null for a species with no origin. */
  readonly from: string;
  readonly where: Record<string, unknown> | null;
  /** The line of the list, its diet, the notes of the card. */
  readonly desc: string;
  readonly diet: string | null;
  readonly detail: string;
  readonly biome: string;
  readonly role: string;
  readonly mods: readonly string[];
  /** The icon drawn before the name. */
  readonly icon: IconName | null;
  readonly genome: Readonly<Record<string, unknown>>;
}

const KIND_ICON: Readonly<Record<string, IconName>> = Object.freeze({ Flora: 'flora', Fungi: 'fungi', Microbe: 'microbe', Fauna: 'paw' });
/** How many modifiers a row shows (LEGACY 15265). */
export const ROW_MODIFIERS = 4;
/** The modifiers a row shows: the first four. */
export const rowModifiers = (page: Pick<CompendiumPage, 'mods'>): readonly string[] => page.mods.slice(0, ROW_MODIFIERS);

/** The page of a stored row. */
export function compendiumPage(entry: CodexEntry): CompendiumPage {
  const genome = entry.g as unknown as Genome;
  const said = describeSpecies(genome);
  const realm = entry.realm || classifyRealm(genome) || entry.kind;
  return Object.freeze({
    id: entry.id, name: entry.name, kind: entry.kind, realm, tier: entry.tier, rarity: projectDisplayRarity(entry.tier),
    hybrid: entry.hybrid, gen: Number(genome.gen) || 0, from: entry.from, where: entry.where,
    desc: said.desc, diet: said.diet || null, detail: said.detail || '',
    biome: realmBiome(genome), role: ecologyRole(genome), mods: Object.freeze([...realmModifiers(genome)]),
    icon: codexShelfLabelV1(realm).icon ?? KIND_ICON[entry.kind] ?? null,
    genome: entry.g,
  });
}

/** The line of a list's row under the notes: "Hybrid · gen N", or the kind (the world is drawn after it). */
export const rowOrigin = (page: CompendiumPage): string => (page.hybrid ? `Hybrid · gen ${page.gen}` : page.kind);
/** The line under the card's name: "Hybrid · generation N", or the realm and the world. */
export const cardOrigin = (page: CompendiumPage): string => (page.hybrid ? `Hybrid · generation ${page.gen}` : `${page.realm} · ${page.from}`);

const pick = (list: readonly string[], index: unknown): string | null => {
  if (list.length === 0) return null;
  const at = Number(index) || 0;
  return list[((at % list.length) + list.length) % list.length] ?? null;
};
/** The field notes, straight from the genome: a key and its words, in the card's order. */
export function fieldNotes(genome: Readonly<Record<string, unknown>>): readonly (readonly [string, string])[] {
  const g = genome as Partial<Genome>;
  const rows: Array<readonly [string, string | null]> = g.kingdom === 'fauna'
    ? [
      ['Size', pick(FA_SIZE, g.size)], ['Diet', pick(FA_DIET, g.diet)], ['Behavior', pick(FA_BEHAVIOR, g.behavior)],
      ['Habitat', pick(FA_HABITAT, g.habitat)], ['Temperament', pick(FA_TEMPER, g.temper)], ['Senses', pick(FA_SENSE, g.sense)],
      ['Reproduction', pick(FA_REPRO, g.repro)], ['Lifespan', pick(FA_LIFE, g.life)], ['Metabolism', pick(FA_METAB, g.metab)],
    ]
    : [['Size', pick(FA_SIZE, g.size)]];
  if (g.lumin) rows.push(['Glow', 'Bioluminescent — it lights its own way']);
  if (g.gen) rows.push(['Generation', `Gen ${g.gen}${g.parents ? ' hybrid' : ''}`]);
  return Object.freeze(rows.filter((row): row is readonly [string, string] => Boolean(row[1])));
}
/** What a folded Field notes says of itself: the size, and the habitat of a beast. The legacy game falls back to the
 *  first 60 characters of the notes when it has neither (15070); every genome has a size, so that never runs and is
 *  not carried. */
export function fieldNotesDigest(page: CompendiumPage): string {
  const notes = fieldNotes(page.genome);
  const of = (key: string): string | undefined => notes.find((row) => row[0] === key)?.[1];
  return [of('Size'), of('Habitat')].filter(Boolean).join(' · ');
}

/** The colour of each condition's word (LEGACY 18888-18891). */
export const CONDITION_HUES: Readonly<Record<string, string>> = Object.freeze({ Healthy: '#7fe6a0', Bruised: '#ffd96a', Injured: '#ff8a72', Critical: '#ff5a4a' });

export interface StatBar { readonly name: string; readonly value: number; /** The value its bar is full at. */ readonly full: number; /** The width of its bar. */ readonly percent: number; readonly hue: string }
const STAT_FULL = 110;
const POWER_FULL = 420;
const POWER_HUE = '#9fb6d6';
/** The five stats and Power, as the card's bars; `hp` is what the species stands with in a battle (three a point of Vitality, 15117). */
export function statBars(page: CompendiumPage): { readonly stats: readonly StatBar[]; readonly power: StatBar; readonly hp: number } {
  const rolled = battleStats({ ...page.genome });
  const values = [rolled.vit, rolled.fer, rolled.res, rolled.agi, rolled.ins];
  const bar = (name: string, value: number, full: number, hue: string): StatBar => Object.freeze({ name, value, full, percent: Math.min(100, Math.round((value / full) * 100)), hue });
  return Object.freeze({
    stats: Object.freeze(STAT_NAMES.map((name, i) => bar(name, values[i]!, STAT_FULL, STAT_HUES[i]!))),
    power: bar('Power', rolled.total, POWER_FULL, page.rarity?.hex ?? POWER_HUE),
    hp: rolled.vit * 3,
  });
}

/** The words of the Compendium that stand outside a page. */
export const COMPENDIUM_WORDS = Object.freeze({
  title: 'Compendium',
  empty: Object.freeze({
    head: 'Your Compendium is empty.',
    /** "… then [paw] Tame its beasts and [flora] Scavenge its growth. …": the two verbs are drawn strong, each after its icon. */
    how: Object.freeze(['Land on a living world and survey its biosphere — then', 'Tame', 'its beasts and', 'Scavenge', 'its growth. Every catch earns its page here; the rare ones will make you work for it.'] as const),
    after: 'Your catches then interbreed and evolve on their own, so new hybrids keep appearing the more you explore.',
  }),
  note: 'Survey a world’s biosphere, then tame and scavenge its species — every catch earns its page. Your catches interbreed on their own and keep evolving as the cosmos ages — so the collection is endless.',
  rarest: 'Rarest:',
  unseen: 'Not yet viewed',
  scout: 'SCOUT',
  specimen: 'Compendium specimen',
  hybridSpecimen: 'Hybrid specimen',
  notes: Object.freeze({ key: 'Field notes', tip: 'The full field notes — anatomy, behavior, habitat and lineage' }),
  extremophile: '⟁ Extremophile — alive where nothing should survive',
  travel: Object.freeze({ tip: 'Travel to', title: 'Course Plotted', returning: 'Returning to', where: '— where you first catalogued' }),
});

/** The rarest page of all, by raw tier: the first that holds the highest (LEGACY 15234); null with none graded above 0. */
export function rarestPage(pages: readonly CompendiumPage[]): CompendiumPage | null {
  return pages.reduce<CompendiumPage | null>((best, page) => ((page.tier ?? 0) > (best?.tier ?? 0) ? page : best), null);
}
