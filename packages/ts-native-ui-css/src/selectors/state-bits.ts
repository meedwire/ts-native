import "native:string";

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
export const SELECTOR_STATE_OPEN = 512;
// O `disabled` e do proprio controle, e nao de um <fieldset> em volta. Nenhum seletor o le.
export const SELECTOR_STATE_OWN_DISABLED = 1024;
// Sugestao de um <datalist> que nao tem o que esta escrito no campo. Nenhum seletor o le.
export const SELECTOR_STATE_FILTERED = 4096;
// O bit do estado de cada nome, na ordem dos valores acima; 0 para o nome que nao e um deles.
const STATE_NAMES = "hover active focus focus-visible focus-within disabled enabled checked placeholder-shown open".split(" ");
export function stateBitOf(name: string): number { const at = STATE_NAMES.indexOf(name); return at < 0 ? 0 : 1 << at; }
// Diz `tabIndex`: recebe o foco seja qual for a tag. Nenhum seletor o le.
export const SELECTOR_STATE_TAKES_FOCUS = 2048;
// Estados que o RUNTIME de interacao dono (ponteiro, foco) liga; os demais derivam das
// props do elemento.
export const SELECTOR_STATE_INTERACTION_MASK = 31;

