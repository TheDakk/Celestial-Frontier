/* The travel gate: which places a save may go to, and how a pasted world code becomes a place. */
import {
  ascend,
  navFromCanonicalCF1Address,
  parseStrictCF1Code,
  resolveCF1GalaxyAddress,
  resolveCF1StarAddress,
  resolveCF1WorldAddress,
  ascAllowsCanonicalStar,
  shipVisualStateOf,
  withinReachOf,
  type CanonicalCF1Address,
  type NavState,
  type StrictCF1CodeResult,
} from '@cf/scene';
import type { SaveStateV2 } from '@cf/persistence';

export type NavAuthoritySave = Pick<SaveStateV2, 'primeFill' | 'items' | 'ascCh'>;
export type NavigationAuthorityFailure = 'prime-reach' | 'charter-reach';
export type MapNav = Extract<NavState, { mode: 'galaxy' | 'system' }>;

type ValidStrictCF1Code = Extract<StrictCF1CodeResult, { kind: 'valid' }>;

export function resolveStrictCF1Address(parsed: ValidStrictCF1Code): CanonicalCF1Address | null {
  const resolved = parsed.tier === 'galaxy'
    ? resolveCF1GalaxyAddress(parsed.candidate)
    : parsed.tier === 'star'
      ? resolveCF1StarAddress(parsed.candidate)
      : resolveCF1WorldAddress(parsed.candidate);
  return resolved.ok ? resolved.address : null;
}

/** The ship stage the save's built systems give: 0 Sol only, 1 the ring, 2 the home galaxy, 3 everywhere. */
export function chassisStageFor(authoritySave: NavAuthoritySave, shipLiverySeed: number): number {
  return shipVisualStateOf({
    items: authoritySave.items,
    ascCh: authoritySave.ascCh,
    liverySeed: shipLiverySeed,
  }).chassisStage;
}

/** What the ship's charter refuses of a journey, and nothing else. Travel to a charted place (a row of the Atlas,
 *  Travel Home, a light of the chart, the world a species came from) is held to this alone, as the legacy game holds
 *  it: `travelTo` 15608 asks `ascAllows` 25272-25282, which lets every galaxy through, so a charted galaxy beyond the
 *  Prime reach can be entered from its row (Dakk, 2026-12-04: the legacy check stays). */
export function charterFailureFor(authoritySave: NavAuthoritySave, target: NavState, shipLiverySeed: number): 'charter-reach' | null {
  return (target.mode === 'system' || target.mode === 'surface')
    && !ascAllowsCanonicalStar(chassisStageFor(authoritySave, shipLiverySeed), target.gal, target.star) ? 'charter-reach' : null;
}

/** What refuses a journey by a pasted code, a dive or a stored route: the Prime reach, then the ship's charter. */
export function navigationAuthorityFailureFor(
  authoritySave: NavAuthoritySave,
  target: NavState,
  shipLiverySeed: number,
): NavigationAuthorityFailure | null {
  if (target.mode === 'universe') return null;
  if (!withinReachOf(Object.keys(authoritySave.primeFill || {}).length, target.gal.x, target.gal.y)) return 'prime-reach';
  return charterFailureFor(authoritySave, target, shipLiverySeed);
}

/** The map a proven place is shown on: a world is reached through its system. */
export function mapNavOf(target: Exclude<NavState, { mode: 'universe' }>): MapNav | null {
  if (target.mode !== 'surface') return target;
  const lifted = ascend(target);
  return lifted.ok && lifted.state.mode === 'system' ? lifted.state : null;
}

/** The place a pasted world code names, proven from the game's own sources; null when the text is not a
 *  code, is malformed, or names no real place. */
export function provenNavForCode(code: string): Exclude<NavState, { mode: 'universe' }> | null {
  const strict = parseStrictCF1Code(code.trim());
  if (strict.kind !== 'valid') return null;
  const address = resolveStrictCF1Address(strict);
  if (address === null) return null;
  const resolved = navFromCanonicalCF1Address(address);
  return resolved.ok ? resolved.state : null;
}

/** The place a card's `where` names (`{ type, gal, star, pseed }`, as the legacy game's cards and Atlas rows hold
 *  it), proven from the game's own sources; null when it names no real place. */
export function provenNavForPlace(place: unknown): Exclude<NavState, { mode: 'universe' }> | null {
  const where = place as { type?: unknown; gal?: unknown; star?: unknown; pseed?: unknown } | null | undefined;
  if (where === null || typeof where !== 'object') return null;
  const resolved = where.type === 'galaxy' ? resolveCF1GalaxyAddress({ galaxy: where.gal })
    : where.type === 'star' ? resolveCF1StarAddress({ galaxy: where.gal, star: where.star })
      : where.type === 'planet' ? resolveCF1WorldAddress({ galaxy: where.gal, star: where.star, planet: { seed: where.pseed } })
        : null;
  if (resolved === null || !resolved.ok) return null;
  const nav = navFromCanonicalCF1Address(resolved.address);
  return nav.ok ? nav.state : null;
}
