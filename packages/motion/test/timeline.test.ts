import { describe, expect, it } from 'vitest';
import { TEMPLATES, TEMPLATE_NAMES, buildTimeline, idlePeriodMs, type TemplateName } from '../src/index';

const SEVEN = new Set(['rest', 'approach', 'windup', 'strike', 'recover', 'hit', 'faint']);
const ALL = new Set([...SEVEN, 'alert', 'cast', 'dodge', 'victory', 'tame', 'feed', 'disturb', 'harvest', 'grow']);
const STRIKERS = TEMPLATE_NAMES.filter((name) => 'melee' in TEMPLATES[name].actions);
const show = (t: ReturnType<typeof buildTimeline>): string[] =>
  t.frames.map((f) => `${f.pose}${f.contact ? '!' : ''}${f.mirrored ? '<' : ''}@${f.startMs}+${f.holdMs}`);

describe('a timeline', () => {
  it('a melee of a medium creature: windup through the anticipation, the strike through strike and smear, then the recovery', () => {
    const t = buildTimeline('quadruped', 'melee', 2, ALL, false);
    expect(show(t)).toEqual(['windup@0+140', 'strike!@140+107', 'recover@247+260']);
    expect(t.gaps).toEqual([]);
  });

  it('a heavier creature\'s holds are longer by its mass factor: medium 1.00, large 1.20', () => {
    expect(show(buildTimeline('quadruped', 'melee', 3, ALL, false))).toEqual(['windup@0+168', 'strike!@168+128', 'recover@296+312']);
    expect(show(buildTimeline('quadruped', 'hit', 2, ALL, false))).toEqual(['hit@0+450']);
    expect(show(buildTimeline('quadruped', 'hit', 3, ALL, false))).toEqual(['hit@0+540']);
    expect(show(buildTimeline('quadruped', 'hit', 0, ALL, false))).toEqual(['hit@0+315']);
  });

  it('frames follow one another with no gap in time, each a whole number of milliseconds, for every template, action and size', () => {
    for (const template of TEMPLATE_NAMES) {
      for (const action of Object.keys(TEMPLATES[template].actions)) {
        for (let size = 0; size < 6; size++) {
          for (const reduced of [false, true]) {
            const { frames } = buildTimeline(template, action, size, ALL, reduced);
            expect(frames.length).toBeGreaterThan(0);
            let at = 0;
            for (const frame of frames) {
              expect(frame.startMs, `${template} ${action} ${size}`).toBe(at);
              expect(Number.isInteger(frame.holdMs) && frame.holdMs > 0).toBe(true);
              at += frame.holdMs;
            }
          }
        }
      }
    }
  });

  it('every melee timeline has exactly one contact frame', () => {
    expect(STRIKERS.length).toBe(9);
    for (const template of STRIKERS) {
      for (let size = 0; size < 6; size++) {
        for (const reduced of [false, true]) {
          for (const held of [ALL, SEVEN]) {
            const { frames } = buildTimeline(template, 'melee', size, held, reduced);
            expect(frames.filter((f) => f.contact).map((f) => f.pose), `${template} size ${size}`).toEqual(['strike']);
          }
        }
      }
    }
  });

  it('no other action has a contact frame', () => {
    for (const template of TEMPLATE_NAMES) {
      for (const action of Object.keys(TEMPLATES[template].actions)) {
        if (action === 'melee') continue;
        expect(buildTimeline(template, action, 2, ALL, false).frames.some((f) => f.contact), `${template} ${action}`).toBe(false);
      }
    }
  });

  it('reduced motion gives rest and contact only', () => {
    expect(show(buildTimeline('quadruped', 'melee', 2, ALL, true))).toEqual(['rest@0+140', 'strike!@140+107', 'rest@247+260']);
    expect(show(buildTimeline('quadruped', 'cast', 2, ALL, true))).toEqual(['rest@0+610']);
    expect(show(buildTimeline('quadruped', 'return', 2, ALL, true))).toEqual(['rest@0+380']);
    for (const template of TEMPLATE_NAMES) {
      for (const action of Object.keys(TEMPLATES[template].actions)) {
        const full = buildTimeline(template, action, 4, ALL, false);
        const reduced = buildTimeline(template, action, 4, ALL, true);
        for (const frame of reduced.frames) expect(frame.pose === 'rest' || frame.contact, `${template} ${action} shows ${frame.pose}`).toBe(true);
        // The action takes as long and its contact lands at the same moment: only what is drawn changes.
        const end = (t: typeof full): number => t.frames.reduce((sum, f) => sum + f.holdMs, 0);
        expect(end(reduced)).toBe(end(full));
        expect(reduced.frames.filter((f) => f.contact)).toEqual(full.frames.filter((f) => f.contact));
      }
    }
  });

  it('a return is the approach, mirrored', () => {
    expect(show(buildTimeline('fish', 'return', 2, ALL, false))).toEqual(['approach<@0+380']);
    expect(show(buildTimeline('fish', 'approach', 2, ALL, false))).toEqual(['approach@0+420']);
  });

  it('a plant sways at rest, and is disturbed, harvested and grown in its own time', () => {
    expect(show(buildTimeline('plant', 'sway', 2, ALL, false))).toEqual(['rest@0+3000']);
    expect(show(buildTimeline('plant', 'disturb', 2, ALL, false))).toEqual(['disturb@0+380']);
    expect(show(buildTimeline('plant', 'harvest', 2, ALL, false))).toEqual(['harvest@0+490']);
    expect(show(buildTimeline('plant', 'grow', 2, ALL, false))).toEqual(['grow@0+600']);
  });
});

describe('a pose the pack lacks', () => {
  it('a pack holding only the seven poses plays alert as rest and reports the gap pose:alert', () => {
    const t = buildTimeline('quadruped', 'alert', 2, SEVEN, false);
    expect(show(t)).toEqual(['rest@0+220']);
    expect(t.gaps).toEqual(['pose:alert']);
    expect(buildTimeline('quadruped', 'alert', 2, ALL, false).gaps).toEqual([]);
    expect(show(buildTimeline('quadruped', 'alert', 2, ALL, false))).toEqual(['alert@0+220']);
  });

  it('each new pose has its stand-in from the seven, and each is counted', () => {
    const lacking = (action: string): [string[], readonly string[]] => {
      const t = buildTimeline('quadruped', action, 2, SEVEN, false);
      return [show(t), t.gaps];
    };
    expect(lacking('cast')).toEqual([['windup@0+390', 'recover@390+220'], ['pose:cast']]);
    expect(lacking('dodge')).toEqual([['recover@0+280'], ['pose:dodge']]);
    expect(lacking('victory')).toEqual([['rest@0+600'], ['pose:victory']]);
    expect(lacking('tame')).toEqual([['approach@0+640'], ['pose:tame']]);
    expect(lacking('feed')).toEqual([['approach@0+580'], ['pose:feed']]);
    // With the pose, it is shown and nothing is counted.
    expect(show(buildTimeline('quadruped', 'cast', 2, ALL, false))).toEqual(['windup@0+180', 'cast@180+210', 'recover@390+220']);
    expect(show(buildTimeline('quadruped', 'dodge', 2, ALL, false))).toEqual(['dodge@0+120', 'recover@120+160']);
    for (const action of ['cast', 'dodge', 'victory', 'tame', 'feed']) expect(buildTimeline('quadruped', action, 2, ALL, false).gaps).toEqual([]);
  });

  it('a snail with only its five poses casts from rest, and the gap is counted', () => {
    const five = new Set(TEMPLATES.gastropod.requiredPoses);
    const t = buildTimeline('gastropod', 'cast', 2, five, false);
    expect(show(t)).toEqual(['rest@0+390', 'recover@390+220']);
    expect(t.gaps).toEqual(['pose:cast']);
  });

  it('a pack holding the seven has no gap in the five actions that need only them', () => {
    for (const template of STRIKERS) {
      for (const action of ['idle', 'approach', 'melee', 'hit', 'faint', 'return']) expect(buildTimeline(template, action, 2, SEVEN, false).gaps, `${template} ${action}`).toEqual([]);
    }
  });

  it('a required pose the pack lacks is shown as rest and counted; with no rest either, rest is counted too', () => {
    const noHit = new Set([...SEVEN].filter((pose) => pose !== 'hit'));
    const t = buildTimeline('quadruped', 'hit', 2, noHit, false);
    expect(show(t)).toEqual(['rest@0+450']);
    expect(t.gaps).toEqual(['pose:hit']);
    const nothing = buildTimeline('quadruped', 'melee', 2, new Set<string>(), false);
    expect(nothing.frames.map((f) => f.pose)).toEqual(['rest', 'rest', 'rest']);
    expect(nothing.frames.map((f) => f.contact)).toEqual([false, true, false]);
    expect(nothing.gaps).toEqual(['pose:windup', 'pose:rest', 'pose:strike', 'pose:recover']);
  });

  it('a stand-in the pack also lacks is counted, and rest is shown', () => {
    const t = buildTimeline('quadruped', 'tame', 2, new Set(['rest']), false);
    expect(show(t)).toEqual(['rest@0+640']);
    expect(t.gaps).toEqual(['pose:tame', 'pose:approach']);
  });

  it('gaps are the same under reduced motion: what a pack lacks does not depend on a setting', () => {
    for (const template of TEMPLATE_NAMES) {
      for (const action of Object.keys(TEMPLATES[template].actions)) {
        expect(buildTimeline(template, action, 2, SEVEN, true).gaps).toEqual(buildTimeline(template, action, 2, SEVEN, false).gaps);
      }
    }
  });
});

describe('what a timeline refuses', () => {
  it('an action the template does not have, by name', () => {
    expect(() => buildTimeline('gastropod', 'melee', 2, ALL, false)).toThrow('motion: gastropod has no action melee');
    expect(() => buildTimeline('plant', 'idle', 2, ALL, false)).toThrow('motion: plant has no action idle');
    expect(() => buildTimeline('quadruped', 'travel', 2, ALL, false)).toThrow('motion: quadruped has no action travel');
    expect(() => buildTimeline('quadruped', 'toString', 2, ALL, false)).toThrow('motion: quadruped has no action toString');
  });

  it('a template that is not one of the eleven, and a size that is not one of the six', () => {
    expect(() => buildTimeline('hopper' as TemplateName, 'idle', 2, ALL, false)).toThrow('motion: no template hopper');
    expect(() => buildTimeline('constructor' as TemplateName, 'idle', 2, ALL, false)).toThrow('motion: no template constructor');
    expect(() => buildTimeline('quadruped', 'idle', 6, ALL, false)).toThrow(RangeError);
  });
});

describe('a mass class by name', () => {
  it('a Guardian asks for its mass class and gets that class\'s holds', () => {
    expect(buildTimeline('quadruped', 'melee', 'titanic', ALL, false)).toEqual(buildTimeline('quadruped', 'melee', 5, ALL, false));
    expect(show(buildTimeline('quadruped', 'melee', 'large', ALL, false))).toEqual(['windup@0+168', 'strike!@168+128', 'recover@296+312']);
    expect(() => buildTimeline('quadruped', 'melee', 'giant' as 'tiny', ALL, false)).toThrow(RangeError);
  });
});

describe('the resting loop', () => {
  it('without a seed it is the table\'s period; with one, that creature\'s own period', () => {
    expect(show(buildTimeline('quadruped', 'idle', 2, ALL, false))).toEqual(['rest@0+3000']);
    expect(show(buildTimeline('quadruped', 'idle', 3, ALL, false))).toEqual(['rest@0+3600']);
    for (const seed of [5, 77, 4242]) {
      expect(buildTimeline('quadruped', 'idle', 3, ALL, false, seed).frames).toEqual([{ pose: 'rest', startMs: 0, holdMs: idlePeriodMs(seed, 3), contact: false, mirrored: false }]);
      expect(buildTimeline('plant', 'sway', 1, ALL, false, seed).frames[0]?.holdMs).toBe(idlePeriodMs(seed, 1));
    }
    // The seed changes no other action.
    expect(buildTimeline('quadruped', 'melee', 2, ALL, false, 77)).toEqual(buildTimeline('quadruped', 'melee', 2, ALL, false));
  });
});
