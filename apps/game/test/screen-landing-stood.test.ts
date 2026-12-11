// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { testPartsText, testSceneKitText } from '@cf/art-testparts';
import type { LandingScreen } from '../src/screens/landing';
import { SOL, solWorld } from './landing-support';
import { bootPage, pretendSize, settled } from './shell-support';

// What the landing screen hands the painter: seen at the painter's own door, the rest of the scenery as it is.
const painted = vi.hoisted(() => ({ calls: [] as unknown[][], plans: [] as unknown[] }));
vi.mock('../src/scenery', async (original) => {
  const real = await original<typeof import('../src/scenery')>();
  return {
    ...real,
    paintScene: (...args: Parameters<typeof real.paintScene>) => { painted.calls.push(args); return real.paintScene(...args); },
    planResidents: (input: Parameters<typeof real.planResidents>[0]) => { painted.plans.push(input); return real.planResidents(input); },
  };
});

pretendSize(800, 600);
const PACKS = { parts: [testPartsText()], scenes: (['land', 'island', 'reef', 'abyss', 'deck'] as const).map((route) => testSceneKitText(route)) };

describe('what the landing screen stands', () => {
  it('each resident and plant goes to the painter with its rest picture and its own setting, in the pose it is doing', async () => {
    const booted = await bootPage({ ...PACKS, width: 1280, height: 800 });
    await settled();
    const screen = booted.registry.screens().find((one) => one.id === 'landing') as LandingScreen;
    screen.show({ address: solWorld(SOL.earth), regionKey: 'temperate', route: 'land', salt: 1 });
    const plan = screen.shown()!.residents;
    const all = [...plan.residents, ...plan.flora];
    expect(plan.residents).toHaveLength(3);
    expect(all.length).toBeGreaterThan(3);
    expect(painted.calls.length).toBeGreaterThan(0);
    const input = painted.calls.at(-1)![4] as { stood: readonly { picture: { buffer: { pixels: Uint8Array } }; rest?: { buffer: { pixels: Uint8Array } }; x: number; ground: number; kind: string; setting?: string }[] };
    expect(input.stood).toHaveLength(all.length);
    input.stood.forEach((stood, i) => {
      const one = all[i]!;
      expect([stood.x, stood.ground, stood.kind, stood.setting], `stood ${i}`).toEqual([one.place.x, one.place.ground, one.kind, one.setting]);
      // The rest picture is a drawn picture of the same species: the shadow's width is measured from it in every pose.
      expect(stood.rest, `stood ${i}`).toBeDefined();
      expect(stood.rest!.buffer.pixels.some((v) => v !== 0)).toBe(true);
      // These stand at rest (the placeholder packs draw no other pose), so the picture shown is the rest picture itself.
      expect(screen.shown()!.painted.poses[i]).toBe('rest');
      expect(stood.rest!.buffer.pixels).toEqual(stood.picture.buffer.pixels);
    });
    // The placeholder kit's river is 29 rows deep and its water places 9 and 14 rows above its bed: no swimmer of
    // Earth's (the shortest is drawn 18 rows tall, 16 of them under water) has the depth to be in it, so the one
    // this landing meets is passed over, said, and all who stand are of the land. (Until the swimmers' rule one
    // stood ON the water here.)
    expect(new Set(input.stood.map((stood) => stood.setting))).toEqual(new Set(['land']));
    expect(screen.shown()!.gaps).toContain('room:water');
    // Room: the planner is given the scene's size, its water band and each species' drawn box, from the very picture stood.
    const { boxOf, planResidents } = await import('../src/scenery');
    const asked = painted.plans.at(-1) as Parameters<typeof planResidents>[0];
    const layers = painted.calls.at(-1)![0] as { w: number; h: number; ground: Uint16Array; water: { first: number; last: number } | null };
    expect(asked.scene).toEqual({ w: layers.w, h: layers.h });
    expect([asked.scene!.w, asked.scene!.h]).toEqual([480, 270]);
    expect(layers.water).not.toBeNull();
    expect([asked.band!.first, asked.band!.last]).toEqual([layers.water!.first, layers.water!.last]);
    // Where the ground plane covers the band, the planner is told: a swimmer is not stood under the bank.
    let [covered, open] = [0, 0];
    for (let y = layers.water!.first; y <= layers.water!.last; y++) for (let x = 0; x < layers.w; x += 7) {
      expect(asked.band!.covered!(x, y)).toBe(layers.ground[y * layers.w + x] !== 0);
      if (layers.ground[y * layers.w + x] !== 0) covered += 1; else open += 1;
    }
    expect(open).toBeGreaterThan(0);
    expect(asked.band!.covered!(-1, layers.water!.first)).toBe(false);
    all.forEach((one, i) => {
      const box = asked.boxOf!(one.genome);
      expect(box, `stood ${i}`).toEqual(boxOf(input.stood[i]!.rest!.buffer as never));
      expect(box!.w * box!.h).toBeGreaterThan(0);
    });
  });
});
