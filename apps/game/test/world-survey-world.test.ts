// What the survey card knows of a world beyond its descriptor: grounded, known, its biome, its life, and the
// conditions now. LEGACY celestial-frontier.html, v1.8.9, `renderPanel` 13719, 13798-13811, 13928-13970.
// The Now line is a named improvement: it reads the rules of `@cf/domain-landing` at a second of active play.
import { describe, expect, it } from 'vitest';
import { planetDescriptorAtEcologyEpoch } from '@cf/domain-descriptors';
import { seasonAt, timeOfDayAt, weatherNow, worldEnvironment } from '@cf/domain-landing';
import { isCanonicalEarthWorldAddress } from '@cf/domain-opportunity';
import { biomeFor } from '@cf/domain-strays';
import { systemFor } from '@cf/domain-worldgen';
import type { CodexEntry } from '@cf/persistence';
import type { CanonicalCF1WorldAddress } from '@cf/scene';
import { SURVEY_ROSTER_SHOWN, surveyNow, surveyNowText, surveyWorld, type SurveyRow } from '../src/world';
import { SOL, landingPage, landingSession, solWorld, worldFacts } from './landing-support';
import { namedState } from './save-support';

const rowsOf = (address: CanonicalCF1WorldAddress, epoch = 0): SurveyRow[] => {
  const system = systemFor(address.star.seed);
  const entry = system.planets[address.planet.ordinal]!;
  return planetDescriptorAtEcologyEpoch(entry.P, system as never, entry as never, epoch, isCanonicalEarthWorldAddress(address)).rows as SurveyRow[];
};
const page = (id: string, tier: number | null): [string, CodexEntry] =>
  [id, { id, name: id, kind: 'fauna', tier, realm: '', sapient: 0, from: '', hybrid: false, g: {}, where: null }];
const facts = (seed: number, state: Partial<ReturnType<typeof namedState>> = {}, extensions = {}, seconds = 0) => {
  const address = solWorld(seed);
  return surveyWorld({ state: { ...namedState('Vega'), ...state }, extensions, address, rows: rowsOf(address), seconds });
};

describe('how well a world is known', () => {
  it('Earth is home: grounded and its people known from the start, though never stood on', () => {
    expect(facts(SOL.earth)).toMatchObject({ grounded: true, landed: false, known: true, life: { kind: 'undiscovered', total: 19 } });
  });
  it('a world not stood on is read from orbit; a lifeless one has no life to show', () => {
    expect(facts(SOL.mars)).toMatchObject({ grounded: false, landed: false, known: false, life: null });
  });
  it('a world stood on is grounded, by the record the landing wrote', async () => {
    const landing = await landingPage({ sessionSeed: landingSession() });
    await landing.landUntilDown(solWorld(SOL.mars));
    expect(facts(SOL.mars, landing.live, landing.runtime.extensions)).toMatchObject({ grounded: true, landed: true, known: false });
    expect(facts(SOL.venus, landing.live, landing.runtime.extensions)).toMatchObject({ grounded: false, landed: false });
  });
  it('a settled world is grounded and known; a contacted one is known and not grounded', () => {
    expect(facts(SOL.mars, { conquered: [[SOL.mars, { t: 1, tier: 0 }]] })).toMatchObject({ grounded: true, landed: false, known: true });
    expect(facts(SOL.mars, { contacted: [SOL.mars] })).toMatchObject({ grounded: false, known: true });
  });
  it('gives the biome of the world in its climate band: its name, its full line and whether it is rare', () => {
    const mars = facts(SOL.mars).biome!;
    const found = biomeFor(worldFacts(solWorld(SOL.mars)).planet, worldFacts(solWorld(SOL.mars)).band)!;
    expect([mars.name, mars.full, mars.rare]).toEqual([found['n'], found['f'], found['rare'] === true]);
    expect(mars.name).not.toBe('');
    // Earth is Earth: home is never given a biome's name (LEGACY 13283).
    expect(facts(SOL.earth).biome).toBeNull();
  });
});

describe('the life of a world on its card', () => {
  const species = rowsOf(solWorld(SOL.earth)).filter((row) => row[3]?.startsWith('sp:')).map((row) => row[3]!.slice(3));

  it('unscanned, the ground offers the scan; scanned, the roster shows its first 8 and counts the other 11', () => {
    expect(species).toHaveLength(19);
    const life = facts(SOL.earth, { surveyedSet: [SOL.earth] }).life;
    expect(life).toMatchObject({ kind: 'roster', total: 19, catalogued: 0, more: 11 });
    if (life?.kind !== 'roster') return;
    expect(life.shown.map((row) => row.speciesId)).toEqual(species.slice(0, SURVEY_ROSTER_SHOWN));
    expect(life.shown[0]).toEqual({ speciesId: species[0], kind: 'Flora', text: 'Persimmon — violet glass-needle thickets', tier: null });
  });
  it('the roster is ranked by the rarity of the pages the Compendium holds, the rest in the card\'s order', () => {
    const life = facts(SOL.earth, { surveyedSet: [String(SOL.earth)], codex: [page(`s${species[12]}`, 3), page(`s${species[5]}`, 7), page(`s${species[18]}`, 0)] }).life;
    expect(life?.kind === 'roster' && [life.catalogued, life.shown.map((row) => [row.speciesId, row.tier]).slice(0, 4)]).toEqual([
      3, [[species[5], 7], [species[12], 3], [species[0], null], [species[1], null]],
    ]);
  });
  it('a world whose every species the Compendium holds is revealed without a scan', () => {
    expect(facts(SOL.earth, { codex: species.map((id) => page(`s${id}`, 1)) }).life).toMatchObject({ kind: 'roster', catalogued: 19 });
    expect(facts(SOL.earth, { codex: species.slice(1).map((id) => page(`s${id}`, 1)) }).life).toMatchObject({ kind: 'undiscovered' });
  });
  it('from orbit a living world shows its signatures only', async () => {
    // A world of another system with life on it: found by walking the home galaxy's nearest stars is the roster
    // tests' work; here the same rows are read as an unlanded world's.
    const address = solWorld(SOL.mars);
    const life = surveyWorld({ state: namedState('Vega'), extensions: {}, address, rows: rowsOf(solWorld(SOL.earth)), seconds: 0 }).life;
    expect(life).toEqual({ kind: 'signatures', total: 19 });
  });
});

describe('the Now line', () => {
  const earth = worldFacts(solWorld(SOL.earth));

  it('is the weather, the season and the time of day the landing rules give at that second of active play', () => {
    const env = worldEnvironment(earth.planet, earth.band);
    const seen = { weather: new Set<string | null>(), season: new Set<string | null>(), time: new Set<string>() };
    for (let seconds = 0; seconds < 1200; seconds += 7) {
      const now = surveyNow(earth.planet, earth.band, seconds);
      expect(now.weather, `weather at ${seconds}`).toBe(weatherNow(earth.planet, env, seconds));
      expect(now.time, `time at ${seconds}`).toBe(timeOfDayAt(env, seconds));
      const season = seasonAt(earth.planet, env, seconds);
      const rising = seasonAt(earth.planet, env, seconds + 1) >= season;
      expect(now.season, `season at ${seconds}`).toBe(season < -0.45 ? 'deep winter' : season > 0.45 ? 'high summer' : rising ? 'spring' : 'autumn');
      // The same second gives the same line: nothing of the page's own clock is in it.
      expect(surveyNow(earth.planet, earth.band, seconds)).toEqual(now);
      seen.weather.add(now.weather); seen.season.add(now.season); seen.time.add(now.time);
    }
    expect([...seen.season].sort()).toEqual(['autumn', 'deep winter', 'high summer', 'spring']);
    expect([...seen.time].sort()).toEqual(['day', 'night', 'twilight']);
    expect(seen.weather).toEqual(new Set([null, 'rain', 'snow']));
    expect(facts(SOL.earth, {}, {}, 333).now).toEqual(surveyNow(earth.planet, earth.band, 333));
  });
  it('a world with no air has no season and a clear sky; a gas world has no season', () => {
    const mars = worldFacts(solWorld(SOL.mars));
    const jupiter = worldFacts(solWorld(SOL.jupiter));
    for (let seconds = 0; seconds < 900; seconds += 31) {
      expect(surveyNow(jupiter.planet, jupiter.band, seconds).season).toBeNull();
      if (mars.planet.type === 'rocky') expect(surveyNow(mars.planet, mars.band, seconds)).toMatchObject({ weather: null, season: null });
    }
  });
  it('reads as words: the weather or a clear sky, the season where there is one, the local time', () => {
    expect(surveyNowText({ weather: 'rain', season: 'spring', time: 'day' })).toBe('rain · spring · local day');
    expect(surveyNowText({ weather: 'snow', season: 'deep winter', time: 'twilight' })).toBe('snowfall · deep winter · local twilight');
    expect(surveyNowText({ weather: null, season: null, time: 'night' })).toBe('clear sky · local night');
  });
});
