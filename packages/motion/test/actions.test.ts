import { describe, expect, it } from 'vitest';
import { ACTION_PHASES, NOT_ANIMATED, TEMPLATES, TEMPLATE_NAMES, restingAction, type TemplateName } from '../src/index';

/** The actions the Motion Kit names (its section 4), and the two the painted game times beside them (return, and the plant set). */
const KIT_ACTIONS = ['idle', 'alert', 'approach', 'melee', 'cast', 'hit', 'dodge', 'faint', 'victory', 'tame', 'feed', 'travel', 'return', 'sway', 'disturb', 'harvest', 'grow'];
const SEVEN = ['rest', 'approach', 'windup', 'strike', 'recover', 'hit', 'faint'];
const NEW_POSES = ['alert', 'cast', 'dodge', 'victory', 'tame', 'feed'];
const FAUNA: TemplateName[] = ['quadruped', 'biped-bird', 'radial', 'crustacean', 'serpent', 'insect', 'fish', 'tentacled', 'gelatinous'];

describe('the templates', () => {
  it('are the eleven bodies a pack can be drawn on', () => {
    expect(TEMPLATE_NAMES).toEqual(['quadruped', 'biped-bird', 'gastropod', 'radial', 'crustacean', 'serpent', 'insect', 'fish', 'tentacled', 'gelatinous', 'plant']);
    expect(Object.keys(TEMPLATES)).toEqual([...TEMPLATE_NAMES]);
  });

  it('a body that strikes needs the seven poses; a snail has no windup or strike; a plant has its own four', () => {
    for (const name of FAUNA) expect(TEMPLATES[name].requiredPoses, name).toEqual(SEVEN);
    expect(TEMPLATES.gastropod.requiredPoses).toEqual(['rest', 'approach', 'recover', 'hit', 'faint']);
    expect(TEMPLATES.plant.requiredPoses).toEqual(['rest', 'disturb', 'harvest', 'grow']);
  });

  it('the six new poses are optional for an animal and a plant has none of them', () => {
    for (const name of [...FAUNA, 'gastropod'] as TemplateName[]) expect(TEMPLATES[name].optionalPoses, name).toEqual(NEW_POSES);
    expect(TEMPLATES.plant.optionalPoses).toEqual([]);
  });

  it('every template has every required pose named in at least one action', () => {
    for (const name of TEMPLATE_NAMES) {
      const named = new Set(Object.values(TEMPLATES[name].actions).flatMap((beats) => beats.map((beat) => beat.pose)));
      for (const pose of TEMPLATES[name].requiredPoses) expect(named.has(pose), `${name} never shows ${pose}`).toBe(true);
    }
  });

  it('every pose an action names is one the template lists, required or optional', () => {
    for (const name of TEMPLATE_NAMES) {
      const listed = new Set([...TEMPLATES[name].requiredPoses, ...TEMPLATES[name].optionalPoses]);
      for (const [action, beats] of Object.entries(TEMPLATES[name].actions)) {
        for (const beat of beats) expect(listed.has(beat.pose), `${name} ${action} shows ${beat.pose}`).toBe(true);
      }
      // And no optional pose is listed that nothing shows.
      const shown = new Set(Object.values(TEMPLATES[name].actions).flatMap((beats) => beats.map((beat) => beat.pose)));
      for (const pose of TEMPLATES[name].optionalPoses) expect(shown.has(pose), `${name} lists ${pose} and never shows it`).toBe(true);
    }
  });

  it('an optional pose says what is shown without it, a required pose one; a required pose never has a stand-in', () => {
    for (const name of TEMPLATE_NAMES) {
      const required = new Set(TEMPLATES[name].requiredPoses);
      for (const [action, beats] of Object.entries(TEMPLATES[name].actions)) {
        for (const beat of beats) {
          if (required.has(beat.pose)) expect(beat.fallback, `${name} ${action} ${beat.pose}`).toBeUndefined();
          else expect(required.has(beat.fallback ?? ''), `${name} ${action} ${beat.pose} falls back to ${String(beat.fallback)}`).toBe(true);
        }
      }
    }
  });

  it('gastropod and plant have no melee action', () => {
    expect(Object.keys(TEMPLATES.gastropod.actions)).not.toContain('melee');
    expect(Object.keys(TEMPLATES.plant.actions)).not.toContain('melee');
    for (const name of FAUNA) expect(Object.keys(TEMPLATES[name].actions), name).toContain('melee');
  });

  it('an animal has the animal actions and a plant the plant actions', () => {
    const animal = ['idle', 'approach', 'melee', 'hit', 'faint', 'alert', 'cast', 'dodge', 'victory', 'tame', 'feed', 'return'];
    for (const name of FAUNA) expect(Object.keys(TEMPLATES[name].actions), name).toEqual(animal);
    expect(Object.keys(TEMPLATES.gastropod.actions)).toEqual(animal.filter((action) => action !== 'melee'));
    expect(Object.keys(TEMPLATES.plant.actions)).toEqual(['sway', 'disturb', 'harvest', 'grow']);
  });

  it('the action a body rests in: a plant sways, an animal idles', () => {
    expect(restingAction('plant')).toBe('sway');
    for (const name of [...FAUNA, 'gastropod'] as TemplateName[]) expect(restingAction(name)).toBe('idle');
    for (const name of TEMPLATE_NAMES) expect(Object.keys(TEMPLATES[name].actions)).toContain(restingAction(name));
  });
});

describe('the action table', () => {
  it('every action the kit names has poses in some template, or a written reason for having none', () => {
    const animated = new Set(TEMPLATE_NAMES.flatMap((name) => Object.keys(TEMPLATES[name].actions)));
    for (const action of KIT_ACTIONS) {
      const reason = NOT_ANIMATED[action];
      expect(animated.has(action) !== (reason !== undefined), `${action}: poses or a reason, not both and not neither`).toBe(true);
      if (reason !== undefined) expect(reason.length).toBeGreaterThan(20);
    }
    expect(Object.keys(NOT_ANIMATED)).toEqual(['travel']);
    // Nothing is animated that the kit does not name.
    for (const action of animated) expect(KIT_ACTIONS).toContain(action);
  });

  it('every action has a row of timing, and its beats name that row\'s phases in order, starting at the first', () => {
    for (const name of TEMPLATE_NAMES) {
      for (const [action, beats] of Object.entries(TEMPLATES[name].actions)) {
        const phases = (ACTION_PHASES[action] ?? []).map(([phase]) => phase);
        expect(phases.length, `${action} has no timing`).toBeGreaterThan(0);
        expect(beats.length, `${name} ${action}`).toBeGreaterThan(0);
        const at = beats.map((beat) => phases.indexOf(beat.phase));
        expect(at[0], `${name} ${action} starts at its first phase`).toBe(0);
        for (let i = 1; i < at.length; i++) expect(at[i]! > at[i - 1]!, `${name} ${action} beat ${i} is after beat ${i - 1}`).toBe(true);
      }
    }
  });

  it('the poses of each action, in order (the table of roadmap 5.2a)', () => {
    const poses = (template: TemplateName, action: string): string[] =>
      (TEMPLATES[template].actions[action] ?? []).map((beat) => `${beat.pose}${beat.contact === true ? '!' : ''}${beat.mirrored === true ? '<' : ''}${beat.fallback === undefined ? '' : `(${beat.fallback})`}`);
    expect(poses('quadruped', 'idle')).toEqual(['rest']);
    expect(poses('quadruped', 'approach')).toEqual(['approach']);
    expect(poses('quadruped', 'melee')).toEqual(['windup', 'strike!', 'recover']);
    expect(poses('quadruped', 'hit')).toEqual(['hit']);
    expect(poses('quadruped', 'faint')).toEqual(['faint']);
    expect(poses('quadruped', 'alert')).toEqual(['alert(rest)']);
    expect(poses('quadruped', 'cast')).toEqual(['windup', 'cast(windup)', 'recover']);
    expect(poses('quadruped', 'dodge')).toEqual(['dodge(recover)', 'recover']);
    expect(poses('quadruped', 'victory')).toEqual(['victory(rest)']);
    expect(poses('quadruped', 'tame')).toEqual(['tame(approach)']);
    expect(poses('quadruped', 'feed')).toEqual(['feed(approach)']);
    expect(poses('quadruped', 'return')).toEqual(['approach<']);
    // A snail has no windup: its cast rises from rest.
    expect(poses('gastropod', 'cast')).toEqual(['cast(rest)', 'recover']);
    expect(poses('gastropod', 'approach')).toEqual(['approach']);
    expect(poses('plant', 'sway')).toEqual(['rest']);
    expect(poses('plant', 'disturb')).toEqual(['disturb']);
    expect(poses('plant', 'harvest')).toEqual(['harvest']);
    expect(poses('plant', 'grow')).toEqual(['grow']);
    for (const name of FAUNA) expect(TEMPLATES[name].actions, name).toEqual(TEMPLATES.quadruped.actions);
  });

  it('only a strike is a contact, and only a return is mirrored', () => {
    for (const name of TEMPLATE_NAMES) {
      for (const [action, beats] of Object.entries(TEMPLATES[name].actions)) {
        for (const beat of beats) {
          expect(beat.contact === true, `${name} ${action} ${beat.pose}`).toBe(beat.pose === 'strike');
          expect(beat.mirrored === true, `${name} ${action} ${beat.pose}`).toBe(action === 'return');
        }
      }
    }
  });
});
