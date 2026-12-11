import { PIXEL_GLOW, PIXEL_OUTLINE, THEME_COLOURS, TIER_SIZE, colourTable, fallbackKey } from '@cf/art-format';
import type { Catalogue, SizeTier } from '@cf/art-format';
import { compose, showColours } from '@cf/art-compose';
import type { PixelBuffer } from '@cf/art-compose';
import { recipeFor, shownRamps } from '@cf/art-recipe';
import type { Recipe } from '@cf/art-recipe';
import type { GameEvents } from '../events';
import { createByteCache } from './cache';

/** A picture as it is shown: each pixel is a place in `colours` (0xRRGGBB), and 0 is transparent. */
export interface ShownPicture { readonly w: number; readonly h: number; readonly pixels: Uint16Array; readonly colours: readonly number[] }
export interface CreaturePicture {
  /** The picture in pixel values, shared with every other asker of it: never written to. */
  readonly buffer: PixelBuffer;
  /** The same picture in its colours: the recipe's ramps on the catalogue's palette (a named species' own bone ramp and eye highlight among them), tinted by the creature's theme
   *  and lit along its rim where the recipe asks for it. A marked tile is shown in two fixed colours. */
  readonly shown: ShownPicture;
  /** The colour (0xRRGGBB) of each pixel value of `buffer`, before any rim: what a scene lights when the picture stands in it. */
  readonly table: readonly number[];
  /** The rim `shown` is lit along: the theme's colour and its strength, 0 for none. */
  readonly rim: { readonly colour: number; readonly percent: 0 | 50 | 75 };
  readonly gaps: readonly string[];
}
export interface CreaturePictures {
  /** The composed picture, from the cache or composed now. Never throws: a kingdom with no stand-in gives a plain marked tile and a counted gap. */
  picture(genome: Readonly<Record<string, unknown>>, lineage: readonly string[], pose: string): CreaturePicture;
  /** Every gap met so far, with the number of different creatures whose pictures showed it. */
  gaps(): ReadonlyMap<string, number>;
  /** The bytes of the pixel buffers the cache holds. */
  bytesHeld(): number;
}

export const PICTURE_BUDGET_BYTES = 24 * 1024 * 1024;
/** The gap of a creature whose family has no stand-in at its size: `fallback:<family>/<size>`. */
const NO_STAND_IN = 'fallback:';
/** The gap of a genome no recipe can be made of, and the gap of a picture the composer could not make for any other cause. */
const UNREADABLE = 'recipe:unreadable';
const FAILED = 'compose:failed';
/** The mark's two solid blocks, one inside the other, about the middle of the canvas: sides in pixels. */
const MARK_OUTER = 12;
const MARK_INNER = 8;

/** The two colours of a marked tile: its outer block and its inner one. */
const MARK_COLOURS = Object.freeze({ outer: 0x4a5a7a, inner: 0xc7d8ff });

/** A picture's pixels as places in the list of the colours it uses. */
function shownAs(buffer: PixelBuffer, colourOf: (i: number) => number): ShownPicture {
  const colours = [0];
  const places = new Map<number, number>();
  const pixels = new Uint16Array(buffer.pixels.length);
  for (let i = 0; i < pixels.length; i++) {
    if ((buffer.pixels[i] ?? 0) === 0) continue;
    const colour = colourOf(i);
    let place = places.get(colour);
    if (place === undefined) {
      place = colours.length;
      colours.push(colour);
      places.set(colour, place);
    }
    pixels[i] = place;
  }
  return { w: buffer.w, h: buffer.h, pixels, colours: Object.freeze(colours) };
}
type Colouring = Pick<CreaturePicture, 'shown' | 'table' | 'rim'>;
/** A composed picture in its colours. */
function shownComposed(buffer: PixelBuffer, recipe: Recipe, catalogue: Catalogue): Colouring {
  const theme = recipe.theme === null ? undefined : THEME_COLOURS[recipe.theme];
  const { table } = colourTable(catalogue.palette, shownRamps(recipe, catalogue), theme);
  const rim = { colour: theme ?? 0, percent: theme === undefined ? 0 : recipe.rim } as const;
  const lit = showColours(buffer, table, rim);
  return { shown: shownAs(buffer, (i) => lit[i] ?? 0), table: Object.freeze(table), rim };
}
const MARK_TABLE: readonly number[] = Object.freeze(Array.from({ length: PIXEL_OUTLINE + 1 }, (_, v) => (v === PIXEL_GLOW ? MARK_COLOURS.inner : v === PIXEL_OUTLINE ? MARK_COLOURS.outer : 0)));
const shownMark = (buffer: PixelBuffer): Colouring =>
  ({ shown: shownAs(buffer, (i) => MARK_TABLE[buffer.pixels[i] ?? 0] ?? 0), table: MARK_TABLE, rim: { colour: 0, percent: 0 } });

/** A plain marked tile of the tier's size: a block of the outline value with a block of the glow value inside it. Not art: it says a picture is missing. */
function markedTile(tier: SizeTier): PixelBuffer {
  const [w, h] = TIER_SIZE[tier];
  const pixels = new Uint8Array(w * h);
  const block = (side: number, value: number): void => {
    const left = (w - side) >> 1;
    const top = (h - side) >> 1;
    for (let y = top; y < top + side; y++) pixels.fill(value, y * w + left, y * w + left + side);
  };
  block(MARK_OUTER, PIXEL_OUTLINE);
  block(MARK_INNER, PIXEL_GLOW);
  return { w, h, pixels };
}

function hasStandIn(recipe: Recipe, catalogue: Catalogue): boolean {
  const id = catalogue.fallbacks.get(fallbackKey(recipe.family, recipe.tier));
  const part = id === undefined ? undefined : catalogue.parts.get(id);
  return part !== undefined && Object.hasOwn(part.frames, 'rest');
}

/**
 * The one place a screen asks for a creature's picture. A genome is drawn from its recipe (recipeFor: its species pack
 * when the catalogue holds one) in the pose named; pictures are kept up to `budgetBytes` of pixel buffers, the least
 * recently used dropped first. `onGap` is told each gap the first time any picture shows it, with the creature's key.
 */
export function createCreaturePictures(
  catalogue: Catalogue,
  budgetBytes: number = PICTURE_BUDGET_BYTES,
  onGap: (event: GameEvents['creature:gap']) => void = () => {},
): CreaturePictures {
  const cache = createByteCache<CreaturePicture>(budgetBytes);
  const shownBy = new Map<string, Set<string>>();

  const noted = (key: string, picture: CreaturePicture): CreaturePicture => {
    for (const gap of picture.gaps) {
      let creatures = shownBy.get(gap);
      if (creatures === undefined) {
        creatures = new Set();
        shownBy.set(gap, creatures);
        try { onGap({ key, gap }); } catch { /* a listener's failure costs no picture */ }
      }
      creatures.add(key);
    }
    return picture;
  };
  const made = (buffer: PixelBuffer, colouring: Colouring, gaps: readonly string[]): CreaturePicture => ({ buffer, ...colouring, gaps: Object.freeze([...gaps]) });
  const marked = (tier: SizeTier, gaps: readonly string[]): CreaturePicture => {
    const tile = markedTile(tier);
    return made(tile, shownMark(tile), gaps);
  };

  return {
    picture(genome, lineage, pose) {
      let recipe: Recipe;
      try {
        recipe = recipeFor(genome, lineage, catalogue);
      } catch {
        return noted(UNREADABLE, marked('medium', [UNREADABLE]));
      }
      // An identity is JSON, or `species:` and a key: neither holds the character that parts it from the pose.
      const cacheKey = `${recipe.identity}\u0000${pose}`;
      const held = cache.get(cacheKey);
      if (held !== undefined) return held;
      let picture: CreaturePicture;
      try {
        const composed = compose(recipe, pose, catalogue);
        picture = made(composed.buffer, shownComposed(composed.buffer, recipe, catalogue), composed.gaps);
      } catch {
        const gap = hasStandIn(recipe, catalogue) ? FAILED : `${NO_STAND_IN}${fallbackKey(recipe.family, recipe.tier)}`;
        picture = marked(recipe.tier, [...recipe.gaps, gap]);
      }
      cache.put(cacheKey, picture, picture.buffer.pixels.byteLength + picture.shown.pixels.byteLength);
      return noted(recipe.identity, picture);
    },
    gaps: () => new Map([...shownBy].map(([gap, creatures]) => [gap, creatures.size])),
    bytesHeld: () => cache.bytesHeld(),
  };
}
