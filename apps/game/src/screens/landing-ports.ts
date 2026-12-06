/* The landing screen's join: what it reads of a world from the systems that own it.

   The world's type, climate band and name are its system's; the rows are its card's (the explorer's own names do not
   reach them); the roster is the world's at the committed epoch, by the rules the world plays by: the same roster the
   survey card and the capture read. */
import type { Catalogue } from '@cf/art-format';
import { isCanonicalEarthWorldAddress } from '@cf/domain-opportunity';
import { climateBandOf } from '@cf/domain-surveyphrases';
import { HOME_GAL_SEED, HOME_POS, SOL_POS, SOL_SEED } from '@cf/domain-worldconfig';
import { systemFor } from '@cf/domain-worldgen';
import type { SaveStateV2 } from '@cf/persistence';
import { resolveCF1WorldAddress } from '@cf/scene';
import type { Bus } from '../bus';
import type { CreaturePictures } from '../creature';
import type { GameEvents } from '../events';
import type { SceneKits, WeatherClock } from '../scenery';
import type { LocaleId } from '../ui';
import { canonicalWorldRoster, worldDescriptorAt, worldRulesAt } from '../world';
import type { LandingPorts } from './landing';

export interface LandingJoin {
  live(): Pick<SaveStateV2, 'customNames' | 'tutDone'>;
  /** The committed ecology epoch. */
  epoch(): number;
  pictures(): CreaturePictures;
  catalogue(): Catalogue;
  kits(): SceneKits;
  clock: WeatherClock;
  now(): number;
  frames: LandingPorts['frames'];
  dpr(): number;
  reducedMotion(): boolean;
  bus: Bus<GameEvents>;
  locale: LocaleId;
  /** Whether the region's signature colour washes the scene: the game's own answer is yes. */
  tint?: boolean;
}

export function landingPorts(join: LandingJoin): LandingPorts {
  return {
    world(address) {
      const system = systemFor(address.star.seed);
      const entry = system.planets[address.planet.ordinal];
      if (entry === undefined || entry.P.seed !== address.planet.seed) return null;
      const roster = canonicalWorldRoster(address, join.epoch(), worldRulesAt(address));
      const card = worldDescriptorAt(address, join.live().customNames, join.epoch());
      const earth = isCanonicalEarthWorldAddress(address);
      return {
        planet: { seed: entry.P.seed, type: typeof entry.P.type === 'string' && entry.P.type.length > 0 ? entry.P.type : 'rocky', earth },
        band: climateBandOf(entry.P, system, entry.orb || 100, earth),
        name: typeof entry.name === 'string' && entry.name.length > 0 ? entry.name : null,
        rows: card?.rows ?? [],
        roster: roster.ok ? roster.roster.view.all : [],
      };
    },
    kits: join.kits,
    catalogue: join.catalogue,
    picture: (genome, pose) => join.pictures().picture(genome, [], pose),
    clock: join.clock,
    now: join.now,
    frames: join.frames,
    dpr: join.dpr,
    reducedMotion: join.reducedMotion,
    tutDone: () => join.live().tutDone,
    tint: join.tint ?? true,
    gap(gap) { join.bus.emit('scene:gap', { gap }); },
    sol(seed) {
      const found = resolveCF1WorldAddress({ galaxy: { seed: HOME_GAL_SEED, x: HOME_POS.x, y: HOME_POS.y }, star: { seed: SOL_SEED, x: SOL_POS.x, y: SOL_POS.y }, planet: { seed } });
      return found.ok ? found.address : null;
    },
    locale: join.locale,
  };
}
