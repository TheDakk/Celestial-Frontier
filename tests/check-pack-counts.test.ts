import { describe, expect, it } from 'vitest';
import { testCountsPackText } from '@cf/art-testparts';
import { checkPack, formatReport, silhouetteTips, type PackReport } from '../tools/check-pack.mjs';
import { planted } from './support/placeholder-check';
import { poseSweepBudget } from './support/budget';

// A pose-sweep file: it drives the pack checker over the counts pack, once for each planted fault. Its tests take the pose-sweep budget, for the reason written at POSE_SWEEP_BUDGET_MS.
poseSweepBudget();

// The checker's counting checks: can a player count the eyes and the limbs in every pose? Each is shown both ways on
// the counts pack (packages/art-testparts/src/counts.txt), which is drawn so that every eye and limb can be counted:
// the pack as written is found sound, and one planted fault at a time is found, by the check that names it and by no other.
const SOUND = testCountsPackText();
const POSES = ['rest', 'approach', 'windup', 'strike', 'recover', 'hit', 'faint'];
const OPEN_POSES = POSES.filter((pose) => pose !== 'faint');

const linesOf = (r: PackReport, start: string): string[] => formatReport(r).split('\n').filter((l) => l.startsWith(start));
const posesOf = (found: readonly { pose: string }[]): string[] => POSES.filter((pose) => found.some((f) => f.pose === pose));
/** What the four counting checks found, by check. */
const found = (r: PackReport): Record<string, number> => ({ eyes: r.coveredEyes.length, limbs: r.coveredLimbs.length, merged: r.mergedLimbs.length, tips: r.fewerTips.length });
const NOTHING = { eyes: 0, limbs: 0, merged: 0, tips: 0 };

/** A picture from rows of text: any character but `.` is drawn. */
function drawn(rows: readonly string[]): { w: number; h: number; pixels: Uint8Array } {
  const w = Math.max(...rows.map((row) => row.length));
  const pixels = new Uint8Array(w * rows.length);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') pixels[y * w + x] = 1; }));
  return { w, h: rows.length, pixels };
}
/** A comb: `prongs` prongs 3 wide and 10 tall, 2 apart, on a bar 6 tall, in a margin of empty pixels; `joined` fills the gap after the first prong. */
function comb(prongs: number, joined = false): { w: number; h: number; pixels: Uint8Array } {
  const width = prongs * 5 - 2;
  const prong = Array.from({ length: width }, (_, x) => (x % 5 < 3 || (joined && x < 8) ? '#' : '.')).join('');
  const rows = [...Array.from({ length: 10 }, () => prong), ...Array.from({ length: 6 }, () => '#'.repeat(width))];
  return drawn(['', ...rows.map((row) => `.${row}.`), '']);
}

describe('silhouetteTips: the separate tips a player can count on a silhouette', () => {
  it('counts each prong of a comb, at any number of prongs', () => {
    for (const prongs of [2, 3, 5, 8]) expect(silhouetteTips(comb(prongs), 6).count).toBe(prongs);
  });

  it('counts two prongs drawn with no gap between them as one', () => {
    expect(silhouetteTips(comb(5, true), 6).count).toBe(4);
  });

  it('does not count a tip shorter than the least length: the same comb has no prong long enough at 12', () => {
    // each prong stands 10 above the bar: at a least length of 12 only the two ends of the whole shape are left
    expect(silhouetteTips(comb(5), 12).count).toBeLessThan(5);
    expect(silhouetteTips(comb(5), 6).count).toBe(5);
  });

  it('gives no tip for an empty picture, and names a pixel of the silhouette for each tip it counts', () => {
    expect(silhouetteTips(drawn(['....', '....']), 6)).toEqual({ count: 0, tips: [], lengths: [] });
    const picture = comb(5);
    const { count, tips, lengths } = silhouetteTips(picture, 6);
    expect(tips).toHaveLength(count);
    // each prong stands 10 above the bar: its length is measured back to where it parts from its neighbour, 8 or more
    expect(lengths).toHaveLength(count);
    expect(lengths.every((length) => length >= 8)).toBe(true);
    expect(lengths.filter((length) => length <= 12)).toHaveLength(count - 1);
    // every tip is at the top of a prong: the first drawn row
    expect(tips.map((i) => Math.floor(i / picture.w))).toEqual([1, 1, 1, 1, 1]);
  });
});

describe('checkPack counts eyes and limbs in every pose', () => {
  it('the counts pack as written is sound: every eye and limb can be counted, and the checks did look', () => {
    const r = checkPack(SOUND);
    expect(r.parseError).toBeNull();
    expect(linesOf(r, 'error:')).toEqual([]);
    expect(linesOf(r, 'warning:')).toEqual([]);
    expect(r.ok).toBe(true);
    expect(found(r)).toEqual(NOTHING);
    expect(linesOf(r, 'info: covered')).toEqual([]);
    expect(linesOf(r, 'info: merged')).toEqual([]);
    expect(linesOf(r, 'info: fewer')).toEqual([]);
    // not sound by default: eyes, limbs and silhouettes were measured, in every pose
    expect(r.counted.eyes).toBeGreaterThan(1000);
    expect(r.counted.limbs).toBeGreaterThan(1000);
    expect(r.counted.silhouettes).toBeGreaterThan(100);
    expect(linesOf(r, 'info: counted')).toHaveLength(1);
  });

  it('a hidden eye: an eye half under its neighbour is found in every pose it is open in, though it still shows 7 pixels', () => {
    // eye 1 is drawn one pixel right of and below eye 0, so eye 0 shows an L of 7 of its 16 pixels: enough for the
    // 4-pixel rule (no hidden part), too little to read as an eye
    const r = checkPack(planted('eye1:6,1,', 'eye1:2,2,', SOUND));
    expect(r.hidden).toEqual([]);
    expect(found(r)).toEqual({ ...NOTHING, eyes: r.coveredEyes.length });
    expect(r.coveredEyes.length).toBeGreaterThan(0);
    expect(new Set(r.coveredEyes.map((e) => `${e.partId} ${e.index} shows ${e.shown} of ${e.drawn}, needs ${e.needed}`))).toEqual(new Set([
      'quadruped/eyes/eye/medium/v0 0 shows 7 of 16, needs 8',
      'quadruped/eyes/pit/medium/v0 0 shows 7 of 16, needs 8',
    ]));
    // open in six poses; when faint both lids show whole (they lie on different rows)
    expect(posesOf(r.coveredEyes)).toEqual(OPEN_POSES);
    // never a one-eyed creature: it has no second eye to cover the first
    expect(r.coveredEyes.every((e) => e.genome['eyes'] !== 4)).toBe(true);
    expect(linesOf(r, 'info: covered eye')).toHaveLength(2);
    expect(linesOf(r, 'info: covered eye')[0]).toMatch(/^info: covered eye quadruped\/eyes\/eye\/medium\/v0 \(eye 0\) on quadruped\/sturdy\/medium in \d+ creature poses \(poses: rest, approach, windup, strike, recover, hit\), e\.g\. .* pose rest: shows 7 of the 16 pixels it draws, needs 8$/);
  });

  it('a closed eye must show too: a lid under its neighbour\'s lid is found when faint, and in no other pose', () => {
    // the lid of eye 1 is moved four pixels left when faint, onto three of the four pixels of the lid of eye 0
    const r = checkPack(planted('entry eyes 1 closed 0 0', 'entry eyes 1 closed -4 0', SOUND));
    expect(found(r)).toEqual({ ...NOTHING, eyes: r.coveredEyes.length });
    expect(posesOf(r.coveredEyes)).toEqual(['faint']);
    expect(new Set(r.coveredEyes.map((e) => `${e.index} shows ${e.shown} of ${e.drawn}, needs ${e.needed}`))).toEqual(new Set(['0 shows 1 of 4, needs 2']));
  });

  it('a covered limb: a leg hung so high that six pixels of its foot show is found, though the 4-pixel rule passes it', () => {
    // far leg 0 hangs from the top of the torso: the torso covers ten of its twelve rows, and a foot 3 wide and 2 tall shows
    const r = checkPack(planted('far0:1,9,', 'far0:1,0,', SOUND));
    expect(r.hidden).toEqual([]);
    expect(linesOf(r, 'error:')).toEqual([]);
    expect(found(r)).toEqual({ ...NOTHING, limbs: r.coveredLimbs.length });
    expect(r.coveredLimbs.length).toBeGreaterThan(0);
    expect(new Set(r.coveredLimbs.map((l) => `${l.slot} ${l.index} reach ${l.reach} of ${l.needed}, shows ${l.shown} of ${l.drawn}`))).toEqual(new Set(['farLimbs 0 reach 3 of 6, shows 6 of 36']));
    expect(posesOf(r.coveredLimbs)).toEqual(POSES);
    expect(linesOf(r, 'info: covered limb')).toHaveLength(1);
    expect(linesOf(r, 'info: covered limb')[0]).toMatch(/^info: covered limb farLimbs 0 \(quadruped\/farLimbs\/leg\/medium\/v0\) on quadruped\/sturdy\/medium in \d+ creature poses \(poses: rest, approach, windup, strike, recover, hit, faint\), e\.g\. .* pose rest: its largest piece showing is 3 pixels long \(6 of its 36 pixels show\), needs 6$/);
  });

  it('a limb fully behind another: the far leg under the near leg is a covered limb, as it is a hidden part', () => {
    const r = checkPack(planted('near0:5,9,', 'near0:1,9,', SOUND));
    expect(found(r)).toEqual({ ...NOTHING, limbs: r.coveredLimbs.length });
    expect(new Set(r.coveredLimbs.map((l) => `${l.slot} ${l.index} reach ${l.reach} of ${l.needed}, shows ${l.shown} of ${l.drawn}`))).toEqual(new Set(['farLimbs 0 reach 0 of 6, shows 0 of 36']));
    expect(posesOf(r.coveredLimbs)).toEqual(POSES);
    // the old rule sees this one too: nothing of the leg shows
    expect(new Set(r.hidden.map((h) => h.partId))).toEqual(new Set(['quadruped/farLimbs/leg/medium/v0']));
  });

  it('two limbs merged into one mass: a far leg showing as one more column of the near leg is found, and is no covered limb', () => {
    // far leg 0 stands one column left of near leg 0: its one column showing, ten pixels long, lies against the near leg all the way down and stands on its foot
    const r = checkPack(planted('far0:1,9,', 'far0:4,9,', SOUND));
    expect(r.hidden).toEqual([]);
    expect(linesOf(r, 'error:')).toEqual([]);
    expect(found(r)).toEqual({ ...NOTHING, merged: r.mergedLimbs.length });
    expect(r.mergedLimbs.length).toBeGreaterThan(0);
    expect(new Set(r.mergedLimbs.map((m) => `${m.slot} ${m.index} with ${m.withSlot} ${m.withIndex}: ${m.touch} along ${m.reach}`))).toEqual(new Set(['farLimbs 0 with nearLimbs 0: 11 along 10']));
    expect(posesOf(r.mergedLimbs)).toEqual(POSES);
    expect(linesOf(r, 'info: merged limbs')).toHaveLength(1);
    expect(linesOf(r, 'info: merged limbs')[0]).toMatch(/^info: merged limbs farLimbs 0 and nearLimbs 0 on quadruped\/sturdy\/medium in \d+ creature poses \(poses: rest, approach, windup, strike, recover, hit, faint\), e\.g\. .* pose rest: the piece of farLimbs 0 showing, 10 pixels long, lies edge to edge with nearLimbs 0 at 11 places$/);
  });

  it('limbs a body draws itself: a strike frame with two arms drawn as one shows fewer tips than rest, in that pose only', () => {
    const reach = 'frame reach anchor=11,8\n' + ['', ...Array.from({ length: 10 }, () => '22222222..222..222..222'), ...Array.from({ length: 6 }, () => '2'.repeat(23))].join('\n').trimStart();
    const withFrame = planted('\n\npart radial/torso/fallback/medium/v0', `\n${reach}\n\npart radial/torso/fallback/medium/v0`, SOUND);
    const r = checkPack(planted('pose strike contact=70,30\nentry torso 0 rest 1 0', 'pose strike contact=70,30\nentry torso 0 reach 1 0', withFrame));
    expect(linesOf(r, 'error:')).toEqual([]);
    expect(found(r)).toEqual({ ...NOTHING, tips: r.fewerTips.length });
    expect(r.fewerTips.length).toBeGreaterThan(0);
    expect(new Set(r.fewerTips.map((t) => `${t.scaffold} ${t.pose}: ${t.tips} of ${t.rest}`))).toEqual(new Set(['radial/anemone/medium strike: 4 of 5']));
    expect(linesOf(r, 'info: fewer limb tips')).toHaveLength(1);
    expect(linesOf(r, 'info: fewer limb tips')[0]).toMatch(/^info: fewer limb tips on radial\/anemone\/medium in \d+ creature poses \(poses: strike\), e\.g\. .* pose strike: its silhouette shows 4 separate tips, 5 at rest$/);
  });

  it('a tip may draw a third shorter in a pose and still be counted; shorter than that it is lost', () => {
    // the middle arm of the strike frame stands 6 tall where the others stand 10: shorter than a tip counted at rest need be
    // (its length is measured from where it parts from its neighbours, a pixel or two less than it stands), still an arm
    const frame = (tall: number): string => 'frame reach anchor=11,8\n' + [
      ...Array.from({ length: 10 - tall }, () => '222..222.......222..222'), ...Array.from({ length: tall }, () => '222..222..222..222..222'), ...Array.from({ length: 6 }, () => '2'.repeat(23)),
    ].join('\n');
    const withArm = (tall: number): PackReport => checkPack(planted('pose strike contact=70,30\nentry torso 0 rest 1 0', 'pose strike contact=70,30\nentry torso 0 reach 1 0',
      planted('\n\npart radial/torso/fallback/medium/v0', `\n${frame(tall)}\n\npart radial/torso/fallback/medium/v0`, SOUND)));
    expect(found(withArm(6))).toEqual(NOTHING);
    const short = withArm(1);
    expect(new Set(short.fewerTips.map((t) => `${t.scaffold} ${t.pose}: ${t.tips} of ${t.rest}`))).toEqual(new Set(['radial/anemone/medium strike: 4 of 5']));
  });

  it('every counting finding is information today: none fails the pack; raised to an error, it does', () => {
    const faults: Record<string, string> = {
      coveredEye: planted('eye1:6,1,', 'eye1:2,2,', SOUND),
      coveredLimb: planted('far0:1,9,', 'far0:1,0,', SOUND),
      mergedLimbs: planted('far0:1,9,', 'far0:4,9,', SOUND),
    };
    for (const [check, text] of Object.entries(faults)) {
      const asWritten = checkPack(text);
      expect(Object.values(found(asWritten)).reduce((a, b) => a + b), check).toBeGreaterThan(0);
      expect(asWritten.ok, check).toBe(true);
      expect(formatReport(asWritten).split('\n')[0], check).toBe('check-pack: OK');
      expect(linesOf(asWritten, 'error:'), check).toEqual([]);
      expect(linesOf(asWritten, 'warning:'), check).toEqual([]);
      // the same finding at the error level fails the pack, and at the warning level is printed as one and does not
      const raised = checkPack(text, { countLevels: { [check]: 'error' } });
      expect(raised.ok, check).toBe(false);
      expect(formatReport(raised).split('\n')[0], check).toMatch(/^check-pack: FAIL \(\d+ distinct errors\)$/);
      expect(linesOf(raised, 'error: ').length, check).toBeGreaterThan(0);
      const warned = checkPack(text, { countLevels: { [check]: 'warning' } });
      expect(warned.ok, check).toBe(true);
      expect(linesOf(warned, 'warning: ').length, check).toBeGreaterThan(0);
    }
    // a level raised on a sound pack fails nothing: there is no finding to raise
    expect(checkPack(SOUND, { countLevels: { coveredEye: 'error', coveredLimb: 'error', mergedLimbs: 'error', fewerTips: 'error' } }).ok).toBe(true);
  });
});
