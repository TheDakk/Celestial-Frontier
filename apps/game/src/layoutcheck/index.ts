export { LAYOUT_SIZES, TOUCH_TARGET_PX, checkLayout, checkScrollCues, type Box, type LayoutProblem, type LayoutProblemKind, type LayoutViewport, type ScrollArea } from './check';
export { FAULTS, FAULT_KINDS, FAULT_STATES, KIT_STILL_FAULTS, plantFault, type Fault, type KitStillFault } from './faults';
export { KIT_CONTROLS, checkKit, kitFocus, kitSamples, type KitSample } from './kit-check';
export { KIT_BARE_FIXTURE, KIT_PROOF_FIXTURE, mountKitProof } from './kit-proof';
export { alphaOf, collectBoxes, collectScrollAreas, scrollableAreas } from './probe';
