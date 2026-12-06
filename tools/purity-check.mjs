import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRepoFiles } from './tracked-files.mjs';
import { importedSpecifiers, scanCode } from './scan-code.mjs';

const DOMAIN_SRC = /^packages\/domain\/[^/]+\/src\//;
const SCENE_SRC = /^packages\/scene\/src\//;
const PERSISTENCE_SRC = /^packages\/persistence\/src\//;
const AUDIO_SRC = /^packages\/audio\/src\//;
// The motion kit's timing: it is played by a clock and never reads one.
const MOTION_SRC = /^packages\/motion\/src\//;
// Every packages/art-<name>/src/ folder, at any depth below it, except the placeholder parts in art-testparts.
const ART_SRC = /^packages\/art-(?!testparts\/)[^/]+\/src\//;
// The game app, and inside it the one folder that may read the clocks and the browser's entropy.
const APP_SRC = /^apps\/game\/src\//;
const APP_PLATFORM = /^apps\/game\/src\/platform\//;
// The map folder turns world positions into whole art pixels: before it rounds, it may use only operations every
// device computes to the same bits. Of Math, these are the ones; `**` is not one, and Math may be reached no other way.
const APP_SPACE = /^apps\/game\/src\/space\//;
const EXACT_MATH = new Set(['abs', 'floor', 'ceil', 'round', 'trunc', 'min', 'max', 'sqrt', 'imul', 'sign']);
// Exact maths everywhere that decides what is generated, rolled or saved: the domain packages, the scene model,
// persistence, the motion kit, the species data, and the whole game app. The engine's own sin, cos, tan, exp, log,
// pow, atan2, hypot and cbrt, and `**`, round their last place differently from device to device; the exact ones
// live in @cf/domain-rand/exact-maths. Math.PI is a constant, the same on every device. The audio package is covered
// too, so that each of its uses is a named allowance. The renderer packages have their own, stricter list below, and
// the map folder keeps the stricter list above.
const SPECIES_DATA_SRC = /^packages\/species-data\/src\//;
const EXACT_ONLY = [DOMAIN_SRC, SCENE_SRC, PERSISTENCE_SRC, MOTION_SRC, SPECIES_DATA_SRC, AUDIO_SRC, APP_SRC];
// Math.random is refused by its own rule, wherever that rule holds; it is not a question of exactness.
const EXACT_MATH_OR_PI = new Set([...EXACT_MATH, 'PI', 'random']);
/** Pure presentation that may use the engine's library maths: nothing generated, rolled or saved reads the result.
 *  Each file may use exactly what is listed for it, and must still use it. */
export const INEXACT_MATHS_ALLOWED = Object.freeze([
  { path: 'apps/game/src/input/gestures.ts', uses: ['Math.hypot'], reason: 'pointer slop and pinch distance: input handling, nothing generated' },
  { path: 'apps/game/src/ui/tooltips.ts', uses: ['Math.hypot'], reason: 'how far a press has moved before a tooltip lets go: input handling, nothing generated' },
  { path: 'apps/game/src/screens/map.ts', uses: ['Math.pow'], reason: 'camera easing on frame time: animation driven by a real clock' },
  { path: 'packages/audio/src/feedback-tones.ts', uses: ['Math.pow'], reason: 'sound pitch: a frequency handed to the browser oscillator, which is not exact itself' },
  { path: 'packages/audio/src/creature-expression-voice.ts', uses: ['exponentiation'], reason: 'sound pitch: a frequency handed to the browser oscillator, which is not exact itself' },
  { path: 'packages/audio/src/stings.verbatim.js', uses: ['Math.pow'], reason: 'sound pitch: a frequency handed to the browser oscillator, which is not exact itself' },
]);
/** Generator files that still call the engine's library maths. Each is a counted warning, not a pass: it leaves
 *  this list when it is edited. */
export const INEXACT_MATHS_AWAITING = Object.freeze([
  { path: 'packages/domain/worldgen/src/worldgen.verbatim.js', uses: ['Math.atan2', 'Math.cos', 'Math.exp', 'Math.hypot', 'Math.log', 'Math.pow', 'Math.sin'], reason: "awaits Dakk's word on verbatim edits (step 7)" },
  { path: 'packages/domain/strays/src/strays.verbatim.js', uses: ['Math.hypot'], reason: "awaits Dakk's word on verbatim edits (step 7)" },
  { path: 'packages/domain/planetgen/src/planetgen.verbatim.js', uses: ['Math.hypot', 'Math.pow'], reason: "awaits Dakk's word on verbatim edits (step 7); its colour is not live" },
]);
const INEXACT_LISTED = new Map([...INEXACT_MATHS_ALLOWED, ...INEXACT_MATHS_AWAITING].map((entry) => [entry.path, entry]));

/** What a file's code uses beyond the exact operations, each once, sorted: `Math.<name>`, `exponentiation`, or
 *  `Math other than by a listed function`. */
function inexactUses(bare) {
  const uses = [...bare.matchAll(MATH_USE)];
  const found = new Set(uses.map((m) => m[1]).filter((name) => !EXACT_MATH_OR_PI.has(name)).map((name) => `Math.${name}`));
  if ((bare.match(/(?<![.\w$])Math\b/g) ?? []).length !== uses.length) found.add('Math other than by a listed function');
  if (/\*\*/.test(bare)) found.add('exponentiation');
  return [...found].sort();
}

/** The exact-maths problems of one file under an `EXACT_ONLY` folder. A listed file may use what is listed for it and
 *  nothing else, and an allowance nothing uses is a problem too, so neither list can outlive its reason. */
function checkExact(path, bare) {
  const found = inexactUses(bare);
  const listed = INEXACT_LISTED.get(path);
  if (listed === undefined) return found.map((use) => `${path}: uses ${use}`);
  return [
    ...found.filter((use) => !listed.uses.includes(use)).map((use) => `${path}: uses ${use}`),
    ...listed.uses.filter((use) => !found.includes(use)).map((use) => `${path}: is allowed ${use} (${listed.reason}) but does not use it: take it off the list`),
  ];
}

/** One line per file of `INEXACT_MATHS_AWAITING` among these files: what it still uses, and why it is let through. */
export function awaitingInexactMaths(files) {
  const present = new Set(files.map((file) => file.path));
  return INEXACT_MATHS_AWAITING.filter((entry) => present.has(entry.path)).map((entry) => `${entry.path}: uses ${entry.uses.join(', ')}: ${entry.reason}`);
}

// String and template literals are matched first and kept, so `//` or `/*` inside a string
// does not start a comment; only the comment matches are removed.
const LITERALS_OR_COMMENTS = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;

function stripComments(text) {
  return text.replace(LITERALS_OR_COMMENTS, (m) => (m[0] === '/' ? '' : m));
}

const FORBIDDEN_USES = [
  [/\bMath\.random\b/, 'uses Math.random'],
  [/\bDate\.now\b/, 'uses Date.now'],
  [/\bperformance\.now\b/, 'uses performance.now'],
  [/\bnew\s+Date\s*\(/, 'uses new Date'],
];
// The game app outside its platform folder: no clock and no entropy, however the entropy function is reached.
const APP_USES = [
  ...FORBIDDEN_USES.filter(([, reason]) => reason !== 'uses new Date'),
  [/\bnew\s+Date\b/, 'uses new Date'],
  [/(?<!\bnew\s+)(?<![.\w$])Date\s*\(/, 'calls Date for the time'],
  [/\bperformance\s*(?:\?\.|\.)\s*timeOrigin\b/, 'uses performance.timeOrigin'],
  [/(?:\?\.|\.)\s*timeStamp\b/, 'uses an event time stamp'],
  [/\bgetRandomValues\b/, 'uses crypto.getRandomValues'],
  [/\brandomUUID\b/, 'uses crypto.randomUUID'],
];
// The platform folder is where the clocks and the entropy are read; Math.random stays out even there.
const APP_PLATFORM_USES = FORBIDDEN_USES.filter(([, reason]) => reason === 'uses Math.random');
// Gameplay code never touches the page or draws: drawing belongs to the renderer. The page objects are
// caught through `.`, `?.` or `[`; a property merely named window (`state.window`) is not the page's.
const DOMAIN_USES = [
  ...FORBIDDEN_USES,
  [/\bdocument\s*(?:\?\.|\.|\[)/, 'uses document'],
  [/(?<![.\w$])window\s*(?:\?\.|\.|\[)/, 'uses window'],
  [/\b(?:globalThis|self)\s*(?:\?\.|\.)\s*window\b/, 'uses window'],
  [/\bgetContext\s*(?:\?\.)?\(/, 'uses a canvas'],
  [/\bOffscreenCanvas\b/, 'uses a canvas'],
];
// Gameplay folders and the rules each gets: the domain packages and scene the full gameplay rules;
// persistence (which owns the browser save, so it may touch the page) and audio (which owns the
// browser's sound) the clock and random rules. All four get the art-import rules.
const GAMEPLAY_RULES = [
  [DOMAIN_SRC, DOMAIN_USES],
  [SCENE_SRC, DOMAIN_USES],
  [PERSISTENCE_SRC, FORBIDDEN_USES],
  [AUDIO_SRC, FORBIDDEN_USES],
  [MOTION_SRC, FORBIDDEN_USES],
];

// Rules for the renderer packages (every packages/art-*/src/ except art-testparts, which is test support).
// A floating-point literal in comment-free, string-free code: digit.digit, a leading dot (.5), a trailing dot
// (5. not followed by a name character or another dot) or an exponent (1e-3, 2E5). The lookbehinds keep out
// property access (a.b, v2.x), hex (0xe5), a spread (...x) and 1..toString().
const FLOAT_LITERAL = /\d\.\d|(?<![\w$.\])])\.\d|(?<![\w$.])\d+\.(?![\w$.])|(?<![\w$.])\d+(?:\.\d*)?[eE][+-]?\d+/;
const ART_USES = [
  ...FORBIDDEN_USES,
  [/\bfetch\s*\(/, 'uses fetch'],
  [/\bXMLHttpRequest\b/, 'uses XMLHttpRequest'],
  [/\bdocument\./, 'uses document'],
  [/\bwindow\./, 'uses window'],
  [FLOAT_LITERAL, 'uses a floating-point literal'],
  [/\*\*/, 'uses exponentiation'],
  [/\bnavigator\./, 'uses navigator'],
  [/\blocalStorage\b/, 'uses localStorage'],
  [/\bsessionStorage\b/, 'uses sessionStorage'],
  [/\bsetTimeout\b/, 'uses setTimeout'],
  [/\bsetInterval\b/, 'uses setInterval'],
  [/\bcrypto\./, 'uses crypto'],
  [/\bIntl\b/, 'uses Intl'],
  [/\blocaleCompare\b/, 'uses localeCompare'],
  [/\btoLocale\w*/, 'uses toLocale'],
  [/\bDate\.parse\b/, 'uses Date.parse'],
  [/\bprocess\./, 'uses process'],
];
// Math functions that are exact on integers; any other Math.<name> is reported by name.
const ALLOWED_MATH = new Set(['floor', 'imul', 'max', 'min', 'abs', 'trunc']);
const MATH_USE = /\bMath\s*\.\s*([A-Za-z_$][\w$]*)/g;
const ALLOWED_DOMAIN_IMPORTS = ['@cf/domain-rand', '@cf/domain-speciestraits'];
const ALLOWED_PACKAGE_IMPORTS = ['@cf/art-format', '@cf/art-recipe', '@cf/art-compose', ...ALLOWED_DOMAIN_IMPORTS];
const isPackage = (spec, name) => spec === name || spec.startsWith(name + '/');
const isGameplayImport = (spec) => spec.startsWith('@cf/domain-') && !ALLOWED_DOMAIN_IMPORTS.some((ok) => isPackage(spec, ok));

/** True when the specifier is an allowed package, or a relative path that resolves inside the importing package's src/. */
function importAllowed(path, spec) {
  if (ALLOWED_PACKAGE_IMPORTS.some((ok) => isPackage(spec, ok))) return true;
  if (!spec.startsWith('./') && !spec.startsWith('../')) return false;
  const src = path.slice(0, path.indexOf('/src/') + '/src/'.length);
  const target = posix.normalize(posix.join(posix.dirname(path), spec));
  return target.startsWith(src);
}

function checkArt(path, text) {
  const problems = new Set();
  const { kept, bare, division } = scanCode(text);
  for (const [re, reason] of ART_USES) if (re.test(bare)) problems.add(`${path}: ${reason}`);
  for (const m of bare.matchAll(MATH_USE)) if (!ALLOWED_MATH.has(m[1])) problems.add(`${path}: uses Math.${m[1]}`);
  if (division) problems.add(`${path}: uses division`);
  const specs = importedSpecifiers(kept);
  if (specs.some(isGameplayImport)) problems.add(`${path}: imports a gameplay package`);
  if (specs.some((spec) => !isGameplayImport(spec) && !importAllowed(path, spec))) problems.add(`${path}: imports outside the renderer`);
  return [...problems];
}

/** True for a path the purity check examines. */
const isChecked = (path) => ART_SRC.test(path) || EXACT_ONLY.some((folder) => folder.test(path));

/** One message per reason per file; files under packages/domain/<name>/src/ and packages/scene/src/ get the
 *  gameplay rules, under packages/persistence/src/, packages/audio/src/ and packages/motion/src/ the clock, random and art-import
 *  rules, and under packages/art-<name>/src/ (except art-testparts) the renderer rules; files under
 *  apps/game/src/ get the clock, random and entropy rules, and inside its platform/ folder only the
 *  Math.random rule; files under apps/game/src/space/ may use of Math only abs, floor, ceil, round, trunc, min,
 *  max, sqrt, imul and sign, each by its name, and no `**`. Every file of those folders outside the renderer and the
 *  map folder, and of packages/species-data/src/, may use of Math only those functions and Math.PI, and no `**`, but
 *  for the files and uses of `INEXACT_MATHS_ALLOWED` and `INEXACT_MATHS_AWAITING`. Everything else is ignored.
 *  A NUL byte in any examined file is reported. */
export function checkPurity(files) {
  const problems = [];
  for (const { path, text } of files) {
    if (isChecked(path) && text.includes('\0')) problems.push(`${path}: contains a NUL byte`);
    if (ART_SRC.test(path)) {
      problems.push(...checkArt(path, text));
      continue;
    }
    if (APP_SRC.test(path)) {
      const { bare } = scanCode(text);
      for (const [re, reason] of APP_PLATFORM.test(path) ? APP_PLATFORM_USES : APP_USES) if (re.test(bare)) problems.push(`${path}: ${reason}`);
      if (APP_SPACE.test(path)) {
        const uses = [...bare.matchAll(MATH_USE)];
        for (const name of new Set(uses.map((m) => m[1]).filter((name) => !EXACT_MATH.has(name)))) problems.push(`${path}: uses Math.${name}`);
        if ((bare.match(/(?<![.\w$])Math\b/g) ?? []).length !== uses.length) problems.push(`${path}: uses Math other than by a listed function`);
        if (/\*\*/.test(bare)) problems.push(`${path}: uses exponentiation`);
      } else problems.push(...checkExact(path, bare));
      continue;
    }
    if (SPECIES_DATA_SRC.test(path)) {
      problems.push(...checkExact(path, scanCode(text).bare));
      continue;
    }
    const rules = GAMEPLAY_RULES.find(([folder]) => folder.test(path))?.[1];
    if (rules === undefined) continue;
    // Forbidden uses are matched against code with comments and string text blanked (a table of quoted v1 lines
    // is not a use); imports are found as before, in the comment-free text that keeps string literals.
    const { bare } = scanCode(text);
    for (const [re, reason] of rules) if (re.test(bare)) problems.push(`${path}: ${reason}`);
    problems.push(...checkExact(path, bare));
    const specs = importedSpecifiers(stripComments(text));
    if (specs.some((s) => s.startsWith('@cf/art'))) problems.push(`${path}: imports an art package`);
    if (specs.some((s) => s === 'pixi.js')) problems.push(`${path}: imports pixi.js`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = readRepoFiles(isChecked);
  const problems = checkPurity(files);
  const present = new Set(files.map((file) => file.path));
  for (const { path } of INEXACT_LISTED.values()) if (!present.has(path)) problems.push(`${path}: is on the inexact-maths list but is not a file: take it off the list`);
  for (const p of problems) console.error(p);
  if (problems.length > 0) process.exit(1);
  const awaiting = awaitingInexactMaths(files);
  if (awaiting.length > 0) {
    console.log(`purity check: WARNING: ${awaiting.length} generator ${awaiting.length === 1 ? 'file is' : 'files are'} still let through with the engine's library maths:`);
    for (const line of awaiting) console.log(`  ${line}`);
  }
  console.log(`purity check: ok (${INEXACT_MATHS_ALLOWED.length} presentation files are allowed library maths, each by name and reason)`);
}
