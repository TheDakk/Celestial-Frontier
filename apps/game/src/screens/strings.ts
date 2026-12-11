import { WEATHER_EVENT_WORD, WEATHER_WORD } from '@cf/domain-landing';
import { RARITY_V17 } from '@cf/domain-speciestraits';
import { STAT_NAMES } from '@cf/domain-combatcore';
import { ATLAS_EMPTY, ATLAS_FILTERS, atlasEmptyLens } from '../atlas';
import { CODEX_KINGDOM_CHIPS_V1, CODEX_RARITY_CHIPS_V1, CODEX_SHELF_ORDER_V1, COMPENDIUM_WORDS, codexShelfLabelV1 } from '../compendium';
import { NAMEPLATE_WORDS } from '../explorer';
import { DESCENT_PROMPT_BUTTONS, DESCENT_STORM_LINE, DESCENT_TIER_LABELS } from '../landing';
import { UPDATE_WORDS } from '../offline';
import { LANDING_WORDS } from '../scenery';
import { catalog, type StringCatalog } from '../ui';
import { LAND_BUTTON, SURVEY_NOW_WORDS, SURVEY_SEASONS } from '../world';
import { missionFixedWords, missionPageWords } from './missions-words';

/** Every string the Settings panel shows, in the order it shows them. */
export const SETTINGS_CATALOG: StringCatalog = catalog('settings', [
  'Settings',
  'Sound', 'On', 'Off', 'Volume', 'Sound volume',
  'Mono audio', 'Both ears hear every sound (one earbud, one speaker). Saved on this device.',
  'Reduced intensity', 'Quieter, gentler sound with no sudden loud peaks. Saved on this device.',
  'Motion', 'Auto', 'Full', 'Reduced',
  'Star charts', 'Orbit paths, the habitable zone and chart labels in system view. Off keeps the sky looking like a universe.',
  'Text size', 'A', 'A+', 'A++',
  'Text tone', 'Soft', 'Bright', 'Max',
  'Font', 'Rounded', 'System', 'Mono',
  'Tooltips', 'Short hints: hover on a computer, press and hold on a phone.',
  'Nameplate', 'Customize', 'Change your explorer name and pick your nameplate color.', '✎ Change name',
  'Plate color', NAMEPLATE_WORDS.autoTip, NAMEPLATE_WORDS.locked,
  'Colours unlock as you climb the ranks; the iridescent foil arrives at Eternal Frontier.',
  'Change your explorer name', 'What shall the stars call you?', 'Your explorer name', 'Save name',
  'Those characters can’t ride in a name — try letters, numbers or an emoji.',
  'Welcome,', 'The frontier is yours. Your name rides on everything you discover and share.',
  'Save protection',
  'Saved data', 'Kept by this browser', 'This browser may clear it when the device runs short of space',
  'This browser cannot promise to keep it', 'Not known yet', 'Ask again',
  'Backup', 'Back up now', 'Last backup', 'Never', 'Backup file made.',
  'Restore', 'Restore…',
  'That file was written by a newer version of the game. Nothing was changed.',
  'That file is damaged or is not a backup of this game. Nothing was changed.',
  'That file is too large to be a backup. Nothing was changed.',
  'Confirm restore', 'Replace this whole expedition with the one in the backup file? This cannot be undone.',
  'Replace and reload', 'Cancel',
  'Not available while the save is protected.',
  'Reset expedition', 'Reset…', 'Confirm expedition reset',
  'Erase this whole expedition — discoveries, companions, Charters and Stardust — and start over? This cannot be undone.',
  'Erase and start over',
  'Status', 'Build', 'Save', 'Stored on this device', 'Protected: nothing is written', 'Reload needed', 'Save revision',
  'Art packs', 'None listed', 'Art left out', 'Interface art', 'From the art pack', 'Stand-in',
  'Missing letters', 'Missing icons', 'Missing map art', 'Missing creature art', 'None',
  'of', 'ready', 'more not ready', 'stand-in', 'refused',
]);

/** Every string the offline and update control shows. */
export const UPDATE_CATALOG: StringCatalog = catalog('update', Object.values(UPDATE_WORDS));

/** Every string the survey card shows that is the interface's own. The words of a place (its title, its rows, the
 *  lines of its life) are the game's generated text for that place: the card marks them as data. */
export const SURVEY_CATALOG: StringCatalog = catalog('survey', [...new Set([
  'Survey card', 'Close Survey card', 'Enter galaxy', 'Enter system',
  '+ Add to Star Atlas', 'Bookmark this place — travel back anytime from the Star Atlas.', '✓ In Star Atlas', 'Remove from your Star Atlas.',
  'Favorite — also saves to your Star Atlas', 'Remove favorite', 'Set as home — also saves to your Star Atlas', 'Clear home', '★', '☆', '⌂',
  LAND_BUTTON.label, LAND_BUTTON.tip,
  'Rarity', ...RARITY_V17.map((rarity) => rarity.name), 'Unread — land to reveal this world’s grade', 'Biome', '— a rare kind of world',
  'Environment', '— land for the full survey', 'The full environmental survey — atmosphere, water, weather and more',
  'The census — tech era, local calendar and population',
  SURVEY_NOW_WORDS.key, SURVEY_NOW_WORDS.clear, ...Object.values(WEATHER_WORD), ...SURVEY_SEASONS, ...Object.values(SURVEY_NOW_WORDS.time), '·',
  'life signatures', '— land to survey the biosphere', 'Discover Life',
  'Life forms', 'This world’s living roster — tame beasts and scavenge growths to fill your Compendium',
  'more species — open the Compendium to see them all', '· top 8 shown',
  'Ground-surveyed', 'Procedural survey',
  // Its notices: Land on a world not in view, and the titles of the descent's two.
  LAND_BUTTON.awayTitle, LAND_BUTTON.awayText, 'Wave-off', 'Through the Fire',
])]);

/** Every string the Star Atlas shows that is the interface's own; a row's name, line and badge are the place's. */
export const ATLAS_CATALOG: StringCatalog = catalog('atlas', [...new Set([
  'Star Atlas', 'Close Star Atlas',
  ATLAS_EMPTY.first, ATLAS_EMPTY.open, ATLAS_EMPTY.button, '.', ATLAS_EMPTY.last, ...ATLAS_FILTERS.map(atlasEmptyLens),
  'Atlas view', 'List', 'Chart', 'Atlas filter', 'All', '★', '☆', '⌂', '×', '❋',
  'Worlds you have stood on — planetfall charts them automatically', 'Worlds you have settled', 'Life, signals & civilizations',
  'Travel to your home', '⌂ Travel Home',
  'Favorite', 'Remove favorite', 'Set as home', 'Clear home', 'Remove', 'Remove from Star Atlas',
  'tap an entry to travel · ☆ favorite · ⌂ home · × remove',
  'Star chart of your charted places — use the List view for full keyboard access',
  'your reach across the universe · tap a light to travel · brighter = more charted there',
  'removed — tap to undo',
  // Its notices, and the fixed words of a line composed with a place's name.
  'Travel to', 'Entry', 'This place',
  '⌂ Home set', 'is now your home — jump to it anytime from the Star Atlas.', 'Home cleared', 'You can set a new home anytime from the Star Atlas.',
  'Removed from Atlas', 'un-charted. Tap to undo.', 'Re-charted', 'is back in your Star Atlas.',
])]);

/** Every string the Missions screen shows that is the interface's own; a companion's name, a world's, a material
 *  and a number are the expedition's, and the screen marks them as data. */
export const MISSIONS_CATALOG: StringCatalog = catalog('missions', missionFixedWords());

/** Every string of the nameplate and the objective chip that is the interface's own: the plate's words are the
 *  explorer's, the chip's goal and count the game's. */
export const HUD_CATALOG: StringCatalog = catalog('hud', ['·']);

/** Every string the Compendium shows that is the interface's own. A species' name, its notes, its class, the world
 *  it came from and the lines composed with a count are the game's generated text: the screen marks them as data. */
export const COMPENDIUM_CATALOG: StringCatalog = catalog('compendium', [...new Set([
  COMPENDIUM_WORDS.title, 'Compendium species',
  COMPENDIUM_WORDS.empty.head, ...COMPENDIUM_WORDS.empty.how, COMPENDIUM_WORDS.empty.after,
  ...CODEX_KINGDOM_CHIPS_V1.map(([, label]) => label), ...CODEX_RARITY_CHIPS_V1.map(([, label]) => label),
  COMPENDIUM_WORDS.note, COMPENDIUM_WORDS.rarest, '·', 'hybrid',
  // The shelves' names and the four kinds: fixed words of the game.
  ...CODEX_SHELF_ORDER_V1.map((shelf) => codexShelfLabelV1(shelf).text), 'Fauna', 'Flora', 'Fungi', 'Microbe',
  COMPENDIUM_WORDS.unseen, COMPENDIUM_WORDS.scout, 'Healthy', 'Bruised', 'Injured', 'Critical',
  ...RARITY_V17.map((rarity) => rarity.name),
  // The specimen card.
  COMPENDIUM_WORDS.specimen, COMPENDIUM_WORDS.hybridSpecimen, ...STAT_NAMES, 'Power',
  'HP in battle · Condition:', '—', 'wounded (', 'hurt) and fighting below its strength. Feed it flora it', 'loves to mend.',
  'friendly duels are sport, but conquest leaves scars — a fallen wild champion is lost forever; a bred one crawls home Critical.',
  '· Level', '· MAX', '— innate arts, always on (', 'of 3 awake)',
  'XP', '— care and challenge feed it: first tastes, unions and new lineages · duels +8 · conquests +20 · guardians +60',
  COMPENDIUM_WORDS.notes.key, COMPENDIUM_WORDS.notes.tip, COMPENDIUM_WORDS.extremophile,
  'Size', 'Diet', 'Behavior', 'Habitat', 'Temperament', 'Senses', 'Reproduction', 'Lifespan', 'Metabolism', 'Glow', 'Generation',
  // The gallery: the names of its two rows of tabs, and of its list key.
  'Filter by kind', 'Filter by rarity', 'Compendium list', 'Back to the gallery', 'Press again to open its field notes',
  // The way back to a species' world, and its notice.
  COMPENDIUM_WORDS.travel.tip, COMPENDIUM_WORDS.travel.title, COMPENDIUM_WORDS.travel.returning, COMPENDIUM_WORDS.travel.where,
  // The way to the Missions screen, and the row of the creature's own mission.
  ...missionPageWords(),
])]);

/** Every string the landing screen and the descent prompt show that is the interface's own. A world's name, its
 *  region's, the prompt's title and its numbers are the game's generated text: the screen marks them as data. */
export const LANDING_CATALOG: StringCatalog = catalog('landing', [...new Set([
  ...Object.values(LANDING_WORDS.lead), ...Object.values(LANDING_WORDS.time), LANDING_WORDS.abyss, LANDING_WORDS.reef, '—', '·',
  ...Object.values(WEATHER_WORD), ...Object.values(WEATHER_EVENT_WORD),
  ...Object.values(LANDING_WORDS.view), ...DESCENT_TIER_LABELS, DESCENT_STORM_LINE, DESCENT_PROMPT_BUTTONS.go, DESCENT_PROMPT_BUTTONS.stay,
])]);
