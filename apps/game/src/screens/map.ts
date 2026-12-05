/* The map screen: the universe, a galaxy or a system, drawn by seeded code, with the survey card of whatever is
   selected and travel between the three by tap, zoom, keyboard and pasted code.

   The orbits hold while the card of any body of a system is open (Dakk's rulings of 2026-11-26 and 2026-11-27), and go on from where they were when it closes or the map
   changes (the legacy game lifts its hold on a change of map: celestial-frontier.html 26942). Holding for an open
   card is a named difference from the legacy game, which holds only on approach and landing: see space/orbit-clock.ts.
   A press is tested against each world where its orbit has it now, which is where it is drawn (7668, 7673).
   While the card of a moon, a comet or the visitor is open, the clock that moves those three holds too, so the body
   read about stays where it was pressed (Dakk's decision of 2026-11-27; the legacy game holds nothing for a card). */
import type { Descriptor } from '@cf/domain-descriptors';
import { systemFor } from '@cf/domain-worldgen';
import type { SaveStateV2 } from '@cf/persistence';
import { currentRegionOf, type NavState } from '@cf/scene';
import { paintPixels } from '../platform/canvas';
import { PICK_PADDING, escapeTarget, mountGestures, mountMapKeys, pick, type Gesture, type MapKeyTarget } from '../input';
import type { NavController, NavOutcome } from '../nav';
import {
  ascentCamera, descentCamera, diveIntent, entryZoom, everyBody, inPressOrder, mapPicture, minSideOf, orbitClock, parkBelowTrigger, pickFloor, pickRadius, placedLabels, ringUnder, showSpace,
  smallBodies, supernovaBodies, toScreen, visibleBodies, zoomAbout, zoomLimits, type Camera, type CameraMove, type Lettered, type MapBody, type MapFrame, type Viewport,
} from '../space';
import { PANEL_LAYOUT_EVENT, createFrameCoalescer, currentSheet, drawLines, edged, interfaceGaps, sheetColours, type Toast } from '../ui';
import { describePlace } from '../world';
import { el } from './dom';
import type { ScreenDef } from './registry';
import { createSearchBox } from './search-box';
import { createSelectionCard, type CardAction, type CardPorts } from './selection-card';

export interface MapPorts {
  nav: NavController;
  live(): Pick<SaveStateV2, 'primeFill' | 'chartsOn' | 'fxOn' | 'customNames' | 'cardExpand' | 'tutDone'>;
  /** What the survey card knows of a place and what its presses do; `surveyed` is told of each card opened. */
  card: CardPorts & { surveyed(descriptor: Descriptor): void };
  /** The committed ecology epoch: every card and picture reads this one. */
  epoch(): number;
  sound: { whoosh(): void; ping(): void };
  toast: Toast;
  panels: { openId(): string | null; open(id: string): boolean; close(): void };
  /** Monotonic ms. */
  now(): number;
  dpr(): number;
  frames: { request(run: () => void): number; cancel(handle: number): void };
  reducedMotion(): boolean;
  /** The parts of the page the map's words keep off, as the browser lays them out: the top bar, the dock, the
   *  nameplate and the objective chip. */
  covers(): readonly { left: number; top: number; width: number; height: number }[];
}

const REFUSAL_TITLES = { 'prime-reach': 'Beyond Your Saved Reach', 'charter-reach': 'Beyond Your Charter' } as const;
const DEPTH = { universe: 0, galaxy: 1, system: 2, surface: 3 } as const;
/** The one board that may stand beside an open card, and the least width of a wide view that has room for both:
 *  the card's 380, the board's 440 and a map of 460 or more. */
const PAIR_BOARD = 'atlas';
export const PAIR_MIN_WIDTH = 1280;
type Selected = { body: MapBody; x: number; y: number } & MapKeyTarget;

export function mapScreen(ports: MapPorts): ScreenDef {
  const { nav } = ports;
  /** Opens the card of a world of the system in view by its name: the layout check's way in. */
  let openWorld: ((name: string) => void) | null = null;
  const survey = (id: string, world: string, cardExpand: number): ScreenDef['fixtures'][number] =>
    ({ id, setup() { ports.live().cardExpand = cardExpand; openWorld?.(world); } });
  return {
    id: 'map',
    // The survey card of home with both folds open and with both closed, and of a world read from orbit.
    // And home's card with the Atlas opened over it, past training: side by side where there is room, else the Atlas alone.
    fixtures: [
      { id: 'map', setup() {} }, survey('survey-earth', 'Earth', 3), survey('survey-earth-folded', 'Earth', 0), survey('survey-mars', 'Mars', 0),
      { id: 'survey-earth-atlas', setup() { ports.live().tutDone = true; ports.live().cardExpand = 0; openWorld?.('Earth'); ports.panels.open(PAIR_BOARD); } },
    ],
    mount(root, ctx) {
      const canvas = el('canvas', { class: 'map' });
      const ring = el('div', { class: 'map-focus', 'aria-hidden': 'true', hidden: true }, el('span'));
      // The map has its own box: beside an open card on a wide view it is narrower than the stage.
      const captions = el('div', { class: 'map-captions', 'aria-hidden': 'true' });
      // The line about the map while the keyboard has it: inside the map's own box and below the top bar.
      const edge = el('div', { class: 'map-edge', 'aria-hidden': 'true' });
      const area = el('div', { class: 'map-area' }, canvas, captions, ring, edge);
      root.append(area);
      /** Whether the board now open may stand beside the card. */
      const pairs = (): boolean => ports.panels.openId() === PAIR_BOARD && ctx.sizeClass() === 'wide' && root.clientWidth >= PAIR_MIN_WIDTH;
      const arrange = (): void => { if (card.open && pairs()) root.dataset.pair = PAIR_BOARD; else delete root.dataset.pair; };
      const card = createSelectionCard(root, () => {
        root.dataset.card = card.open ? 'open' : 'closed';
        arrange();
        // However the card closes, the orbits and the small bodies go on.
        if (!card.open) { orbits.release(); smalls.release(); }
        redraw.request();
      }, ports.card);
      root.dataset.card = 'closed';
      const view = (): Viewport => ({ w: area.clientWidth, h: area.clientHeight });
      const minSide = (): number => minSideOf(view());

      /** The camera drawn, and the one it eases to. */
      let cam: Camera = { x: 0, y: 0, z: 1 };
      let camT: Camera = { ...cam };
      let place: NavState = nav.nav;
      const seat = (move: { from: Camera; to: Camera }): void => { cam = { ...move.from }; camT = { ...move.to }; };
      if (place.mode === 'galaxy' || place.mode === 'system') {
        const arrived = descentCamera(place.mode, minSide()).to;
        seat({ from: arrived, to: arrived });
      }
      const limits = (): readonly [number, number] => {
        const mode = nav.nav.mode;
        return zoomLimits(mode, minSide(), mode === 'galaxy' || mode === 'system' ? entryZoom(mode, minSide()) : 0);
      };
      /* Beside a sheet that narrows the map the zoom is fitted to the room that is left: by the ratio of the room's
         shorter side to the whole map's, which is the side every zoom of the map is measured by. A system or a galaxy
         is so drawn as large in its room as it was in the whole map, and as many steps of zoom from leaving it; where
         the shorter side is the same, nothing changes. When the sheet closes the zoom the player had is given back
         exactly. A zoom by hand while the sheet is open (the wheel, the keyboard) is the player's own: nothing is
         given back, and a sheet opened straight from that one fits it from the room it was made in: on the same room
         it is left as it is. A press on the map
         closes the sheet first, so a drag pans the view already given back. A journey made while the sheet is open
         arrives fitted, and is given the zoom the whole view enters at when the sheet closes.
         A named improvement over the legacy game, whose sheets lie over its map. */
      /** The map's size when a sheet last opened or closed: the whole map's between sheets, the room's beside one. */
      let lastView = view();
      /** The map's size before the open sheet narrowed it; null while no sheet narrows it. */
      let whole: Viewport | null = null;
      /** The zoom to give back when the sheet closes, and the fitted zoom lent in its place; null once the player has zoomed by hand. */
      let lent: { back: number; held: number } | null = null;
      /** The room a zoom by hand was made in, from its sheet's closing until the map is next drawn: another sheet
       *  opened in that same turn, as the player goes from one to the next, takes the hand's zoom as that room's.
       *  Once the map is drawn whole the zoom is the whole map's, and the next sheet is fitted from it. */
      let handRoom: Viewport | null = null;
      const fitBesideSheet = (): void => {
        const now = view();
        const sheet = ports.panels.openId() !== null;
        if (!sheet && whole !== null) {
          if (lent !== null) { cam = { ...cam, z: cam.z === lent.held ? lent.back : cam.z * lent.back / lent.held }; camT = { ...camT, z: lent.back }; }
          else handRoom = lastView;
          whole = null;
          lent = null;
        } else if (sheet && whole === null && now.w < lastView.w) {
          whole = lastView;
          // From the whole map's zoom, lent; or from the hand's own, by the room it was made in, and the hand's still.
          const ratio = minSide() / minSideOf(handRoom ?? whole);
          lent = handRoom === null ? { back: camT.z, held: camT.z * ratio } : null;
          cam = { ...cam, z: cam.z * ratio };
          camT = { ...camT, z: camT.z * ratio };
        }
        lastView = now;
      };

      const start = ports.now();
      let last: number | null = null;
      const seconds = (): number => (ports.now() - start) / 1000;
      const time = (): number => (ports.reducedMotion() ? 0 : seconds());
      /** The clock of the planets' orbits: the map's own, but held while a planet's card is open. */
      const orbits = orbitClock(seconds);
      /** The seconds the orbits have run, for the picture and for a press alike: none under reduced motion, which
       *  holds every clock of the map at its start whatever the orbit clock has counted. */
      const orbit = (): number => (ports.reducedMotion() ? 0 : orbits.time());
      /** The clock of the moons, the comets and the visitor: the map's own, but held while the card of one of them is
       *  open, so that body stays where it was pressed, and running on from where it was when the card closes or
       *  another kind of body's card replaces it: no jump. A named improvement over the legacy game, which holds
       *  nothing for an open card and runs these three by its one clock (7760, 7818, 7832). Dakk's decision of
       *  2026-11-27. The three share the clock, so under the card of one of them all three stand still. */
      const smalls = orbitClock(seconds);
      const smallTime = (): number => (ports.reducedMotion() ? 0 : smalls.time());
      /** The bodies a zoom can dive into and the keyboard can step to: those on the screen. */
      const bodiesAt = (camera: Camera): MapBody[] =>
        [...visibleBodies(nav.nav, camera, view(), orbit()), ...supernovaBodies(nav.nav, ports.epoch())];
      /** The star and the small bodies of a system, where they stand now. */
      const small = (): MapBody[] => smallBodies(nav.nav, smallTime(), orbit());

      const describe = (kind: string, data: unknown): Descriptor | null => {
        const at = nav.nav;
        return describePlace({ kind, data },
          { gal: at.mode === 'universe' ? null : at.gal, star: at.mode === 'system' || at.mode === 'surface' ? at.star : null },
          ports.live().customNames, ports.epoch());
      };
      /** The card of a body, as the game routes it, and the travel it offers. */
      const cardOf = (body: MapBody): { descriptor: Descriptor | null; action: CardAction | null; ping: boolean } => {
        if (body.kind === 'galaxy') {
          const g = body.ref;
          return { descriptor: describe(g.quasar ? 'quasar' : g.radio ? 'radio' : 'galaxy', g), ping: true,
            action: { label: 'Enter galaxy', run: () => { travel(nav.enterGalaxy(g), body); } } };
        }
        if (body.kind === 'star') {
          const s = { seed: body.ref.seed, x: body.ref.x, y: body.ref.y };
          return { descriptor: describe('star', body.ref), ping: true,
            action: { label: 'Enter system', run: () => { travel(nav.enterSystem(s), body); } } };
        }
        if (body.kind === 'planet') {
          const p = body.ref;
          const star = nav.nav.mode === 'system' ? nav.nav.star.seed : 0;
          return { descriptor: describe('planet', { P: p.P, sys: systemFor(star), pl: { name: p.name, orb: p.orb } }), action: null, ping: true };
        }
        // Scenery of a galaxy opens its card in silence; the rest answer with the ping.
        return { descriptor: describe(body.kind, body.ref), action: null, ping: body.kind !== 'deco' };
      };
      const select = (body: MapBody, opener: HTMLElement | null): boolean => {
        const { descriptor, action, ping } = cardOf(body);
        if (descriptor === null) return false;
        card.show(descriptor, action, opener);
        // A card that is opened is surveyed (the legacy game, 13756-13761).
        ports.card.surveyed(descriptor);
        // Every body's card holds the orbits while it is open, so what is read stays where it was pressed.
        if (nav.nav.mode === 'system') {
          orbits.hold();
          // The clock that moves the body whose card this is holds too; under any other body's card it runs.
          if (body.kind === 'moon' || body.kind === 'comet' || body.kind === 'visitor') smalls.hold(); else smalls.release();
        }
        if (ping) ports.sound.ping();
        return true;
      };
      /** A refused dive holds the zoom just under the one that would dive again. */
      const travel = (outcome: NavOutcome, body: MapBody | null): void => {
        if (outcome.ok || body === null || (body.kind !== 'galaxy' && body.kind !== 'star')) return;
        const park = parkBelowTrigger(body, minSide());
        camT = { ...camT, z: Math.min(camT.z, park) };
        if (body.kind === 'star') cam = { ...cam, z: Math.min(cam.z, park) };
        redraw.request();
      };
      const goUp = (): void => { nav.ascend(); };
      /** What the zoom the view is heading for asks for. */
      const followZoom = (): void => {
        const intent = diveIntent(nav.nav, camT, bodiesAt(camT), minSide());
        if (intent.kind === 'ascend') goUp();
        else if (intent.kind === 'park') { camT = { ...camT, z: Math.min(camT.z, intent.z) }; cam = { ...cam, z: Math.min(cam.z, intent.z) }; }
        else if (intent.kind === 'dive' && intent.body.kind === 'galaxy') travel(nav.enterGalaxy(intent.body.ref), intent.body);
        else if (intent.kind === 'dive' && intent.body.kind === 'star') {
          travel(nav.enterSystem({ seed: intent.body.ref.seed, x: intent.body.ref.x, y: intent.body.ref.y }), intent.body);
        }
      };

      const targetOf = (body: MapBody): Selected => {
        const at = toScreen(cam, view(), body.wx, body.wy);
        return {
          body, key: body.key, x: at.x, y: at.y, priority: body.priority,
          // A catalogued body is announced by its name, the explorer's own for it where there is one; the rest by the title of their card.
          get label(): string {
            const card = cardOf(body).descriptor;
            const catalogued = body.kind === 'galaxy' || body.kind === 'star' || body.kind === 'planet';
            return catalogued && card?._origTitle === undefined ? body.label : card?.title ?? body.label;
          },
        };
      };
      /** What a press is tested against: every body of the map, on the screen or off it, in the order the game makes
       *  its picks (5604, 5607). */
      const pressTargets = (): Selected[] =>
        inPressOrder([...everyBody(nav.nav, cam, view(), orbit()), ...supernovaBodies(nav.nav, ports.epoch()), ...small()]).map(targetOf);
      /** The keyboard's stops: the bodies a pointer has a floor for at this zoom; of those the keyboard steps only to
       *  the ones on the screen (input/keys.ts). A moon drawn too small to have a floor (sizes.ts) is no stop until
       *  the view is near enough. */
      const targets = (): Selected[] => [
        ...bodiesAt(cam),
        ...small().filter((body) => pickFloor(body, cam.z, minSide()) > 0),
      ].map(targetOf);

      const onGesture = (gesture: Gesture): void => {
        if (gesture.kind === 'pan') {
          // A pan moves the view at once; only a zoom eases.
          cam = { ...cam, x: cam.x - gesture.dx / cam.z, y: cam.y - gesture.dy / cam.z };
          camT = { ...camT, x: cam.x, y: cam.y };
        } else if (gesture.kind === 'zoom') {
          const { w, h } = view();
          camT = zoomAbout(camT, gesture.factor, gesture.x - w / 2, gesture.y - h / 2, limits());
          lent = null;
          followZoom();
        } else if (gesture.kind === 'back') {
          if (card.open) card.hide(false); else goUp();
        } else {
          // Each kind of body has its own radius, wider under a finger than under a mouse.
          const padding = PICK_PADDING[ctx.inputMode()];
          const hit = pick(pressTargets(), gesture.x, gesture.y, (target) => pickRadius(target.body, cam.z, minSide(), padding));
          const ringHit = hit === null ? ringUnder(nav.nav, cam, view(), gesture.x, gesture.y) : null;
          const about = ringHit === null ? null : describe(ringHit.kind, ringHit.data);
          if (hit !== null) select(hit.body, null);
          else if (about !== null) {
            card.show(about, null, null);
            // A ring is no body: its card holds no orbit, one it replaces included.
            orbits.release();
            smalls.release();
            ports.sound.ping();
          } else if (card.open) card.hide(false);   // A tap on empty space closes the card (5619).
        }
        redraw.request();
      };

      let held: string | null = null;
      const keys = mountMapKeys(canvas, {
        targets,
        viewport: () => ({ width: view().w, height: view().h }),
        select(target) {
          const found = targets().find((t) => t.key === target.key);
          // The outcome of a keyboard survey lands on the card's action, or on its close control.
          if (found !== undefined && select(found.body, canvas)) card.focusPrimary();
        },
        zoom(target, factor) {
          const found = targets().find((t) => t.key === target.key);
          if (found === undefined) return;
          const [lo, hi] = limits();
          camT = { x: found.body.wx, y: found.body.wy, z: Math.min(hi, Math.max(lo, camT.z * factor)) };
          lent = null;
          followZoom();
          redraw.request();
        },
        show(target) { held = target?.key ?? null; redraw.request(); },
      });
      const stopGestures = mountGestures(canvas, root.ownerDocument, onGesture);
      openWorld = (name) => {
        const found = targets().find((target) => target.body.kind === 'planet' && target.body.label === name);
        if (found !== undefined) select(found.body, null);
      };
      const search = createSearchBox(root, (text) => nav.travelToCode(text).ok);

      const onKey = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        const layer = escapeTarget({ search: root.ownerDocument.activeElement === search.el, panel: ports.panels.openId() !== null, card: card.open });
        if (layer === 'search') search.blurIfFocused();
        else if (layer === 'panel') ports.panels.close();
        else if (layer === 'card') card.hide(true);
        else goUp();
      };
      root.ownerDocument.addEventListener('keydown', onKey);
      /* A board opened or closed. Opening any board closes the survey card once training is done (the legacy game,
         26469-26473); during training the card stays, for the lesson. The one difference: on a wide view with room
         for both, the Star Atlas stands beside the card. The map has another width then, and is drawn again. */
      let board = ports.panels.openId();
      const onPanels = (): void => {
        const now = ports.panels.openId();
        const opened = now !== null && now !== board;
        board = now;
        if (opened && card.open && ports.live().tutDone && !pairs()) card.hide(false);
        arrange();
        fitBesideSheet();
        redraw.request();
      };
      root.ownerDocument.addEventListener(PANEL_LAYOUT_EVENT, onPanels);
      /* The view changed its size: a pair that no longer has room ends as it would not have begun, the card yielding
         to the board. During training the card stays under the board, as it does when a board opens. */
      const onSize = (): void => {
        if (root.dataset.pair !== undefined && !pairs() && ports.live().tutDone) card.hide(false);
        arrange();
        redraw.request();
      };

      const stops = [
        ctx.bus.on('nav:changed', (event) => {
          const left = place;
          place = event.nav;
          card.hide(false);
          /** How the view comes to the new map, in a view whose shorter side is `side`. */
          const arrival = (side: number): CameraMove | null => {
            if (DEPTH[event.to] < DEPTH[event.from] && left.mode !== 'universe') {
              return ascentCamera(event.to === 'universe' || left.mode === 'galaxy'
                ? { kind: 'galaxy', x: left.gal.x, y: left.gal.y, size: left.gal.size }
                : { kind: 'star', x: left.star.x, y: left.star.y }, side);
            }
            return event.to === 'galaxy' || event.to === 'system' ? descentCamera(event.to, side) : null;
          };
          const move = arrival(minSide());
          if (move !== null) {
            seat(move);
            // Beside a sheet the view arrives fitted; the zoom the whole view arrives at is given when the sheet closes.
            lent = whole === null ? null : { back: arrival(minSideOf(whole))!.to.z, held: camT.z };
          }
          ports.sound.whoosh();
          redraw.request();
        }),
        ctx.bus.on('nav:refused', (event) => {
          // The game says nothing when a place is not a real one.
          if (event.hint !== '' && event.reason !== 'not-proven') ports.toast.show(REFUSAL_TITLES[event.reason], event.hint);
        }),
        ctx.bus.on('layout:size-class', onSize),
        ctx.bus.on('settings:changed', () => redraw.request()),
        // What the card shows of its place follows what is stored: its Atlas marks, its folds, its life.
        ctx.bus.on('save:committed', () => { card.refresh(); redraw.request(); }),
        ctx.bus.on('pack:status', () => redraw.request()),
      ];

      /** Each caption is drawn once, in the display font, and then only moved: its box is in the picture's own pixels. */
      const lettered = new Map<string, HTMLCanvasElement>();
      let letteredFrom = currentSheet();
      const seenGlyphs = new Set(interfaceGaps.glyphs);
      const letter = (list: readonly Lettered[], pixel: number): void => {
        const sheet = currentSheet();
        // A pack that arrives after the map was lettered brings its own font: everything is lettered again.
        if (sheet !== letteredFrom) { lettered.clear(); letteredFrom = sheet; }
        const live = new Set<HTMLCanvasElement>();
        for (const words of list) {
          const key = `${sheet.font.line}:${words.lines.join('\n')}`;
          let drawn = lettered.get(key);
          if (drawn === undefined || live.has(drawn)) {
            const gaps = { glyphs: [] as number[], icons: [] as string[], elements: [] as string[] };
            const fresh = el('canvas', { 'data-caption': words.text });
            // Over art as light as the letters the words keep a dark edge: one pixel of the colour of space all round.
            paintPixels(fresh, edged(drawLines(sheet.font, words.lines, gaps)), [...sheetColours(sheet), sheet.palette.colours[0] ?? 0]);
            for (const glyph of gaps.glyphs) if (!seenGlyphs.has(glyph)) { seenGlyphs.add(glyph); interfaceGaps.glyphs.push(glyph); }
            if (drawn === undefined) lettered.set(key, fresh);
            drawn = fresh;
          }
          live.add(drawn);
          // The edge lies outside the box the words were placed in: one art pixel on every side.
          Object.assign(drawn.style, { width: `${(words.w + 2) * pixel}px`, height: `${(words.h + 2) * pixel}px`, left: `${(words.x - 1) * pixel}px`, top: `${(words.y - 1) * pixel}px` });
        }
        captions.replaceChildren(...live);
      };
      /** What covers the map, measured from the map's own corner. */
      const covered = (): { x: number; y: number; w: number; h: number }[] => {
        const box = area.getBoundingClientRect();
        return ports.covers().filter((cover) => cover.width > 0 && cover.height > 0)
          .map((cover) => ({ x: cover.left - box.left, y: cover.top - box.top, w: cover.width, h: cover.height }));
      };

      const seen = new Set(interfaceGaps.elements);
      function frame(): void {
        const size = view();
        if (size.w === 0 || size.h === 0) return;
        handRoom = null;
        const now = ports.now();
        const dt = last === null ? 1 / 60 : Math.min(0.1, (now - last) / 1000);
        const animate = !ports.reducedMotion();
        const k = animate ? 1 - Math.pow(0.0025, dt) : 1;
        cam = { x: cam.x + (camT.x - cam.x) * k, y: cam.y + (camT.y - cam.y) * k, z: cam.z + (camT.z - cam.z) * k };
        const settledNow = Math.abs(camT.z - cam.z) <= camT.z * 0.001
          && Math.abs(camT.x - cam.x) * cam.z < 0.25 && Math.abs(camT.y - cam.y) * cam.z < 0.25;
        if (settledNow) cam = { ...camT };

        const sheet = currentSheet();
        const gaps = { glyphs: [] as number[], icons: [] as string[], elements: [] as string[] };
        const state = ports.live();
        const region = currentRegionOf(Object.keys(state.primeFill || {}).length);
        const shown: MapFrame = {
          nav: nav.nav, cam, view: size, dpr: ports.dpr(), time: time(), orbit: orbit(), small: smallTime(), epoch: ports.epoch(), reach: region.r, charts: state.chartsOn,
          // The whole map of the game, each thing the size the game gives it at this zoom; reduced motion holds every
          // clock of it at its start.
          passes: { effects: state.fxOn, motion: animate }, sized: true,
          // Every light and shadow in whole pixels: no dither lies anywhere on the map. A thing smaller than its
          // smallest drawing is a mark of its own size.
          solid: true, marks: true,
          // Its words stand clear of each other, of their bodies and of what covers the map.
          placement: { keepOut: covered(), tails: true, stand: true, apart: true, bodies: true },
        };
        const picture = mapPicture(shown, sheet, gaps);
        showSpace(canvas, picture, sheet.palette.colours, ports.dpr());
        letter(placedLabels(shown, region.name, sheet.font, sheet), picture.scale / ports.dpr());
        // A missing element is counted once, however many frames ask for it.
        for (const name of gaps.elements) if (!seen.has(name)) { seen.add(name); interfaceGaps.elements.push(name); }

        const mark = held === null ? undefined : targets().find((t) => t.key === held);
        ring.hidden = mark === undefined;
        if (mark !== undefined) {
          ring.style.left = `${mark.x}px`;
          ring.style.top = `${mark.y}px`;
          ring.firstElementChild!.textContent = mark.label;
        }
        // With motion on the map is alive on every level: galaxies turn, fog drifts, worlds orbit.
        const moving = !settledNow || animate;
        last = moving ? now : null;
        if (moving) redraw.request();
      }
      const redraw = createFrameCoalescer(ports.frames.request, ports.frames.cancel, frame);
      root.ownerDocument.defaultView!.addEventListener('resize', onSize);
      redraw.request();

      return () => {
        openWorld = null;
        redraw.cancel();
        keys.dispose();
        stopGestures();
        for (const stop of stops) stop();
        root.ownerDocument.removeEventListener('keydown', onKey);
        root.ownerDocument.removeEventListener(PANEL_LAYOUT_EVENT, onPanels);
        root.ownerDocument.defaultView!.removeEventListener('resize', onSize);
        root.replaceChildren();
      };
    },
  };
}
