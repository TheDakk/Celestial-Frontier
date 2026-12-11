/** A small Civet pack, read after the placeholder pack: its ramps, its line, its own parts and its scaffold. */
export const CIVET_PACK = `palette
ramp civet 1 2 3 4
ramp civet-accent 1 2 3 4
ramp civet-under 1 2 3 4

species civet quadruped small legs=4 eyes=2 iris=2 tail=1

part quadruped/torso/civet/small/v0
frame rest anchor=0,0 attach=head:10,1,tail:1,1,far0:0,5,far1:3,5,near0:1,5,near1:4,5
222222222222
222222222222
222222222222

part quadruped/head/civet/small/v0
frame rest anchor=0,0 attach=eye0:1,1,eye1:2,1
666666
666666
666666

part quadruped/tail/civet/small/v0
frame rest anchor=4,0
aaaaa

part quadruped/eyes/eye/small/v0
frame rest anchor=0,0
6
${['farLimbs', 'nearLimbs'].map((slot) => `
part quadruped/${slot}/fore/small/v0
frame rest anchor=0,0
66
66

part quadruped/${slot}/hind/small/v0
frame rest anchor=0,0
aa
aa
`).join('')}
scaffold quadruped/civet/small origin=16,12
pose rest
`;
