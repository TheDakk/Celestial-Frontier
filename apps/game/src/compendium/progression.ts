/* How far the creature of a Compendium page has come: its class, its level and its experience, and its wound.

   LEGACY celestial-frontier.html, v1.8.9: a page of the Compendium is the creature itself (`codex` 14660-14664): its
   experience and its wound ride on the page's own genome. The specimen card shows, for a beast with a class,
   "<class> · Level N — innate arts, always on (k of 3 awake)" with " · MAX" at level 9, a bar of how far it is
   through the level's span (2 in a hundred at least) and the experience held (15126-15137); every list row and
   card reads the wound (`creatureCondition` 18886-18892, shown at 15117-15123 and 15273).

   The save keeps the creature in the ownership carrier and mirrors its fields into the page's genome with every
   step (`care/ownership.ts`), so the page is read as the legacy game read it. A plant, a fungus and a microbe have
   no class: the card shows the species alone.

   Ported from the painted port's `compendium-creature-progression.ts` and its surface. Not carried: its rows for
   several creatures of one species, its retired records and its pages (here a species is one creature, as in the
   legacy game), its digests of the carrier, and its mission and recovery lines, which are the care card's. The
   level curve is the combat package's (`projectCreatureClassProgressionV1`); nothing of it is repeated here. */
import { CREATURE_XP_MAX_V1, projectCreatureClassProgressionV1 } from '@cf/domain-combatcore';

export interface CreatureProgression {
  readonly className: string;
  readonly level: number;
  /** The last level: the card says MAX. */
  readonly max: boolean;
  /** Innate arts awake, of three. */
  readonly awake: 1 | 2 | 3;
  readonly xp: number;
  /** The width of the bar: how far through this level's span, 2 at least, 100 at the last level. */
  readonly percent: number;
}

/** The wound a page's creature carries, 0 to 1; 0 for a whole one and for a species that is no creature. */
export const woundOf = (genome: Readonly<Record<string, unknown>>): number => Number(genome['hurt']) || 0;

/** How far this page's creature has come; null for a species that is no beast, and for one the combat rules give no class. */
export function creatureProgression(genome: Readonly<Record<string, unknown>>): CreatureProgression | null {
  if (genome['kingdom'] !== 'fauna') return null;
  const xp = Math.max(0, Math.min(CREATURE_XP_MAX_V1, Number(genome['xp']) || 0));
  let read: ReturnType<typeof projectCreatureClassProgressionV1>;
  try {
    read = projectCreatureClassProgressionV1({ ...genome }, xp);
  } catch {
    return null;
  }
  if (!read.className) return null;
  const span = read.nextLevelXp === null ? 0 : read.nextLevelXp - read.levelFloorXp;
  const through = read.nextLevelXp === null ? 100 : Math.round(((xp - read.levelFloorXp) / Math.max(1, span)) * 100);
  return Object.freeze({
    className: read.className, level: read.level, max: read.nextLevelXp === null, awake: read.awakenedInnateSlots, xp,
    percent: Math.max(2, Math.min(100, through)),
  });
}
