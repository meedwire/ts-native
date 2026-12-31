// The rules of a stylesheet as a list of longhands, and which of them reach an element. The shorthands are split once, when
// the sheet is loaded; `var()` waits for the element.
import "native:string";
import { Map } from "native:map";
import { ntuiWebFilterList } from "../filter-spec";
import { ntuiWebMotionSplitSpaces } from "../motion-values";
import { INHERITED, UNSET, readEntries } from "./ready-sheet";
import type { Declaration, ParsedScalarValue, ParsedSelector, ParsedValue, SelectorComponent, SelectorNode, SelectorPart, StyleRule, Stylesheet } from "@meedwire/ts-native-ui-css";
import {
  SELECTOR_STATE_ACTIVE, SELECTOR_STATE_TAKES_FOCUS, SELECTOR_STATE_FOCUS_VISIBLE, SELECTOR_STATE_INTERACTION_MASK, VAR_PENDING_VALUE, boxItemsFromValue, evaluateMediaSignature, gapItemsFromValue, isCustomPropertyName, matchesSelector,
  mediaSignatureActive, matchesSelectorParts, parse, parseBorderComponents, parseClipPath, parseContent, parseDeclarationSet, resolveVarText, stateBitOf, tagStyle, TAG_STYLES,
  splitGrid, splitGridLines, splitGridTemplate,
} from "@meedwire/ts-native-ui-css";

// Longhands, by number. The four sides of a box are consecutive: top, right, bottom, left.
export const C_DISPLAY = 0, C_POSITION = 1, C_BOX_SIZING = 2, C_WIDTH = 3, C_HEIGHT = 4, C_MIN_WIDTH = 5, C_MIN_HEIGHT = 6, C_MAX_WIDTH = 7, C_MAX_HEIGHT = 8;
export const C_MARGIN = 9, C_PADDING = 13, C_BORDER_WIDTH = 17, C_BORDER_STYLE = 21, C_INSET = 25, C_ROW_GAP = 29, C_COLUMN_GAP = 30;
export const C_FLEX_GROW = 31, C_FLEX_SHRINK = 32, C_FLEX_BASIS = 33, C_FLEX_DIRECTION = 34, C_FLEX_WRAP = 35, C_ORDER = 36;
export const C_ALIGN_ITEMS = 37, C_ALIGN_SELF = 38, C_JUSTIFY_CONTENT = 39, C_ALIGN_CONTENT = 40, C_ASPECT_RATIO = 41;
export const C_FONT_SIZE = 42, C_FONT_FAMILY = 43, C_FONT_WEIGHT = 44, C_FONT_STYLE = 45, C_LINE_HEIGHT = 46, C_LETTER_SPACING = 47;
export const C_WHITE_SPACE = 48, C_TEXT_ALIGN = 49, C_TEXT_INDENT = 50, C_TEXT_TRANSFORM = 51, C_VERTICAL_ALIGN = 52, C_OVERFLOW_X = 53, C_OVERFLOW_Y = 54;
export const C_TRANSFORM = 55, C_APPEARANCE = 56, C_ANIMATION_NAME = 57, C_ANIMATION_DURATION = 58, C_ANIMATION_DELAY = 59, C_ANIMATION_TIMING = 60;
export const C_ANIMATION_COUNT = 61, C_ANIMATION_DIRECTION = 62, C_ANIMATION_FILL = 63, C_ANIMATION_STATE = 64;
export const C_BACKGROUND_COLOR = 65, C_BACKGROUND_IMAGE = 66, C_BORDER_COLOR = 67, C_RADIUS = 71, C_COLOR = 75, C_OPACITY = 76, C_BOX_SHADOW = 77;
export const C_DECORATION = 78, C_DECORATION_COLOR = 79, C_VISIBILITY = 80, C_Z_INDEX = 81, C_OBJECT_FIT = 82, C_POINTER_EVENTS = 83;
export const C_ACCENT = 84, C_TRANSFORM_ORIGIN = 85;
// What few elements have: a style keeps it in a record apart.
export const C_OUTLINE_WIDTH = 86, C_OUTLINE_STYLE = 87, C_OUTLINE_COLOR = 88, C_OUTLINE_OFFSET = 89, C_CARET = 90, C_OBJECT_POSITION = 91, C_BAR_COLOR = 92, C_BAR_WIDTH = 93;
export const C_SNAP_TYPE = 94, C_SNAP_ALIGN = 95, C_SCROLL_PADDING = 96, C_SCROLL_MARGIN = 100;
export const C_TRANSITION = 104, C_TRANSITION_DURATION = 105, C_TRANSITION_TIMING = 106, C_TRANSITION_DELAY = 107;
// The templates of a grid and the lines of its items, as they were written.
export const C_GRID_COLUMNS = 108, C_GRID_ROWS = 109, C_GRID_AREAS = 110, C_GRID_AUTO_COLUMNS = 111, C_GRID_AUTO_ROWS = 112, C_GRID_FLOW = 113;
export const C_GRID_ROW_START = 114, C_GRID_COLUMN_START = 115, C_GRID_ROW_END = 116, C_GRID_COLUMN_END = 117, C_JUSTIFY_ITEMS = 118, C_JUSTIFY_SELF = 119;
export const C_TRANSLATE = 120, C_ROTATE = 121, C_SCALE = 122, C_TEXT_OVERFLOW = 123, C_LINE_CLAMP = 124, C_FONT_NUMERIC = 125;
export const C_BACKGROUND_POSITION = 126, C_BACKGROUND_SIZE = 127, C_BACKGROUND_REPEAT = 128, C_BACKGROUND_ORIGIN = 129, C_BACKGROUND_CLIP = 130;
export const C_TEXT_SHADOW = 131;
export const C_OVERFLOW_WRAP = 132, C_WORD_BREAK = 133;
// The color of `::placeholder`: the parser of the sheet gives it to the field itself.
export const C_HINT = 134;
export const C_FILTER = 135, C_BACKDROP = 136;
// Of the lines of a text: a style keeps them in S_LINED.
export const C_DECORATION_STYLE = 137, C_DECORATION_THICK = 138, C_UNDERLINE_OFFSET = 139;
// Of `::before` and `::after`.
export const C_CONTENT = 140;
export const C_CLIP_PATH = 141;
// The type of the marker of a list item and, further on, whether it is inside the line. A <summary> only reads whether it is `none`.
export const C_LIST_STYLE = 142, C_FIELD_SIZING = 143, C_TOUCH_ACTION = 144;
export const C_BACKGROUND_X = 145, C_BACKGROUND_Y = 146, C_TEXT_ALIGN_LAST = 147;
export const C_OVERSCROLL_X = 148, C_OVERSCROLL_Y = 149;
export const C_FONT_LIGATURES = 150, C_FONT_FEATURES = 151;
// Of a table, all inherited but the layout.
export const C_SPACING = 152, C_COLLAPSE = 153, C_TABLE_LAYOUT = 154, C_CAPTION_SIDE = 155, C_EMPTY_CELLS = 156;
export const C_LIST_POSITION = 157;
export const C_COUNT = 158;

const cascadeNames: string[] = [
  "display", "position", "box-sizing", "width", "height", "min-width", "min-height", "max-width", "max-height",
  "margin-top", "margin-right", "margin-bottom", "margin-left", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-top-style", "border-right-style", "border-bottom-style", "border-left-style", "top", "right", "bottom", "left", "row-gap", "column-gap",
  "flex-grow", "flex-shrink", "flex-basis", "flex-direction", "flex-wrap", "order",
  "align-items", "align-self", "justify-content", "align-content", "aspect-ratio",
  "font-size", "font-family", "font-weight", "font-style", "line-height", "letter-spacing",
  "white-space", "text-align", "text-indent", "text-transform", "vertical-align", "overflow-x", "overflow-y",
  "transform", "appearance", "animation-name", "animation-duration", "animation-delay", "animation-timing-function",
  "animation-iteration-count", "animation-direction", "animation-fill-mode", "animation-play-state",
  "background-color", "background-image", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
  "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius", "color", "opacity", "box-shadow",
  "text-decoration-line", "text-decoration-color", "visibility", "z-index", "object-fit", "pointer-events", "accent-color", "transform-origin",
  "outline-width", "outline-style", "outline-color", "outline-offset", "caret-color", "object-position", "scrollbar-color", "scrollbar-width",
  "scroll-snap-type", "scroll-snap-align", "scroll-padding-top", "scroll-padding-right", "scroll-padding-bottom", "scroll-padding-left",
  "scroll-margin-top", "scroll-margin-right", "scroll-margin-bottom", "scroll-margin-left",
  "transition-property", "transition-duration", "transition-timing-function", "transition-delay",
  "grid-template-columns", "grid-template-rows", "grid-template-areas", "grid-auto-columns", "grid-auto-rows", "grid-auto-flow",
  "grid-row-start", "grid-column-start", "grid-row-end", "grid-column-end", "justify-items", "justify-self",
  "translate", "rotate", "scale", "text-overflow", "-webkit-line-clamp", "font-variant-numeric",
  "background-position", "background-size", "background-repeat", "background-origin", "background-clip", "text-shadow", "overflow-wrap", "word-break", "-hint-color", "filter", "backdrop-filter",
  "text-decoration-style", "text-decoration-thickness", "text-underline-offset", "content", "clip-path", "list-style-type", "field-sizing", "touch-action", "background-position-x", "background-position-y", "text-align-last", "overscroll-behavior-x", "overscroll-behavior-y", "font-variant-ligatures", "font-feature-settings",
  "border-spacing", "border-collapse", "table-layout", "caption-side", "empty-cells", "list-style-position",
];
const cascadeIds = new Map<string, number>();
for (let i = 0; i < cascadeNames.length; i++) cascadeIds.set(cascadeNames[i]!, i);
cascadeIds.set("word-wrap", C_OVERFLOW_WRAP);
cascadeIds.set("-webkit-font-feature-settings", C_FONT_FEATURES);

// A value of one longhand, or a declaration that still has `var()` (id -1), or a custom property (id -2).
export interface CascadeEntry {
  id: number;
  value: ParsedValue;
  name: string;
  raw: string;
  important: boolean;
  // Of one with `var()`: what it said the last time, and in which environment. It depends on nothing else.
  said?: CascadeEntry[];
  saidIn?: number;
}
export interface CascadeRule {
  rule: StyleRule;
  // Not there until the rule matches something.
  entries: CascadeEntry[] | undefined;
  // Whether there is a custom property and something important among them.
  names: boolean;
  strong: boolean;
}
// One selector of a rule, in the bucket of the id, class or tag its last part requires.
interface CascadeSelector { selector: ParsedSelector; rule: CascadeRule; }
export interface CascadeSheet {
  source: Stylesheet;
  buckets: Map<string, CascadeSelector[]>;
  // The ids selectors name.
  ids: Map<string, boolean>;
  // The beginnings of selectors, up to a part that reads the place of the element among its siblings or whether it is empty.
  // Two elements alike in everything else have the same style if the same ones match them.
  placed: SelectorPart[][];
  // Which of them end in an id, class or tag, and which of them can match an element, by all it has of those.
  placedOf: Map<string, SelectorPart[][]>;
  placedFor: Map<string, SelectorPart[][]>;
  // The classes that they read of the elements around, "" for anything else.
  around: Map<string, boolean>;
  // Whether some of them read what the ones before it are, and not only how many: `a + b`, `a ~ b`, `:nth-of-type()`, `:nth-child(2 of .a)`.
  siblings: boolean;
  // Whether some of them read how many elements their parent has: `:last-child`. Only then they are counted before they are written.
  counts: boolean;
  // The states of an element that change something for the ones after it.
  beside: number;
  // Whether some rule has a transition.
  turns: boolean;
  // The states of a person's touch or focus that rules read, by the id, class or tag of the element they are read of (".", "#" or "*").
  states: Map<string, number>;
  // The rules of inline styles, by their text: two elements with the same style share a class.
  inline: Map<string, string>;
  // What asks for a `::before` or an `::after`.
  makes: Maker[];
  width: number;
  height: number;
  // Whether the person asks for dark.
  dark: boolean;
}

// `unset` leaves a longhand as if nobody had said it: inherited, or the initial value. For what is inherited `initial` is a value like any other, and
// `inherit` is one only for what is not.
const C_ALL = -3;
function generalWord(v: ParsedValue): string {
  if (v.kind !== "keyword" && v.kind !== "string") return "";
  const word = v.value;
  return word === "unset" || word === "initial" || word === "revert" || word === "revert-layer" || word === "inherit" ? word : "";
}
const zeroPixels: ParsedValue = { kind: "length", value: 0, unit: "px", numberValue: 0, unitText: "px" };
const startValues = new Map<number, ParsedValue>();
startValues.set(C_COLOR, { kind: "color", r: 0, g: 0, b: 0, a: 1, text: "#000000ff" });
startValues.set(C_FONT_SIZE, { kind: "length", value: 16, unit: "px", numberValue: 16, unitText: "px" });
startValues.set(C_FONT_WEIGHT, { kind: "keyword", value: "normal" });
startValues.set(C_FONT_STYLE, { kind: "keyword", value: "normal" });
startValues.set(C_FONT_NUMERIC, { kind: "keyword", value: "normal" });
startValues.set(C_LINE_HEIGHT, { kind: "keyword", value: "normal" });
startValues.set(C_LETTER_SPACING, zeroPixels);
startValues.set(C_WHITE_SPACE, { kind: "keyword", value: "normal" });
startValues.set(C_TEXT_ALIGN, { kind: "keyword", value: "start" });
startValues.set(C_TEXT_INDENT, zeroPixels);
startValues.set(C_TEXT_TRANSFORM, { kind: "keyword", value: "none" });
startValues.set(C_VISIBILITY, { kind: "keyword", value: "visible" });
startValues.set(C_POINTER_EVENTS, { kind: "keyword", value: "auto" });
startValues.set(C_CARET, { kind: "keyword", value: "auto" });
startValues.set(C_SPACING, zeroPixels);
startValues.set(C_COLLAPSE, { kind: "keyword", value: "separate" });
startValues.set(C_CAPTION_SIDE, { kind: "keyword", value: "top" });
startValues.set(C_EMPTY_CELLS, { kind: "keyword", value: "show" });

// What is inherited has one here; with UNSET, what `initial` says is what there is with no rule at all.
for (const id of [C_FONT_FAMILY, C_TEXT_SHADOW, C_OVERFLOW_WRAP, C_WORD_BREAK, C_BAR_COLOR, C_UNDERLINE_OFFSET]) startValues.set(id, UNSET);
function sayWord(id: number, word: string): ParsedValue {
  const start = startValues.get(id);
  return word === "initial" ? start ?? UNSET : word === "inherit" && start === undefined ? INHERITED : UNSET;
}
function pushEntry(out: CascadeEntry[], id: number, value: ParsedValue, important: boolean): void {
  const word = generalWord(value);
  // What `::placeholder` inherits is the color of the field, and that is where its rule is.
  if (id === C_HINT && (word === "inherit" || word === "unset")) { out.push({ id, value: { kind: "keyword", value: "currentcolor" }, name: "", raw: "", important }); return; }
  out.push({ id, value: word === "" ? value : sayWord(id, word), name: "", raw: "", important });
}
function pushSides(out: CascadeEntry[], first: number, value: ParsedValue, important: boolean): void {
  const items = boxItemsFromValue(value);
  if (items === undefined) return;
  for (let i = 0; i < 4; i++) {
    const item = items[i];
    if (item !== undefined) pushEntry(out, first + i, item, important);
  }
}
const zeroWidth: ParsedScalarValue = { kind: "length", value: 0, unit: "px", numberValue: 0, unitText: "px" };
const mediumWidth: ParsedScalarValue = { kind: "length", value: 3, unit: "px", numberValue: 3, unitText: "px" };
const noneWord: ParsedScalarValue = { kind: "keyword", value: "none" };
const inkWord: ParsedScalarValue = { kind: "keyword", value: "currentcolor" }, autoWord: ParsedScalarValue = { kind: "keyword", value: "auto" };

function pushBorder(out: CascadeEntry[], side: number, raw: string, important: boolean): void {
  const parts = parseBorderComponents(raw), width = parts.width ?? mediumWidth, style = parts.style ?? noneWord, color = parts.color ?? inkWord;
  for (let i = side < 0 ? 0 : side; i < (side < 0 ? 4 : side + 1); i++) {
    pushEntry(out, C_BORDER_WIDTH + i, width, important);
    pushEntry(out, C_BORDER_STYLE + i, style, important);
    pushEntry(out, C_BORDER_COLOR + i, color, important);
  }
}
// `auto` is the line the browser draws around what has the focus.
function pushOutline(out: CascadeEntry[], raw: string, important: boolean): void {
  const words = raw.split(" "), auto = words.includes("auto"), parts = parseBorderComponents(auto ? words.filter((word) => word !== "auto").join(" ") : raw);
  pushEntry(out, C_OUTLINE_WIDTH, parts.width ?? mediumWidth, important);
  pushEntry(out, C_OUTLINE_STYLE, auto ? autoWord : parts.style ?? noneWord, important);
  pushEntry(out, C_OUTLINE_COLOR, parts.color ?? inkWord, important);
}
// Four corners from one to four values. Of an elliptical radius only the horizontal half is read.
function pushCorners(out: CascadeEntry[], value: ParsedValue, important: boolean): void {
  if (value.kind !== "list") { for (let i = 0; i < 4; i++) pushEntry(out, C_RADIUS + i, value, important); return; }
  let count = 0;
  while (count < value.items.length && count < 4 && value.items[count]?.kind !== "keyword") count += 1;
  for (let i = 0; i < 4 && count > 0; i++) pushEntry(out, C_RADIUS + i, value.items[i < count ? i : i === 3 && count > 1 ? 1 : i - 2 < 0 ? 0 : i - 2] ?? zeroWidth, important);
}
// The shorthands the parser derives again after the written declarations. Those are split here, in the order they were written.
function splitHere(name: string): boolean {
  return name.startsWith("border") || name.startsWith("outline") || name.startsWith("scroll-") || name === "margin" || name === "padding" || name === "gap" || name.startsWith("overflow");
}

function pushWord(out: CascadeEntry[], id: number, value: string, important: boolean): void { pushEntry(out, id, { kind: "string", value }, important); }
// `list-style`: the type and the position, in any order; what it does not say is what there is without it.
function pushListStyle(out: CascadeEntry[], words: string, important: boolean): void {
  let type = "disc", position = "outside";
  for (const word of words.split(" ")) {
    if (word === "inside" || word === "outside") position = word;
    else if (word.length > 0) type = word;
  }
  pushWord(out, C_LIST_STYLE, type, important);
  pushWord(out, C_LIST_POSITION, position, important);
}
function pushLines(out: CascadeEntry[], name: string, raw: string, important: boolean): void {
  const lines = splitGridLines(raw, name === "grid-area" ? 4 : 2);
  if (lines === undefined) return;
  const first = name === "grid-column" ? C_GRID_COLUMN_START : C_GRID_ROW_START, step = name === "grid-area" ? 1 : 2;
  for (let i = 0; i < lines.length; i++) pushWord(out, first + i * step, lines[i]!, important);
}
// The longhands of a shorthand, found by name: `border-color` has the sides in the middle, the others begin with the name.
const otherParts = new Map<string, string[]>();
otherParts.set("font", ["font-size", "font-family", "font-weight", "font-style", "line-height", "font-variant-numeric", "font-variant-ligatures", "font-feature-settings"]);
otherParts.set("gap", ["row-gap", "column-gap"]);
otherParts.set("flex", ["flex-grow", "flex-shrink", "flex-basis"]);
otherParts.set("flex-flow", ["flex-direction", "flex-wrap"]);
otherParts.set("place-content", ["align-content", "justify-content"]);
otherParts.set("place-items", ["align-items", "justify-items"]);
otherParts.set("place-self", ["align-self", "justify-self"]);
otherParts.set("grid-area", ["grid-row-start", "grid-column-start", "grid-row-end", "grid-column-end"]);
const foundParts = new Map<string, number[]>();
function partsOf(name: string): number[] {
  const found = foundParts.get(name);
  if (found !== undefined) return found;
  const list = otherParts.get(name), dash = name.lastIndexOf("-"), end = name.slice(dash), sided = name === "border-width" || name === "border-style" || name === "border-color" || name === "border-radius";
  const out: number[] = [];
  for (let i = 0; i < cascadeNames.length; i++) {
    const one = cascadeNames[i]!;
    if (list !== undefined ? list.includes(one) : sided ? one.startsWith("border-") && one.endsWith(end) : one.startsWith(name + "-") && i < C_SPACING) out.push(i);
  }
  foundParts.set(name, out);
  return out;
}
// `translate`, `rotate` and `scale` as a step of `transform`.
export function transformStep(name: string, raw: string): string {
  const text = raw.trim().toLowerCase();
  if (text === "none" || text === "unset" || text === "initial" || text === "inherit" || text.startsWith(name + "(")) return text;
  const words = ntuiWebMotionSplitSpaces(text);
  if (name === "rotate") return "rotate(" + (words[words.length - 1] ?? "0deg") + ")";
  if (name === "translate") return "translate(" + words.slice(0, 2).join(", ") + ")";
  return "scale(" + words.slice(0, 2).map((word) => word.endsWith("%") ? "" + Number(word.slice(0, word.length - 1)) / 100 : word).join(", ") + ")";
}
// The steps of an element, in the order CSS Transforms 2 gives them.
export function transformText(v: CascadeValues): string {
  const last = v.get(C_TRANSFORM), own = last !== undefined && last.kind === "string" ? last.value : "";
  if (v.get(C_TRANSLATE) === undefined && v.get(C_ROTATE) === undefined && v.get(C_SCALE) === undefined) return own;
  let out = "";
  for (const id of [C_TRANSLATE, C_ROTATE, C_SCALE]) { const step = v.get(id); if (step !== undefined && step.kind === "string" && step.value !== "none") out += step.value + " "; }
  return own === "" || own === "none" ? out.trim() : out + own;
}
function pushDeclaration(out: CascadeEntry[], d: Declaration, derived: boolean): void {
  const name = d.property, value = d.value;
  if (isCustomPropertyName(name)) { out.push({ id: -2, value, name, raw: d.rawValue, important: d.important }); return; }
  if (value.kind === "keyword" && value.value === VAR_PENDING_VALUE) { out.push({ id: -1, value, name, raw: d.rawValue, important: d.important }); return; }
  if (derived && splitHere(name)) return;
  if (name === "all") { if (generalWord(value) !== "") out.push({ id: C_ALL, value, name: "", raw: "", important: d.important }); return; }
  const id = cascadeIds.get(name);
  if (id === C_TRANSLATE || id === C_ROTATE || id === C_SCALE) { pushWord(out, id, transformStep(name, d.rawValue), d.important); return; }
  // One that is not understood says nothing, and the one before it stays.
  if (id === C_FILTER || id === C_BACKDROP) { if (generalWord(value) !== "") pushEntry(out, id, value, d.important); else if (ntuiWebFilterList(d.rawValue) !== undefined) pushWord(out, id, d.rawValue, d.important); return; }
  if (id === C_CLIP_PATH) { if (generalWord(value) !== "" || (value.kind === "keyword" && value.value === "none")) pushEntry(out, id, value, d.important); else if (parseClipPath(d.rawValue) !== undefined) pushWord(out, id, d.rawValue, d.important); return; }
  if (id === C_CONTENT || id === C_BACKGROUND_IMAGE || id === C_BOX_SHADOW || id === C_TRANSFORM || id === C_TRANSFORM_ORIGIN || id === C_OBJECT_POSITION || (id !== undefined && ((id >= C_TRANSITION && id < C_TEXT_OVERFLOW) || (id >= C_BACKGROUND_POSITION && id <= C_TEXT_SHADOW) || id === C_BACKGROUND_X || id === C_BACKGROUND_Y))) {
    pushEntry(out, id, { kind: "string", value: d.rawValue }, d.important);
    // The position of both axes says each of them again.
    if (id === C_BACKGROUND_POSITION) { pushEntry(out, C_BACKGROUND_X, { kind: "string", value: "" }, d.important); pushEntry(out, C_BACKGROUND_Y, { kind: "string", value: "" }, d.important); }
    return;
  }
  if (id !== undefined) { pushEntry(out, id, value, d.important); return; }
  const word = d.rawValue.trim().toLowerCase();
  if (word === "unset" || word === "initial" || word === "revert" || word === "revert-layer" || word === "inherit") {
    for (const part of partsOf(name)) pushEntry(out, part, { kind: "keyword", value: word }, d.important);
    return;
  }
  if (name === "list-style") pushListStyle(out, word, d.important);
  else if (name === "margin") pushSides(out, C_MARGIN, value, d.important);
  else if (name === "padding") pushSides(out, C_PADDING, value, d.important);
  else if (name === "border-width") pushSides(out, C_BORDER_WIDTH, value, d.important);
  else if (name === "border-style") pushSides(out, C_BORDER_STYLE, value, d.important);
  else if (name === "border-color") pushSides(out, C_BORDER_COLOR, value, d.important);
  else if (name === "border-radius") pushCorners(out, value, d.important);
  else if (name === "border") pushBorder(out, -1, d.rawValue, d.important);
  else if (name === "border-top") pushBorder(out, 0, d.rawValue, d.important);
  else if (name === "border-right") pushBorder(out, 1, d.rawValue, d.important);
  else if (name === "border-bottom") pushBorder(out, 2, d.rawValue, d.important);
  else if (name === "outline") pushOutline(out, d.rawValue, d.important);
  else if (name === "scroll-padding") pushSides(out, C_SCROLL_PADDING, value, d.important);
  else if (name === "scroll-margin") pushSides(out, C_SCROLL_MARGIN, value, d.important);
  else if (name === "border-left") pushBorder(out, 3, d.rawValue, d.important);
  else if (name === "gap" || name === "overflow") {
    const pair = gapItemsFromValue(value);
    if (pair === undefined) return;
    pushEntry(out, name === "gap" ? C_ROW_GAP : C_OVERFLOW_X, pair[0] ?? zeroWidth, d.important);
    pushEntry(out, name === "gap" ? C_COLUMN_GAP : C_OVERFLOW_Y, pair[1] ?? zeroWidth, d.important);
  } else if (name === "place-content" || name === "place-items" || name === "place-self") {
    const words = d.rawValue.toLowerCase().split(" ").filter((word) => word.length > 0 && word !== "first" && word !== "safe" && word !== "unsafe"), first = words[0] ?? "normal";
    pushWord(out, name === "place-content" ? C_ALIGN_CONTENT : name === "place-items" ? C_ALIGN_ITEMS : C_ALIGN_SELF, first, d.important);
    pushWord(out, name === "place-content" ? C_JUSTIFY_CONTENT : name === "place-items" ? C_JUSTIFY_ITEMS : C_JUSTIFY_SELF, words[1] ?? first, d.important);
  } else if (name === "grid-row" || name === "grid-column" || name === "grid-area") pushLines(out, name, d.rawValue, d.important);
  else if (name === "grid" || name === "grid-template") {
    const parts = name === "grid" ? splitGrid(d.rawValue) : splitGridTemplate(d.rawValue);
    if (parts === undefined) return;
    pushWord(out, C_GRID_ROWS, parts.rows, d.important);
    pushWord(out, C_GRID_COLUMNS, parts.columns, d.important);
    pushWord(out, C_GRID_AREAS, parts.areas, d.important);
    if (name === "grid-template") return;
    pushWord(out, C_GRID_AUTO_ROWS, parts.autoRows, d.important);
    pushWord(out, C_GRID_AUTO_COLUMNS, parts.autoColumns, d.important);
    pushWord(out, C_GRID_FLOW, parts.flow, d.important);
  }
}
function entriesOf(declarations: Declaration[], authored: number): CascadeEntry[] {
  const out: CascadeEntry[] = [];
  for (let i = 0; i < declarations.length; i++) {
    const d = declarations[i];
    if (d !== undefined) pushDeclaration(out, d, i >= authored);
  }
  return out;
}

// The entries of one declaration that was parsed on its own.
export function declarationEntries(text: string): CascadeEntry[] {
  const { declarations, authoredCount } = parseDeclarationSet(text);
  return entriesOf(declarations, authoredCount);
}

// What a rule says, read the first time it matches something: a screen uses few of the rules of an app.
export function entriesFor(rule: CascadeRule): CascadeEntry[] {
  let entries = rule.entries;
  if (entries === undefined) {
    const { ready, at, body } = rule.rule;
    entries = ready === undefined ? declarationEntries(body) : readEntries(ready, at);
    rule.entries = entries;
    for (const entry of entries) { if (entry.id === -2) rule.names = true; if (entry.important) rule.strong = true; }
  }
  return entries;
}

function readsPlace(part: SelectorPart): boolean {
  if (part.combinator === "adjacent" || part.combinator === "general") return true;
  for (const component of part.components) {
    if (component.type === "pseudo-class" && (component.pseudoState === "empty" || component.pseudoState.endsWith("-child"))) return true;
    for (const inner of component.group) for (const p of inner) if (readsPlace(p)) return true;
  }
  return false;
}
function readsSiblings(part: SelectorPart): boolean {
  if (part.combinator === "adjacent" || part.combinator === "general") return true;
  for (const component of part.components) {
    if (component.type === "pseudo-class" && component.pseudoState.endsWith("-child") && (component.group.length > 0 || component.value !== component.pseudoState)) return true;
    for (const inner of component.group) for (const p of inner) if (readsSiblings(p)) return true;
  }
  return false;
}
function readsCount(part: SelectorPart): boolean {
  for (const component of part.components) {
    if (component.type === "pseudo-class" && (component.pseudoState === "last-child" || component.pseudoState === "only-child" || component.pseudoState === "nth-last-child")) return true;
    for (const inner of component.group) for (const p of inner) if (readsCount(p)) return true;
  }
  return false;
}
// A rule that gives `content` to a box that an element makes: whether the box is the one after its children, whether it has words, and what the
// element is by its tag, id, classes and attributes. The rest of the selector comes and goes, and the box is there without showing.
export interface Maker { after: boolean; words: boolean; part: SelectorPart }
export const M_BEFORE = 1, M_AFTER = 2, M_WORDS = 4;
// What is behind a modal <dialog>. It is there without `content`.
export const BACKDROP = "::backdrop";
export const isMadeName = (tagName: string): boolean => tagName.charCodeAt(0) === 58;
function noteMaker(sheet: CascadeSheet, name: string, parts: SelectorPart[], rule: CascadeRule): void {
  let words = false, makes = false;
  for (const entry of entriesFor(rule)) {
    const varied = entry.id === -1 && entry.name === "content", content = entry.id === C_CONTENT && entry.value.kind === "string" ? parseContent(entry.value.value) : undefined;
    if (!varied && content === undefined) continue;
    makes = true;
    if (varied || content?.some((text) => text !== "=") === true) words = true;
  }
  const own = parts[parts.length - 2];
  if (!makes || own === undefined) return;
  sheet.makes.push({ after: name === "::after", words, part: { combinator: "none", components: own.components.filter((c) => !c.negated && c.type !== "pseudo-class" && c.type !== "group") } });
}
// Which boxes an element may make, as M_BEFORE and M_AFTER, with M_WORDS if one has a text.
export function makesOf(sheet: CascadeSheet, node: SelectorNode): number {
  let bits = 0;
  for (const { after, words, part } of sheet.makes) if (part.components.length === 0 || matchesSelectorParts([part], node)) bits |= (after ? M_AFTER : M_BEFORE) | (words ? M_WORDS : 0);
  return bits;
}
// The states of the elements a selector looks at to choose one after them.
function statesRead(parts: SelectorPart[]): number {
  let bits = 0;
  for (const part of parts) for (const component of part.components) {
    if (component.type === "pseudo-class") bits |= stateBitOf(component.pseudoState);
    for (const inner of component.group) bits |= statesRead(inner);
  }
  return bits;
}
function statesBeside(parts: SelectorPart[]): number {
  let bits = 0;
  for (let i = 0; i < parts.length; i++) {
    if (parts[i]!.combinator === "adjacent" || parts[i]!.combinator === "general") bits |= statesRead(parts.slice(0, i));
    for (const component of parts[i]!.components) for (const inner of component.group) bits |= statesBeside(inner) | (component.type === "pseudo-class" ? statesRead(inner) : 0);
  }
  return bits;
}
function collectIds(out: Map<string, boolean>, parts: SelectorPart[]): void {
  for (const part of parts) {
    for (const component of part.components) {
      if (component.type === "id") out.set(component.value, true);
      if (component.type === "attribute" && component.value === "id") out.set("*", true);
      for (const inner of component.group) collectIds(out, inner);
    }
  }
}
function stateBit(component: SelectorComponent): number {
  if (component.type !== "pseudo-class") return 0;
  return stateBitOf(component.pseudoState) & SELECTOR_STATE_INTERACTION_MASK;
}
function collectStates(out: Map<string, number>, parts: SelectorPart[]): void {
  for (const part of parts) {
    let bits = 0;
    for (const component of part.components) {
      bits |= stateBit(component);
      for (const inner of component.group) {
        for (const p of inner) for (const c of p.components) bits |= stateBit(c);
        collectStates(out, inner);
      }
    }
    if (bits === 0) continue;
    const name = nameOf(part.components);
    out.set(name, (out.get(name) ?? 0) | bits);
  }
}
// The states that change something for an element, or for what is inside it.
export function statesOf(sheet: CascadeSheet, node: SelectorNode): number {
  if (isMadeName(node.tagName)) return 0;
  // The browser itself draws a line around what has the focus, and a link that is pressed in red.
  const states = sheet.states, own = node.tagName === "input" || node.tagName === "textarea" || node.defaultsName === "summary" || ((node.stateBits ?? 0) & SELECTOR_STATE_TAKES_FOCUS) !== 0 ? SELECTOR_STATE_FOCUS_VISIBLE : node.defaultsName === "a-link" ? SELECTOR_STATE_ACTIVE | SELECTOR_STATE_FOCUS_VISIBLE : 0;
  if (states.size === 0) return own;
  let bits = own | (states.get("*") ?? 0) | (states.get(node.tagName) ?? 0) | (node.id.length > 0 ? states.get("#" + node.id) ?? 0 : 0);
  for (const name of node.className.split(" ")) if (name.length > 0) bits |= states.get("." + name) ?? 0;
  return bits;
}
function bucketOf(selector: ParsedSelector): string {
  let last: SelectorComponent[] = [];
  for (const part of selector.parts) last = part.components;
  return nameOf(last);
}
function nameOf(components: SelectorComponent[]): string {
  let tag = "*";
  for (const component of components) {
    if (component.negated) continue;
    if (component.type === "id") return "#" + component.value;
    if (component.type === "class") return "." + component.value;
    if (component.type === "tag") tag = component.value;
  }
  return tag;
}
export function loadSheet(source: Stylesheet, width: number, height: number, dark = false): CascadeSheet {
  const sheet: CascadeSheet = { source, buckets: new Map<string, CascadeSelector[]>(), ids: new Map<string, boolean>(), placed: [], placedOf: new Map<string, SelectorPart[][]>(), placedFor: new Map<string, SelectorPart[][]>(), around: new Map<string, boolean>(), siblings: false, counts: false, beside: 0, turns: false, states: new Map<string, number>(), inline: new Map<string, string>(), makes: [], width, height, dark };
  addRules(sheet, source, 0, 0);
  return sheet;
}
// The class for an inline style, whose rules are written for the class INLINE. An inline style wins over any selector.
export const INLINE = "ntui-inline";
export function inlineClass(sheet: CascadeSheet, css: string): string {
  const known = sheet.inline.get(css);
  if (known !== undefined) return known;
  const name = "ntui-inline-style-" + sheet.inline.size;
  sheet.inline.set(css, name);
  addRules(sheet, parse(css.split(INLINE).join(name)), 1000000 * sheet.inline.size, 1000000);
  return name;
}
function addRules(sheet: CascadeSheet, source: Stylesheet, first: number, lift: number): void {
  const { buckets, ids, placed, states, width, height, dark } = sheet, media = evaluateMediaSignature(source.mediaConditions, { width, height, colorScheme: dark ? "dark" : "light" });
  if (source.moves) sheet.turns = true;
  for (const rule of source.rules) {
    if (rule.mediaId >= 0 && !mediaSignatureActive(media, rule.mediaId)) continue;
    rule.order += first;
    const loaded: CascadeRule = { rule, entries: undefined, names: false, strong: false };
    for (const selector of rule.selectors) {
      // A layer weighs less than anything that comes after it, or that is in none.
      selector.specificity += lift + rule.layer * 10000000;
      const name = bucketOf(selector), bucket = buckets.get(name);
      if (bucket === undefined) buckets.set(name, [{ selector, rule: loaded }]); else bucket.push({ selector, rule: loaded });
      collectIds(ids, selector.parts);
      if (isMadeName(name) && name !== BACKDROP) noteMaker(sheet, name, selector.parts, loaded);
      collectStates(states, selector.parts);
      sheet.beside |= statesBeside(selector.parts);
      for (let i = 0; i < selector.parts.length; i++) if (readsPlace(selector.parts[i]!)) {
        const parts = selector.parts.slice(0, i + 1), end = nameOf(selector.parts[i]!.components), known = sheet.placedOf.get(end);
        placed.push(parts);
        if (readsSiblings(selector.parts[i]!)) sheet.siblings = true;
        if (readsCount(selector.parts[i]!)) sheet.counts = true;
        if (known === undefined) sheet.placedOf.set(end, [parts]); else known.push(parts);
        sheet.placedFor.clear();
        for (let j = 0; j < i; j++) for (const c of selector.parts[j]!.components) if (c.type !== "universal") sheet.around.set(c.type === "class" ? c.value : "", true);
      }
    }
  }
}

// The rules that match, from the weakest to the strongest.
export function matchedRules(sheet: CascadeSheet, node: SelectorNode): CascadeRule[] {
  const out: CascadeRule[] = [], weights: number[] = [];
  const read = (name: string): void => {
    const bucket = sheet.buckets.get(name);
    if (bucket === undefined) return;
    for (const { selector, rule } of bucket) {
      if (!matchesSelector(selector, node)) continue;
      const weight = selector.specificity, known = out.indexOf(rule);
      if (known >= 0) {
        if ((weights[known] ?? 0) >= weight) continue;
        out.splice(known, 1);
        weights.splice(known, 1);
      }
      let at = out.length;
      while (at > 0 && ((weights[at - 1] ?? 0) > weight || ((weights[at - 1] ?? 0) === weight && (out[at - 1]?.rule.order ?? 0) > rule.rule.order))) at -= 1;
      out.push(rule);
      weights.push(weight);
      for (let i = out.length - 1; i > at; i--) { out[i] = out[i - 1]!; weights[i] = weights[i - 1]!; }
      out[at] = rule;
      weights[at] = weight;
    }
  };
  if (isMadeName(node.tagName)) { read(node.tagName); return out; }
  read("*");
  read(node.tagName.toLowerCase());
  if (node.id.length > 0) read("#" + node.id);
  const names: string[] = [];
  let start = 0;
  for (let i = 0; i <= node.className.length; i++) {
    if (i < node.className.length && node.className.charCodeAt(i) > 32) continue;
    if (i > start) {
      const name = node.className.slice(start, i);
      if (!names.includes(name)) { names.push(name); read("." + name); }
    }
    start = i + 1;
  }
  return out;
}

// The ones of `sheet.placed` that can match an element wherever it is: for most elements none.
export function placedFor(sheet: CascadeSheet, node: SelectorNode): SelectorPart[][] {
  const id = node.id.length > 0 && sheet.ids.has(node.id) ? node.id : "", key = node.tagName + "#" + id + "." + node.className, known = sheet.placedFor.get(key);
  if (known !== undefined) return known;
  const out: SelectorPart[][] = [], names: string[] = ["*", node.tagName.toLowerCase()];
  if (id.length > 0) names.push("#" + id);
  for (const name of node.className.split(" ")) if (name.length > 0 && !names.includes("." + name)) names.push("." + name);
  for (const name of names) for (const parts of sheet.placedOf.get(name) ?? []) out.push(parts);
  sheet.placedFor.set(key, out);
  return out;
}
// Which of those match, as bits; -1 = more than a number holds. Two elements with the same tag, id and classes have the same ones.
export function placeBits(sheet: CascadeSheet, node: SelectorNode): number {
  const placed = placedFor(sheet, node), states = sheet.states;
  if (placed.length === 0) return 0;
  const state = node.stateBits ?? 0;
  if (states.size === 0) return placed.length > 50 ? -1 : placedBits(placed, node);
  // Elements that are alike without a state have to be alike with it too.
  if (placed.length > 25) return -1;
  return placedBits(placed, { ...node, stateBits: state & ~SELECTOR_STATE_INTERACTION_MASK }) * 33554432 + placedBits(placed, { ...node, stateBits: state | SELECTOR_STATE_INTERACTION_MASK });
}
function placedBits(placed: SelectorPart[][], node: SelectorNode): number {
  let bits = 0, weight = 1;
  for (const parts of placed) {
    if (matchesSelectorParts(parts, node)) bits += weight;
    weight *= 2;
  }
  return bits;
}

// Whether everything in `a` has the same place in `b`, for these rules: they are the same but for classes no such rule reads around.
export function sameAround(sheet: CascadeSheet, a: SelectorNode, b: SelectorNode): boolean {
  const around = sheet.around;
  if (around.size === 0) return true;
  if (around.has("")) return false;
  let p: SelectorNode | undefined = a, q: SelectorNode | undefined = b;
  while (p !== q) {
    if (p === undefined || q === undefined) return false;
    if (p.className !== q.className) {
      const before = p.className.split(" "), after = q.className.split(" ");
      for (const name of before) if (after.indexOf(name) < 0 && around.has(name)) return false;
      for (const name of after) if (before.indexOf(name) < 0 && around.has(name)) return false;
    }
    p = p.parent;
    q = q.parent;
  }
  return true;
}

const uaEntries = new Map<string, CascadeEntry[]>();
// Puts in the sheet of the browser the rules that only some apps need, once.
export function addDefaults(styles: readonly string[]): void {
  if (TAG_STYLES.includes(styles[0]!)) return;
  for (const said of styles) TAG_STYLES.push(said);
  uaEntries.clear();
}
export function uaRules(name: string): CascadeEntry[] {
  let entries = uaEntries.get(name);
  if (entries === undefined) { entries = declarationEntries(tagStyle(name)); uaEntries.set(name, entries); }
  return entries;
}

// What a declaration with `var()` is in an element, by its text: most elements of an app read the same few values.
const resolvedDeclarations = new Map<string, CascadeEntry[]>();
let resolvedCount = 0;
function resolvedEntries(entry: CascadeEntry, env: number): CascadeEntry[] {
  if (entry.said !== undefined && entry.saidIn === env) return entry.said;
  const out = resolvedText(entry, env);
  entry.said = out;
  entry.saidIn = env;
  return out;
}
function resolvedText(entry: CascadeEntry, env: number): CascadeEntry[] {
  const text = entry.name + ": " + (resolveVarText(entry.raw, env) ?? "unset"), known = resolvedDeclarations.get(text);
  if (known !== undefined) return known;
  // An animated custom property makes a new text at each instant.
  if (resolvedCount >= 2048) { resolvedDeclarations.clear(); resolvedCount = 0; }
  const entries = declarationEntries(text);
  resolvedDeclarations.set(text, entries);
  resolvedCount += 1;
  return entries;
}

// The value of each longhand of an element. An absent one is inherited or initial.
export class CascadeValues {
  values: (ParsedValue | undefined)[] = [];
  // Whether there is one of those few elements have.
  rare = false;
  // Whether one is taken from the parent (INHERITED).
  takes = false;
  constructor() { for (let i = 0; i < C_COUNT; i++) this.values.push(undefined); }
  get(id: number): ParsedValue | undefined { return this.values[id]; }
  clear(): void { this.rare = false; this.takes = false; for (let i = 0; i < C_COUNT; i++) this.values[i] = undefined; }
  private say(id: number, value: ParsedValue): void {
    if (value === INHERITED) this.takes = true;
    this.values[id] = value === UNSET ? undefined : value;
  }
  put(entries: CascadeEntry[], important: boolean, env: number): void {
    for (const entry of entries) {
      if (entry.important !== important || entry.id === -2) continue;
      if ((entry.id >= C_OUTLINE_WIDTH && entry.id < C_DECORATION_STYLE) || entry.id === C_CLIP_PATH || entry.id === C_TOUCH_ACTION || entry.id === C_OVERSCROLL_X || entry.id === C_OVERSCROLL_Y) this.rare = true;
      if (entry.id >= 0) { this.say(entry.id, entry.value); continue; }
      if (entry.id === C_ALL) {
        const word = generalWord(entry.value);
        if (word === "inherit") this.rare = true;
        for (let i = 0; i < C_COUNT; i++) this.say(i, sayWord(i, word));
        continue;
      }
      this.put(resolvedEntries(entry, env), false, env);
    }
  }
}
export function putRules(out: CascadeValues, matched: CascadeRule[], env: number): void {
  for (const rule of matched) out.put(entriesFor(rule), false, env);
  putImportant(out, matched, env);
}
// What is important goes before what an animation says; in a layer, over what is in a later one or in none.
export function putImportant(out: CascadeValues, matched: CascadeRule[], env: number): void {
  let last = 0, any = false;
  for (const { rule, strong } of matched) if (strong) { any = true; if (rule.layer < last) last = rule.layer; }
  if (any) for (let layer = 0; layer >= last; layer--) for (const rule of matched) if (rule.strong && rule.rule.layer === layer) out.put(entriesFor(rule), true, env);
}
// The custom properties of an element, the strongest last.
export function customEntries(matched: CascadeRule[], names: string[], raws: string[]): void {
  for (let pass = 0; pass < 2; pass++) {
    for (const rule of matched) {
      const entries = entriesFor(rule);
      if (rule.names) for (const entry of entries) {
        if (entry.id !== -2 || entry.important !== (pass === 1)) continue;
        const at = names.indexOf(entry.name);
        if (at < 0) { names.push(entry.name); raws.push(entry.raw); } else raws[at] = entry.raw;
      }
    }
  }
}
