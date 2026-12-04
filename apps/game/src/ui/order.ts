/* The order of names a player reads: the same on every device.

   The legacy game ordered names with `localeCompare` (celestial-frontier.html 15232), which asks the browser's own
   language: a Danish device puts "Aardvark" after "Jaguar", a Lithuanian one "Yak" before it. A seed's results are
   the same everywhere, so nothing here asks the device anything. A named improvement: the order is the one an
   English device gives the legacy game's own names, on every device.

   Names are compared without case, character by character: a space, a hyphen and an apostrophe (the curly one as
   the straight) come before digits, digits before letters, and the shorter of two names that begin alike comes
   first. Two names that differ only in case are ordered by their own characters, so two different names are never
   equal. Every place that orders names for a player uses this one function. */

const MARKS = " -'";
/** Where a character stands: the marks in their own order, then any other sign, then digits, then letters. */
function place(character: string): number {
  const folded = character === '’' ? "'" : character;
  const mark = MARKS.indexOf(folded);
  if (mark >= 0) return mark;
  const code = folded.charCodeAt(0);
  if (code >= 48 && code <= 57) return 0x20000 + code;
  if (folded.toLowerCase() !== folded.toUpperCase()) return 0x30000 + code;
  return 0x10000 + code;
}

/** Negative when `a` comes before `b`, positive when after, 0 only for the same name. */
export function compareNames(a: string, b: string): number {
  const [left, right] = [a.toLowerCase(), b.toLowerCase()];
  const shared = Math.min(left.length, right.length);
  for (let i = 0; i < shared; i++) {
    const difference = place(left[i]!) - place(right[i]!);
    if (difference !== 0) return difference;
  }
  if (left.length !== right.length) return left.length - right.length;
  return a < b ? 1 : a > b ? -1 : 0;
}
