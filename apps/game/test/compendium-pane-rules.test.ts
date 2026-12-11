// The Compendium's focus test (screen-compendium-focus.test.ts, `inSight`) mirrors by hand the stylesheets' rules of
// which pane is in sight, since jsdom reads no stylesheet. Here the stylesheets are read as text: a rule that hides a
// pane and is gone, changed or added makes the mirror wrong, and fails this.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The rules the mirror stands for, as the stylesheets write them: each takes one of the four panes out of sight. */
const MIRRORED = {
  'compendium-kit.css': [
    '.codex[data-pane="gallery"] .codex-list',
    '.codex[data-pane="list"] .codex-gallery-pane',
    '[data-panel-w="narrow"] .codex[data-view="detail"] .codex-gallery-pane',
    '.codex-gallery:not([data-window="beside"]) .codex-gallery-side',
    '.codex[data-view="detail"] .codex-gallery-side',
  ],
  'shell.css': [
    '.codex[data-view="list"] .codex-detail',
    '[data-panel-w="narrow"] .codex[data-view="detail"] .codex-list',
  ],
} as const;

/** Every selector of a stylesheet that takes one of the four panes out of sight, in the order written. */
function paneHiders(file: string): string[] {
  const css = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((rule) => /(^|;)\s*display:\s*none\s*(;|$)/.test(rule[2]!))
    .flatMap((rule) => rule[1]!.split(',').map((selector) => selector.trim().replace(/\s+/g, ' ')))
    .filter((selector) => /\.codex-(list|gallery-pane|detail|gallery-side)$/.test(selector));
}

describe('the rules of which pane of the Compendium is in sight', () => {
  for (const [file, rules] of Object.entries(MIRRORED)) {
    it(`${file} hides a pane by exactly the rules the focus test mirrors: none gone, none changed, none added`, () => {
      expect(paneHiders(file)).toEqual(rules);
    });
  }
});
