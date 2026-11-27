/* The chance a wary world meets the explorer at the landing site.

   LEGACY celestial-frontier.html, v1.8.9, attemptContact, the one line 13178:
   `Math.random() < Math.min(0.98, 0.7 + _equipBonus('contact') / 100)`. Seven in ten bare; each worn point of
   contact adds one in a hundred; it stops at 98%, which 28 points reach. The sum is written as the legacy game
   writes it: the same chance as one division differs in its last bit (10 points give 0.7999999999999999 there). */

/** The chance of first contact for the contact points worn. */
export function firstContactChance(points: number): number {
  if (typeof points !== 'number' || !Number.isFinite(points) || points < 0) {
    throw new RangeError('contact points must be a finite non-negative number');
  }
  return Math.min(0.98, 0.7 + points / 100);
}
