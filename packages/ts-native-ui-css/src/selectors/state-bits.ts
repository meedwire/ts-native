// Bits de estado de seletor (`SelectorNode.stateBits`, `ParsedSelector.stateMask`).
export const SELECTOR_STATE_HOVER = 1;
export const SELECTOR_STATE_ACTIVE = 2;
export const SELECTOR_STATE_FOCUS = 4;
export const SELECTOR_STATE_FOCUS_VISIBLE = 8;
export const SELECTOR_STATE_FOCUS_WITHIN = 16;
export const SELECTOR_STATE_DISABLED = 32;
export const SELECTOR_STATE_ENABLED = 64;
export const SELECTOR_STATE_CHECKED = 128;
export const SELECTOR_STATE_PLACEHOLDER_SHOWN = 256;
// Estados que o RUNTIME de interacao dono (ponteiro, foco) liga; os demais derivam das
// props do elemento.
export const SELECTOR_STATE_INTERACTION_MASK = 31;

