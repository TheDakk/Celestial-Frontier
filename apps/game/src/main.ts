import manifest from '../../../packs/manifest.json' with { type: 'json' };
import { version } from '../package.json' with { type: 'json' };
import { createBus } from './bus';
import type { GameEvents } from './events';
import { createUpdateControl } from './offline';
import { cacheStoragePackCache, loadPacks, localFolderSource, parseManifest } from './packs';
import { openedForMeasuring } from './platform/measure';
import { openSaveBackend } from './save';
import { browserShellEnv, startShell } from './screens';
import './shell.css';
import './landing.css';
import './kit.css';
import './compendium-kit.css';

// The composition root: it gathers what the browser gives and hands it to the join of the systems. No
// system's own code lives here.
export const bus = createBus<GameEvents>();

const host = document.getElementById('app')!;
// The offline shell exists only in a build: the development server has no worker. Its scope is the app's base.
const scope = new URL(import.meta.env.BASE_URL, location.href).href;
const update = !import.meta.env.PROD ? null : (reload: () => void) => createUpdateControl({
  container: navigator.serviceWorker as ServiceWorkerContainer | undefined,
  workerUrl: new URL('service-worker.js', scope).href,
  scope,
  reload,
});
// What the pack load check reads (`npm run packs:measure`): each outcome of the load as a mark on the browser's own
// timeline, made only on a page opened for measuring. A mark changes nothing the game does.
if (openedForMeasuring(location.hash)) {
  bus.on('pack:status', ({ name, state }) => { performance.mark('cf:pack:status', { detail: { name, state } }); });
  bus.on('creature:catalogue', ({ packs, refused }) => { performance.mark('cf:creature:catalogue', { detail: { packs, refused: [...refused] } }); });
  bus.on('creature:gap', ({ key, gap }) => { performance.mark('cf:creature:gap', { detail: { key, gap } }); });
  bus.on('scene:gap', ({ gap }) => { performance.mark('cf:scene:gap', { detail: { gap } }); });
}
// Art packs load beside the game, never ahead of it: stand-ins draw until a pack is verified.
const listed = parseManifest(manifest);
const packs = loadPacks(listed, {
  cache: cacheStoragePackCache(),
  sources: [localFolderSource(`${import.meta.env.BASE_URL}art-packs`)],
  status: (status) => bus.emit('pack:status', status),
});
const partsTexts = packs.then((report) => report.partsTexts, () => []);
const partsNames = packs.then((report) => report.partsNames, () => []);
const sceneTexts = packs.then((report) => report.sceneTexts, () => []);
startShell({ ...browserShellEnv(window, { bus, host, backend: openSaveBackend(), build: `${version} (${import.meta.env.MODE})`, partsTexts, partsNames, sceneTexts, packsListed: listed.packs.length }), update }).catch((error: unknown) => {
  host.textContent = 'Celestial Frontier could not start.';
  throw error;
});
