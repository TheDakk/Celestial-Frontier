// Travel to a charted place: the `where` a survey card and an Atlas row hold (LEGACY celestial-frontier.html,
// v1.8.9, `travelTo` 15605-15608 and `goTo` 15552-15586: a galaxy, a star's system, or the system of a world).
import { describe, expect, it } from 'vitest';
import { ascHintFor } from '@cf/scene';
import { createNavController } from '../src/nav';
import { PLACE_TRAVEL_CHECKS_REACH, navigationAuthorityFailureFor, provenNavForPlace } from '../src/nav/search-travel';
import { HOME, NEW_GAME, SOL, ownerOf, portsFor } from './nav-support';
import reach from '../../../fixtures/current/reach.json' with { type: 'json' };

const OUTSIDE = reach.cases.find((c) => c.label.endsWith(': the galaxy just outside the Solar Reach'))!.target.galaxy;

/** A star of the home galaxy that is not Sol (the painted port's survey tests name it a binary). */
const FAR_STAR = { seed: 904783243, x: -884.7057853611186, y: -219.026545856148 };

describe('travel to a charted place', () => {
  it('a galaxy is entered, a star\'s system is entered, and a world is reached through its system', () => {
    const harness = portsFor(NEW_GAME);
    const nav = createNavController(harness.ports);
    expect(nav.travelToPlace({ type: 'galaxy', gal: { ...HOME, size: 30, home: true } })).toMatchObject({ ok: true, nav: { mode: 'galaxy', gal: { seed: HOME.seed } } });
    expect(nav.travelToPlace({ type: 'star', gal: HOME, star: SOL })).toMatchObject({ ok: true, nav: { mode: 'system', star: { seed: SOL.seed } } });
    nav.ascend();
    expect(nav.travelToPlace({ type: 'planet', gal: HOME, star: SOL, pseed: 133 })).toMatchObject({ ok: true, nav: { mode: 'system', star: { seed: SOL.seed } } });
    expect([harness.changed.map((event) => event.to), harness.refused, harness.saves]).toEqual([['galaxy', 'system', 'galaxy', 'system'], [], 4]);
  });

  it('a place beyond the ship\'s charter is refused with the charter\'s words, and the explorer stays', () => {
    const harness = portsFor(NEW_GAME);
    const nav = createNavController(harness.ports);
    const before = nav.nav;
    expect(nav.travelToPlace({ type: 'star', gal: HOME, star: FAR_STAR })).toEqual({ ok: false, reason: 'charter-reach', hint: ascHintFor(0) });
    expect([nav.nav, harness.changed, harness.saves]).toEqual([before, [], 0]);
    // With the Jump Drive and the Long-Range Array the whole home galaxy is open: the same place is then reached.
    const owner = createNavController(portsFor(ownerOf('jumpdrive', 'array')).ports);
    expect(owner.travelToPlace({ type: 'star', gal: HOME, star: FAR_STAR })).toMatchObject({ ok: true, nav: { mode: 'system', star: { seed: FAR_STAR.seed } } });
  });

  it('a charted galaxy beyond the Prime reach is entered: the legacy Atlas checks the ship\'s charter alone', () => {
    // LEGACY `travelTo` 15608 asks `ascAllows` (25272-25282: "galaxy-scale sightseeing is free") and nothing else;
    // the reach binds a pasted code (17141) and the map's own dive, not a row of the Atlas.
    const harness = portsFor(NEW_GAME);
    const nav = createNavController(harness.ports);
    expect(nav.enterGalaxy(OUTSIDE)).toMatchObject({ ok: false, reason: 'prime-reach' });
    expect(nav.travelToPlace({ type: 'galaxy', gal: OUTSIDE })).toMatchObject({ ok: true, nav: { mode: 'galaxy', gal: { seed: OUTSIDE.seed } } });
    expect(harness.changed.map((event) => event.to)).toEqual(['galaxy']);
  });

  it('the rule is one switch: with the reach checked, the same place is refused in the reach\'s words', () => {
    expect(PLACE_TRAVEL_CHECKS_REACH).toBe(false);
    const beyond = provenNavForPlace({ type: 'galaxy', gal: OUTSIDE })!;
    const far = provenNavForPlace({ type: 'star', gal: HOME, star: FAR_STAR })!;
    expect([navigationAuthorityFailureFor(NEW_GAME, beyond, 0, { reach: false }), navigationAuthorityFailureFor(NEW_GAME, beyond, 0, { reach: true }), navigationAuthorityFailureFor(NEW_GAME, beyond, 0)])
      .toEqual([null, 'prime-reach', 'prime-reach']);
    // The charter binds either way.
    expect([navigationAuthorityFailureFor(NEW_GAME, far, 0, { reach: false }), navigationAuthorityFailureFor(NEW_GAME, far, 0, { reach: true })]).toEqual(['charter-reach', 'charter-reach']);
  });

  it('a place that is no real place, or no place at all, is refused without words', () => {
    const harness = portsFor(NEW_GAME);
    const nav = createNavController(harness.ports);
    for (const place of [null, 'p133', {}, { type: 'moon', gal: HOME, star: SOL }, { type: 'star', gal: HOME }, { type: 'planet', gal: HOME, star: SOL, pseed: 999999 },
      { type: 'star', gal: HOME, star: { ...SOL, seed: 5 } }, { type: 'galaxy', gal: { seed: 1, x: 2, y: 3 } }]) {
      expect(nav.travelToPlace(place), JSON.stringify(place)).toEqual({ ok: false, reason: 'not-proven', hint: '' });
    }
    expect(harness.changed).toEqual([]);
  });
});
