/* Earth is the world at Earth's whole address. A generated world that is given Earth's planet number (133), or the
   number the legacy game read for Mars (134), is a generated world like any other of its type.

   The worlds below are real: the game's own generator makes them (tests/cross/earth-identity.test.ts finds them
   by a scan of the universe cells around home). The legacy game, which knows Earth by the number alone, would make
   the first of them Earth: its roster, its names, its card, its landing table, its safe descent. That is the
   departure from the legacy game this file holds, by name. */
import { describe, expect, it } from 'vitest';
import { planetDescriptor } from '@cf/domain-descriptors';
import { battleStats } from '@cf/domain-combatcore';
import { biosphere } from '@cf/domain-ecology';
import { biomeComposition } from '@cf/domain-landing';
import { isCanonicalEarthWorldAddress, projectWorldOpportunity } from '@cf/domain-opportunity';
import { mulberry32 } from '@cf/domain-rand';
import { BIOME_SETS } from '@cf/domain-strays';
import { isEarthPlace } from '@cf/domain-worldconfig';
import { systemFor } from '@cf/domain-worldgen';
import { NAV_HOME, enterGalaxy, enterSystem, resolveCF1Galaxy, resolveCF1Star, resolveCF1WorldAddress, type CanonicalCF1WorldAddress } from '@cf/scene';
import { bioscanDangerV1 } from '../src/care';
import { descentOdds, descentWeather, landingRegion } from '../src/landing';
import { landingPorts } from '../src/screens/landing-ports';
import { everyBody } from '../src/space/model';
import { landingScene } from '../src/scenery';
import { canonicalWorldRoster, describePlace, surveyNow, surveyWorld, worldDescriptorAt, worldRulesAt, type SurveyRow } from '../src/world';
import { landingPage, landingSession } from './landing-support';
import { namedState } from './save-support';

type Place = { seed: number; x: number; y: number };
const HOME: Place = { seed: 999, x: 90, y: -60 };
const SOL: Place = { seed: 424242, x: 560, y: 170 };
/** Universe cell -678,-275: the nearest generated world numbered 133. A desert, the fifth world of its star. */
const SEISA = { galaxy: { seed: 3048077458, x: -270834.47875548154, y: -109679.78646457195 }, star: { seed: 712952041, x: -386.5983004742302, y: 1058.3350334046409 }, planet: 133 };
/** Universe cell 190,66: a generated world numbered 134. An ice world, the first of its star. */
const GNION = { galaxy: { seed: 817853784, x: 76005.3016729196, y: 26308.278436574095 }, star: { seed: 1691232223, x: 39.391612901352346, y: -85.15252494765446 }, planet: 134 };
/** Universe cell 1154,1245: a generated star with Sol's own number, 424242. The generator hands it Sol's catalog. */
const SECOND_SOL = { galaxy: { seed: 70721635, x: 461898.69409045205, y: 498180.30165405944 }, star: { seed: 424242, x: 1001.936125909444, y: -198.71980668464676 }, planet: 133 };

function world(at: { galaxy: Place; star: Place; planet: number }): CanonicalCF1WorldAddress {
  const resolved = resolveCF1WorldAddress({ galaxy: at.galaxy, star: at.star, planet: { seed: at.planet } });
  if (!resolved.ok) throw new Error(`the world did not resolve: ${resolved.reason}`);
  return resolved.address;
}
const earth = world({ galaxy: HOME, star: SOL, planet: 133 });
const seisa = world(SEISA);
const gnion = world(GNION);
const secondEarth = world(SECOND_SOL);

const rosterOf = (address: CanonicalCF1WorldAddress, epoch: number) => {
  const result = canonicalWorldRoster(address, epoch, worldRulesAt(address));
  if (!result.ok) throw new Error(result.message);
  return result.roster;
};
const cardOf = (address: CanonicalCF1WorldAddress, epoch = 0) => worldDescriptorAt(address, [], epoch)!;
const DESERT_KEYS = new Set(BIOME_SETS['desert']!.map((biome) => biome['k'] as string));

describe('the addresses', () => {
  it('each world is a canonical address of the game\'s own generator, and only Earth\'s is Earth', () => {
    expect(seisa.planet).toMatchObject({ seed: 133, ordinal: 4 });
    expect(gnion.planet).toMatchObject({ seed: 134, ordinal: 0 });
    expect(secondEarth.planet).toMatchObject({ seed: 133, ordinal: 2 });
    expect(isCanonicalEarthWorldAddress(earth)).toBe(true);
    for (const other of [seisa, gnion, secondEarth, world({ galaxy: HOME, star: SOL, planet: 134 })]) {
      expect(isCanonicalEarthWorldAddress(other), other.key).toBe(false);
    }
  });

  it('the address test and the place test agree on every one of them', () => {
    for (const address of [earth, seisa, gnion, secondEarth]) {
      expect(isEarthPlace(address.galaxy, address.star, address.planet.seed), address.key).toBe(isCanonicalEarthWorldAddress(address));
    }
  });
});

describe('a generated world numbered 133 is not Earth', () => {
  const system = systemFor(SEISA.star.seed);
  const entry = system.planets[4]!;

  it('the legacy rule, reading the number, would make it Earth', () => {
    const P = entry.P as { seed: number; type: string };
    expect(P).toMatchObject({ seed: 133, type: 'desert' });
    expect(biosphere(P, system as { sol?: boolean }, 'cold', mulberry32(1)).key).toBe('earth');
    const legacy = planetDescriptor({ ...P }, system as never, entry as never);
    expect(legacy.badge).toBe('Home');
    expect(JSON.stringify(legacy.rows)).toMatch(/Humanity/);
  });

  it('its facts are a cold desert\'s: its own band, a desert biome, a life rolled as any desert rolls it', () => {
    const { source } = projectWorldOpportunity(seisa, worldRulesAt(seisa));
    expect(source).toMatchObject({ planetSeed: 133, planetType: 'desert', climateBand: 'cold' });
    expect(['sparse', 'xfauna', 'microbial']).toContain(source.biosphereKey);
    expect(DESERT_KEYS.has(source.biomeKey!)).toBe(true);
    // Earth's own facts, for the contrast: no biome, the cradle's life.
    expect(projectWorldOpportunity(earth, worldRulesAt(earth)).source).toMatchObject({ planetSeed: 133, planetType: 'terran', climateBand: 'temperate', biosphereKey: 'earth', biomeKey: null });
  });

  it('its roster is its own: no Earth name, no cradle mark, no visitor, and it ages with the cosmos as Earth\'s does not', () => {
    const now = rosterOf(seisa, 0), later = rosterOf(seisa, 3);
    expect(now.biosphereKey).not.toBe('earth');
    expect(now.view.all.length).toBeGreaterThan(0);
    for (const row of [...now.view.all, ...later.view.all]) {
      expect(row['_earthName']).toBeUndefined();
      expect(row['_cradle']).toBeUndefined();
      expect(row['_rare']).toBeUndefined();
    }
    expect(later.view.all).not.toEqual(now.view.all);
    expect(later.view.all.length).toBe(now.view.all.length);
    // Earth: 19 named starters at every epoch, and its visitors after them.
    const home = rosterOf(earth, 0), homeLater = rosterOf(earth, 3);
    expect(homeLater.view.all.slice(0, 19)).toEqual(home.view.all);
    expect(home.view.all.every((row) => typeof row['_earthName'] === 'string' && row['_cradle'] === 1)).toBe(true);
    expect(now.view.all.map((row) => row['seed'])).not.toEqual(home.view.all.map((row) => row['seed']).slice(0, now.view.all.length));
  });

  it('its card says what it is: its own name, no Home badge, no humanity, its own species', () => {
    const card = cardOf(seisa) as unknown as { title: string; badge: string | null; rows: string[][]; planetSeed: number; logId: string; ptype: string };
    expect(card).toMatchObject({ title: 'Seisa', planetSeed: 133, logId: 'p133', ptype: 'desert' });
    expect(card.badge).not.toBe('Home');
    const text = JSON.stringify(card.rows);
    expect(text).not.toMatch(/Humanity|humans|home of humanity|That’s us/);
    expect(card.rows.find((row) => row[0] === 'Weather')![1]).toBe('Planet-circling dust storms that last for months');
    expect(card.rows.find((row) => row[0] === 'Magnetism')![1]).toMatch(/^(A weak remnant magnetic field|No global magnetic field)$/);
    // The species of the card are the species of the roster.
    const listed = card.rows.filter((row) => row[3]?.startsWith('sp:') === true).map((row) => Number(row[3]!.slice(3)));
    expect(listed).toEqual(rosterOf(seisa, 0).view.all.map((row) => row['seed']));
    // Earth's card, unchanged in the same words the legacy game gives it.
    const home = cardOf(earth) as unknown as { title: string; badge: string | null; rows: string[][] };
    expect(home).toMatchObject({ title: 'Earth', badge: 'Home' });
    expect(JSON.stringify(home.rows)).toMatch(/Humanity — That’s us\./);
  });

  it('the survey card\'s facts give it a biome and its own sky; Earth has no biome', () => {
    const facts = (address: CanonicalCF1WorldAddress) => surveyWorld({
      state: namedState('survey'), extensions: {}, address, rows: cardOf(address).rows as readonly SurveyRow[], seconds: 100,
    });
    const there = facts(seisa);
    expect(there.grounded).toBe(false);
    // The biome of its own cold band, as the snapshot has it, and the sky of a cold desert at that second.
    const own = BIOME_SETS['desert']!.find((biome) => biome['k'] === projectWorldOpportunity(seisa, worldRulesAt(seisa)).source.biomeKey)!;
    expect(there.biome).toMatchObject({ name: own['n'] });
    expect(there.now).toEqual(surveyNow({ seed: 133, type: 'desert', earth: false }, 'cold', 100));
    expect(facts(earth).grounded).toBe(true);
    expect(facts(earth).biome).toBeNull();
  });

  it('a landing rolls a region of its own desert mix, never one of Earth\'s table', () => {
    const P = entry.P as { seed: number; type: string; iceAmt?: number };
    const own = new Set((biomeComposition(P, 'cold') ?? []).map((share) => share.biome.k));
    const rolled = new Set<string>();
    for (let view = 1; view <= 300; view++) rolled.add(landingRegion({ address: seisa, band: 'cold', epoch: 0, landings: 0, view }).key!);
    expect(rolled.size).toBeGreaterThan(1);
    for (const key of rolled) {
      expect(own.has(key), key).toBe(true);
      expect(DESERT_KEYS.has(key), key).toBe(true);
    }
    const earthly = new Set<string>();
    for (let view = 1; view <= 300; view++) earthly.add(landingRegion({ address: earth, band: 'temperate', epoch: 0, landings: 0, view }).key!);
    expect(earthly.has('opensea')).toBe(true);
    for (const key of earthly) expect(DESERT_KEYS.has(key), key).toBe(false);
  });

  it('its weather is a desert\'s; being Earth or not changes no weather of a desert, so the weather cannot tell the two apart', () => {
    // The fact reaches the weather for the magnetic field and the anchor biome. On a desert neither moves the token
    // or the event: this is why no test of the descent's or the card's weather can catch the number being read there.
    for (let seconds = 0; seconds < 40_000; seconds += 45) {
      const weather = descentWeather({ seed: 133, type: 'desert', earth: false }, 'cold', seconds, 'repaired', null);
      expect(weather.token === null || weather.token === 'dust', String(weather.token)).toBe(true);
      expect(weather).toEqual(descentWeather({ seed: 133, type: 'desert', earth: true }, 'cold', seconds, 'repaired', null));
    }
  });

  it('on the map of its system it is one world among the others; Earth leads the worlds of Sol', () => {
    const systemBodies = (galaxyPlace: Place, starPlace: Place) => {
      const galaxy = resolveCF1Galaxy(galaxyPlace);
      if (!galaxy.ok) throw new Error('the galaxy did not resolve');
      const inGalaxy = enterGalaxy(NAV_HOME, galaxy.galaxy);
      if (!inGalaxy.ok) throw new Error('the galaxy was not entered');
      const star = resolveCF1Star(inGalaxy.state.gal, starPlace);
      if (!star.ok) throw new Error('the star did not resolve');
      const inSystem = enterSystem(inGalaxy.state, star.star);
      if (!inSystem.ok) throw new Error('the system was not entered');
      return everyBody(inSystem.state, { x: 0, y: 0, z: 1 }, { w: 800, h: 600 }, 0).filter((body) => body.kind === 'planet');
    };
    const there = systemBodies(SEISA.galaxy, SEISA.star);
    expect(there.find((body) => body.key.includes(':133:'))).toMatchObject({ label: 'Seisa', priority: 1 });
    expect(there.every((body) => body.priority === 1)).toBe(true);
    const sol = systemBodies(HOME, SOL);
    expect(sol.filter((body) => body.priority === 0).map((body) => body.label)).toEqual(['Earth']);
    // A star that only has Sol's number: no world of it leads.
    const second = systemBodies(SECOND_SOL.galaxy, SECOND_SOL.star);
    expect(second.length).toBe(8);
    expect(second.every((body) => body.priority === 1)).toBe(true);
  });
});

describe('the screens that read a generated world numbered 133', () => {
  it('the landing screen is handed a cold desert and its own card', () => {
    const ports = landingPorts({ epoch: () => 0, live: () => ({ customNames: [], tutDone: true }) } as unknown as Parameters<typeof landingPorts>[0]);
    const there = ports.world(seisa)!;
    expect(there).toMatchObject({ planet: { seed: 133, type: 'desert' }, band: 'cold', name: 'Seisa' });
    expect(JSON.stringify(there.rows)).not.toMatch(/Humanity/);
    expect(there.roster).toEqual(rosterOf(seisa, 0).view.all);
    expect(ports.world(earth)).toMatchObject({ planet: { seed: 133, type: 'terran' }, band: 'temperate', name: 'Earth' });
  });

  it('the danger of Discover Life is read from its own fauna, not from Earth\'s', () => {
    const state = namedState('scan');
    const strongest = (address: CanonicalCF1WorldAddress): number => Math.max(0, ...rosterOf(address, state.EPOCH_BASE).view.all
      .filter((row) => row['kingdom'] === 'fauna').map((row) => battleStats(row as never).total));
    expect(bioscanDangerV1(state, seisa).top).toBe(strongest(seisa));
    expect(bioscanDangerV1(state, earth).top).toBe(strongest(earth));
    expect(strongest(seisa)).not.toBe(strongest(earth));
  });
});

describe('the landing picture of a generated world numbered 133', () => {
  it('has no aurora on any night: the world has no magnetic field, as its card says', () => {
    const ports = landingPorts({ epoch: () => 0, live: () => ({ customNames: [], tutDone: true }) } as unknown as Parameters<typeof landingPorts>[0]);
    const scene = (address: CanonicalCF1WorldAddress, regionKey: string, seconds: number) => {
      const there = ports.world(address)!;
      return landingScene({ planet: there.planet, band: there.band, regionKey, route: 'land', worldName: there.name, rows: there.rows, seconds, stage: 'wide' });
    };
    let nights = 0, homeAuroras = 0;
    for (let seconds = 0; seconds < 3000; seconds += 3) {
      const there = scene(seisa, 'dunesea', seconds);
      if (there.time === 'night') nights++;
      expect(there.aurora, `at ${seconds}`).toBe(false);
      if (scene(earth, 'temperate', seconds).aurora) homeAuroras++;
    }
    expect(nights).toBeGreaterThan(100);
    expect(homeAuroras).toBeGreaterThan(0);
  });
});

describe('standing on a generated world numbered 133', () => {
  it('its descent is rolled at a cold desert\'s odds and lands in its own desert; Earth\'s is never rolled', async () => {
    const page = await landingPage({ sessionSeed: landingSession() });
    const press = await page.land(seisa, 'Seisa');
    if (press.kind !== 'committed') throw new Error(`the landing was ${press.kind}`);
    const draws = 'draws' in press.transaction.plan ? press.transaction.plan.draws.map(({ domain }) => domain) : [];
    expect(draws).toEqual(['descent.success', 'descent.damage']);
    const { descent, landed } = press.facts;
    const odds = descentOdds({
      planet: { seed: 133, type: 'desert', earth: false }, band: 'cold', stormActive: descent.stormActive, waveOffCount: 0,
      gearBonus: 0, familyGearBonus: 0, landingGuaranteed: false, rules: null,
    });
    expect(DESERT_KEYS.has(odds.biomeKey!)).toBe(true);
    expect(odds.successPercent).toBeLessThan(100);
    expect(descent).toMatchObject({ kind: 'landed', successPercent: odds.successPercent });
    expect(DESERT_KEYS.has(landed!.region.key!)).toBe(true);
    // Told the world is Earth, the same number and type would have no biome to land by: the fact is read.
    expect(descentOdds({
      planet: { seed: 133, type: 'desert', earth: true }, band: 'cold', stormActive: descent.stormActive, waveOffCount: 0,
      gearBonus: 0, familyGearBonus: 0, landingGuaranteed: false, rules: null,
    }).biomeKey).toBeNull();

    const home = await page.land(earth, 'Earth');
    if (home.kind !== 'committed') throw new Error(`the landing was ${home.kind}`);
    expect('draws' in home.transaction.plan ? home.transaction.plan.draws : []).toEqual([]);
    expect(home.facts.descent.successPercent).toBe(100);
  });
});

describe('a generated world numbered 134 is not the legacy game\'s special case', () => {
  it('the legacy rule gives every such world outside Sol one fixed life; the game rolls it as it rolls any ice world', () => {
    const system = systemFor(GNION.star.seed);
    const P = system.planets[0]!.P as { seed: number; type: string };
    expect(P).toMatchObject({ seed: 134, type: 'ice' });
    expect(biosphere(P, system as { sol?: boolean }, 'cold', mulberry32(1))).toEqual({ level: 'Possibly microbial (unconfirmed)', key: 'microbial' });
    const { source } = projectWorldOpportunity(gnion, worldRulesAt(gnion));
    expect(['xfauna', 'subsurface', 'microbial', 'none']).toContain(source.biosphereKey);
    const roster = rosterOf(gnion, 0);
    expect(roster.biosphereKey).toBe(source.biosphereKey);
    expect(JSON.stringify(cardOf(gnion).rows)).not.toMatch(/Possibly microbial \(unconfirmed\)/);
    expect(cardOf(gnion).title).toBe('Gnion');
  });

  it('Mars itself is as it was: barren, in Sol', () => {
    const mars = world({ galaxy: HOME, star: SOL, planet: 134 });
    expect(projectWorldOpportunity(mars, worldRulesAt(mars)).source).toMatchObject({ biosphereKey: 'none' });
    expect(rosterOf(mars, 0).view.all).toEqual([]);
    expect(cardOf(mars).title).toBe('Mars');
  });
});

describe('Earth\'s own facts that no recording holds', () => {
  it('Earth\'s roster is of the temperate biome profile', () => {
    expect(rosterOf(earth, 0).biomeProfileKey).toBe('temperate');
  });

  it('through the card router, the moons of Sol keep their names, and the moons of a star with Sol\'s number do not', () => {
    const moon = (at: { galaxy: Place; star: Place }, ordinal: number) => {
      const entry = systemFor(at.star.seed).planets[ordinal]!;
      return describePlace({ kind: 'moon', data: { pl: entry, m: 0 } }, { gal: at.galaxy, star: at.star }, [], 0)!.title;
    };
    const home = { galaxy: HOME, star: SOL };
    expect([2, 3, 4, 5, 7].map((ordinal) => moon(home, ordinal))).toEqual(['The Moon', 'Phobos', 'Io', 'Titan', 'Triton']);
    expect([2, 3, 4, 5, 7].map((ordinal) => moon(SECOND_SOL, ordinal))).toEqual(['Earth I', 'Mars I', 'Jupiter I', 'Saturn I', 'Neptune I']);
  });
});

describe('the third world of a star that only has Sol\'s number is not Earth', () => {
  it('its landings never roll the open sea of Earth\'s table, and Discover Life reads no Earth fauna there', () => {
    const band = projectWorldOpportunity(secondEarth, worldRulesAt(secondEarth)).source.climateBand;
    const rolled = new Set<string | null>();
    for (let view = 1; view <= 300; view++) rolled.add(landingRegion({ address: secondEarth, band, epoch: 0, landings: 0, view }).key);
    expect(rolled.has('opensea')).toBe(false);
    const state = namedState('scan');
    expect(bioscanDangerV1(state, secondEarth).top).toBe(0);
    expect(bioscanDangerV1(state, earth).top).toBeGreaterThan(0);
  });


  it('no cradle, no roster, no Home badge: it is barren, as the legacy game makes every world of a system it calls Sol', () => {
    expect(projectWorldOpportunity(secondEarth, worldRulesAt(secondEarth)).source).toMatchObject({ planetSeed: 133, biosphereKey: 'none' });
    expect(rosterOf(secondEarth, 3).view.all).toEqual([]);
    const card = cardOf(secondEarth);
    expect(card.badge).not.toBe('Home');
    expect(JSON.stringify(card.rows)).not.toMatch(/Humanity/);
  });
});
