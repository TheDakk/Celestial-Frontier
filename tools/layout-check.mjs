// The layout check: builds the page of the layout check, serves it on this machine only, opens it in a Chromium-family
// browser already installed here (headless), and lays out every screen state at six sizes, under touch and mouse, at
// the smallest and largest text size, in English and the pseudo-locale. It fails on clipped text, overlapping
// controls, a control under 44 px under touch, text with no solid surface under it, anything off the screen, a dock
// of a phone that is not one row of tiles, a sheet of a wide view over the middle of the map, a world the map named
// before a sheet opened and does not name beside it, words of the map wider than the view, and a scroll area with
// content below its foot that does not show it. Every scroll area is checked as it opens and again scrolled to its middle and to
// its foot. The proof of the interface kit is also held to the kit's own rules (each part shows the skin of its state,
// each skin is painted on exactly the device pixels of its box), and then, at eight pixel ratios (1, 1.25, 1.33, 1.5, 2, 2.625, 3
// and 3.5): a still of its bare pieces is compared pixel for pixel with what the fixed-corner rule paints, and the focus is
// walked through it by the Tab key to see that every kind of control shows the keyboard's hold.
// Where the ignored art-packs/ folder holds every pack of the manifest, each right (tools/verify-packs.mjs), the
// Compendium's states are laid out once more with the REAL packs (the interface sheet, the parts packs and the scenery
// kits, through the page's &packs=, the address of a list of them that this tool's server answers: several hundred
// addresses are more than an address may hold): the real sheet's letters are wider than the placeholder's. Where
// the folder is absent or not whole that pass is skipped, and one line says so: a fresh clone is judged without it.
// Usage: node tools/layout-check.mjs [--selftest] [--real] [--plant <fault>]
//   --selftest       only prove the check: each planted fault must be reported as itself and as nothing else
//   --real           after the proof, only the pass with the real packs
//   --plant <fault>  plant a fault (clipped, overlap, small, see-through, wide-caption, no-scroll-cue, faint-scroll-cue,
//                    covered-row, dock-beside, sheet-over-map, world-lost, and the kit's own) in every case of the run
// The browser is CF_BROWSER, else the first of the usual Edge, Chrome and Chromium places.
// Exit 0: no problem. Exit 1: problems, each printed with its case; a fault of the map beside a sheet that the game
// itself has on the screen its proof is planted on is one of them: that proof is skipped, said so, and the run goes on.
// Exit 2: no browser, the run could not start, or the check did not prove itself.
// It uses no network beyond 127.0.0.1, downloads nothing, and is not part of `npm run gate`.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { REPO_ROOT } from './tracked-files.mjs';

const APP = join(REPO_ROOT, 'apps', 'game');
const DIST = join(APP, 'dist-layout');
const VITE = join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const BROWSERS = [
  process.env.CF_BROWSER,
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
// The sizes of LAYOUT_SIZES in apps/game/src/layoutcheck/check.ts: two for each size class.
const SIZES = [[360, 640], [390, 844], [844, 390], [768, 1024], [1280, 800], [1920, 1080]];
// LAYOUT_NARROWEST and narrowestState of the same file: the top bar's states, the map's, and the two in which the
// dock's entries wear their counts, at the narrowest view.
const NARROWEST = [340, 640];
const narrowestState = (fixture) => fixture === 'map' || fixture.startsWith('hud-') || fixture === 'atlas-three' || fixture === 'compendium-nineteen';
/** Each planted fault and the kind of problem it must be reported as (FAULT_KINDS in layoutcheck/faults.ts). */
const FAULTS = { clipped: 'clipped-text', overlap: 'overlap', small: 'small-target', 'see-through': 'see-through', 'wide-caption': 'wide-caption', 'no-scroll-cue': 'scroll-cue', 'faint-scroll-cue': 'scroll-cue', 'covered-row': 'overlap', 'dock-beside': 'arrangement', 'sheet-over-map': 'arrangement', 'world-lost': 'arrangement', 'kit-unworn': 'kit', 'kit-miswear': 'kit', 'kit-smear': 'kit', 'kit-prompt': 'kit', 'kit-soft-label': 'kit', 'codex-tile-size': 'arrangement', 'codex-name-out': 'arrangement', 'codex-many-tiles': 'arrangement', 'codex-tile-moves': 'arrangement', 'codex-tab-hidden': 'arrangement', 'codex-grid-far': 'arrangement', 'codex-no-mark': 'arrangement', 'codex-no-focus': 'arrangement', 'codex-no-back': 'arrangement', 'codex-bar-part': 'arrangement', 'codex-rarest-cut': 'arrangement', 'codex-tabs-cut': 'arrangement', 'codex-tabs-no-cue': 'arrangement', 'codex-specimen-out': 'arrangement', 'codex-specimen-soft': 'arrangement', 'codex-tile-art-out': 'arrangement', 'codex-no-list-key': 'arrangement', 'codex-no-nameplate': 'arrangement', 'codex-no-travel': 'arrangement', 'codex-dot-over-name': 'arrangement', 'codex-plate-over': 'arrangement', 'codex-bar-aside': 'arrangement', 'codex-name-other': 'arrangement', 'codex-picture-other': 'arrangement', 'codex-specimen-turned': 'arrangement', 'codex-scene-blank': 'arrangement', 'codex-bar-long': 'arrangement' };
/** The state and the view a fault is proved on, where it is not the map of a phone (FAULT_STATES of the same file). */
const FAULT_STATES = { 'sheet-over-map': ['compendium-nineteen', 1280, 800], 'world-lost': ['settings', 768, 1024], 'kit-unworn': ['interface-kit', 390, 844], 'kit-miswear': ['interface-kit', 390, 844], 'kit-smear': ['interface-kit', 390, 844], 'kit-prompt': ['interface-kit', 390, 844], 'kit-soft-label': ['interface-kit', 390, 844], 'codex-tile-size': ['compendium-gallery', 390, 844], 'codex-name-out': ['compendium-gallery', 390, 844], 'codex-many-tiles': ['compendium-many', 390, 844], 'codex-tile-moves': ['compendium-many', 390, 844], 'codex-tab-hidden': ['compendium-gallery', 390, 844], 'codex-grid-far': ['compendium-gallery', 390, 844], 'codex-no-mark': ['compendium-gallery', 844, 390], 'codex-no-focus': ['compendium-gallery', 390, 844], 'codex-no-back': ['compendium-detail-civet', 1280, 800], 'codex-bar-part': ['compendium-detail-civet', 390, 844], 'codex-rarest-cut': ['compendium-gallery', 390, 844], 'codex-tabs-cut': ['compendium-gallery', 390, 844], 'codex-tabs-no-cue': ['compendium-gallery', 390, 844], 'codex-specimen-out': ['compendium-gallery', 390, 844], 'codex-specimen-soft': ['compendium-gallery', 390, 844], 'codex-tile-art-out': ['compendium-gallery', 390, 844], 'codex-no-list-key': ['compendium-gallery', 390, 844], 'codex-no-nameplate': ['compendium-gallery', 390, 844], 'codex-no-travel': ['compendium-detail-civet', 390, 844], 'codex-dot-over-name': ['compendium-gallery', 390, 844], 'codex-plate-over': ['compendium-gallery', 390, 844], 'codex-bar-aside': ['compendium-detail-civet', 390, 844], 'codex-name-other': ['compendium-gallery', 390, 844], 'codex-picture-other': ['compendium-gallery', 390, 844], 'codex-specimen-turned': ['compendium-gallery', 390, 844], 'codex-scene-blank': ['compendium-gallery', 390, 844], 'codex-bar-long': ['compendium-detail-civet', 390, 844] };
const KIT = FAULT_STATES['kit-unworn'];
/** The proofs of the interface kit that the tool itself makes (KIT_STILL_FAULTS, KIT_CONTROLS and the two fixtures of
 *  apps/game/src/layoutcheck): the fault each must catch, the pixel ratios, and the kinds of control the focus must reach. */
const KIT_STILL_FAULTS = { 'kit-no-focus': 'shows nothing', 'kit-blend': 'of the still differ' };
const KIT_FIXTURES = ['interface-kit', 'interface-kit-bare'];
const KIT_RATIOS = [1, 1.25, 1.33, 1.5, 2, 2.625, 3, 3.5];
// The ratios at which the kit's art pixel is smallest and largest beside a CSS pixel, and the views, text size and
// locale that leave it least room: there the layout rules are run on the kit's proofs again.
const KIT_TIGHT_RATIOS = [1.25, 1.33, 1.5, 2.625];
const KIT_TIGHT_VIEWS = [[340, 640], [360, 640], [768, 1024]];
const KIT_CONTROLS = ['kit-button', 'kit-tab', 'kit-tile', 'kit-dock', 'kit-nameplate', 'kit-row', 'kit-switch', 'kit-slider-input', 'kit-search'];
const KIT_PIECES = 24;
const KIT_STILL_RATIO = 2.625;
/** The part of the chrome each fault of its arrangement is reported about, and words of the report. */
const FAULT_PARTS = { 'dock-beside': ['dock', 'the dock'], 'sheet-over-map': ['map', 'lies over the middle of the map'], 'world-lost': ['map', 'the map has lost'],
  // The Compendium's own rules: each is reported about the state it was planted on.
  'codex-tile-size': ['compendium-gallery', 'not of one size'], 'codex-name-out': ['compendium-gallery', 'a name stands outside its tile'], 'codex-many-tiles': ['compendium-many', 'tiles at once'],
  'codex-tile-moves': ['compendium-many', 'did not stay under the finger'], 'codex-tab-hidden': ['compendium-gallery', 'hides its chosen tab'], 'codex-grid-far': ['compendium-gallery', 'no tile is in sight'],
  'codex-no-mark': ['compendium-gallery', 'no scroll mark is drawn'], 'codex-no-focus': ['compendium-gallery', 'no hold of the keyboard'], 'codex-no-back': ['compendium-detail-civet', 'no way back in sight'],
  'codex-bar-part': ['compendium-detail-civet', 'a part of a kit pixel'], 'codex-rarest-cut': ['compendium-gallery', 'the rarest line'], 'codex-tabs-cut': ['compendium-gallery', 'do not stand whole on their row'], 'codex-tabs-no-cue': ['compendium-gallery', 'nothing shows that it scrolls'], 'codex-specimen-out': ['compendium-gallery', 'stands outside its window'], 'codex-specimen-soft': ['compendium-gallery', 'is not at a whole scale'], 'codex-tile-art-out': ['compendium-gallery', 'outside its room in the tile'], 'codex-no-list-key': ['compendium-gallery', 'shows no list key'], 'codex-no-nameplate': ['compendium-gallery', 'shows no nameplate'], 'codex-no-travel': ['compendium-detail-civet', 'no way back to that world'], 'codex-dot-over-name': ['compendium-gallery', 'stands over the tile'], 'codex-plate-over': ['compendium-gallery', 'stands over its specimen'], 'codex-bar-aside': ['compendium-detail-civet', 'do not begin on one line'], 'codex-name-other': ['compendium-gallery', 'names another than the chosen tile'], 'codex-picture-other': ['compendium-gallery', 'is not the picture of its chosen tile'], 'codex-specimen-turned': ['compendium-gallery', 'is turned as its tile'], 'codex-scene-blank': ['compendium-gallery', 'scene is one colour'], 'codex-bar-long': ['compendium-detail-civet', 'longer than its track'] };
const HELD_SAVES = ['newer', 'unavailable'];
const CASE_TIMEOUT_MS = 20_000;
const WORKERS = 6;
// The pass with the real packs: the phones and the pixel ratios it adds to the six sizes, how long a page may take
// to read the packs (several hundred, 74 MB of text), and how many pages of one browser read them at once.
const REAL_PHONES = [[390, 844], [360, 640]];
const REAL_RATIOS = [2, 2.625, 3];
const REAL_TIMEOUT_MS = 90_000;
const REAL_WORKERS = 3;

const started = process.hrtime.bigint();
const elapsed = () => `${(Number(process.hrtime.bigint() - started) / 1e9).toFixed(1)}s`;
/** The run could not be made: never a pass. */
function cannotRun(message) {
  console.error(`layout check: ${message}`);
  console.error(`layout check: did not run (${elapsed()})`);
  process.exit(2);
}

const args = process.argv.slice(2);
const selftestOnly = args.includes('--selftest');
const realOnly = args.includes('--real');
const plant = args.includes('--plant') ? args[args.indexOf('--plant') + 1] : null;
if (plant !== null && !Object.hasOwn(FAULTS, plant)) cannotRun(`--plant takes one of ${Object.keys(FAULTS).join(', ')}`);

const browserPath = BROWSERS.find((path) => path !== undefined && path !== '' && existsSync(path));
if (browserPath === undefined) cannotRun('no Chromium-family browser found; set CF_BROWSER to the path of Edge, Chrome or Chromium');

const built = spawnSync(process.execPath, [VITE, 'build', '--mode', 'layout'], { cwd: APP, encoding: 'utf8' });
if (built.status !== 0) cannotRun(`the layout page did not build:\n${built.stdout}${built.stderr}`);

/** Where this tool's server answers the list of the real packs: what the page's &packs= is given. */
const REAL_LIST = '/real-packs.json';
/** The addresses of the real packs by what they are (the page's own &sheet=, &parts= and &kits=, as lists), where
 *  art-packs/ holds every pack of the manifest and each is right (the build has then copied them beside the page);
 *  null where it does not. */
function realPacks() {
  const verified = spawnSync(process.execPath, [join(REPO_ROOT, 'tools', 'verify-packs.mjs')], { cwd: REPO_ROOT, encoding: 'utf8' });
  if (verified.status !== 0 || /: absent/.test(verified.stdout)) return null;
  const { packs } = JSON.parse(readFileSync(join(REPO_ROOT, 'packs', 'manifest.json'), 'utf8'));
  const of = (kind) => packs.filter((pack) => pack.kind === kind).map((pack) => `art-packs/${pack.file}`);
  if ([...packs].some((pack) => !existsSync(join(DIST, 'art-packs', pack.file))) || of('interface').length === 0) return null;
  return { sheet: of('interface'), parts: of('parts'), kits: of('scene') };
}
const realList = realPacks();
/** What a case of the real pass adds to its address: the list's address, never the several hundred packs' own. */
const real = realList === null ? null : { packs: REAL_LIST.slice(1) };

// The built page, and the packs the build copied beside it, served to this machine only.
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const server = createServer((request, response) => {
  if (realList !== null && (request.url ?? '').split('?')[0] === REAL_LIST) {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.end(JSON.stringify(realList));
    return;
  }
  const path = normalize(join(DIST, decodeURIComponent((request.url ?? '/').split('?')[0])));
  if (!path.startsWith(DIST) || !existsSync(path) || TYPES[extname(path)] === undefined) { response.statusCode = 404; response.end(); return; }
  response.setHeader('Content-Type', TYPES[extname(path)]);
  response.end(readFileSync(path));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

// A browser, spoken to over a pipe of its own: no port to find or to collide on. With a ratio it is started AT that
// device pixel ratio, so it lays out and snaps on that device's own pixels as a real device of that ratio does. (A
// ratio emulated over a browser started at 1 is a scaled picture of a layout snapped to CSS pixels: nothing drawn
// that way can be judged for whole device pixels.)
let closing = false;
const browsers = [];
function close() {
  closing = true;
  for (const one of browsers) one.kill();
  server.close();
}
function openBrowser(ratio) {
  const profile = mkdtempSync(join(tmpdir(), 'cf-layout-'));
  const browser = spawn(browserPath, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', ...(ratio === null ? [] : [`--force-device-scale-factor=${ratio}`]), 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let ended = false;
  browser.on('exit', () => { if (!closing && !ended) { close(); cannotRun('the browser stopped before the run was over'); } });
  browser.on('error', (error) => { close(); cannotRun(`the browser did not start (${error.message})`); });
  let nextId = 0;
  const waiting = new Map();
  const listeners = new Set();
  let pending = '';
  browser.stdio[4].setEncoding('utf8');
  browser.stdio[4].on('data', (chunk) => {
    pending += chunk;
    for (let end = pending.indexOf('\0'); end !== -1; end = pending.indexOf('\0')) {
      const message = JSON.parse(pending.slice(0, end));
      pending = pending.slice(end + 1);
      if (message.id !== undefined) { waiting.get(message.id)?.(message); waiting.delete(message.id); } else for (const listener of listeners) listener(message);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++nextId;
    waiting.set(id, (message) => (message.error ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result)));
    browser.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
  const opened = {
    send, listeners,
    kill() {
      ended = true;
      browser.kill();
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* the browser may still be letting go of it */ }
    },
  };
  browsers.push(opened);
  return opened;
}
const main = openBrowser(null);
const within = (promise, what, ms = CASE_TIMEOUT_MS) => Promise.race([promise, new Promise((_, reject) => { setTimeout(() => reject(new Error(`${what} took over ${ms / 1000} s`)), ms).unref(); })]);

/** The pixels of a still (a PNG of 8 bits a channel, with or without alpha, not interlaced), as `#rrggbb` at (x, y). */
function pixelsOf(png) {
  let [at, w, h, channels] = [8, 0, 0, 0];
  const packed = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const kind = png.toString('latin1', at + 4, at + 8);
    if (kind === 'IHDR') { [w, h] = [png.readUInt32BE(at + 8), png.readUInt32BE(at + 12)]; channels = { 2: 3, 6: 4 }[png[at + 17]]; if (png[at + 16] !== 8 || channels === undefined || png[at + 20] !== 0) throw new Error('a still of a kind this check does not read'); }
    if (kind === 'IDAT') packed.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(packed));
  const stride = w * channels;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const [a, b, c] = [x >= channels ? out[y * stride + x - channels] : 0, y > 0 ? out[(y - 1) * stride + x] : 0, x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0];
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      out[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + [0, a, b, (a + b) >> 1, paeth][filter]) & 255;
    }
  }
  return { w, h, at: (x, y) => `#${out.toString('hex', y * stride + x * channels, y * stride + x * channels + 3)}` };
}

/** A page of its own, that lays out one case at a time and returns what the page found. */
async function openPage({ send, listeners } = main) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  await page('Page.enable');
  await page('Runtime.enable');
  await page('Emulation.setFocusEmulationEnabled', { enabled: true });
  let loaded = () => {};
  let errors = [];
  listeners.add((message) => {
    if (message.sessionId !== sessionId) return;
    if (message.method === 'Page.loadEventFired') loaded();
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '));
  });
  return async function run(one) {
    errors = [];
    const [width, height] = one.size;
    // A case with a ratio is run in a browser started at it: the page is left at the browser's own.
    await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: one.ratio === undefined ? 1 : 0, mobile: false });
    const load = new Promise((resolve) => { loaded = resolve; });
    await page('Page.navigate', { url: `${origin}/layout.html?${new URLSearchParams(one.query)}` });
    const most = one.query.packs === undefined ? CASE_TIMEOUT_MS : REAL_TIMEOUT_MS;
    await within(load, 'loading the page', most);
    const out = await within(page('Runtime.evaluate', {
      expression: '(async () => JSON.stringify({ fixtures: await window.__cfLayoutReady, problems: await window.__cfLayoutProblems() }))()',
      awaitPromise: true, returnByValue: true,
    }), 'drawing the screen', most);
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description ?? out.exceptionDetails.text);
    const found = JSON.parse(out.result.value);
    if (one.ratio !== undefined) {
      const real = (await page('Runtime.evaluate', { expression: 'devicePixelRatio', returnByValue: true })).result.value;
      if (Math.fround(real) !== Math.fround(one.ratio)) throw new Error(`the browser runs at a pixel ratio of ${real}, not ${one.ratio}`);
    }
    if (one.kit) found.problems.push(...await within(kitProofs(page, one.ratio ?? 1), 'proving the kit'));
    return { ...found, problems: [...found.problems, ...errors.map((detail) => ({ kind: 'page-error', ids: [], detail }))] };
  };
}

/** The tool's own proofs of the kit on the page as it stands: a still of the bare pieces held to the rule, pixel for
 *  pixel, and the focus walked through the proof by the Tab key. Each fault is a problem of kind `kit`. */
async function kitProofs(page, ratio) {
  const problems = [];
  const read = async (expression) => JSON.parse((await page('Runtime.evaluate', { expression: `JSON.stringify(${expression})`, returnByValue: true })).result.value);
  const samples = await read('window.__cfKitSamples()');
  if (samples.length < KIT_PIECES) problems.push({ kind: 'kit', ids: ['the bare pieces'], detail: `only ${samples.length} of the ${KIT_PIECES} lie whole in the view` });
  const still = pixelsOf(Buffer.from((await page('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  for (const sample of samples) {
    const want = Array.from({ length: sample.w * sample.h }, () => sample.back);
    for (const [x, y, w, h, colour] of sample.rects) for (let j = y; j < y + h; j++) want.fill(colour, j * sample.w + x, j * sample.w + x + w);
    let wrong = 0;
    for (let y = 0; y < sample.h; y++) for (let x = 0; x < sample.w; x++) if (still.at(sample.x + x, sample.y + y) !== want[y * sample.w + x]) wrong++;
    if (wrong > 0) problems.push({ kind: 'kit', ids: [`the bare piece ${sample.name}`], detail: `${wrong} of the ${sample.w * sample.h} pixels of the still differ from what the fixed-corner rule paints, at a pixel ratio of ${ratio}` });
  }
  // The focus is put on the proof, then moved as a player moves it; every kind of control must be met, and must show it.
  await page('Runtime.evaluate', { expression: "(() => { const proof = document.querySelector('.kit-proof'); proof.tabIndex = -1; proof.focus(); })()" });
  const met = new Set();
  for (let step = 0; step < 48; step++) {
    for (const type of ['keyDown', 'keyUp']) await page('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const held = await read('window.__cfKitFocus()');
    if (held === null) continue;
    if (!held.seen && !met.has(`${held.kind} unseen`)) problems.push({ kind: 'kit', ids: [held.name], detail: 'it holds the focus of the keyboard and shows nothing' });
    met.add(held.kind);
    if (!held.seen) met.add(`${held.kind} unseen`);
  }
  for (const kind of KIT_CONTROLS) if (!met.has(kind)) problems.push({ kind: 'kit', ids: [kind], detail: 'the Tab key never brought the focus to a control of this kind' });
  return problems;
}

const nameOf = (one) => `${one.query.fixture} ${one.size.join('x')}${one.ratio === undefined ? '' : ` at a pixel ratio of ${one.ratio}`} ${one.query.input}${one.query.text ? ` text ${one.query.text}` : ''}${one.query.locale === 'en' ? '' : ` ${one.query.locale}`}`
  + `${one.query.save === 'ok' ? '' : ` save ${one.query.save}`}${one.query.fault ? ` fault ${one.query.fault}` : ''}${one.query.packs === undefined ? '' : ' with the real packs'}`;
const lineOf = (problem) => `${problem.kind}: ${problem.ids.join(' + ')}${problem.ids.length > 0 ? ' — ' : ''}${problem.detail}`;
const caseOf = (fixture, size, input, more = {}) => ({ size, query: { fixture, input, text: '', locale: 'en', save: 'ok', ...more } });

/** Lays out every case, a few pages at a time; each result is in the order of its case. */
async function layOut(cases, pages) {
  const results = new Array(cases.length);
  let next = 0;
  await Promise.all(pages.map(async (run) => {
    for (let i = next++; i < cases.length; i = next++) results[i] = await run(cases[i]);
  }));
  return results;
}

let exitCode = 0;
try {
  const pages = await Promise.all(Array.from({ length: WORKERS }, openPage));

  // First the check proves itself: each planted fault adds a report of its own kind that names what was planted, and
  // adds nothing else to what its screen reports without it. Most are proved on the map of a phone; a fault of the map
  // beside a sheet on a state and a view that have one. What a screen shows without a fault is judged with the rest of the run.
  const phone = [390, 844];
  const proofOf = (fault, more = {}) => (FAULT_STATES[fault] === undefined ? caseOf('map', phone, 'touch', more) : caseOf(FAULT_STATES[fault][0], FAULT_STATES[fault].slice(1), 'touch', more));
  const clean = [caseOf('map', phone, 'touch'), ...Object.keys(FAULT_STATES).map((fault) => proofOf(fault))];
  // The tool's own proofs of the kit, at a pixel ratio that is not whole: clean, then with each fault only they can see.
  const kitCase = (more = {}) => ({ ...caseOf(KIT[0], KIT.slice(1), 'touch', more), ratio: KIT_STILL_RATIO, kit: true });
  const kitPages = new Map();
  const kitPage = async (ratio) => { if (!kitPages.has(ratio)) kitPages.set(ratio, await openPage(openBrowser(ratio))); return kitPages.get(ratio); };
  const kitProved = await layOut([kitCase(), ...Object.keys(KIT_STILL_FAULTS).map((fault) => kitCase({ fault }))], [await kitPage(KIT_STILL_RATIO)]);
  const proofs = [...clean, ...Object.keys(FAULTS).map((fault) => proofOf(fault, { fault }))];
  const proved = await layOut(proofs, pages);
  const failures = [];
  let unproved = 0;
  proved.slice(clean.length).forEach((result, i) => {
    const fault = proofs[i + clean.length].query.fault;
    const without = proved[FAULT_STATES[fault] === undefined ? 0 : 1 + Object.keys(FAULT_STATES).indexOf(fault)].problems;
    const unplanted = new Set(without.map(lineOf));
    const added = result.problems.filter((problem) => !unplanted.has(lineOf(problem)));
    const named = added.filter((problem) => problem.kind === FAULTS[fault] && problem.ids.some((id) => id.includes(`[data-fault="${fault}"]`) || id.includes('a planted caption')
      || (problem.kind === 'arrangement' && id === FAULT_PARTS[fault]?.[0] && problem.detail.includes(FAULT_PARTS[fault][1]))));
    const others = added.filter((problem) => !named.includes(problem));
    // A screen whose own part is at fault with nothing planted cannot prove a fault planted on that part: the fault is
    // the game's, not the check's. It is said, the proof is skipped, and the run lists every case that has it.
    const already = FAULT_PARTS[fault] === undefined ? undefined : without.find((problem) => problem.kind === 'arrangement' && problem.ids[0] === FAULT_PARTS[fault][0]);
    if (already !== undefined) {
      console.error(`selftest: planted "${fault}" is NOT proved: ${nameOf(proofOf(fault))} is at fault with nothing planted — ${lineOf(already)}`);
      unproved += 1;
      return;
    }
    if (named.length === 0) failures.push(`the planted fault "${fault}" was not reported as ${FAULTS[fault]} (reported: ${added.map(lineOf).join('; ') || 'nothing'})`);
    else console.log(`selftest: planted "${fault}" is reported — ${lineOf(named[0])}`);
    if (others.length > 0) failures.push(`the planted fault "${fault}" was also reported as: ${others.map(lineOf).join('; ')}`);
  });
  if (kitProved[0].problems.length > 0) failures.push(`the proof of the kit is at fault with nothing planted: ${kitProved[0].problems.map(lineOf).join('; ')}`);
  Object.entries(KIT_STILL_FAULTS).forEach(([fault, words], i) => {
    const caught = kitProved[i + 1].problems.filter((problem) => problem.kind === 'kit' && problem.detail.includes(words));
    const others = kitProved[i + 1].problems.filter((problem) => !caught.includes(problem));
    if (caught.length === 0) failures.push(`the planted fault "${fault}" was not reported (reported: ${kitProved[i + 1].problems.map(lineOf).join('; ') || 'nothing'})`);
    else console.log(`selftest: planted "${fault}" is reported — ${lineOf(caught[0])}${caught.length > 1 ? ` (and ${caught.length - 1} more of its kind)` : ''}`);
    if (others.length > 0) failures.push(`the planted fault "${fault}" was also reported as: ${others.map(lineOf).join('; ')}`);
  });
  if (failures.length > 0) {
    for (const failure of failures) console.error(`selftest: ${failure}`);
    // A screen at fault before anything is planted may be why: what each reports as it is.
    clean.forEach((one, i) => { for (const problem of proved[i].problems) console.error(`selftest: ${nameOf(one)}, nothing planted — ${lineOf(problem)}`); });
    throw new Error('the check did not prove itself');
  }
  if (unproved > 0) {
    console.error(`selftest: ${Object.keys(FAULTS).length - unproved} of ${Object.keys(FAULTS).length} planted faults are proved; ${unproved} could not be, for a fault the game itself has (${elapsed()})`);
    exitCode = 1;
  } else console.log(`selftest: ${Object.keys(FAULTS).length + Object.keys(KIT_STILL_FAULTS).length} planted faults are each reported as themselves, and the same screen without them reports none of them (${elapsed()})`);

  if (!selftestOnly) {
    const fixtures = proved[0].fixtures;
    const cases = [];
    let results = [];
    if (!realOnly) {
      for (const size of SIZES) for (const input of ['touch', 'mouse']) {
        for (const fixture of fixtures) for (const text of ['', 'fs-xl']) for (const locale of ['en', 'qps-ploc']) {
          cases.push(caseOf(fixture, size, input, { text, locale, ...(plant === null ? {} : { fault: plant }) }));
        }
        for (const save of HELD_SAVES) cases.push(caseOf('map', size, input, { save, ...(plant === null ? {} : { fault: plant }) }));
      }
      for (const input of ['touch', 'mouse']) for (const fixture of fixtures.filter(narrowestState)) for (const text of ['', 'fs-xl']) for (const locale of ['en', 'qps-ploc']) {
        cases.push(caseOf(fixture, NARROWEST, input, { text, locale, ...(plant === null ? {} : { fault: plant }) }));
      }
      results = await layOut(cases, pages);
      // The kit's two proofs at each pixel ratio, each ratio in a browser of its own.
      for (const ratio of KIT_RATIOS) {
        const at = KIT_FIXTURES.map((fixture) => ({ ...caseOf(fixture, KIT.slice(1), 'touch', plant === null ? {} : { fault: plant }), ratio, kit: true }));
        // The layout rules alone (no still, no walk) where the kit has least room.
        if (KIT_TIGHT_RATIOS.includes(ratio)) for (const fixture of KIT_FIXTURES) for (const size of KIT_TIGHT_VIEWS) for (const [text, locale] of [['', 'en'], ['fs-xl', 'qps-ploc']]) {
          at.push({ ...caseOf(fixture, size, 'touch', { text, locale, ...(plant === null ? {} : { fault: plant }) }), ratio });
        }
        results.push(...await layOut(at, [await kitPage(ratio)]));
        cases.push(...at);
      }
      // The Compendium, built from the kit, at each of the kit's pixel ratios on a phone: every state of it.
      for (const ratio of KIT_RATIOS) {
        const at = fixtures.filter((fixture) => fixture.startsWith('compendium-')).map((fixture) => ({ ...caseOf(fixture, KIT.slice(1), 'touch', plant === null ? {} : { fault: plant }), ratio }));
        results.push(...await layOut(at, [await kitPage(ratio)]));
        cases.push(...at);
      }
    }
    const placeholderCases = cases.length;
    // The Compendium once more, with the real packs: at the six sizes, and on two phones at three pixel ratios, in
    // English and the pseudo-locale, at the default and the largest text, under touch.
    if (real === null) console.log('layout check: the pass with the real packs was skipped: art-packs/ is absent or not whole');
    else {
      const states = fixtures.filter((fixture) => fixture.startsWith('compendium-'));
      const realCase = (fixture, size, text, locale) => caseOf(fixture, size, 'touch', { text, locale, ...real, ...(plant === null ? {} : { fault: plant }) });
      const across = (size) => states.flatMap((fixture) => ['', 'fs-xl'].flatMap((text) => ['en', 'qps-ploc'].map((locale) => realCase(fixture, size, text, locale))));
      const flat = SIZES.flatMap(across);
      results.push(...await layOut(flat, pages.slice(0, REAL_WORKERS)));
      cases.push(...flat);
      for (const ratio of REAL_RATIOS) {
        const at = REAL_PHONES.flatMap(across).map((one) => ({ ...one, ratio }));
        const browser = openBrowser(ratio);
        results.push(...await layOut(at, await Promise.all(Array.from({ length: REAL_WORKERS }, () => openPage(browser)))));
        cases.push(...at);
        browser.kill();
      }
    }
    let problems = 0;
    results.forEach((result, i) => {
      if (result.problems.length === 0) return;
      problems += result.problems.length;
      console.error(`${nameOf(cases[i])}`);
      for (const problem of result.problems) console.error(`  ${lineOf(problem)}`);
    });
    const realWords = real === null ? '; the pass with the real packs was skipped' : `; ${cases.length - placeholderCases} of them the Compendium's states with the real packs at ${SIZES.length} sizes and on ${REAL_PHONES.length} phones at ${REAL_RATIOS.length} pixel ratios, under touch`;
    const summary = `${cases.length} cases: ${fixtures.length} screen states and ${HELD_SAVES.length} held-save notices at ${SIZES.length} sizes, the top bar's and the dock's states at ${NARROWEST[0]} px wide, the Compendium's states and the interface kit's two proofs at ${KIT_RATIOS.length} pixel ratios (${KIT_TIGHT_RATIOS.length} of them at ${KIT_TIGHT_VIEWS.length} more views)${realWords}`;
    if (problems > 0) {
      console.error(`layout check: ${problems} problems in ${results.filter((result) => result.problems.length > 0).length} of ${summary} (${elapsed()})`);
      exitCode = 1;
    } else console.log(`layout check: ok — ${summary}, under touch and mouse (${elapsed()})`);
  }
} catch (error) {
  close();
  cannotRun(error instanceof Error ? error.message : String(error));
}
close();
process.exit(exitCode);
