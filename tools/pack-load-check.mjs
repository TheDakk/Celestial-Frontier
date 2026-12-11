// The pack load check: serves a BUILT game on this machine only, opens it in a Chromium-family browser already installed
// here (headless, the harness of the layout check), at a phone's size and pixel ratio with the processor slowed, and
// measures what loading the game's art packs costs: when the map is first painted, when each pack is known, when the
// creature catalogue is built, how long the page is held, what is fetched, and what memory is used. It then walks the
// game as a player does (the map, a landing on Earth, the Compendium, a page of it, Settings) and can write a still of
// each. It measures; it judges nothing and changes nothing. It is not part of `npm run gate`.
// Usage: node tools/pack-load-check.mjs [--dist <folder>] [--runs <n>] [--rate <n>] [--out <folder>] [--without-packs]
//   --dist <folder>   the built game (`npm run build` in apps/game); apps/game/dist without it
//   --runs <n>        cold loads, each in a browser profile of its own; 3 without it
//   --rate <n>        how many times slower the processor is made; 4 without it (a run at 1 is always made as well)
//   --out <folder>    where the stills go; no still without it. Give a folder outside the repository
//   --without-packs   also builds the game from a scratch copy of this repository whose manifest lists no pack (the
//                     copy is made in the system's temporary folder and removed), and measures that build the same way
//   --only-without-packs  measures only that build
// The browser is CF_BROWSER, else the first of the usual Edge, Chrome and Chromium places.
// It opens the page with the fragment `#cf-measure`: only then does the game make its marks.
// What it reads from the page: the marks `cf:pack:status`, `cf:creature:catalogue`, `cf:creature:gap` and `cf:scene:gap`
// that the game's entry makes; the browser's own paint, long-task and resource records; and the first picture put on
// the map's canvas. Exit 0: measured; 2: it could not run.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { cpus, loadavg, tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { REPO_ROOT } from './tracked-files.mjs';

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
const BROWSERS = [
  process.env.CF_BROWSER,
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
/** The phone the load is measured on, and the views a landing is also photographed at. */
export const PHONE = { width: 390, height: 844, ratio: 3 };
export const LANDING_VIEWS = [[844, 390], [1280, 800]];
const PACKS_FOLDER = 'art-packs/';
const LONG_TASK_MS = 50;
const LOAD_TIMEOUT_MS = 240_000;
const STEP_TIMEOUT_MS = 30_000;
const SETTLE_MS = 1_500;
const WEIGH_PATH = '/__cf-weigh';
// MEASURE_HASH of apps/game/src/platform/measure.ts: the page makes its marks only when its address ends in it.
const MEASURE_HASH = '#cf-measure';

/** The arguments of a run. Throws, in words for the person who typed them, on one it does not know or cannot use. */
export function parseArgs(argv) {
  const out = { dist: join(REPO_ROOT, 'apps', 'game', 'dist'), runs: 3, rate: 4, out: null, withoutPacks: false, withPacks: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined || next.startsWith('--')) throw new Error(`${arg} needs a value`);
      return next;
    };
    const count = (least) => {
      const text = value();
      const n = Number(text);
      if (!/^\d+$/.test(text) || n < least || n > 20) throw new Error(`${arg} takes a whole number from ${least} to 20, not ${text}`);
      return n;
    };
    if (arg === '--dist') out.dist = resolve(value());
    else if (arg === '--out') out.out = resolve(value());
    else if (arg === '--runs') out.runs = count(1);
    else if (arg === '--rate') out.rate = count(1);
    else if (arg === '--without-packs') out.withoutPacks = true;
    else if (arg === '--only-without-packs') { out.withoutPacks = true; out.withPacks = false; }
    else throw new Error(`unknown argument ${arg}`);
  }
  return out;
}

/** The middle value; of an even count, the mean of the middle two. null of nothing, and of any value that is not a number. */
export function median(values) {
  if (values.length === 0 || values.some((value) => typeof value !== 'number' || Number.isNaN(value))) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const MB = 1024 * 1024;
/** A cell of the table: a time or a count as a whole number, bytes as MB to one place, nothing as a dash. */
export function cell(value, unit) {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  if (unit === 'MB') return (value / MB).toFixed(1);
  if (unit === 'text') return String(value);
  return String(Math.round(value));
}

/** The rows the table shows of a load: [words, key, unit]. */
export const ROWS = [
  ['first contentful paint, ms', 'firstContentfulPaint', 'ms'],
  ['map first painted, ms', 'mapFirstPaint', 'ms'],
  ['first pack known, ms', 'firstPack', 'ms'],
  ['last pack known, ms', 'lastPack', 'ms'],
  ['catalogue built, ms', 'catalogue', 'ms'],
  ['last pack to catalogue, ms', 'packToCatalogue', 'ms'],
  ['packs ready / listed', 'packsReady', 'text'],
  ['long tasks over 50 ms, count', 'longTasks', 'n'],
  ['long tasks, total ms', 'longTaskTotal', 'ms'],
  ['longest long task, ms', 'longestTask', 'ms'],
  ['longest long task began at, ms', 'longestTaskAt', 'ms'],
  ['longest gap between timer ticks, ms', 'longestLag', 'ms'],
  ['long tasks while the catalogue is built, longest ms', 'catalogueBlock', 'ms'],
  ['packs fetched: transferred, MB', 'packBytesTransferred', 'MB'],
  ['packs fetched: decoded, MB', 'packBytesDecoded', 'MB'],
  ['the rest fetched: transferred, MB', 'restBytesTransferred', 'MB'],
  ['the rest fetched: decoded, MB', 'restBytesDecoded', 'MB'],
  ['requests: packs / the rest', 'requests', 'text'],
  ['JS heap used after the load, collected, MB', 'heapUsed', 'MB'],
  ['JS heap size after the load, MB', 'heapTotal', 'MB'],
  ['buffers outside the heap, MB', 'heapBacking', 'MB'],
  ['renderer process memory after the load, MB', 'rss', 'MB'],
  ['renderer process memory, highest seen, MB', 'rssPeak', 'MB'],
  ['whole browser memory after the load, MB', 'rssAll', 'MB'],
];

/** One table of text: a row for each of ROWS, a column for each load, the columns' names above. */
export function table(columns) {
  const lines = [['', ...columns.map((column) => column.name)], ...ROWS.map(([words, key, unit]) => [words, ...columns.map((column) => cell(column.values[key], unit))])];
  const widths = lines[0].map((_, i) => Math.max(...lines.map((line) => line[i].length)));
  return lines.map((line) => line.map((text, i) => (i === 0 ? text.padEnd(widths[i]) : text.padStart(widths[i]))).join('  ').trimEnd()).join('\n');
}

/** The median of each row over some loads, as a column of the table: only of rows that are numbers in every load. */
export function medianColumn(name, columns) {
  const values = {};
  for (const [, key, unit] of ROWS) values[key] = unit === 'text' ? (columns.every((column) => column.values[key] === columns[0].values[key]) ? columns[0]?.values[key] : null) : median(columns.map((column) => column.values[key]));
  return { name, values };
}

/** What a load came to, from what the page and the browser recorded of it. Times are milliseconds from navigation. */
export function summarise(record) {
  const { marks, longTasks, lag, requests } = record;
  const statuses = marks.filter((mark) => mark.name === 'cf:pack:status');
  const catalogue = marks.find((mark) => mark.name === 'cf:creature:catalogue') ?? null;
  const lastPack = statuses.length === 0 ? null : statuses[statuses.length - 1].at;
  const longest = longTasks.reduce((best, task) => (best === null || task.duration > best.duration ? task : best), null);
  // The catalogue is built in the task that ends at its mark: the long tasks that overlap the time between the last
  // pack and that mark are what held the page while it was built.
  const during = catalogue === null || lastPack === null ? [] : longTasks.filter((task) => task.at + task.duration > lastPack && task.at < catalogue.at);
  const sum = (list, key) => list.reduce((total, one) => total + one[key], 0);
  const packs = requests.filter((request) => request.pack);
  const rest = requests.filter((request) => !request.pack);
  return {
    firstContentfulPaint: record.firstContentfulPaint,
    mapFirstPaint: record.mapFirstPaint,
    firstPack: statuses.length === 0 ? null : statuses[0].at,
    lastPack,
    catalogue: catalogue?.at ?? null,
    packToCatalogue: catalogue === null || lastPack === null ? null : catalogue.at - lastPack,
    packsReady: `${statuses.filter((mark) => mark.detail?.state === 'ready').length} / ${record.listed}`,
    longTasks: longTasks.length,
    longTaskTotal: sum(longTasks, 'duration'),
    longestTask: longest?.duration ?? 0,
    longestTaskAt: longest?.at ?? null,
    longestLag: lag.reduce((most, one) => Math.max(most, one.duration), 0),
    catalogueBlock: during.reduce((most, task) => Math.max(most, task.duration), 0),
    packBytesTransferred: sum(packs, 'transferred'),
    packBytesDecoded: sum(packs, 'decoded'),
    restBytesTransferred: sum(rest, 'transferred'),
    restBytesDecoded: sum(rest, 'decoded'),
    requests: `${packs.length} / ${rest.length}`,
    heapUsed: record.heap?.usedSize ?? null,
    heapTotal: record.heap?.totalSize ?? null,
    heapBacking: record.heap?.backingStorageSize ?? null,
    rss: record.rss ?? null,
    rssPeak: record.rssPeak ?? null,
    rssAll: record.rssAll ?? null,
  };
}

/** The packs a load did not make ready, as `name: state`. */
export const notReady = (marks) => marks.filter((mark) => mark.name === 'cf:pack:status' && mark.detail?.state !== 'ready').map((mark) => `${mark.detail?.name}: ${mark.detail?.state}`);

/** The words of each scene gap among marks, each once, in the order first shown. */
export const sceneGapWords = (marks) => [...new Set(marks.filter((mark) => mark.name === 'cf:scene:gap').map((mark) => String(mark.detail?.gap)))];

/** The kinds of gap among marks, each with how many gaps of that kind: a gap's kind is its words up to the first colon. */
export function gapKinds(marks) {
  const kinds = new Map();
  for (const mark of marks) {
    if (mark.name !== 'cf:creature:gap' && mark.name !== 'cf:scene:gap') continue;
    const kind = `${mark.name === 'cf:scene:gap' ? 'scene ' : ''}${String(mark.detail?.gap).split(':', 1)[0]}`;
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  return [...kinds].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([kind, count]) => `${kind} x${count}`);
}

// What the page records of its own load, put in before any of its script runs. `weighAt` is how many pack marks end the
// packs when the run is the one that weighs the page at three moments (null: it never does). To be weighed the page
// collects its garbage (the browser of that run is started with the collector exposed), reads its own heap, and asks
// the tool's server a question it waits on while the tool reads the process's memory: nothing of the page runs meanwhile.
const recorder = (weighAt) => `(() => {
  const m = window.__cfLoad = { longTasks: [], paints: {}, mapFirstPaint: null, lag: [], moments: [] };
  const stop = ${weighAt === null ? 'null' : String(weighAt)};
  const weigh = (moment) => {
    if (stop === null) return;
    const collected = typeof gc === 'function';
    if (collected) gc();
    const heap = performance.memory ? performance.memory.usedJSHeapSize : null;
    const ask = new XMLHttpRequest();
    ask.open('GET', '${WEIGH_PATH}', false);
    try { ask.send(); } catch { /* unanswered: the process was not read */ }
    m.moments.push({ moment, at: performance.now(), heapUsed: heap, collected });
  };
  new PerformanceObserver((list) => { for (const e of list.getEntries()) m.longTasks.push({ at: e.startTime, duration: e.duration }); }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver((list) => { for (const e of list.getEntries()) m.paints[e.name] = e.startTime; }).observe({ type: 'paint', buffered: true });
  const put = CanvasRenderingContext2D.prototype.putImageData;
  CanvasRenderingContext2D.prototype.putImageData = function (...args) {
    const out = put.apply(this, args);
    if (m.mapFirstPaint === null && this.canvas.classList && this.canvas.classList.contains('map') && this.canvas.width > 0) {
      m.mapFirstPaint = performance.now();
      weigh('the map first painted');
    }
    return out;
  };
  const mark = performance.mark.bind(performance);
  let known = 0;
  performance.mark = (name, options) => {
    const out = mark(name, options);
    if (name === 'cf:pack:status' && ++known === stop) weigh('the last pack known');
    if (name === 'cf:creature:catalogue') weigh('the catalogue built');
    return out;
  };
  let last = performance.now();
  setInterval(() => { const now = performance.now(); if (now - last > ${LONG_TASK_MS} + 20) m.lag.push({ at: last, duration: now - last }); last = now; }, 20);
})();`;
const READ = `JSON.stringify({ ...window.__cfLoad, marks: performance.getEntriesByType('mark').filter((e) => e.name.startsWith('cf:')).map((e) => ({ name: e.name, at: e.startTime, detail: e.detail })) })`;

class CannotRun extends Error {}
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
/** The promise's own outcome, or a failure in these words when it has none after `ms`. */
const within = (promise, ms, words) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => { reject(new Error(words)); }, ms); })]).finally(() => { clearTimeout(timer); });
};

/** The built game, served to this machine only, at `port` when one is given. `cut()` ends it and every connection to
 *  it: the network, gone. */
async function serve(dist, port = 0, weigh = null) {
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
    '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
  const sockets = new Set();
  const server = createServer((request, response) => {
    const asked = decodeURIComponent((request.url ?? '/').split('?')[0]);
    // The page that is being weighed asks this and waits for the answer: it is answered once the weighing is done.
    if (asked === WEIGH_PATH && weigh !== null) { void weigh().finally(() => { response.statusCode = 204; response.end(); }); return; }
    const path = normalize(join(dist, asked.endsWith('/') ? `${asked}index.html` : asked));
    if (!path.startsWith(dist) || !existsSync(path) || !statSync(path).isFile() || TYPES[extname(path)] === undefined) { response.statusCode = 404; response.end(); return; }
    response.setHeader('Content-Type', TYPES[extname(path)]);
    response.setHeader('Cache-Control', 'no-cache');
    response.end(readFileSync(path));
  });
  server.on('connection', (socket) => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise((done) => { server.listen(port, '127.0.0.1', done); });
  return { origin: `http://127.0.0.1:${server.address().port}`, port: server.address().port, cut() { server.close(); for (const socket of sockets) socket.destroy(); } };
}

/** A browser with a profile of its own, started at the pixel ratio, spoken to over a pipe (as the layout check does). */
function openBrowser(browserPath, ratio, flags = []) {
  const profile = mkdtempSync(join(tmpdir(), 'cf-pack-load-'));
  const browser = spawn(browserPath, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    `--force-device-scale-factor=${ratio}`, ...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let nextId = 0;
  let closed = false;
  const waiting = new Map();
  const listeners = new Set();
  let pending = '';
  const fail = (error) => { for (const [, settle] of waiting) settle({ error: { message: error } }); waiting.clear(); };
  browser.on('exit', () => { if (!closed) fail('the browser stopped'); });
  browser.on('error', (error) => { fail(`the browser did not start (${error.message})`); });
  browser.stdio[4].setEncoding('utf8');
  browser.stdio[4].on('data', (chunk) => {
    pending += chunk;
    for (let end = pending.indexOf('\0'); end !== -1; end = pending.indexOf('\0')) {
      const message = JSON.parse(pending.slice(0, end));
      pending = pending.slice(end + 1);
      if (message.id !== undefined) { waiting.get(message.id)?.(message); waiting.delete(message.id); } else for (const listener of listeners) listener(message);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((done, reject) => {
    const id = ++nextId;
    waiting.set(id, (message) => (message.error ? reject(new Error(`${method}: ${message.error.message}`)) : done(message.result)));
    browser.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
  return {
    send, listeners,
    kill() {
      closed = true;
      browser.kill();
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* the browser may still be letting go of it */ }
    },
  };
}

/** The resident memory, in bytes, of each process named: what the system's own `ps` says. Empty where there is no `ps`. */
function residentBytes(pids) {
  if (pids.length === 0 || process.platform === 'win32') return new Map();
  try {
    const text = execFileSync('ps', ['-o', 'pid=,rss=', '-p', pids.join(',')], { encoding: 'utf8' });
    return new Map(text.trim().split('\n').map((line) => line.trim().split(/\s+/).map(Number)).map(([pid, kb]) => [pid, kb * 1024]));
  } catch { return new Map(); }
}

/** A page of the browser at a view, with the instruments of a load on it. */
async function openPage(browser, { width, height, rate, weighAt = null, touch = true }) {
  const { send, listeners } = browser;
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  for (const domain of ['Page', 'Runtime', 'Network', 'Performance', 'HeapProfiler']) await page(`${domain}.enable`);
  await page('Emulation.setFocusEmulationEnabled', { enabled: true });
  // The browser was started at the ratio: the page is left at the browser's own, on a phone's kind of screen.
  const setView = (w, h) => page('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 0, mobile: touch });
  await setView(width, height);
  if (touch) await page('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page('Emulation.setCPUThrottlingRate', { rate });
  await page('Page.addScriptToEvaluateOnNewDocument', { source: recorder(weighAt) });
  let requests = new Map();
  let errors = [];
  let loaded = () => {};
  let onChooser = () => {};
  listeners.add((message) => {
    if (message.sessionId !== sessionId) return;
    const { method, params } = message;
    if (method === 'Page.loadEventFired') loaded();
    else if (method === 'Network.requestWillBeSent') requests.set(params.requestId, { url: params.request.url, transferred: 0, decoded: 0, done: false, from: 'network' });
    else if (method === 'Network.responseReceived') { const one = requests.get(params.requestId); if (one) one.from = params.response.fromServiceWorker ? 'worker' : params.response.fromDiskCache ? 'disk' : 'network'; }
    else if (method === 'Network.dataReceived') { const one = requests.get(params.requestId); if (one) one.decoded += params.dataLength; }
    else if (method === 'Network.loadingFinished') { const one = requests.get(params.requestId); if (one) { one.transferred = params.encodedDataLength; one.done = true; } }
    else if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    else if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map((arg) => arg.value ?? arg.description).join(' '));
    else if (method === 'Page.fileChooserOpened') onChooser(params);
  });
  const evaluate = async (expression) => {
    const out = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description ?? out.exceptionDetails.text);
    return out.result.value;
  };
  const renderers = async () => (await send('SystemInfo.getProcessInfo')).processInfo;
  const memory = async () => {
    const all = await renderers();
    const sizes = residentBytes(all.map((one) => one.id));
    const ofRenderers = all.filter((one) => one.type === 'renderer').map((one) => sizes.get(one.id) ?? 0);
    return { rss: ofRenderers.length === 0 || sizes.size === 0 ? null : Math.max(...ofRenderers), rssAll: sizes.size === 0 ? null : [...sizes.values()].reduce((a, b) => a + b, 0) };
  };
  const heap = async () => {
    await page('HeapProfiler.collectGarbage');
    return page('Runtime.getHeapUsage');
  };
  return {
    page, evaluate, setView, memory, heap,
    errors: () => errors,
    /** Loads the address and waits until `listed` packs are known and, when any is a parts pack, the catalogue is built. */
    async load(url, { listed, parts, reload = false, act = null }) {
      requests = new Map();
      errors = [];
      let peak = 0;
      const watch = setInterval(() => { void memory().then((now) => { peak = Math.max(peak, now.rss ?? 0); }, () => undefined); }, 250);
      try {
        const load = new Promise((done) => { loaded = done; });
        if (act !== null) await act(); else if (reload) await page('Page.reload'); else await page('Page.navigate', { url });
        await within(load, LOAD_TIMEOUT_MS, 'the page did not load');
        const began = Date.now();
        for (;;) {
          // The page is between two documents for a moment after a reload: a question it cannot answer is asked again.
          const state = await evaluate(`(() => { if (!window.__cfLoad) return [false, 0, false]; const marks = performance.getEntriesByType('mark'); return [window.__cfLoad.mapFirstPaint !== null, marks.filter((e) => e.name === 'cf:pack:status').length, marks.some((e) => e.name === 'cf:creature:catalogue')]; })()`).catch(() => [false, 0, false]);
          if (state[0] && state[1] >= listed && (state[2] || parts === 0)) break;
          if (Date.now() - began > LOAD_TIMEOUT_MS) throw new Error(`the load was not over after ${LOAD_TIMEOUT_MS / 1000} s (map painted: ${state[0]}; packs known: ${state[1]} of ${listed}; catalogue built: ${state[2]})`);
          await sleep(100);
        }
        // Whatever the load leaves behind it (a first picture drawn from the new catalogue) is part of it.
        await sleep(SETTLE_MS);
        const read = JSON.parse(await evaluate(READ));
        const weighed = await heap();
        const after = await memory();
        return {
          listed, marks: read.marks, longTasks: read.longTasks, lag: read.lag, moments: read.moments, mapFirstPaint: read.mapFirstPaint, firstContentfulPaint: read.paints['first-contentful-paint'] ?? null,
          requests: [...requests.values()].map((one) => ({ ...one, pack: new URL(one.url).pathname.includes(`/${PACKS_FOLDER}`) })),
          heap: weighed, rss: after.rss, rssAll: after.rssAll, rssPeak: Math.max(peak, after.rss ?? 0) || null, errors: [...errors],
        };
      } finally { clearInterval(watch); }
    },
    /** Answers the file chooser the press of `selector` opens with the file. */
    async chooseFile(selector, file) {
      await page('Page.setInterceptFileChooserDialog', { enabled: true });
      const opened = new Promise((done) => { onChooser = done; });
      await this.tap(selector);
      const { backendNodeId } = await within(opened, STEP_TIMEOUT_MS, `no file was asked for at ${selector}`);
      await page('DOM.setFileInputFiles', { files: [file], backendNodeId });
    },
    /** Presses the middle of the first element that matches, as a finger does. Throws when nothing matches in time. */
    async tap(selector, { within = STEP_TIMEOUT_MS, scroll = true } = {}) {
      const began = Date.now();
      // The element is brought into view, the page is given two frames to draw what that moved (a list that draws only
      // its rows in view draws them anew), and it is pressed only where it is then the thing on top.
      const find = `(async () => {
        const first = document.querySelector(${JSON.stringify(selector)});
        if (!first) return null;
        if (${scroll}) first.scrollIntoView({ block: 'center' });
        for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return null;
        const at = [r.left + r.width / 2, r.top + r.height / 2];
        const top = document.elementFromPoint(at[0], at[1]);
        return top !== null && (el === top || el.contains(top)) ? at : null;
      })()`;
      for (;;) {
        const at = await evaluate(find);
        if (at !== null) { await this.tapAt(at[0], at[1]); return; }
        if (Date.now() - began > within) throw new Error(`nothing to press at ${selector}`);
        await sleep(100);
      }
    },
    async tapAt(x, y) {
      if (touch) {
        await page('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await page('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        return;
      }
      await page('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await page('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await page('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    },
    /** Waits until the expression is true of the page. */
    async until(expression, what, { within = STEP_TIMEOUT_MS } = {}) {
      const began = Date.now();
      while (!(await evaluate(`Boolean(${expression})`))) {
        if (Date.now() - began > within) throw new Error(`waited ${within / 1000} s for ${what}`);
        await sleep(100);
      }
    },
    async still(file) {
      const { data } = await page('Page.captureScreenshot', { format: 'png' });
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(data, 'base64'));
    },
    marks: async () => JSON.parse(await evaluate(READ)).marks,
  };
}


/** A backup file of a new expedition whose Compendium holds the species of Earth's own roster, written by the game's
 *  own code: what the walk restores through Settings, since a new expedition has caught nothing. Returns its names. */
async function writeStarterBackup(folder) {
  const { rolldown } = await import('rolldown');
  const at = (specifier) => JSON.stringify(specifier.startsWith('@') ? fileURLToPath(import.meta.resolve(specifier)) : join(REPO_ROOT, specifier));
  // Earth's species as the Compendium's pages: the rule of `earthSample` in apps/game/src/screens/compendium-ports.ts.
  const entry = `
    import { importSaveV2, exportPortableV5Save } from ${at('@cf/persistence')};
    import { REGISTRY } from ${at('apps/game/src/save/registry.ts')};
    import { canonicalWorldRoster } from ${at('apps/game/src/world/index.ts')};
    import { classifyRealm, describeSpecies, sapienceTier } from ${at('@cf/domain-genome')};
    import { HOME_GAL_SEED, HOME_POS, SOL_POS, SOL_SEED } from ${at('@cf/domain-worldconfig')};
    import { resolveCF1WorldAddress } from ${at('@cf/scene')};
    export function starterBackup(now) {
      const fresh = importSaveV2('{}', REGISTRY, now);
      const galaxy = { seed: HOME_GAL_SEED, x: HOME_POS.x, y: HOME_POS.y };
      const star = { seed: SOL_SEED, x: SOL_POS.x, y: SOL_POS.y };
      const earth = resolveCF1WorldAddress({ galaxy, star, planet: { seed: 133 } });
      const built = canonicalWorldRoster(earth.address, 0, null);
      const codex = built.roster.view.all.map((row) => {
        const said = describeSpecies(row);
        const id = 's' + row.seed;
        return [id, { id, name: typeof row._earthName === 'string' ? row._earthName : said.name, kind: said.kind, tier: Math.min(2, said.grade.tier), realm: classifyRealm(row),
          sapient: sapienceTier(row), from: 'Earth', hybrid: false, g: { ...row }, where: { type: 'planet', gal: galaxy, star, pseed: 133 } }];
      });
      fresh.state.codex = codex;
      return { names: codex.map((one) => one[1].name), text: exportPortableV5Save({ state: fresh.state, extensions: {} }, REGISTRY, now) };
    }`;
  const bundle = await rolldown({ input: 'starters', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'entry', resolveId: (id) => (id === 'starters' ? '\0starters.ts' : null), load: (id) => (id === '\0starters.ts' ? entry : null) }] });
  const { output } = await bundle.generate({ format: 'esm' });
  const program = join(folder, 'starters.mjs');
  writeFileSync(program, output[0].code);
  const made = (await import(pathToFileURL(program).href)).starterBackup(Date.now());
  const file = join(folder, 'starters.cfsave');
  writeFileSync(file, made.text);
  return { file, names: made.names };
}

/** Builds the game from a copy of this repository's files whose manifest lists no pack. Returns the build's folder. */
function buildWithoutPacks(scratch) {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: REPO_ROOT, encoding: 'utf8' }).split('\0').filter((path) => path !== '' && existsSync(join(REPO_ROOT, path)));
  for (const path of files) cpSync(join(REPO_ROOT, path), join(scratch, path), { recursive: true });
  writeFileSync(join(scratch, 'packs', 'manifest.json'), `${JSON.stringify({ format: 2, packs: [] }, null, 2)}\n`);
  for (const modules of ['node_modules', join('apps', 'game', 'node_modules')]) if (existsSync(join(REPO_ROOT, modules))) symlinkSync(join(REPO_ROOT, modules), join(scratch, modules), 'dir');
  const built = spawnSync(process.execPath, [join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: join(scratch, 'apps', 'game'), encoding: 'utf8' });
  if (built.status !== 0) throw new CannotRun(`the game without packs did not build:\n${built.stdout}${built.stderr}`);
  return join(scratch, 'apps', 'game', 'dist');
}

const folderBytes = (folder) => (!existsSync(folder) ? 0 : readdirSync(folder, { withFileTypes: true }).reduce((total, one) => total + (one.isDirectory() ? folderBytes(join(folder, one.name)) : statSync(join(folder, one.name)).size), 0));

/** What a build is on disk: its size, its packs, what a host that compresses would send of them, and what the offline
 *  worker keeps of the shell at its install. */
function buildFacts(dist) {
  const packsDir = join(dist, PACKS_FOLDER);
  const packFiles = existsSync(packsDir) ? readdirSync(packsDir) : [];
  const worker = existsSync(join(dist, 'service-worker.js')) ? readFileSync(join(dist, 'service-worker.js'), 'utf8') : '';
  const table = /const CF_SHELL_BUILD=(\{.*?\});\n/.exec(worker);
  const precached = table === null ? [] : JSON.parse(table[1]).files.map((file) => file.path);
  return {
    bytes: folderBytes(dist), packBytes: folderBytes(packsDir), packFiles,
    packGzipBytes: packFiles.reduce((total, file) => total + gzipSync(readFileSync(join(packsDir, file))).length, 0),
    precached, precachedBytes: precached.reduce((total, path) => total + (existsSync(join(dist, path)) ? statSync(join(dist, path)).size : 0), 0),
    packsPrecached: precached.filter((path) => path.includes(`/${PACKS_FOLDER}`)),
  };
}

const EARTH_AT = `(() => { const c = [...document.querySelectorAll('.map-captions canvas')].find((one) => one.dataset.caption === 'Earth'); if (!c) return null; const r = c.getBoundingClientRect(); return [r.left + r.width / 2, r.top]; })()`;
const LANDING_SHOWN = `(() => { const view = document.querySelector('.landing'); const canvas = document.querySelector('.landing-canvas'); return view && !view.hidden && view.dataset.state === 'scene' && canvas && canvas.width > 0; })()`;
const text = (selector) => `(document.querySelector(${JSON.stringify(selector)})?.innerText ?? '').replace(/\\s*\\n\\s*/g, ' | ')`;

/** Presses Earth on the map (it stands just over its name), then Land, and waits for the scene. Returns its words. */
async function landOnEarth(p) {
  await p.until(`${EARTH_AT} !== null`, 'Earth to be named on the map');
  for (const above of [3, 7, 12, 0]) {
    const at = await p.evaluate(EARTH_AT);
    await p.tapAt(at[0], at[1] - above);
    await sleep(400);
    if (await p.evaluate(`Boolean(document.querySelector('.card:not([hidden]) [data-act="land"]')) && document.querySelector('.card [data-sel="title"]')?.textContent === 'Earth'`)) break;
  }
  // A press of Land that the game does not take (it holds the save for a while after a reload) opens nothing and says
  // nothing: it is pressed again, and the presses are counted.
  const opening = `${LANDING_SHOWN} || document.querySelector('.landing:not([hidden]) [data-act="descend"]')`;
  let presses = 0;
  for (const began = Date.now(); !(await p.evaluate(`Boolean(${opening})`));) {
    if (Date.now() - began > STEP_TIMEOUT_MS * 2) throw new Error(`the landing did not open after ${presses} presses of Land`);
    await p.tap('.card:not([hidden]) [data-act="land"]');
    presses += 1;
    await p.until(opening, 'the landing to open', { within: 3_000 }).catch(() => undefined);
  }
  if (!(await p.evaluate(LANDING_SHOWN))) { await p.tap('.landing [data-act="descend"]'); await p.until(LANDING_SHOWN, 'the scene of the landing'); }
  await sleep(700);
  return `${await p.evaluate(text('.landing'))}${presses === 1 ? '' : ` (Land was pressed ${presses} times before it opened)`}`;
}

/** Opens a panel from the dock, closing whatever panel is open first. */
async function openPanel(p, id) {
  if (await p.evaluate(`document.querySelector('.dock [data-screen="${id}"]').getAttribute('aria-expanded') !== 'true'`)) await p.tap(`.dock [data-screen="${id}"]`);
  await p.until(`document.querySelector('#panel-${id}').getAttribute('aria-hidden') === 'false'`, `the ${id} panel`);
  await sleep(500);
}

const TO_TOP = `document.querySelectorAll('#panel-compendium *').forEach((el) => { el.scrollTop = 0; })`;
/** Presses a row or a shelf of the Compendium's list. The list draws only what is in view and draws it anew as it
 *  moves, so the list alone is moved, a part of a view at a time, until the thing is drawn near its middle; then it is
 *  pressed where it stands. False when the list has no such thing. */
async function pressInList(p, selector) {
  const place = `(() => {
    const list = document.querySelector('#panel-compendium .codex-rows');
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!list || !el) return 'absent';
    const [a, r] = [list.getBoundingClientRect(), el.getBoundingClientRect()];
    const off = (r.top + r.height / 2) - (a.top + a.height / 2);
    if (Math.abs(off) <= a.height / 4) return 'ready';
    const before = list.scrollTop;
    list.scrollTop += off;
    return list.scrollTop === before ? 'ready' : 'moved';
  })()`;
  for (let i = 0; i < 80; i++) {
    const where = await p.evaluate(place);
    if (where === 'ready' && await p.tap(selector, { within: 2_000, scroll: false }).then(() => true, () => false)) return true;
    if (where === 'absent' && !(await p.evaluate(scrollPanel('compendium', 0.5)))) return false;
    await sleep(200);
  }
  return false;
}

/** Opens every shelf of the Compendium, from the head of its list to its foot. */
async function openEveryShelf(p) {
  const closed = '#panel-compendium .codex-shelf[aria-expanded="false"]';
  await p.evaluate(TO_TOP);
  await sleep(200);
  for (let i = 0; i < 40 && await pressInList(p, closed); i++) { await p.evaluate(TO_TOP); await sleep(300); }
  await p.evaluate(TO_TOP);
}

const STATUS_ROWS = `(() => { const head = [...document.querySelectorAll('#panel-settings h3')].find((h) => h.textContent === 'Status'); if (!head) return null; const rows = []; for (let el = head.nextElementSibling; el && el.tagName !== 'H3'; el = el.nextElementSibling) rows.push(el.innerText.replace(/\\s*\\n\\s*/g, ': ')); return rows; })()`;
const scrollPanel = (id, step) => `(() => { for (const el of document.querySelectorAll('#panel-${id} *, #panel-${id}')) { if (el.scrollTop + el.clientHeight < el.scrollHeight - 2 && /auto|scroll/.test(getComputedStyle(el).overflowY)) { el.scrollTop += el.clientHeight * ${step}; return true; } } return false; })()`;

/** The first part of the walk of a player through a loaded game, with a still of each screen when `stills` names a
 *  folder: the map, the first landing on Earth, and Settings' Status. Returns what each said and the gaps shown. */
async function walk(p, { label, stills }) {
  const said = {};
  const shot = async (screen) => { if (stills !== null) await p.still(join(stills, `${screen}-${label}.png`)); };
  await shot('map');
  // The first landing on Earth.
  const before = (await p.marks()).length;
  said.landing = await landOnEarth(p);
  await shot('landing-390x844');
  said.landingGaps = gapKinds((await p.marks()).slice(before));
  said.landingSceneGaps = sceneGapWords((await p.marks()).slice(before));
  await p.tap('.landing [data-landing-close]');
  await sleep(300);
  // Settings: its Status rows, from their head to their foot.
  await openPanel(p, 'settings');
  await p.evaluate(`[...document.querySelectorAll('#panel-settings h3')].find((h) => h.textContent === 'Status')?.scrollIntoView({ block: 'center' })`);
  await sleep(300);
  await shot('settings-status');
  said.status = await p.evaluate(STATUS_ROWS);
  await p.evaluate(`[...document.querySelectorAll('#panel-settings h3')].find((h) => h.textContent === 'Status')?.parentElement.lastElementChild.scrollIntoView({ block: 'end' })`);
  await sleep(300);
  await shot('settings-status-foot');
  await p.tap('#panel-settings [data-pnx="settings"]');
  await sleep(300);
  return said;
}

/** The second part of the walk. A new expedition has caught nothing, so Earth's species come by the game's own Restore,
 *  from a backup of the game's own making; then the Compendium: every shelf opened, the list from its head down, and
 *  the page of a beast and of a growth. */
async function walkCompendium(p, { label, stills, load, backup }) {
  const said = {};
  const shot = async (screen) => { if (stills !== null) await p.still(join(stills, `${screen}-${label}.png`)); };
  await openPanel(p, 'settings');
  await load({ act: async () => { await p.chooseFile('#panel-settings [data-set="restore"]', backup.file); await p.tap('#panel-settings [data-set="restore-yes"]'); } });
  const before = (await p.marks()).length;
  await openPanel(p, 'compendium');
  await openEveryShelf(p);
  said.compendiumRows = [];
  for (let part = 1; part <= 14; part++) {
    await sleep(500);
    await shot(`compendium-list-${part}`);
    said.compendiumRows.push(...await p.evaluate(`[...document.querySelectorAll('#panel-compendium .codex-row .codex-row-name')].map((el) => el.innerText.trim())`));
    const top = await p.evaluate(`[...document.querySelectorAll('#panel-compendium *')].map((el) => el.scrollTop).join()`);
    await p.evaluate(scrollPanel('compendium', 0.9));
    if (top === await p.evaluate(`[...document.querySelectorAll('#panel-compendium *')].map((el) => el.scrollTop).join()`)) break;
  }
  said.compendiumRows = [...new Set(said.compendiumRows)];
  said.cards = {};
  for (const name of backup.cards) {
    await p.evaluate(TO_TOP);
    await sleep(200);
    const row = `#panel-compendium .codex-row[data-name-starts="${name}"]`;
    // A row is known by the name it shows: each row drawn is given its name to be found by, as the list moves.
    const named = `document.querySelectorAll('#panel-compendium .codex-row').forEach((one) => { if (one.querySelector('.codex-row-name')?.innerText.trim().startsWith(${JSON.stringify(name)})) one.dataset.nameStarts = ${JSON.stringify(name)}; })`;
    let pressed = false;
    for (let i = 0; i < 60 && !pressed; i++) {
      await p.evaluate(named);
      if (await p.evaluate(`Boolean(document.querySelector(${JSON.stringify(row)}))`)) pressed = await pressInList(p, row);
      else if (!(await p.evaluate(scrollPanel('compendium', 0.5)))) break;
      await sleep(200);
    }
    if (!pressed) { said.cards[name] = 'no row of that name could be pressed'; continue; }
    await p.until(`document.querySelector('#panel-compendium .codex').dataset.view === 'detail'`, `the page of ${name}`);
    await sleep(900);
    await shot(`compendium-card-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`);
    said.cards[name] = await p.evaluate(`${text('#panel-compendium .codex-detail')}.slice(0, 400)`);
    // Back to the list: the page's own way back, else the panel is closed and opened again.
    if (await p.evaluate(`Boolean(document.querySelector('#panel-compendium [data-codex="back"]'))`)) await p.tap('#panel-compendium [data-codex="back"]');
    else { await p.tap('#panel-compendium [data-pnx="compendium"]'); await sleep(300); await openPanel(p, 'compendium'); }
    await sleep(300);
  }
  said.compendiumGaps = gapKinds((await p.marks()).slice(before));
  if (await p.evaluate(`document.querySelector('#panel-compendium').getAttribute('aria-hidden') === 'false'`)) await p.tap('#panel-compendium [data-pnx="compendium"]');
  await sleep(300);
  return said;
}

/** Every measurement of one build: `label` names it in the stills. */
async function measureBuild({ label, dist, listed, parts, args, browserPath, backup, log }) {
  const facts = buildFacts(dist);
  const columns = [];
  const busy = [];
  const notes = [];
  const errors = [];
  const stills = args.out;
  const column = (name, record) => {
    columns.push({ name, values: summarise(record) });
    // What else this machine was doing: a load measured while other work holds the processors is slower than the game.
    busy.push(`${name} ${loadavg()[0].toFixed(1)}`);
    for (const line of notReady(record.marks)) notes.push(`${name}: pack not ready: ${line}`);
    for (const line of record.marks.find((mark) => mark.name === 'cf:creature:catalogue')?.detail?.refused ?? []) notes.push(`${name}: left out of the catalogue: ${line}`);
    for (const error of record.errors) errors.push(`${name}: ${error}`);
    log(`${label}: ${name} measured`);
    return record;
  };
  let said = null;
  let offlineSaid = null;
  // The cold loads, each in a browser and a profile of its own. The first browser goes on to the warm load, the walk
  // and the loads with the network cut.
  for (let run = 1; run <= args.runs; run++) {
    let server = await serve(dist);
    const browser = openBrowser(browserPath, PHONE.ratio);
    try {
      const p = await openPage(browser, { ...PHONE, rate: args.rate });
      const real = await p.evaluate('devicePixelRatio');
      if (real !== PHONE.ratio) throw new CannotRun(`the browser runs at a pixel ratio of ${real}, not ${PHONE.ratio}`);
      column(`cold ${run}`, await p.load(`${server.origin}/${MEASURE_HASH}`, { listed, parts }));
      if (run !== 1) continue;
      const load = (how) => p.load(`${server.origin}/${MEASURE_HASH}`, { listed, parts, ...how });
      column('warm', await load({ reload: true }));
      // Where a walk stops, the page is photographed as it then stood.
      const walked = async (part) => {
        try { return await part(p, { label, stills, load, backup }); } catch (error) {
          if (stills !== null) await p.still(join(stills, `walk-stopped-${label}.png`));
          throw new Error(`${error.message}; the page then said: ${await p.evaluate(`document.body.innerText.replace(/\\s*\\n\\s*/g, ' | ').slice(0, 600)`)}`);
        }
      };
      said = await walked(walk);
      // The network cut: the load, and a landing on Earth drawn from what the device kept.
      server.cut();
      column('offline', await load({ reload: true }));
      if (stills !== null) await p.still(join(stills, `offline-map-${label}.png`));
      const landing = await landOnEarth(p).catch((error) => `not reached: ${error.message}`);
      if (stills !== null) await p.still(join(stills, `offline-landing-${label}.png`));
      offlineSaid = { landing, gaps: gapKinds(await p.marks()), sceneGaps: sceneGapWords(await p.marks()) };
      if (!landing.startsWith('not reached')) await p.tap('.landing [data-landing-close]');
      // The network back, at the same address, for the Compendium; then cut again for a still of it.
      server = await serve(dist, server.port);
      Object.assign(said, await walked(walkCompendium));
      server.cut();
      await load({ reload: true });
      await walked(async () => {
        await openPanel(p, 'compendium');
        await openEveryShelf(p);
        await sleep(600);
        if (stills !== null) await p.still(join(stills, `offline-compendium-${label}.png`));
      });
      errors.push(...p.errors().map((error) => `after the last load: ${error}`));
    } finally { browser.kill(); server.cut(); }
  }
  // The table's order: the cold loads, their median, then the warm load and the one with the network cut.
  const cold = columns.filter((one) => one.name.startsWith('cold '));
  columns.splice(0, columns.length, ...cold, medianColumn('cold median', cold), ...columns.filter((one) => !one.name.startsWith('cold ')));
  // One cold load at the processor's own speed (when the others were slowed), and one that is weighed at three moments.
  let moments = [];
  for (const kind of [...(args.rate === 1 ? [] : ['unslowed']), 'weighed']) {
    const weighed = kind === 'weighed';
    const read = [];
    let page = null;
    const server = await serve(dist, 0, async () => { read.push(page === null ? {} : await page.memory().catch(() => ({}))); });
    const browser = openBrowser(browserPath, PHONE.ratio, weighed ? ['--js-flags=--expose-gc', '--enable-precise-memory-info'] : []);
    try {
      page = await openPage(browser, { ...PHONE, rate: weighed ? args.rate : 1, weighAt: weighed ? listed : null });
      const record = await page.load(`${server.origin}/${MEASURE_HASH}`, { listed, parts });
      if (!weighed) column('cold, not slowed', record);
      else {
        moments = [...record.moments.map((one, i) => ({ moment: `${one.moment}${one.collected ? '' : ' (not collected)'}`, heapUsed: one.heapUsed, rss: read[i]?.rss, rssAll: read[i]?.rssAll })),
          { moment: 'the load over and settled', heapUsed: record.heap?.usedSize, rss: record.rss, rssAll: record.rssAll }];
        log(`${label}: weighed`);
      }
    } finally { browser.kill(); server.cut(); }
  }
  // The landing at the other views: a phone on its side, and a desk.
  const landings = {};
  for (const [width, height] of stills === null ? [] : LANDING_VIEWS) {
    const wide = width > 1000;
    const server = await serve(dist);
    const browser = openBrowser(browserPath, wide ? 1 : PHONE.ratio);
    try {
      const p = await openPage(browser, { width, height, rate: 1, touch: !wide });
      await p.load(`${server.origin}/${MEASURE_HASH}`, { listed, parts });
      landings[`${width}x${height}`] = await landOnEarth(p);
      await p.still(join(stills, `landing-${width}x${height}-${label}.png`));
    } catch (error) { landings[`${width}x${height}`] = `not reached: ${error.message}`; } finally { browser.kill(); server.cut(); }
  }
  return { label, facts, columns, busy, moments, said, offlineSaid, landings, notes, errors };
}

/** Each pair of stills of one screen, with packs and with none, put side by side in one still of their own. */
async function pairStills(folder, browserPath) {
  const pairs = readdirSync(folder).filter((file) => file.endsWith('-packs.png') && existsSync(join(folder, file.replace(/-packs\.png$/, '-none.png')))).map((file) => file.slice(0, -'-packs.png'.length));
  if (pairs.length === 0) return [];
  const browser = openBrowser(browserPath, 1);
  try {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => browser.send(method, params, sessionId);
    for (const screen of pairs) {
      const [a, b] = ['packs', 'none'].map((kind) => readFileSync(join(folder, `${screen}-${kind}.png`)));
      const [w, h] = [Math.max(a.readUInt32BE(16), b.readUInt32BE(16)), Math.max(a.readUInt32BE(20), b.readUInt32BE(20))];
      const [width, height] = [w * 2 + 60, h + 100];
      await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      const html = `<body style="margin:0;background:#000;color:#fff;font:36px sans-serif"><div style="display:flex;gap:20px;padding:20px">${[['with the packs', a], ['with no pack', b]].map(([words, png]) => `<div><div style="height:60px">${screen}: ${words}</div><img style="display:block" src="data:image/png;base64,${png.toString('base64')}"></div>`).join('')}</div></body>`;
      await page('Runtime.evaluate', { expression: `document.documentElement.innerHTML = ${JSON.stringify(html)}; Promise.all([...document.images].map((img) => img.decode()))`, awaitPromise: true });
      const { data } = await page('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } });
      writeFileSync(join(folder, `${screen}-both.png`), Buffer.from(data, 'base64'));
    }
  } finally { browser.kill(); }
  return pairs;
}

/** The report of one build, as lines of text. */
export function report(result) {
  const { facts } = result;
  const mb = (bytes) => `${cell(bytes, 'MB')} MB`;
  const lines = [
    `== ${result.label} ==`,
    `build on disk: ${mb(facts.bytes)}; packs: ${facts.packFiles.length} files, ${mb(facts.packBytes)} (${mb(facts.packGzipBytes)} if a host compresses them with gzip; this run's server does not)`,
    `the offline worker keeps ${facts.precached.length} files of the shell at its install, ${mb(facts.precachedBytes)}; packs among them: ${facts.packsPrecached.length === 0 ? 'none' : facts.packsPrecached.join(', ')}`,
    '',
    table(result.columns),
    '',
    `this machine's one-minute load average as each load ended (${cpus().length} processors): ${result.busy.join('; ')}`,
    '',
    'memory at moments of one more cold load, held still at each to be weighed (MB: JS heap used after a collection / renderer process / whole browser):',
    ...result.moments.map((one) => `  ${one.moment}: ${cell(one.heapUsed, 'MB')} / ${cell(one.rss, 'MB')} / ${cell(one.rssAll, 'MB')}`),
    '',
    `packs not ready and parts left out: ${result.notes.length === 0 ? 'none' : ''}`, ...result.notes.map((line) => `  ${line}`),
    `errors of the page: ${result.errors.length === 0 ? 'none' : ''}`, ...result.errors.map((line) => `  ${line}`),
  ];
  if (result.said !== null) {
    lines.push('', `first landing on Earth says: ${result.said.landing}`, `  gaps: ${result.said.landingGaps.join(', ') || 'none'}`, ...result.said.landingSceneGaps.map((words) => `  scene gap, in its words: ${words}`),
      `Compendium rows seen (${result.said.compendiumRows.length}): ${result.said.compendiumRows.join(', ')}`, `  gaps: ${result.said.compendiumGaps.join(', ') || 'none'}`,
      ...Object.entries(result.said.cards).map(([name, words]) => `  page of ${name}: ${words}`),
      'Settings, Status:', ...(result.said.status ?? ['not found']).map((row) => `  ${row}`));
  }
  if (result.offlineSaid !== null) lines.push('', `with the network cut, the landing says: ${result.offlineSaid.landing}`, `  gaps since that load: ${result.offlineSaid.gaps.join(', ') || 'none'}`, ...result.offlineSaid.sceneGaps.map((words) => `  scene gap, in its words: ${words}`));
  for (const [view, words] of Object.entries(result.landings)) lines.push(`landing at ${view}: ${words}`);
  return lines;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const browserPath = BROWSERS.find((path) => path !== undefined && path !== '' && existsSync(path));
  if (browserPath === undefined) throw new CannotRun('no Chromium-family browser found; set CF_BROWSER to the path of Edge, Chrome or Chromium');
  if (args.withPacks && !existsSync(join(args.dist, 'index.html'))) throw new CannotRun(`no built game at ${args.dist}: run \`npm run build\` in apps/game first`);
  const scratch = mkdtempSync(join(tmpdir(), 'cf-pack-load-build-'));
  const started = Date.now();
  const log = (line) => { console.error(`pack load check: ${line} (${((Date.now() - started) / 1000).toFixed(0)} s)`); };
  try {
    const backup = { ...(await writeStarterBackup(scratch)), cards: ['Civet', 'Persimmon'] };
    const manifest = JSON.parse(readFileSync(join(REPO_ROOT, 'packs', 'manifest.json'), 'utf8'));
    const results = [];
    if (args.withPacks) {
      const present = new Set(existsSync(join(args.dist, PACKS_FOLDER)) ? readdirSync(join(args.dist, PACKS_FOLDER)) : []);
      const parts = manifest.packs.filter((pack) => pack.kind === 'parts' && present.has(pack.file)).length;
      results.push(await measureBuild({ label: 'packs', dist: args.dist, listed: manifest.packs.length, parts, args, browserPath, backup, log }));
    }
    if (args.withoutPacks) {
      log('building the game with no pack listed');
      const dist = buildWithoutPacks(join(scratch, 'copy'));
      results.push(await measureBuild({ label: 'none', dist, listed: 0, parts: 0, args, browserPath, backup, log }));
    }
    for (const result of results) console.log(`${report(result).join('\n')}\n`);
    if (args.out !== null) {
      const pairs = await pairStills(args.out, browserPath);
      console.log(`stills in ${args.out}${pairs.length === 0 ? '' : `; side by side: ${pairs.map((screen) => `${screen}-both.png`).join(', ')}`}`);
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

if (isMain) {
  main().catch((error) => {
    console.error(`pack load check: ${error instanceof CannotRun || /^(unknown argument|--)/.test(error.message) ? error.message : error.stack}`);
    console.error('pack load check: did not run');
    process.exit(2);
  });
}
