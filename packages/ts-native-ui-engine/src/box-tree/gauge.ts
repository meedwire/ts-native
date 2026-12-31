// What an element has inside that no page wrote: the bar of a <progress> or a <meter>, and the triangle of a <summary>. It is a box that only the engine makes, with what it says in the name of its defaults, so that two
// bars that are as full as each other have one style. How each looks is in the sheet of the browser (`tag-defaults.ts`).
import "native:string";
import { attributeText, type UIElement, type UISvgNode } from "@meedwire/ts-native-ui";
import { SELECTOR_STATE_OPEN, tagStyle, type ParsedValue, type SelectorNode } from "@meedwire/ts-native-ui-css";
import type { ComputedStyle } from "./styles";
import {
  C_ACCENT, C_APPEARANCE, C_BACKGROUND_COLOR, C_BACKGROUND_IMAGE, C_BORDER_COLOR, C_BORDER_STYLE, C_BORDER_WIDTH, C_DISPLAY, C_LIST_STYLE, C_RADIUS, declarationEntries, uaRules, type CascadeEntry, type CascadeValues,
} from "./cascade";

export const BAR = "::bar";
// The box of the marker of a list item.
export const ITEM_MARKER = "li-marker";
// The rules of the parts that a <select> or a list item has, told by who has them. `undefined` for the name of another.
export type PartRules = (name: string, holder: SelectorNode, said: CascadeValues, parent: ComputedStyle) => CascadeEntry[] | undefined;
export const partRules: PartRules[] = [];
// The values of `list-style-type`, in the order of LIST_TYPES: from LIST_NUMBERED on they count.
export const LIST_NONE = 0, LIST_DISC = 1, LIST_CIRCLE = 2, LIST_SQUARE = 3, LIST_NUMBERED = 4, LIST_ZERO = 5, LIST_LOWER_ALPHA = 6, LIST_UPPER_ALPHA = 7, LIST_LOWER_ROMAN = 8, LIST_UPPER_ROMAN = 9, LIST_INSIDE = 16;
export function hasBar(tag: string): boolean { return tag === "progress" || tag === "meter"; }

// A number the page says, or `missing` when it is not one.
export function numberIn(text: string, missing: number): number {
  const said = text.length === 0 ? missing : Number(text);
  return said - said === 0 ? said : missing;
}
function within(value: number, least: number, most: number): number { return value < least ? least : value > most ? most : value; }
// How full, in hundredths of 1%.
function shareOf(value: number, least: number, most: number): number { return most > least ? Math.round((value - least) / (most - least) * 10000) : 0; }

// "kind share": the kind is `progress`, or how good the value of a <meter> is.
export function barName(e: UIElement): string {
  const said = numberIn(attributeText(e, "value"), 0), top = numberIn(attributeText(e, "max"), 1);
  if (e.tagName === "progress") { const most = top > 0 ? top : 1; return "progress " + shareOf(within(said, 0, most), 0, most); }
  const least = numberIn(attributeText(e, "min"), 0), most = top < least ? least : top, value = within(said, least, most);
  const low = within(numberIn(attributeText(e, "low"), least), least, most), high = within(numberIn(attributeText(e, "high"), most), low, most);
  const best = within(numberIn(attributeText(e, "optimum"), (least + most) / 2), least, most);
  const step = best < low ? (value <= low ? 0 : value <= high ? 1 : 2) : best > high ? (value >= high ? 0 : value >= low ? 1 : 2) : value >= low && value <= high ? 0 : 1;
  return (step === 0 ? "good " : step === 1 ? "fair " : "poor ") + shareOf(value, least, most);
}

// Whether it is the <summary> of a <details>, and whether an element is one of those that a closed <details> does not show.
export function isHead(node: SelectorNode): boolean { return node.tagName === "summary" && node.parent?.tagName === "details"; }
export function isClosed(node: SelectorNode | undefined): boolean { return node !== undefined && node.tagName === "details" && ((node.stateBits ?? 0) & SELECTOR_STATE_OPEN) === 0; }
// The triangle of a <summary>: it points to the right; what is open has it turned.
export const MARKER = "summary-marker";
export const TRIANGLE: UISvgNode = { tag: "svg", names: ["viewBox"], values: ["0 0 66 66"], children: [{ tag: "path", names: ["d", "fill"], values: ["M0 0L57.16 33L0 66Z", "currentColor"], children: [] }] };
// The parts of a <select> look by the <select>, however deep they are in it; a bar by the element that has it.
export function barHolder(name: string, parent: SelectorNode): SelectorNode {
  if (!name.startsWith("select-")) return parent;
  let up = parent;
  while (up.tagName !== "select" && up.parent !== undefined) up = up.parent;
  return up;
}
function wordOf(v: ParsedValue | undefined): string { return v !== undefined && (v.kind === "keyword" || v.kind === "string") ? v.value : ""; }
function markerRules(head: SelectorNode, said: CascadeValues): CascadeEntry[] {
  const shown = wordOf(said.get(C_DISPLAY)), look = wordOf(said.get(C_LIST_STYLE));
  if ((shown !== "" && shown !== "list-item") || look === "none") return declarationEntries("display:none");
  return isClosed(head.parent) ? [] : uaRules("summary-open");
}
// `said` is what the page says of the element that has the bar: with a background, a border or no `appearance`, the browser draws it plain.
export function barRules(name: string, holder: SelectorNode, said: CascadeValues, parent: ComputedStyle): CascadeEntry[] {
  if (name === MARKER) return markerRules(holder, said);
  for (const of of partRules) { const own = of(name, holder, said, parent); if (own !== undefined) return own; }
  const at = name.indexOf(" "), kind = name.slice(0, at), look = said.get(C_APPEARANCE), accent = said.get(C_ACCENT);
  let plain = look !== undefined && look.kind === "keyword" && look.value === "none";
  for (const id of [C_BACKGROUND_COLOR, C_BACKGROUND_IMAGE]) if (said.get(id) !== undefined) plain = true;
  for (const id of [C_BORDER_WIDTH, C_BORDER_STYLE, C_BORDER_COLOR, C_RADIUS]) for (let i = 0; i < 4; i++) if (said.get(id + i) !== undefined) plain = true;
  const color = plain || kind !== "progress" || accent === undefined || accent.kind !== "color" ? "" : `;background-image:linear-gradient(${accent.text},${accent.text})`;
  return declarationEntries(`${tagStyle(kind + (plain ? "-plain" : "-bar"))}background-size:${Number(name.slice(at + 1)) / 100}% 100%,100% 100%${color}`);
}
