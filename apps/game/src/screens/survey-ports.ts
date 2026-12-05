/* The survey card's join: what the expedition knows of a card's place, read from the systems that own it, and what
   a press of the card does.

   LEGACY celestial-frontier.html, v1.8.9:
   - a card that is opened is surveyed, each time (13756-13761);
   - Add, the charted mark, the star and the home mark (14345-14361);
   - Land lands at once; a world never stood on rolls its descent first, and a failed roll is a wave-off
     (14330-14336, `flyDown` 13664-13679, `_descRoll` 13438-13462);
   - the first landing on a world after training charts it, home excepted (13201-13202, 13766-13771): heard from
     the landing's own word, so a landing made by any screen charts;
   - a fold of the card flips its bit and asks for a save (14265-14279).
   The landing's scene, its descent prompt and its field-sample notice are the landing screen's. */
import type { Descriptor } from '@cf/domain-descriptors';
import type { SaveStateV2, V5Extensions } from '@cf/persistence';
import { resolveCF1StarAddress, resolveCF1WorldAddress, type CanonicalCF1StarAddress, type CanonicalCF1WorldAddress } from '@cf/scene';
import { atlasEntryOf, atlasIdOf, atlasRows, type AtlasActionOutcomeV1, type AtlasChange } from '../atlas';
import type { Bus } from '../bus';
import { captureCardModel, captureGateV1, captureSnapshotV1 } from '../capture';
import { bioscanDangerV1, discoverLifeRow } from '../care';
import type { GameEvents } from '../events';
import { stageStarterCharterEventV1 } from '../guidance';
import { createLandingViews, descentPromptV1, settleLandingV1, throughTheFireNotice, waveOffNotice, type DescentPrompt, type LandingDoorV1 } from '../landing';
import { translate, type LocaleId, type Toast } from '../ui';
import { LAND_BUTTON, canonicalWorldRoster, landButtonStep, settleSurveyV1, surveyWorld, worldDescriptorAt, worldRulesAt, type SurveyDoorV1, type SurveyRow, type SurveyWorld } from '../world';
import { READ_ONLY_WORDS } from './read-only';
import type { CardPorts, CardPress } from './selection-card';
import { SURVEY_CATALOG } from './strings';

export interface SurveyJoin {
  live(): SaveStateV2;
  /** The carriers of the save as they stand, and the seconds of active play. */
  extensions(): V5Extensions;
  activePlayMs(): number;
  /** The committed ecology epoch. */
  epoch(): number;
  /** The seed of the star whose system the map shows; null on any other map. */
  systemInView(): number | null;
  /** The save loop's door for a product action. */
  door: SurveyDoorV1 & LandingDoorV1;
  readOnly(): boolean;
  /** A change to the Atlas, settled. */
  atlas(change: AtlasChange): Promise<AtlasActionOutcomeV1>;
  /** Given the answer of every action settled here, under the action's name: it stops the page on an action that
   *  was stored otherwise than it was staged, and hands the answer back. */
  settled<O extends { readonly kind: string }>(action: string, outcome: O): O;
  /** The save's fold bits were changed: ask for them to be stored. */
  foldsChanged(): void;
  bus: Bus<GameEvents>;
  /** Wall ms. */
  wallNow(): number;
  toast: Toast;
  locale: LocaleId;
  /** Shows the descent prompt; `go` is called when the player begins the descent. */
  promptDescent?(prompt: DescentPrompt, go: () => void): void;
}

/** Earth's seed: home (LEGACY 133). */
const HOME_SEED = 133;
type Where = { type?: unknown; gal?: unknown; star?: unknown };
const worldOf = (d: Descriptor): CanonicalCF1WorldAddress | null => {
  const where = d['where'] as Where | null | undefined;
  if (typeof d.planetSeed !== 'number' || where == null || where.type !== 'planet') return null;
  const found = resolveCF1WorldAddress({ galaxy: where.gal, star: where.star, planet: { seed: d.planetSeed } });
  return found.ok ? found.address : null;
};
const starOf = (d: Descriptor): CanonicalCF1StarAddress | null => {
  const where = d['where'] as Where | null | undefined;
  if (typeof d['starKind'] !== 'string' || where == null || where.type !== 'star') return null;
  const found = resolveCF1StarAddress({ galaxy: where.gal, star: where.star });
  return found.ok ? found.address : null;
};

export function surveyCardPorts(join: SurveyJoin): CardPorts & { /** A card was opened. */ surveyed(descriptor: Descriptor): void } {
  const views = createLandingViews();
  const world = (d: Descriptor, address: CanonicalCF1WorldAddress): SurveyWorld =>
    surveyWorld({ state: join.live(), extensions: join.extensions(), address, rows: d.rows as readonly SurveyRow[], seconds: join.activePlayMs() / 1000 });
  /** The roster's line as the capture card words it; null when the capture's carriers cannot be read. */
  const rosterLine = (address: CanonicalCF1WorldAddress): string | null => {
    const shot = captureSnapshotV1({ address, epoch: join.epoch(), activePlayMs: join.activePlayMs(), extensions: join.extensions(), rosterFor: (at, epoch) => canonicalWorldRoster(at, epoch, worldRulesAt(at)) });
    return shot.kind === 'ready' ? captureCardModel(shot.snapshot, captureGateV1(join.live(), join.extensions(), address)).digest : null;
  };

  // Planetfall charts the world: the first landing after training, anywhere but home (LEGACY 13766-13771).
  join.bus.on('landing:arrived', ({ address, firstLanding }) => {
    if (!firstLanding || !join.live().tutDone || address.planet.seed === HOME_SEED) return;
    const d = worldDescriptorAt(address, join.live().customNames, join.epoch());
    const entry = d === null ? null : atlasEntryOf(d, world(d, address).biome?.name ?? null, join.wallNow());
    if (entry !== null) void join.atlas({ kind: 'add', entry });
  });
  const refused = (): boolean => {
    if (!join.readOnly()) return false;
    join.toast.show(READ_ONLY_WORDS.title, READ_ONLY_WORDS.text, true);
    return true;
  };
  const words = (source: string): string => translate(SURVEY_CATALOG, join.locale, source);
  /** A notice's title is the interface's; its message is composed with the world's name and numbers. */
  const say = (notice: Readonly<{ title: string; message: ReadonlyArray<string | Readonly<{ icon: string }>> }>): void => {
    join.toast.show(words(notice.title), notice.message.filter((part): part is string => typeof part === 'string').join(''), true);
  };

  async function land(d: Descriptor, confirmed = false): Promise<void> {
    const address = worldOf(d);
    if (address === null) return;
    const step = landButtonStep({
      inView: join.systemInView() === address.star.seed, tutDone: join.live().tutDone, earth: d.planetSeed === HOME_SEED,
      landed: world(d, address).landed, cleared: false,
    });
    if (step === 'notice') { join.toast.show(words(LAND_BUTTON.awayTitle), words(LAND_BUTTON.awayText), true); return; }
    /* A descent that is rolled is asked first: the prompt says its odds, the storm and what a wave-off costs, and
       "Begin descent" makes the roll. NOT THE LEGACY GAME'S for this button: there the prompt is asked of a dive by
       zoom (main.js 3498-3501, `openDescentBox` 11154) and a press of Land rolls at once (`flyDown` 11206-11211,
       "pressing Land IS the intent"). This game's map has no dive onto a world yet, so the plan of milestone 4 (task
       27) asks the prompt here; remove this block and Land rolls at once again. */
    if (step === 'roll-descent' && !confirmed && join.promptDescent !== undefined) {
      const prompt = descentPromptV1({ address, worldName: d.title, rules: worldRulesAt, state: join.live(), extensions: join.extensions(), activePlayMs: join.activePlayMs() });
      if (prompt !== null) { join.promptDescent(prompt, () => { void land(d, true); }); return; }
    }
    // The landing itself reads whether this descent is rolled, from the save it is stored on.
    const outcome = join.settled('landing', await settleLandingV1(
      { door: join.door, bus: join.bus, views, charters: stageStarterCharterEventV1, rules: worldRulesAt },
      { address, worldName: d.title, codecNow: join.wallNow() },
    ));
    if (outcome.kind !== 'committed') return;
    const { descent } = outcome.facts;
    if (descent.kind === 'wave-off') say(waveOffNotice(descent.damage, descent.nextSuccessPercent ?? descent.successPercent));
    else if (descent.throughTheFire) say(throughTheFireNotice(d.title));
  }

  return {
    locale: join.locale,
    facts(d) {
      const id = atlasIdOf(d);
      const row = id === null ? undefined : atlasRows(join.live()).find((one) => one.id === id);
      const address = worldOf(d);
      const known = address === null ? null : world(d, address);
      const life = known?.life ?? null;
      return {
        atlas: id === null ? null : { charted: row !== undefined, fav: row?.fav === true, home: row?.home === true },
        world: known,
        discover: address !== null && life?.kind === 'undiscovered' ? discoverLifeRow(life.total, bioscanDangerV1(join.live(), address)) : null,
        rosterLine: address !== null && life?.kind === 'roster' ? rosterLine(address) : null,
        cardExpand: join.live().cardExpand,
      };
    },
    fold(bit) {
      if (refused()) return;
      join.live().cardExpand ^= bit;
      join.foldsChanged();
    },
    async press(act: CardPress, d) {
      if (refused()) return;
      if (act === 'land') { await land(d); return; }
      const id = atlasIdOf(d);
      const address = worldOf(d);
      const entry = atlasEntryOf(d, address === null ? null : world(d, address).biome?.name ?? null, join.wallNow());
      if (id === null || entry === null) return;
      await join.atlas(act === 'add' ? { kind: 'add', entry } : act === 'del' ? { kind: 'remove', id } : act === 'fav' ? { kind: 'favorite', id, entry } : { kind: 'home', id, entry });
    },
    surveyed(d) {
      const address = worldOf(d) ?? starOf(d);
      if (address !== null) {
        void settleSurveyV1({ door: join.door, bus: join.bus, live: join.live }, { address, codecNow: join.wallNow() }).then((outcome) => join.settled('survey', outcome));
      }
    },
  };
}
