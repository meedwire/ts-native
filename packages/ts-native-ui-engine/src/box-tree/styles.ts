// From the cascade to a record of the style table. One record serves every element that reaches the same rules under the
// same parent style, so an element costs a number, not a set of properties.
import "native:string";
import { Map } from "native:map";
import { mem } from "native:mem";
import type { UIElement } from "@meedwire/ts-native-ui";
import type { ParsedScalarValue, ParsedValue, SelectorAttribute, SelectorNode } from "@meedwire/ts-native-ui-css";
import { MATH_ABS, MATH_ROUND, SELECTOR_STATE_ACTIVE, SELECTOR_STATE_CHECKED, SELECTOR_STATE_DISABLED, SELECTOR_STATE_ENABLED, SELECTOR_STATE_OWN_DISABLED, SELECTOR_STATE_TAKES_FOCUS, SELECTOR_STATE_FOCUS_VISIBLE, SELECTOR_STATE_OPEN, evaluateMathValue, extendCustomEnv, parseClipPath, parseContent, internMathProgram, mathProgramCode, mathProgramHasPercent, mathProgramText, parseGridAreas, parseGridLine, parseGridTracks, parseValue, splitSpaceTopLevel, splitTopLevel, type GridAreas, type GridTrack, type GridTrackList, PAN_X, PAN_Y, touchPans } from "@meedwire/ts-native-ui-css";
import { WORD_FACE, tabularFace, fontFaceMetrics, hasFontFamily, resolveFontFaceIdStyled } from "../text/faces";
import { BOX_BORDER, BOX_PADDING, FIT_GIVEN, FIT_INSIDE, FIT_OVER, REPEATS, REPEATS_NOT, addBackground, knownBackground, type BackgroundLayer } from "./backgrounds";
import { HOLE, filePicture, pictures } from "./pictures";
import { letterHeight } from "./ink";
import { iconWords, letterWidth, readyFace } from "./text";
import {
  C_GRID_AREAS, C_GRID_AUTO_COLUMNS, C_GRID_AUTO_ROWS, C_GRID_COLUMNS, C_GRID_COLUMN_END, C_GRID_COLUMN_START, C_GRID_FLOW, C_GRID_ROWS, C_GRID_ROW_END, C_GRID_ROW_START, C_JUSTIFY_ITEMS, C_JUSTIFY_SELF,
  C_ALIGN_CONTENT, C_ALIGN_ITEMS, C_ALIGN_SELF, C_APPEARANCE, C_ASPECT_RATIO, C_BORDER_STYLE, C_BORDER_WIDTH, C_BOX_SIZING, C_COLUMN_GAP, C_DISPLAY, C_FLEX_BASIS,
  C_FLEX_DIRECTION, C_FLEX_GROW, C_FLEX_SHRINK, C_FLEX_WRAP, C_FONT_FAMILY, C_FONT_FEATURES, C_FONT_LIGATURES, C_FONT_NUMERIC, C_FONT_SIZE, C_FONT_STYLE, C_FONT_WEIGHT, C_HEIGHT, C_INSET, C_JUSTIFY_CONTENT,
  C_LETTER_SPACING, C_LINE_HEIGHT, C_MARGIN, C_MAX_HEIGHT, C_MAX_WIDTH, C_MIN_HEIGHT, C_MIN_WIDTH, C_ORDER, C_OVERFLOW_X, C_OVERFLOW_Y, C_PADDING, C_POSITION,
  C_BACKGROUND_CLIP, C_BACKGROUND_ORIGIN, C_BACKGROUND_X, C_BACKGROUND_Y, C_BACKGROUND_POSITION, C_BACKGROUND_REPEAT, C_BACKGROUND_SIZE, C_BACKGROUND_COLOR, C_BACKGROUND_IMAGE, C_BORDER_COLOR, C_BOX_SHADOW, C_TEXT_SHADOW, C_COLOR, C_DECORATION, C_DECORATION_COLOR, C_DECORATION_STYLE, C_DECORATION_THICK, C_UNDERLINE_OFFSET, C_OPACITY, C_POINTER_EVENTS, C_RADIUS,
  C_BACKDROP, C_FILTER, C_LINE_CLAMP, C_TEXT_OVERFLOW, C_ACCENT, C_OBJECT_FIT, C_TRANSFORM, C_TRANSFORM_ORIGIN, C_VISIBILITY, C_Z_INDEX, C_ROW_GAP, C_TEXT_ALIGN, C_TEXT_ALIGN_LAST, C_TEXT_INDENT, C_TEXT_TRANSFORM, C_OVERFLOW_WRAP, C_WORD_BREAK, transformText, C_VERTICAL_ALIGN, C_WHITE_SPACE, C_WIDTH,
  C_TRANSITION, C_TRANSITION_DELAY, C_TRANSITION_DURATION, C_TRANSITION_TIMING, C_BAR_COLOR, C_BAR_WIDTH, C_CARET, C_HINT, C_OBJECT_POSITION, C_OUTLINE_COLOR, C_OUTLINE_OFFSET, C_OUTLINE_STYLE, C_OUTLINE_WIDTH, C_SCROLL_MARGIN, C_SCROLL_PADDING, C_SNAP_ALIGN, C_SNAP_TYPE,
  C_CLIP_PATH, C_CONTENT, C_FIELD_SIZING, C_TOUCH_ACTION, C_OVERSCROLL_X, C_OVERSCROLL_Y, BACKDROP, M_AFTER, M_BEFORE, M_WORDS, isMadeName, makesOf, CascadeValues, customEntries, matchedRules, placeBits, putImportant, putRules, statesOf, uaRules, type CascadeEntry, type CascadeRule, type CascadeSheet,
} from "./cascade";
import { BAR, LIST_DISC, barHolder, barRules, isClosed } from "./gauge";
import { INHERITED } from "./ready-sheet";
import { CIRCLE, FARTHEST, INSET, NEAREST, SHAPE, shapeKeys, shapeTable } from "./shapes";
import { putAnimations, clock, layered, sampleTrack, track, type Clock, trackOpacity, type Track } from "./keyframes";
import { ntuiWebFilterText } from "../filter-spec";
import { addFilters, filterBits } from "./filters";
import { BLACK, addGlows, addGradient, addShadows, addTransform, colorOf, hexOf, noteBehind, noteReach, reliefOf, rgba } from "./looks";
import { SAYS_COLOR, SAYS_LINE, SAYS_SEEN, SAYS_SHUT, SAYS_SIZE, SAYS_SPACING, turnsOf, type Turn } from "./transitions";
import {
  A_JUSTIFY_SELF, F_GRID, GRID, GRID_AREA_COLUMNS, GRID_AREA_ROWS, GRID_AT, GRID_AUTO, GRID_COLUMNS, GRID_COUNT, GRID_FIRST, GRID_FIT, GRID_FLOW, GRID_JUSTIFY, GRID_REPEAT, GRID_ROWS,
  GRID_TRACK, GT_FR, GT_LIMIT, GT_MAX, GT_MIN, PLACE_BACK, PLACE_LINE, PLACE_PAST, PLACE_SHIFT, PLACE_SPAN, RARE_GRID, RARE_PLACE_X, RARE_PLACE_Y, gridTable, knownGrid, newGrid,
  A_AROUND, A_AUTO, A_BASELINE, A_BETWEEN, A_CENTER, A_CONTENT, A_END, A_EVENLY, A_ITEMS, A_JUSTIFY, A_RAISE, A_SAFE_END, A_SELF, A_START, A_STRETCH, A_TEXT, A_WHITE, AUTO, F_ABSOLUTE,
  F_ATOMIC, F_BOTTOM_BASELINE, F_CLIPS, F_COLUMN, F_FIXED, F_FLEX, F_HOLDS_ABSOLUTE, F_HOLDS_FIXED, F_INLINE, F_MIDDLE, F_NONE, F_NOWRAP, F_PERCENT_EDGES, F_PLAIN_ITEM, F_PLAIN_LINE, F_RATIO_BORDER,
  S_BOTTOM, S_LEFT, S_RIGHT, F_RELATIVE, F_REVERSE, F_ROOT, F_STICKY, F_WRAP, F_WRAP_REVERSE, MAX_CONTENT, MIN_CONTENT, O_ABS, O_ADD, O_CLAMP, O_DIVIDE, O_LENGTH, O_MAX, O_MIN, O_MULTIPLY,
  O_NUMBER, O_ROUND, O_SUBTRACT, PX, R_BASELINE, R_BOTTOM, R_LENGTH, R_MIDDLE, R_SUB, R_SUPER, R_TEXT_BOTTOM, R_TEXT_TOP, R_TOP, S_ALIGN, S_ASCENT, S_BASIS, S_BT, S_COLUMN_GAP,
  S_DESCENT, S_DOWN, S_FACE, S_FLAGS, S_GROW, S_H, S_INDENT, S_IT, S_LINE, S_MAX_H, S_MAX_W, S_MIN_H, S_MIN_W, S_MT, S_ORDER, S_RAISE, S_RATIO, S_ROW_GAP, S_SHRINK,
  S_SIZE, S_SPACING, S_SPLIT, S_TOP, S_UP, S_W, S_X_HALF, STYLE,
  HAS_SHAPE_AT, L_SHAPED, L_BEHIND, L_BORDER, L_CHECK, L_DASH_AT, L_DOT, L_FILL, L_GHOST, L_GRADIENT, L_GROUP, L_HIDDEN, L_LAYER, L_MOVED, L_OVAL, L_OVERLINE, L_ROUND, L_SHADOW, L_SIDES, L_STRIKE, L_UNDERLINE, S_FILL, S_GRADIENT, S_INK,
  S_LINES, S_MARK, S_OPACITY, S_PAINT, S_RADII, S_FILTER, S_GLOW, S_SHADOW, S_TRANSFORM, S_Z,
  addExpression, addOperation, besideSides, lengthWord, sumWord, newStyle, resolveFixed, styleTable, wordPercent, F_TALL_APART,
  F_PAN_X, F_PAN_Y, FIT_CONTAIN, FIT_COVER, FIT_DOWN, FIT_FILL, FIT_NONE, L_PICTURE, S_FIT, S_LINED, LINED_ZERO, S_IB, S_IL, S_IR, S_PICTURE, field, HAS_AT, HAS_BAR, HAS_CARET, HAS_KEEPS_X, HAS_KEEPS_Y, HAS_PAIRS_AT, L_OUTLINE, RARE, RARE_ALIGN, RARE_AT_X, RARE_AT_Y, RARE_AUTO, RARE_BAR, RARE_CARET, RARE_HAS, RARE_LINE, RARE_MARGINS,
  CLAMP_LINES, CLAMP_WIDE, F_CUTS, F_KEEPS, F_LINE_NORMAL, F_YIELDS, RARE_CLAMP, RARE_NATURAL, RARE_TALL, RARE_TOUCH, FINE, rareOf, RARE_OFFSET, RARE_PADS, RARE_SNAP, RARE_THUMB, RARE_TRACK, RARE_WIDTH, S_RARE, newRare, rareTable, resolve, whole,
} from "./tables";
import { CUT_ALL, CUT_ANY, CUT_WORD, WHITE_KIND, WHITE_NORMAL, WHITE_PRE, WHITE_PRE_LINE, WHITE_PRE_WRAP } from "./text";

const LINE_NORMAL = 0, LINE_FACTOR = 1, LINE_PIXELS = 2;
export const CASE_NONE = 0, CASE_UPPER = 1, CASE_LOWER = 2, CASE_CAPITAL = 3;
// What `list-style` says, in the apps that have a list (`ordinals.ts`).
export type ListStyle = (values: CascadeValues, parent: number) => number;
let listStyle: ListStyle | undefined;
export function setListStyle(by: ListStyle): void { listStyle = by; }
// How the browser draws a <select>, its options and a <datalist> (`select.ts`). NAMED is the name of the rules of a state; STATES are those it
// draws of an element, -1 for another; BOX says 1 for what has no box and 2 for what is over the page.
export type StateName = (name: string, state: number) => string;
export type DrawnStates = (tag: string, bits: number) => number;
export type StateBox = (tag: string, state: number) => number;
let stateName: StateName | undefined, stateDrawn: DrawnStates | undefined, stateBox: StateBox | undefined;
export function setDrawnLists(named: StateName, states: DrawnStates, box: StateBox): void { stateName = named; stateDrawn = states; stateBox = box; }

// The color of the hint of a field when no sheet says one.
const HINT_INK = rgba(117, 117, 117, 1);

// What children inherit, and the number of the record. Sizes are in px.
export interface ComputedStyle {
  id: number;
  fontSize: number;
  family: string;
  weight: number;
  italic: string;
  tabular: boolean;
  // What it says of ligatures (`icon-words.ts`).
  ligatures: number;
  face: number;
  lineKind: number;
  lineValue: number;
  line: number;
  letterSpacing: number;
  white: number;
  overflowWrap: number;
  wordBreak: number;
  nowrap: boolean;
  // `text-align`: 0 start, 1 center, 2 end, 3 justify. `text-align-last`: 0 `auto`, else one more than those.
  align: number;
  alignLast: number;
  indent: number;
  letterCase: number;
  // `list-style`, which is inherited: one of the LIST_ types, and LIST_INSIDE.
  listStyle: number;
  // The same in an element that is a list item, or -1 in one that is not.
  item: number;
  ink: number;
  // The lines under, over and through the text (L_MARKS), and their color.
  marks: number;
  markInk: number;
  // As in S_LINED, the offset apart: it is inherited, and the rest goes with the line.
  lined: number;
  under: number;
  // Its `text-shadow`, and the size of the font where it was said.
  glow: string;
  glowSize: number;
  unseen: boolean;
  ghost: boolean;
  // The colors of the caret and of the scroll bars, when they are not the usual ones.
  caret: number | undefined;
  thumb: number | undefined;
  tray: number;
  // Its record of what few styles have, 0 = none.
  rare: number;
  env: number;
  // Whether children are items of a flex container or of a grid, and the record of a bare text inside (0 = not made yet).
  flex: boolean;
  grid: GridTemplate | undefined;
  column: boolean;
  hidden: boolean;
  // Out of the flow.
  outside: boolean;
  textStyle: number;
  // The records of the paragraphs of a textarea, and of those of its hint.
  lineStyle: number;
  lineHintStyle: number;
  // The text of an empty field.
  hintStyle: number;
  hintInk: number;
  // As a flex item: 1 in a row, 2 in a column, and whether it is stretched across.
  axis: number;
  stretched: boolean;
  // `field-sizing: content`: a field is as large as what it shows.
  grows: boolean;
  // Whether a rule says the width or the height.
  wide: boolean;
  tall: boolean;
  // The instant after which its animation no longer moves, 0 = it has none.
  until: number;
  // What of it an animation changes, if that is all it does, and the `transform-origin` it turns around.
  track: Track | undefined;
  origin: string;
  clock: Clock | undefined;
  // What takes time when it changes, and what says of its transform and its shadows; SAYS: what of the text it does not take from its parent.
  turns: Turn[] | undefined;
  turn: string;
  shadow: string;
  // Its filters, with every length in px.
  filter: string;
  backdrop: string;
  says: number;
  pictures: PictureStyle[];
  // What the boxes of a table inherit, for the ones inside of one.
  table: TableStyle | undefined;
}
// The px between the cells, the color under the ones of a row, whether the text goes to the left because someone said so, where a caption goes and
// whether the cells share their borders.
export interface TableStyle { across: number; along: number; fill: number; left: boolean; below: boolean; shared: boolean }
// How the boxes of a table take their style, in the apps that have one: before the text and the box are read, and after.
export interface PartStyles { styleOf(e: UIElement, c: ComputedStyle): number; spans(s: number, across: number, along: number): void; before(c: ComputedStyle, v: CascadeValues, parent: ComputedStyle): void; after(s: number, c: ComputedStyle, v: CascadeValues, parent: ComputedStyle, display: string, item: boolean): void }
let parts: PartStyles | undefined;
export function setParts(styles: PartStyles): void { parts = styles; }
// The style of an element that is no picture: a cell and a column have one more for the columns and the rows they go over.
export function partStyle(e: UIElement, c: ComputedStyle): number { return parts === undefined ? c.id : parts.styleOf(e, c); }
// That of the page itself.
export function firstStyle(): ComputedStyle {
  return {
    id: 0, fontSize: 16, family: "", weight: 400, italic: "normal", tabular: false, ligatures: 0, face: 0, lineKind: LINE_NORMAL, lineValue: 0, line: 0, letterSpacing: 0,
    white: WHITE_NORMAL, overflowWrap: 0, wordBreak: 0, nowrap: false, align: 0, alignLast: 0, indent: 0, letterCase: CASE_NONE, listStyle: LIST_DISC, item: -1, ink: BLACK, marks: 0, markInk: BLACK, lined: 0,
    under: 0, glow: "", glowSize: 0, unseen: false, ghost: false, caret: undefined, thumb: undefined, tray: 0, rare: 0, env: 0, flex: false, grid: undefined,
    column: false, hidden: false, outside: false, textStyle: 0, lineStyle: 0, lineHintStyle: 0, hintStyle: 0, hintInk: HINT_INK, axis: 0, stretched: false, grows: false, wide: false, tall: false, until: 0,
    track: undefined, origin: "", clock: undefined, turns: undefined, turn: "", shadow: "", filter: "", backdrop: "", says: 0, pictures: [], table: undefined,
  };
}
// A record of a style for one picture: its size comes from it. HINT: the size in the attributes of the element, 0 = none. RARE: its own record of what few styles have, 0 = none.
export interface PictureStyle { id: number; picture: number; hintW: number; hintH: number; rare: number }

export interface StyleViewport { width: number; height: number; rootFontSize: number; time: number; }

// The names and the numbers of the lines of a grid, for its items.
interface GridTemplate { columns: GridTrackList; rows: GridTrackList; areas: GridAreas }
// Written as numbers, which the compiler puts in the code: AUTO and FIT_CONTENT as words.
export const AUTO_WORD = -2147483648, FIT_WORD = -2147483642;
let boxFont = 16, boxView: StyleViewport = { width: 0, height: 0, rootFontSize: 16, time: 0 };

export function wordOf(v: ParsedValue | undefined): string { return v !== undefined && (v.kind === "keyword" || v.kind === "string") ? v.value : ""; }
function tabularDigits(v: ParsedValue): boolean {
  return v.kind === "list" ? v.items.some((item) => item.kind === "keyword" && item.value === "tabular-nums") : wordOf(v) === "tabular-nums";
}
function numberOf(v: ParsedValue | undefined, fallback: number): number {
  if (v === undefined) return fallback;
  return v.kind === "number" || v.kind === "length" ? v.value : fallback;
}

// The `0` of the font of the element, or of the one it inherits while its own size is being read.
let boxText: ComputedStyle | undefined = undefined;
function zeroWidth(): number {
  if (boxText === undefined) return boxFont / 2;
  readyFace(boxText.face);
  return letterWidth(boxText.face, 48, boxFont);
}
// `ex`: the height of the `x` of the same font, or half of its size before there is one.
function xHeight(): number { return boxText === undefined ? boxFont / 2 : letterHeight(boxText.face, boxFont); }
// `lh`: the height of a line of the same text.
function lineHeight(): number { return boxText === undefined ? boxFont * 1.2 : boxText.lineKind === LINE_PIXELS ? boxText.lineValue : lineOf(boxText); }
function lineOf(c: ComputedStyle): number {
  if (c.lineKind === LINE_FACTOR) return whole(whole(c.fontSize * PX) / PX * c.lineValue * PX) / PX;
  if (c.lineKind === LINE_PIXELS) return Math.round(c.lineValue * PX) / PX;
  const metrics = fontFaceMetrics(c.face), scale = c.fontSize / metrics.baseSize;
  return Math.round(metrics.ascent * scale) + Math.round(metrics.descent * scale) + Math.round(metrics.lineGap * scale);
}
function mathUses(index: number, unit: number): boolean {
  const code = mathProgramCode(index);
  for (let i = 3; i + 1 < code.length; i += 2) if (code[i] === unit) return true;
  return false;
}
// A length without percentages, in px. A percentage is of `base`.
export function pixelsOf(v: ParsedValue | undefined, base: number, fallback: number): number {
  if (v === undefined) return fallback;
  if (v.kind === "number") return v.value;
  if (v.kind !== "length") return fallback;
  const n = v.value, unit = v.unit, w = boxView.width, h = boxView.height;
  if (unit === "px" || unit === "") return n;
  if (unit === "%") return base * n / 100;
  if (unit === "em") return boxFont * n;
  if (unit === "rem") return boxView.rootFontSize * n;
  if (unit === "vw") return w * n / 100;
  if (unit === "vh") return h * n / 100;
  if (unit === "vmin") return (w < h ? w : h) * n / 100;
  if (unit === "vmax") return (w > h ? w : h) * n / 100;
  if (unit === "ch") return zeroWidth() * n;
  if (unit === "lh") return lineHeight() * n;
  if (unit === "ex") return xHeight() * n;
  if (unit === "calc") return mathAt(n, base);
  return fallback;
}

// The word of a length for the style table.
export function lengthOf(v: ParsedValue | undefined, fallback: number): number {
  if (v === undefined) return fallback;
  if (v.kind === "keyword") {
    if (v.value === "auto" || v.value === "none") return AUTO_WORD;
    if (v.value === "min-content") return lengthWord(MIN_CONTENT);
    if (v.value === "max-content") return lengthWord(MAX_CONTENT);
    if (v.value === "fit-content") return FIT_WORD;
    return fallback;
  }
  if (v.kind === "length") {
    if (v.unit === "%") return v.value === 0 ? 0 : sumWord(0, v.value);
    if (v.unit === "calc" && mathProgramHasPercent(v.value)) return mathOf(v.value);
  }
  return v.kind === "number" || v.kind === "length" ? lengthWord(pixelsOf(v, 0, 0) * PX) : fallback;
}
// The same for a size along the page: there a percentage of an unknown height is no length at all, not even 0% (`flex: 1` in a column).
export function tallOf(v: ParsedValue | undefined): number {
  return v !== undefined && v.kind === "length" && v.unit === "%" && v.value === 0 ? sumWord(0, 0) : lengthOf(v, AUTO_WORD);
}
// A value as a child takes it with `inherit`: the units of the font are of the font it was said in, and a percentage stays one.
function takenValue(v: ParsedScalarValue): ParsedScalarValue {
  if (v.kind !== "length" || v.unit === "%") return v;
  let value = pixelsOf(v, 0, 0), unit = "px";
  if (v.unit === "calc" && mathProgramHasPercent(v.value)) {
    const code = mathProgramCode(v.value).slice();
    for (let i = 3; i + 1 < code.length; i += 2) {
      const op = code[i] ?? 0, each = op === 4 ? boxFont : op === 17 ? zeroWidth() : op === 18 ? lineHeight() : op === 21 ? xHeight() : -1;
      if (each < 0) continue;
      code[i] = 2;
      code[i + 1] = each * (code[i + 1] ?? 0);
    }
    value = internMathProgram(mathProgramText(v.value) + " " + code.join(" "), code);
    unit = "calc";
  }
  return { kind: "length", value, unit, numberValue: value, unitText: unit };
}
// A program of the CSS parser. Sums and products by a number are one entry; `min`, `max` and `clamp` keep their operations.
function mathOf(index: number): number {
  const code = mathProgramCode(index);
  let linear = true;
  for (let i = 3; i + 1 < code.length; i += 2) { const op = code[i] ?? 0; if (op >= 14 && op !== 17) linear = false; }
  if (linear) {
    const zero = mathAt(index, 0);
    return sumWord(zero * PX, mathAt(index, 100) - zero);
  }
  // The percentages first: an operation refers to the word of a finished entry.
  const words: number[] = [];
  for (let i = 3; i + 1 < code.length; i += 2) if (code[i] === 3) words.push(addExpression(0, code[i + 1] ?? 0));
  const word = addExpression(0, 0);
  let next = 0;
  for (let i = 3; i + 1 < code.length; i += 2) {
    const op = code[i] ?? 0, n = code[i + 1] ?? 0;
    if (op === 1) addOperation(O_NUMBER, n);
    else if (op === 3) { addOperation(O_LENGTH, words[next] ?? 0); next += 1; }
    else if (op < 10 || op === 17 || op === 18 || op === 21) addOperation(O_LENGTH, lengthWord(pixelsOf({ kind: "length", value: n, unit: op === 17 ? "ch" : op === 18 ? "lh" : op === 21 ? "ex" : mathUnits[op] ?? "px", numberValue: n, unitText: "" }, 0, 0) * PX));
    else if (op < 14) addOperation(op === 10 ? O_ADD : op === 11 ? O_SUBTRACT : op === 12 ? O_MULTIPLY : O_DIVIDE, 0);
    else if (op === 16) addOperation(O_CLAMP, 0);
    else if (op === MATH_ROUND) addOperation(O_ROUND, n);
    else if (op === MATH_ABS) addOperation(O_ABS, 0);
    else for (let k = 1; k < n; k++) addOperation(op === 14 ? O_MIN : O_MAX, 0);
  }
  return word;
}
const mathUnits: string[] = ["", "", "px", "%", "em", "rem", "vw", "vh", "vmin", "vmax"];
function mathAt(index: number, base: number): number { return evaluateMathValue(index, base, boxFont, boxView.rootFontSize, boxView.width, boxView.height, mathUses(index, 17) ? zeroWidth() : 0, mathUses(index, 18) ? lineHeight() : 0, mathUses(index, 21) ? xHeight() : 0); }

function sumOf(a: number, b: number): number {
  if (a === AUTO_WORD || (a & 1) === 0 && a <= FIT_WORD) return a;
  if (b === 0) return a;
  if ((a & 1) === 0 && (b & 1) === 0) return a + b;
  const pa = wordPercent(a), pb = wordPercent(b);
  if (pa > -1e9 && pb > -1e9) return sumWord(resolveFixed(a) + resolveFixed(b), pa + pb);
  const word = addExpression(0, 0);
  addOperation(O_LENGTH, a);
  addOperation(O_LENGTH, b);
  addOperation(O_ADD, 0);
  return word;
}

function alignCode(word: string, fallback: number): number {
  if (word === "stretch" || word === "normal") return A_STRETCH;
  if (word === "flex-start" || word === "start" || word === "self-start" || word === "left") return A_START;
  if (word === "center") return A_CENTER;
  if (word === "flex-end" || word === "end" || word === "self-end" || word === "right") return A_END;
  if (word === "baseline" || word === "first baseline") return A_BASELINE;
  if (word === "auto") return A_AUTO;
  if (word === "space-between") return A_BETWEEN;
  if (word === "space-around") return A_AROUND;
  if (word === "space-evenly") return A_EVENLY;
  return fallback;
}
function raiseOf(v: ParsedValue | undefined): number {
  if (v === undefined) return R_BASELINE;
  if (v.kind === "length" || v.kind === "number") return R_LENGTH;
  const word = wordOf(v);
  if (word === "sub") return R_SUB;
  if (word === "super") return R_SUPER;
  if (word === "text-top") return R_TEXT_TOP;
  if (word === "text-bottom") return R_TEXT_BOTTOM;
  if (word === "middle") return R_MIDDLE;
  if (word === "top") return R_TOP;
  return word === "bottom" ? R_BOTTOM : R_BASELINE;
}
function sixtyFourths(px: number): number { return Math.floor(px * PX); }

function fontSizeOf(v: ParsedValue | undefined, parent: number): number {
  const word = wordOf(v);
  if (word === "smaller") return parent / 1.2;
  if (word === "larger") return parent * 1.2;
  if (word === "medium") return 16;
  if (word === "small") return 13;
  if (word === "x-small") return 10;
  if (word === "xx-small") return 9;
  if (word === "large") return 18;
  if (word === "x-large") return 24;
  if (word === "xx-large") return 32;
  boxFont = parent;
  return pixelsOf(v, parent, parent);
}
function weightOf(v: ParsedValue | undefined, parent: number): number {
  if (v === undefined) return parent;
  if (v.kind === "number") return v.value;
  const word = wordOf(v);
  if (word === "normal") return 400;
  if (word === "bold") return 700;
  if (word === "bolder") return parent < 350 ? 400 : parent < 550 ? 700 : 900;
  if (word === "lighter") return parent < 550 ? 100 : parent < 750 ? 400 : 700;
  return parent;
}
function familyOf(v: ParsedValue | undefined, parent: string): string {
  if (v === undefined || wordOf(v) === "inherit") return parent;
  if (v.kind !== "list") return wordOf(v);
  let out = "";
  for (const item of v.items) {
    out = wordOf(item);
    if (hasFontFamily(out)) break;
  }
  return out;
}

function inherit(out: ComputedStyle, parent: ComputedStyle): void {
  out.fontSize = parent.fontSize; out.family = parent.family; out.weight = parent.weight; out.italic = parent.italic; out.tabular = parent.tabular; out.ligatures = parent.ligatures; out.face = parent.face;
  out.lineKind = parent.lineKind; out.lineValue = parent.lineValue; out.line = parent.line; out.letterSpacing = parent.letterSpacing;
  out.white = parent.white; out.overflowWrap = parent.overflowWrap; out.wordBreak = parent.wordBreak; out.nowrap = parent.nowrap; out.align = parent.align; out.alignLast = parent.alignLast; out.indent = parent.indent; out.letterCase = parent.letterCase; out.listStyle = parent.listStyle; out.env = parent.env;
  out.ink = parent.ink; out.marks = parent.marks; out.markInk = parent.markInk; out.lined = parent.lined; out.under = parent.under; out.glow = parent.glow; out.glowSize = parent.glowSize; out.unseen = parent.unseen; out.ghost = parent.ghost;
  out.caret = parent.caret; out.thumb = parent.thumb; out.tray = parent.tray; out.table = parent.table;
}
function computeText(out: ComputedStyle, v: CascadeValues, parent: ComputedStyle): void {
  boxText = parent;
  out.fontSize = fontSizeOf(v.get(C_FONT_SIZE), parent.fontSize);
  boxFont = out.fontSize;
  boxText = out;
  out.weight = weightOf(v.get(C_FONT_WEIGHT), parent.weight);
  out.family = familyOf(v.get(C_FONT_FAMILY), parent.family);
  const italic = wordOf(v.get(C_FONT_STYLE));
  if (italic !== "" && italic !== "inherit") out.italic = italic;
  const digits = v.get(C_FONT_NUMERIC);
  if (digits !== undefined && wordOf(digits) !== "inherit") out.tabular = tabularDigits(digits);
  const face = resolveFontFaceIdStyled(out.family, out.weight, out.italic);
  out.face = out.tabular ? tabularFace(face) : face;
  const line = v.get(C_LINE_HEIGHT);
  if (line !== undefined) {
    if (line.kind === "number") { out.lineKind = LINE_FACTOR; out.lineValue = line.value; }
    else if (line.kind === "length") { out.lineKind = LINE_PIXELS; out.lineValue = pixelsOf(line, out.fontSize, 0); }
    else if (wordOf(line) === "normal") out.lineKind = LINE_NORMAL;
  }
  const spacing = v.get(C_LETTER_SPACING);
  if (spacing !== undefined) out.letterSpacing = pixelsOf(spacing, out.fontSize, 0);
  if (iconWords !== undefined) {
    out.ligatures = iconWords.ligatures(out.ligatures, v.get(C_FONT_LIGATURES), v.get(C_FONT_FEATURES));
    out.face = iconWords.faceOf(out.face, out.ligatures, out.letterSpacing);
  }
  const white = wordOf(v.get(C_WHITE_SPACE));
  if (white !== "" && white !== "inherit") {
    out.white = white === "pre" ? WHITE_PRE : white === "pre-wrap" || white === "break-spaces" ? WHITE_PRE_WRAP : white === "pre-line" ? WHITE_PRE_LINE : WHITE_NORMAL;
    out.nowrap = white === "nowrap" || white === "pre";
  }
  const cuts = wordOf(v.get(C_OVERFLOW_WRAP)), parts = wordOf(v.get(C_WORD_BREAK));
  if (cuts !== "" && cuts !== "inherit") out.overflowWrap = cuts === "break-word" ? CUT_WORD : cuts === "anywhere" ? CUT_ANY : 0;
  if (parts !== "" && parts !== "inherit") out.wordBreak = parts === "break-all" ? CUT_ALL : parts === "break-word" ? CUT_ANY : 0;
  out.white = (out.white & WHITE_KIND) | (out.nowrap ? 0 : out.wordBreak !== 0 ? out.wordBreak : out.overflowWrap);
  const align = wordOf(v.get(C_TEXT_ALIGN));
  if (align !== "" && align !== "inherit") out.align = alignOfText(align);
  const last = wordOf(v.get(C_TEXT_ALIGN_LAST));
  if (last !== "" && last !== "inherit") out.alignLast = last === "auto" ? 0 : alignOfText(last) + 1;
  const indent = v.get(C_TEXT_INDENT);
  if (indent !== undefined) out.indent = pixelsOf(indent, 0, 0);
  const letterCase = wordOf(v.get(C_TEXT_TRANSFORM));
  if (letterCase !== "" && letterCase !== "inherit") out.letterCase = letterCase === "uppercase" ? CASE_UPPER : letterCase === "lowercase" ? CASE_LOWER : letterCase === "capitalize" ? CASE_CAPITAL : CASE_NONE;
  if (listStyle !== undefined) out.listStyle = listStyle(v, parent.listStyle);
}

// The record of a box that only takes room, of its own: its height changes. Nothing, until it is written.
export function spacerStyle(): number {
  const id = newStyle(), s = styleTable + id * STYLE;
  writeAuto(s);
  mem.writeF32(s, S_SHRINK, 0);
  mem.writeF32(s, S_OPACITY, 1);
  mem.writeI32(s, S_H, 0);
  mem.writeI32(s, S_FLAGS, F_NONE);
  mem.writeI32(s, S_ALIGN, (A_AUTO << A_SELF) | (A_AUTO << A_JUSTIFY_SELF));
  return id;
}
// The part of a record that only depends on the text.
function writeText(s: number, c: ComputedStyle): void {
  const metrics = fontFaceMetrics(c.face), scale = c.fontSize / metrics.baseSize;
  const ascent = Math.round(metrics.ascent * scale), descent = Math.round(metrics.descent * scale);
  const line = lineOf(c), up = (ascent + Math.floor((line - ascent - descent) / 2)) * PX, tall = Math.round(line * PX);
  c.line = line;
  readyFace(c.face);
  mem.writeI32(s, S_FACE, c.face);
  mem.writeI32(s, S_SIZE, Math.round(c.fontSize * FINE));
  mem.writeI32(s, S_LINE, tall);
  mem.writeI32(s, S_UP, up);
  mem.writeI32(s, S_DOWN, tall - up);
  mem.writeI32(s, S_ASCENT, ascent * PX);
  mem.writeI32(s, S_DESCENT, descent * PX);
  mem.writeI32(s, S_X_HALF, sixtyFourths(c.fontSize * 0.2646));
  mem.writeI32(s, S_SPACING, Math.round(c.letterSpacing * FINE));
  mem.writeI32(s, S_INDENT, whole(c.indent * PX));
  mem.writeI32(s, S_INK, c.ink);
  mem.writeI32(s, S_MARK, c.markInk);
  mem.writeI32(s, S_LINED, c.marks === 0 ? 0 : c.lined | (c.under << 16));
  mem.writeI32(s, S_GLOW, addGlows(c.glow, c.ink, c.glowSize));
  mem.writeI32(s, S_PAINT, c.marks | (c.unseen ? L_HIDDEN : 0) | (c.ghost ? L_GHOST : 0));
  mem.writeF32(s, S_OPACITY, 1);
}
function writeAuto(s: number): void {
  mem.writeI32(s, S_W, AUTO_WORD); mem.writeI32(s, S_H, AUTO_WORD); mem.writeI32(s, S_BASIS, AUTO_WORD);
  mem.writeI32(s, S_MIN_W, AUTO_WORD); mem.writeI32(s, S_MAX_W, AUTO_WORD); mem.writeI32(s, S_MIN_H, AUTO_WORD); mem.writeI32(s, S_MAX_H, AUTO_WORD);
  for (let i = 0; i < 4; i++) mem.writeI32(s, S_TOP + i * 4, AUTO_WORD);
  mem.writeF32(s, S_SHRINK, 1);
}

// The record of a bare text inside `c`: an inline box without edges, or an item when `c` is a flex container.
export function bareTextStyle(c: ComputedStyle): number {
  if (c.textStyle !== 0) return c.textStyle;
  c.textStyle = newStyle();
  const s = styleTable + c.textStyle * STYLE;
  writeAuto(s);
  writeText(s, c);
  mem.writeI32(s, S_FLAGS, ((c.says & SAYS_SHUT) !== 0 ? F_NONE : 0) | (c.flex ? F_ROOT | F_PLAIN_ITEM : F_INLINE) | (c.nowrap ? F_NOWRAP : 0) | (c.lineKind === LINE_NORMAL ? F_LINE_NORMAL : 0));
  mem.writeI32(s, S_ALIGN, (A_AUTO << A_SELF) | (A_AUTO << A_JUSTIFY_SELF) | (textAlignBits(c) << A_TEXT) | (c.white << A_WHITE));
  return c.textStyle;
}

// The record of one paragraph of a textarea: a block of its own, so that a change lays out only it.
export function lineTextStyle(c: ComputedStyle): number {
  if (c.lineStyle !== 0) return c.lineStyle;
  c.lineStyle = newStyle();
  const s = styleTable + c.lineStyle * STYLE;
  mem.copy(s, styleTable + bareTextStyle(c) * STYLE, STYLE);
  mem.writeI32(s, S_FLAGS, mem.readI32(s, S_FLAGS) & ~(F_INLINE | F_ROOT | F_PLAIN_ITEM));
  // A field places its caret by the letters alone: its lines are not stretched.
  mem.writeI32(s, S_ALIGN, (mem.readI32(s, S_ALIGN) & ~(15 << A_TEXT)) | (unstretched(textAlignBits(c)) << A_TEXT));
  return c.lineStyle;
}
export function lineHintTextStyle(c: ComputedStyle): number {
  if (c.lineHintStyle !== 0) return c.lineHintStyle;
  c.lineHintStyle = newStyle();
  const s = styleTable + c.lineHintStyle * STYLE;
  mem.copy(s, styleTable + lineTextStyle(c) * STYLE, STYLE);
  mem.writeI32(s, S_INK, c.hintInk);
  return c.lineHintStyle;
}

// The text a field shows while it is empty.
export function hintTextStyle(c: ComputedStyle): number {
  if (c.hintStyle !== 0) return c.hintStyle;
  const from = bareTextStyle(c);
  c.hintStyle = newStyle();
  mem.copy(styleTable + c.hintStyle * STYLE, styleTable + from * STYLE, STYLE);
  mem.writeI32(styleTable, c.hintStyle * STYLE + S_INK, c.hintInk);
  return c.hintStyle;
}

// The style of an element that shows a picture. NATURAL: the size of the picture in px, 0 = not known yet.
export function pictureStyle(c: ComputedStyle, picture: number, naturalW: number, naturalH: number, hintW: number, hintH: number): number {
  for (const known of c.pictures) if (known.picture === picture && known.hintW === hintW && known.hintH === hintH) return known.id;
  const made: PictureStyle = { id: newStyle(), picture, hintW, hintH, rare: 0 };
  c.pictures.push(made);
  writePictureStyle(c, made, naturalW, naturalH);
  return made.id;
}
// The `picture` of the variant that has the size of a textarea: HINTW is its `cols`, HINTH its `rows`.
export const AREA = -2;
// And the one of what goes over many columns (HINTW) or rows (HINTH) of a table.
export const SPANS = -3;
const AREA_BAR = 16;
// Writes the styles of the pictures of `c` again, after `c`.
export function pictureStylesAgain(c: ComputedStyle): void { for (const known of c.pictures) writePictureStyle(c, known, known.picture < 0 ? 0 : pictures[known.picture]!.width, known.picture < 0 ? 0 : pictures[known.picture]!.height); }
function writePictureStyle(c: ComputedStyle, to: PictureStyle, naturalW: number, naturalH: number): void {
  const s = styleTable + to.id * STYLE;
  mem.copy(s, styleTable + c.id * STYLE, STYLE);
  if (to.picture === AREA) { writeAreaSize(s, c, to); return; }
  if (to.picture === SPANS) { if (parts !== undefined) parts.spans(s, to.hintW, to.hintH); return; }
  mem.writeI32(s, S_PICTURE, to.picture);
  mem.writeI32(s, S_PAINT, mem.readI32(s, S_PAINT) | L_PICTURE);
  if (to.picture !== HOLE) writeNatural(s, c, to, naturalW, naturalH, to.hintW, to.hintH, pictures[to.picture]!.sized);
}
// A picture whose size is known now: its styles are written again, also those of the elements in MOVING, that have their own. Returns their numbers.
export function pictureKnown(picture: number, naturalW: number, naturalH: number, moving: ComputedStyle[]): number[] {
  const out: number[] = [];
  const write = (style: ComputedStyle): void => {
    for (const known of style.pictures) {
      if (known.picture !== picture || out.indexOf(known.id) >= 0) continue;
      writePictureStyle(style, known, naturalW, naturalH);
      out.push(known.id);
    }
  };
  for (const kind of kindList) write(kind.style);
  for (const style of moving) write(style);
  return out;
}
// The first picture of a style has the record of the style, and each one after it its own: they have other sizes.
function ensureRare(s: number, c: ComputedStyle, of: PictureStyle | undefined): void {
  const from = mem.readI32(s, S_RARE), own = of !== undefined && c.pictures[0] !== of ? of : undefined;
  if (own === undefined && from !== 0) return;
  let id = own === undefined ? c.rare : own.rare;
  if (id === 0) {
    id = newRare();
    if (own === undefined) c.rare = id; else own.rare = id;
  }
  const to = rareTable + id * RARE;
  if (from !== 0) mem.copy(to, rareOf(s), RARE); else mem.fill(to, 0, RARE);
  mem.writeI32(s, S_RARE, id);
}
// Twenty letters, as Chrome counts them: an "x", or its whole pixels if that is more, and what the ascent of the font is over one.
function fieldWidth(face: number, size: number, ascent: number): number {
  const x = letterWidth(face, 120, size), letter = Math.max(x, Math.round(x));
  return Math.round(Math.ceil(letter * 20) + ascent - letter);
}
// `cols` letters wide and `rows` lines high, unless CSS says otherwise or the size follows the content.
function writeAreaSize(s: number, c: ComputedStyle, of: PictureStyle): void {
  const flags = mem.readI32(s, S_FLAGS), axis = c.axis, stretched = c.stretched, freeW = mem.readI32(s, S_W) === AUTO_WORD, freeH = mem.readI32(s, S_H) === AUTO_WORD;
  if (c.grows) {
    // `field-sizing: content`: as wide as what is written asks, in a block too.
    if (freeW && !(axis === 2 && stretched)) { mem.writeI32(s, S_FLAGS, flags | F_ROOT); mem.writeI32(s, S_W, FIT_WORD); }
    return;
  }
  const x = letterWidth(c.face, 120, c.fontSize), letter = Math.max(x, Math.round(x));
  // As Chrome sizes it: a box that may scroll down also has the width of a scroll bar, whether or not it shows one.
  const wide = (Math.ceil(letter * of.hintW) + ((flags & F_PAN_Y) !== 0 ? AREA_BAR : 0)) * PX, tall = mem.readI32(s, S_LINE) * of.hintH;
  const fillsW = freeW && (axis === 3 || (axis === 2 && stretched) || (c.outside && heldBy(s, S_LEFT, S_RIGHT))), fillsH = freeH && (axis === 3 || (axis === 1 && stretched) || (c.outside && heldBy(s, S_TOP, S_BOTTOM)));
  let more = F_ROOT;
  // What may stretch it says its size, and where nothing does it has its own.
  if (fillsW || fillsH) {
    ensureRare(s, c, of);
    const rare = rareOf(s);
    more |= F_KEEPS;
    if (fillsW) { mem.writeI32(rare, RARE_NATURAL, wide); more |= F_YIELDS; }
    if (fillsH) mem.writeI32(rare, RARE_TALL, tall);
  }
  mem.writeI32(s, S_FLAGS, flags | more);
  if (freeW && !fillsW) mem.writeI32(s, S_W, sumOf(lengthWord(wide), sumOf(mem.readI32(s, S_IL), mem.readI32(s, S_IR))));
  if (freeH && !fillsH) mem.writeI32(s, S_H, lengthWord(tall + edgesAlong(s)));
}

// What the height words have over the contents: nothing in a box with percentages above or below (TALL_APART).
function edgesAlong(s: number): number { return (mem.readI32(s, S_FLAGS) & F_TALL_APART) !== 0 ? 0 : resolveFixed(mem.readI32(s, S_IT)) + resolveFixed(mem.readI32(s, S_IB)); }
// Whether a box out of the flow is held at both ends.
function heldBy(s: number, from: number, to: number): boolean { return mem.readI32(s, from) !== AUTO_WORD && mem.readI32(s, to) !== AUTO_WORD; }
// The size of a box that has one of its own, like a picture or a field (that has no height, its text gives it): what CSS leaves out
// comes from it. A stretched item keeps the size across from its container. SIZED: false for a svg that only has proportions. What depends on
// the layout stays automatic, with the ratio: `layout.ts` takes the size from there (`widthByRatio`).
function writeNatural(s: number, c: ComputedStyle, of: PictureStyle | undefined, naturalW: number, naturalH: number, hintW: number, hintH: number, sized: boolean): void {
  const sides = sumOf(mem.readI32(s, S_IL), mem.readI32(s, S_IR)), across = resolveFixed(sides), along = edgesAlong(s), axis = c.axis, stretched = c.stretched;
  const given = mem.readF32(s, S_RATIO), known = given > 0, ratio = known ? given : naturalW > 0 && naturalH > 0 ? naturalW / naturalH : hintW > 0 && hintH > 0 ? hintW / hintH : 0;
  let w = mem.readI32(s, S_W), h = mem.readI32(s, S_H), keepsRatio = false, flags = mem.readI32(s, S_FLAGS) | F_ROOT;
  const hinted = hintW > 0 && !c.wide;
  if (hinted) w = sumOf(lengthWord(hintW * PX), sides);
  if (hintH > 0 && !c.tall) h = lengthWord(hintH * PX + along);
  const minW = mem.readI32(s, S_MIN_W), maxW = mem.readI32(s, S_MAX_W), minH = mem.readI32(s, S_MIN_H), maxH = mem.readI32(s, S_MAX_H), tall = isFixed(h);
  const loose = minW === AUTO_WORD && maxW === AUTO_WORD && minH === AUTO_WORD && maxH === AUTO_WORD;
  // Its width when nothing says another: of its height, or its own within the limits of its height. LESS: what its edges take of that.
  const less = known && (flags & F_RATIO_BORDER) !== 0 ? across : along * ratio;
  let own = sized ? naturalW : 0;
  if (ratio > 0) {
    if (tall) own = ((h >> 1) * ratio - less) / PX;
    else if (own > 0) {
      if (isFixed(maxH)) own = Math.min(own, ((maxH >> 1) * ratio - less) / PX);
      if (isFixed(minH)) own = Math.max(own, ((minH >> 1) * ratio - less) / PX);
    }
  }
  // An item that is as large along the line as it asks.
  const steady = (flags & F_PERCENT_EDGES) === 0 && (axis !== 1 || (!stretched && loose && (flags & F_CLIPS) === 0 && !(mem.readF32(s, S_GROW) > 0) && mem.readI32(s, S_BASIS) === AUTO_WORD && (w === AUTO_WORD || mem.readF32(s, S_SHRINK) === 0 || (isFixed(w) && (w >> 1) <= own * PX + across))));
  const ownWord = lengthWord(own * PX);
  if (w === AUTO_WORD && !(axis === 2 && stretched)) {
    if (ratio === 0) { if (!c.outside || !heldBy(s, S_LEFT, S_RIGHT)) w = sumOf(lengthWord(naturalW * PX), sides); }
    else if (h === AUTO_WORD ? steady && ((minH | maxH) & 1) === 0 && sized : tall && loose && !known && (flags & F_PERCENT_EDGES) === 0) w = sumOf(ownWord, sides);
    else keepsRatio = true;
  }
  if (h === AUTO_WORD && ratio > 0) {
    if (loose && isFixed(w) && !known && steady && !(axis === 1 && stretched)) h = lengthWord(((w >> 1) - across) / ratio + along);
    else keepsRatio = true;
  }
  if (keepsRatio && !known) { mem.writeF32(s, S_RATIO, ratio); flags &= ~F_RATIO_BORDER; }
  if (naturalW > 0 && (flags & F_CLIPS) === 0) {
    // One that has its size says the least it takes along the line, that of a svg is what its style says.
    if (axis === 1 && minW === AUTO_WORD && isFixed(w)) mem.writeI32(s, S_MIN_W, leastOf(own > 0 && own * PX + across < (w >> 1) ? sumOf(ownWord, sides) : w, maxW));
    if (axis === 2 && minH === AUTO_WORD && isFixed(h)) mem.writeI32(s, S_MIN_H, leastOf(h, maxH));
  }
  // One whose width depends on the container asks nothing of it at the least, and its own at the most. The maximum only counts in pictures.
  // One that is stretched asks its own of it, both ways.
  const keeps = w === AUTO_WORD && naturalW > 0;
  if (ofContainer(s, w) || (naturalH > 0 && ofContainer(s, maxW))) flags |= F_YIELDS;
  else if (keeps) flags |= F_YIELDS | F_KEEPS;
  if ((flags & F_YIELDS) !== 0) {
    ensureRare(s, c, of);
    mem.writeI32(rareOf(s), RARE_NATURAL, Math.round((hinted && !isFixed(h) ? hintW : own) * PX));
  }
  mem.writeI32(s, S_W, w);
  mem.writeI32(s, S_H, h);
  mem.writeI32(s, S_FLAGS, isPlainItem(s, flags) ? flags | F_PLAIN_ITEM : flags & ~F_PLAIN_ITEM);
}
function ofContainer(s: number, word: number): boolean { return (word & 1) !== 0 && besideSides(s, word) === AUTO; }
// The automatic minimum of an item, no more than its maximum; one in percentages leaves it out.
function leastOf(size: number, max: number): number {
  if (max === AUTO_WORD) return size;
  return !isPlainLength(max) ? AUTO_WORD : max < size ? max : size;
}

// An inline with a block in it is laid out as a block without edges: exact unless there is text around the block on the same
// line, or the inline has edges on its sides. Returns the record for it, shared through the one it comes from.
export function splitStyle(id: number): number {
  const from = styleTable + id * STYLE, known = mem.readI32(from, S_SPLIT);
  if (known !== 0) return known;
  const split = newStyle(), s = styleTable + split * STYLE;
  mem.copy(s, from, STYLE);
  for (let i = 0; i < 4; i++) { mem.writeI32(s, S_MT + i * 4, 0); mem.writeI32(s, S_IT + i * 4, 0); mem.writeI32(s, S_BT + i * 4, 0); }
  for (const at of [S_W, S_H, S_MIN_W, S_MAX_W, S_MIN_H, S_MAX_H]) mem.writeI32(s, at, AUTO_WORD);
  mem.writeI32(s, S_FLAGS, mem.readI32(s, S_FLAGS) & ~(F_INLINE | F_PERCENT_EDGES));
  mem.writeI32(from, S_SPLIT, split);
  return split;
}

export function borderOf(v: CascadeValues, side: number): number {
  const style = wordOf(v.get(C_BORDER_STYLE + side));
  if (style === "" || style === "none" || style === "hidden") return 0;
  const width = v.get(C_BORDER_WIDTH + side), word = wordOf(width);
  const px = word === "thin" ? 1 : word === "thick" ? 5 : width === undefined || word === "medium" ? 3 : pixelsOf(width, 0, 0);
  return lengthWord((px >= 1 ? Math.floor(px) : px > 0 ? 1 : 0) * PX);
}

const OUTLINE_AUTO = rgba(0, 95, 204, 1);
function lineWidthOf(v: ParsedValue | undefined): number {
  const word = wordOf(v), px = word === "thin" ? 1 : word === "thick" ? 5 : v === undefined || word === "medium" ? 3 : pixelsOf(v, 0, 0);
  return (px >= 1 ? Math.floor(px) : px > 0 ? 1 : 0) * PX;
}
function wordsOf(value: ParsedValue | undefined): string[] {
  return value !== undefined && value.kind === "list" ? value.items.map((item) => wordOf(item)) : wordOf(value).split(" ").filter((word) => word.length > 0);
}
function snapAlign(word: string): number { return word === "start" ? 1 : word === "center" ? 2 : word === "end" ? 3 : 0; }
// Where a picture goes in its box, from one to four words.
let placeX = 0, placeY = 0;
function readPosition(raw: string): void {
  const words = raw.split(" ").filter((word) => word.length > 0), half = sumWord(0, 50);
  let x = half, y = half, axis = 0;
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!, far = word === "right" || word === "bottom", side = far || word === "left" || word === "top";
    let at = word === "center" ? half : far ? sumWord(0, 100) : 0;
    if (!side && word !== "center") at = lengthOf(parseValue("width", word), 0);
    const next = side && words.length > 2 ? words[i + 1] : undefined;
    if (next !== undefined && next !== "center" && next !== "left" && next !== "right" && next !== "top" && next !== "bottom") {
      const by = lengthOf(parseValue("width", next), 0);
      at = far ? sumWord(-resolveFixed(by), 100 - Math.max(0, wordPercent(by))) : by;
      i += 1;
    }
    if (word === "top" || word === "bottom" || (axis === 1 && word !== "left" && word !== "right")) y = at; else x = at;
    axis += 1;
  }
  placeX = x;
  placeY = y;
}
// The place of a layer: what both axes say, and over it what one of them says by itself (`background-position-x` and `-y`).
function readPlace(both: string, across: string, down: string): void {
  readPosition(both);
  const x = placeX, y = placeY, along = across.trim(), up = down.trim();
  // With a word for the other axis after it, `right 10px` is one side and its distance.
  if (along !== "") readPosition(along + " top");
  const newX = along === "" ? x : placeX;
  if (up !== "") readPosition(up === "top" || up === "bottom" || up === "center" ? up : "left " + up);
  placeY = up === "" ? y : placeY;
  placeX = newX;
}
// The number of the shape of a `clip-path`, 0 = it has none.
function shapeOf(raw: string, fontSize: number): number {
  const key = `${raw}|${fontSize}`, known = shapeKeys.indexOf(key), said = known > 0 || raw === "" ? undefined : parseClipPath(raw);
  if (said === undefined) return Math.max(known, 0);
  const at = shapeTable + shapeKeys.length * SHAPE, inset = said.length > 2;
  mem.writeI32(at, 0, inset ? INSET : said[0] === "closest-side" ? NEAREST : said[0] === "farthest-side" ? FARTHEST : CIRCLE);
  for (let i = 0; i < said.length; i++) mem.writeI32(at, 4 + i * 4, lengthOf(parseValue("width", said[i]!), 0));
  if (!inset) { readPosition(said[1]!); mem.writeI32(at, 8, placeX); mem.writeI32(at, 12, placeY); }
  return shapeKeys.push(key) - 1;
}
const REPEAT_WORDS = ["repeat", "no-repeat", "space", "round"], BOX_WORDS = ["border-box", "padding-box", "content-box"];
function wordIn(words: string[], word: string): number { const at = words.indexOf(word); return at < 0 ? 0 : at; }
// The `url(...)` of a layer without the quotes; "" when it is something else.
function urlOf(layer: string): string {
  if (!layer.startsWith("url(") || !layer.endsWith(")")) return "";
  const inside = layer.slice(4, layer.length - 1).trim(), first = inside.charCodeAt(0);
  return first === 34 || first === 39 ? inside.slice(1, inside.length - 1) : inside;
}
// What S_GRADIENT says: 0 = nothing, a gradient over all of the box, or below zero a list of layers.
function backgroundOf(v: CascadeValues, c: ComputedStyle): number {
  const image = wordOf(v.get(C_BACKGROUND_IMAGE)), clip = wordOf(v.get(C_BACKGROUND_CLIP)), some = image !== "" && image !== "none";
  if (!some && (clip === "" || clip === "border-box")) return 0;
  const position = wordOf(v.get(C_BACKGROUND_POSITION)), size = wordOf(v.get(C_BACKGROUND_SIZE)), repeat = wordOf(v.get(C_BACKGROUND_REPEAT)), origin = wordOf(v.get(C_BACKGROUND_ORIGIN));
  const across = wordOf(v.get(C_BACKGROUND_X)), down = wordOf(v.get(C_BACKGROUND_Y));
  const images = some ? splitTopLevel(image, 44) : [];
  if (images.length === 1 && urlOf(image) === "" && (size === "" || size === "auto") && (origin === "" || origin === "padding-box") && (clip === "" || clip === "border-box")) return addGradient(image, c.ink, c.fontSize);
  const key = image + "|" + position + "|" + across + "|" + down + "|" + size + "|" + repeat + "|" + origin + "|" + clip + "|" + c.ink + "|" + c.fontSize, known = knownBackground(key);
  if (known > 0) return -known;
  const positions = position.split(","), xs = across.split(","), ys = down.split(","), sizes = splitTopLevel(size, 44), repeats = repeat.split(","), origins = origin.split(","), clips = clip.split(",");
  const layers = images.map((raw, i): BackgroundLayer => {
    const layer = raw.trim(), url = urlOf(layer), said = wordsIn(sizes[i % sizes.length] ?? ""), how = wordsIn(repeats[i % repeats.length] ?? "");
    const acrossWord = how[0] ?? "repeat", downWord = how[1] ?? acrossWord, from = (origins[i % origins.length] ?? "").trim(), to = (clips[i % clips.length] ?? "").trim(), wide = said[0] ?? "auto";
    readPlace(position === "" ? "0% 0%" : positions[i % positions.length] ?? "", xs[i % xs.length] ?? "", ys[i % ys.length] ?? "");
    return {
      gradient: url === "" ? addGradient(layer, c.ink, c.fontSize) : 0, picture: url === "" ? 0 : filePicture(url, "", 1),
      fit: wide === "contain" ? FIT_INSIDE : wide === "cover" ? FIT_OVER : FIT_GIVEN, wide: backgroundSize(wide), tall: backgroundSize(said[1] ?? "auto"), x: placeX, y: placeY,
      acrossHow: acrossWord === "repeat-x" ? REPEATS : acrossWord === "repeat-y" ? REPEATS_NOT : wordIn(REPEAT_WORDS, acrossWord), downHow: downWord === "repeat-y" ? REPEATS : downWord === "repeat-x" ? REPEATS_NOT : wordIn(REPEAT_WORDS, downWord),
      origin: from === "" ? BOX_PADDING : wordIn(BOX_WORDS, from), clip: wordIn(BOX_WORDS, to),
    };
  });
  return -addBackground(key, { layers, clip: wordIn(BOX_WORDS, (clips[(Math.max(images.length, 1) - 1) % clips.length] ?? "").trim()) });
}
function wordsIn(raw: string): string[] { return splitSpaceTopLevel(raw.trim()); }
function backgroundSize(word: string): number { return word === "auto" || word === "contain" || word === "cover" ? AUTO : lengthOf(parseValue("width", word), AUTO); }
// Whether some box asks where its scroll comes to rest: until then nobody looks for them.
export let anySnaps = false;
// Whether some style said `touch-action`: until then a touch does not look for it.
export let anyTouchAction = false;
function scrolls(overflow: ParsedValue | undefined): boolean { const word = wordOf(overflow); return word === "auto" || word === "scroll" || word === "hidden"; }
function keeps(behavior: ParsedValue | undefined): boolean { const word = wordOf(behavior); return word === "contain" || word === "none"; }
// What few styles have, in a record that an animated one writes again.
function writeRare(s: number, c: ComputedStyle, v: CascadeValues, parent: ComputedStyle, replaced: boolean, typed: boolean): void {
  const caret = v.get(C_CARET), bar = v.get(C_BAR_COLOR), hint = v.get(C_HINT);
  if (hint !== undefined) c.hintInk = colorOf(hint, c.ink, c.ink);
  if (caret !== undefined && wordOf(caret) !== "inherit") c.caret = wordOf(caret) === "auto" ? undefined : colorOf(caret, c.ink, c.ink);
  if (bar !== undefined && bar.kind === "list") { c.thumb = colorOf(bar.items[0], c.ink, 0); c.tray = colorOf(bar.items[1], c.ink, 0); }
  else if (wordOf(bar) === "auto") c.thumb = undefined;
  const pans = (mem.readI32(s, S_FLAGS) & (F_PAN_X | F_PAN_Y)) !== 0;
  if (!v.rare && !(typed && c.caret !== undefined) && !(pans && c.thumb !== undefined)) return;
  if (c.rare === 0) c.rare = newRare();
  const r = rareTable + c.rare * RARE, around = wordOf(v.get(C_OUTLINE_STYLE)), auto = around === "auto";
  mem.fill(r, 0, RARE);
  mem.writeI32(s, S_RARE, c.rare);
  let has = 0;
  if (around !== "" && around !== "none" && around !== "hidden") {
    const width = auto ? 2 * PX : lineWidthOf(v.get(C_OUTLINE_WIDTH)), offset = Math.round(pixelsOf(v.get(C_OUTLINE_OFFSET), 0, 0) * PX), line = auto ? OUTLINE_AUTO : colorOf(v.get(C_OUTLINE_COLOR), c.ink, c.ink);
    mem.writeI32(r, RARE_WIDTH, width);
    mem.writeI32(r, RARE_OFFSET, offset);
    mem.writeI32(r, RARE_LINE, line);
    mem.writeI32(r, RARE_AUTO, auto ? 1 : around === "dashed" ? 2 : around === "dotted" ? 3 : 0);
    if (width > 0 && line >>> 24 !== 0) { mem.writeI32(s, S_PAINT, mem.readI32(s, S_PAINT) | L_OUTLINE); noteReach(width + offset + PX); }
  }
  if (c.caret !== undefined) { has |= HAS_CARET; mem.writeI32(r, RARE_CARET, c.caret); }
  if (c.thumb !== undefined) { has |= HAS_BAR; mem.writeI32(r, RARE_THUMB, c.thumb); mem.writeI32(r, RARE_TRACK, c.tray); }
  const at = wordOf(v.get(C_OBJECT_POSITION)), thick = wordOf(v.get(C_BAR_WIDTH)), snap = wordsOf(v.get(C_SNAP_TYPE)), align = wordsOf(v.get(C_SNAP_ALIGN));
  if (replaced && at !== "") { has |= HAS_AT; readPosition(at); mem.writeI32(r, RARE_AT_X, placeX); mem.writeI32(r, RARE_AT_Y, placeY); }
  mem.writeI32(r, RARE_BAR, thick === "thin" ? 1 : thick === "none" ? 2 : 0);
  if (pans && snap.length > 0 && snap[0] !== "none") {
    anySnaps = true;
    mem.writeI32(r, RARE_SNAP, (snap[0] === "both" ? 3 : snap[0] === "x" || snap[0] === "inline" ? 1 : 2) | (snap[1] === "mandatory" ? 0 : 4));
  }
  if (align.length > 0) {
    const along = snapAlign(align[0]!);
    mem.writeI32(r, RARE_ALIGN, along | ((align.length > 1 ? snapAlign(align[1]!) : along) << 4));
  }
  for (let i = 0; i < 4; i++) {
    const pad = lengthOf(v.get(C_SCROLL_PADDING + i), 0);
    mem.writeI32(r, RARE_PADS + i * 4, pad === AUTO_WORD ? 0 : pad);
    mem.writeI32(r, RARE_MARGINS + i * 4, lengthOf(v.get(C_SCROLL_MARGIN + i), 0));
  }
  for (let i = 0; i < 4; i++) has |= Math.max(0, pairStyles.indexOf(wordOf(v.get(C_BORDER_STYLE + i)))) << (HAS_PAIRS_AT + i * 2);
  const shape = shapeOf(wordOf(v.get(C_CLIP_PATH)), c.fontSize);
  if (shape > 0) { has |= shape << HAS_SHAPE_AT; mem.writeI32(s, S_PAINT, mem.readI32(s, S_PAINT) | L_SHAPED | L_LAYER | L_GROUP); }
  // Only a box that scrolls, also one that hides what goes past: not one that lets it show or clips it.
  if (pans || scrolls(v.get(C_OVERFLOW_X)) || scrolls(v.get(C_OVERFLOW_Y))) has |= (keeps(v.get(C_OVERSCROLL_X)) ? HAS_KEEPS_X : 0) | (keeps(v.get(C_OVERSCROLL_Y)) ? HAS_KEEPS_Y : 0);
  mem.writeI32(r, RARE_HAS, has);
  const allowed = touchPans(wordsOf(v.get(C_TOUCH_ACTION)));
  if (allowed >= 0 && allowed !== (PAN_X | PAN_Y)) { anyTouchAction = true; mem.writeI32(r, RARE_TOUCH, (PAN_X | PAN_Y) & ~allowed); }
  if ((mem.readI32(s, S_FLAGS) & F_GRID) !== 0) mem.writeI32(r, RARE_GRID, gridRecord(c, v));
  mem.writeI32(r, RARE_PLACE_X, lineCode(v.get(C_GRID_COLUMN_START), parent.grid, false, false) | (lineCode(v.get(C_GRID_COLUMN_END), parent.grid, false, true) << 16));
  mem.writeI32(r, RARE_PLACE_Y, lineCode(v.get(C_GRID_ROW_START), parent.grid, true, false) | (lineCode(v.get(C_GRID_ROW_END), parent.grid, true, true) << 16));
}

const NO_TRACKS: GridTrackList = { tracks: [], names: [[]], at: -1, repeated: [], repeatedNames: [], fit: false }, NO_AREAS: GridAreas = { rows: 0, columns: 0, areas: [] };
function tracksOf(v: ParsedValue | undefined, simple: boolean): GridTrackList { return v === undefined ? NO_TRACKS : parseGridTracks(wordOf(v), simple) ?? NO_TRACKS; }
function writeAxis(g: number, axis: number, first: number, own: GridTrackList, autos: GridTrackList): void {
  const at = gridTable + g + axis;
  mem.writeI32(at, GRID_COUNT, own.tracks.length);
  mem.writeI32(at, GRID_AT, own.at + 1);
  mem.writeI32(at, GRID_REPEAT, own.repeated.length);
  mem.writeI32(at, GRID_FIT, own.fit ? 1 : 0);
  mem.writeI32(at, GRID_AUTO, autos.tracks.length);
  mem.writeI32(at, GRID_FIRST, first);
  let track = gridTable + first;
  for (const list of [own.tracks, own.repeated, autos.tracks]) for (const said of list) { writeTrack(track, said); track += GRID_TRACK; }
}
function writeTrack(at: number, track: GridTrack): void {
  mem.writeI32(at, GT_MIN, lengthOf(track.min, AUTO_WORD));
  mem.writeI32(at, GT_MAX, lengthOf(track.max, AUTO_WORD));
  mem.writeF32(at, GT_FR, track.fr);
  mem.writeI32(at, GT_LIMIT, lengthOf(track.limit, AUTO_WORD));
}
// The record of the template of a grid. The numbers in it depend on the size of the font.
function gridRecord(c: ComputedStyle, v: CascadeValues): number {
  const ids = [C_GRID_COLUMNS, C_GRID_ROWS, C_GRID_AREAS, C_GRID_AUTO_COLUMNS, C_GRID_AUTO_ROWS, C_GRID_FLOW, C_JUSTIFY_ITEMS];
  let key = "" + c.fontSize;
  for (const id of ids) key += "|" + wordOf(v.get(id));
  const known = knownGrid(key);
  if (known >= 0 && c.grid !== undefined) return known;
  const columns = tracksOf(v.get(C_GRID_COLUMNS), false), rows = tracksOf(v.get(C_GRID_ROWS), false), areas = parseGridAreas(wordOf(v.get(C_GRID_AREAS)) || "none") ?? NO_AREAS;
  c.grid = { columns, rows, areas };
  if (known >= 0) return known;
  const autoColumns = tracksOf(v.get(C_GRID_AUTO_COLUMNS), true), autoRows = tracksOf(v.get(C_GRID_AUTO_ROWS), true), flow = wordOf(v.get(C_GRID_FLOW)).toLowerCase();
  const across = columns.tracks.length + columns.repeated.length + autoColumns.tracks.length, g = newGrid(key, across + rows.tracks.length + rows.repeated.length + autoRows.tracks.length);
  if (g === 0) return 0;
  mem.writeI32(gridTable, g + GRID_FLOW, (flow.includes("column") ? 1 : 0) | (flow.includes("dense") ? 2 : 0));
  mem.writeI32(gridTable, g + GRID_JUSTIFY, alignCode(wordOf(v.get(C_JUSTIFY_ITEMS)), A_STRETCH));
  mem.writeI32(gridTable, g + GRID_AREA_COLUMNS, areas.columns);
  mem.writeI32(gridTable, g + GRID_AREA_ROWS, areas.rows);
  writeAxis(g, GRID_COLUMNS, g + GRID, columns, autoColumns);
  writeAxis(g, GRID_ROWS, g + GRID + across * GRID_TRACK, rows, autoRows);
  return g;
}
const placeCode = (kind: number, value: number): number => (kind << PLACE_SHIFT) | Math.min(value, (1 << PLACE_SHIFT) - 1);
// The lines with a name, in order. After tracks repeated as many times as they fit they are counted from the end.
function linesNamed(name: string, list: GridTrackList, areas: GridAreas, down: boolean): number[] {
  const out: number[] = [];
  const add = (code: number): void => { if (out.indexOf(code) < 0) out.push(code); };
  for (let i = 0; i < list.names.length; i++) {
    if (i === list.at) for (let k = 0; k < list.repeatedNames.length; k++) if (list.repeatedNames[k]!.includes(name)) add(placeCode(PLACE_LINE, i + k + 1));
    if (list.names[i]!.includes(name)) add(list.at >= 0 && i >= list.at ? placeCode(PLACE_BACK, list.names.length - i) : placeCode(PLACE_LINE, i + 1));
  }
  for (const area of areas.areas) {
    if (name === area.name + "-start") add(placeCode(PLACE_LINE, (down ? area.row : area.column) + 1));
    if (name === area.name + "-end") add(placeCode(PLACE_LINE, (down ? area.rowEnd : area.columnEnd) + 1));
  }
  return list.at < 0 ? out.sort((a, b) => a - b) : out;
}
function lineCode(v: ParsedValue | undefined, grid: GridTemplate | undefined, down: boolean, end: boolean): number {
  const line = v === undefined ? undefined : parseGridLine(wordOf(v));
  if (line === undefined) return 0;
  if (line.span > 0) return placeCode(PLACE_SPAN, line.span);
  if (line.name === "") return line.line === 0 ? 0 : line.line > 0 ? placeCode(PLACE_LINE, line.line) : placeCode(PLACE_BACK, -line.line);
  const list = grid === undefined ? NO_TRACKS : down ? grid.rows : grid.columns, areas = grid === undefined ? NO_AREAS : grid.areas;
  if (line.line === 0) {
    const edge = linesNamed(line.name + (end ? "-end" : "-start"), list, areas, down)[0];
    if (edge !== undefined) return edge;
  }
  const lines = linesNamed(line.name, list, areas, down), wanted = line.line === 0 ? 1 : line.line;
  // Every line outside the template answers to a name that is not in it.
  if (wanted < 0) return lines[lines.length + wanted] ?? placeCode(PLACE_LINE, 1);
  return lines[wanted - 1] ?? placeCode(PLACE_PAST, 1 + wanted - lines.length - 1);
}

// The inherited looks. The lines of a text go through the boxes inside it that are part of the same lines.
function computeLooks(out: ComputedStyle, v: CascadeValues, parent: ComputedStyle): void {
  out.ink = colorOf(v.get(C_COLOR), parent.ink, parent.ink);
  const seen = wordOf(v.get(C_VISIBILITY)), touched = wordOf(v.get(C_POINTER_EVENTS)), marked = v.get(C_DECORATION);
  if (seen !== "" && seen !== "inherit") out.unseen = seen !== "visible";
  const glow = wordOf(v.get(C_TEXT_SHADOW));
  if (glow !== "" && glow !== "inherit") { out.glow = glow === "none" ? "" : glow; out.glowSize = out.fontSize; }
  if (touched !== "" && touched !== "inherit") out.ghost = touched === "none";
  const position = wordOf(v.get(C_POSITION));
  if (position === "absolute" || position === "fixed" || wordOf(v.get(C_DISPLAY)).startsWith("inline-")) out.marks = 0;
  const under = v.get(C_UNDERLINE_OFFSET);
  if (under !== undefined) out.under = under.kind === "keyword" ? 0 : Math.max(1, Math.min(LINED_ZERO * 2 - 1, Math.round(pixelsOf(under, boxFont, 0) * 32) + LINED_ZERO));
  if (marked === undefined) return;
  let marks = 0;
  for (const word of marked.kind === "list" ? marked.items : [marked]) {
    const name = wordOf(word);
    marks |= name === "underline" ? L_UNDERLINE : name === "overline" ? L_OVERLINE : name === "line-through" ? L_STRIKE : 0;
  }
  if (marks === 0) return;
  out.marks |= marks;
  out.markInk = colorOf(v.get(C_DECORATION_COLOR), out.ink, out.ink);
  const thick = v.get(C_DECORATION_THICK);
  out.lined = Math.max(0, lineStyles.indexOf(wordOf(v.get(C_DECORATION_STYLE)))) | (Math.min(8191, Math.round(Math.max(0, pixelsOf(thick, boxFont, 0)) * 32) || (thick?.kind === "length" ? 1 : 0)) << 3);
}
// By number: LINED_* and PAIR_*.
const lineStyles = ["solid", "double", "dotted", "dashed", "wavy"], pairStyles = ["double", "groove", "ridge"];
function writeLooks(s: number, c: ComputedStyle, v: CascadeValues, item: boolean, placed: boolean): void {
  let bits = mem.readI32(s, S_PAINT), lines = 0, first = 0, fixed = false;
  const fill = colorOf(v.get(C_BACKGROUND_COLOR), c.ink, 0);
  mem.writeI32(s, S_FILL, fill);
  if (fill >>> 24 !== 0) bits |= L_FILL;
  for (let i = 0; i < 4; i++) {
    const marks = wordOf(v.get(C_BORDER_STYLE + i)), own = colorOf(v.get(C_BORDER_COLOR + i), c.ink, c.ink), radius = lengthOf(v.get(C_RADIUS + i), 0);
    const line = marks === "inset" || marks === "outset" ? reliefOf(own, (i === 0 || i === 3) === (marks === "inset")) : own;
    mem.writeI32(s, S_LINES + i * 4, line);
    mem.writeI32(s, S_RADII + i * 4, radius);
    if (radius !== 0) bits |= L_ROUND | L_OVAL;
    if (radius !== 0 && (radius & 1) === 0) fixed = true;
    if (mem.readI32(s, S_BT + i * 4) === 0) continue;
    if (line >>> 24 !== 0) bits |= L_BORDER;
    if (lines > 0 && line !== first) bits |= L_SIDES;
    if (marks === "dashed") bits |= 1 << (L_DASH_AT + i * 2); else if (marks === "dotted") bits |= 2 << (L_DASH_AT + i * 2);
    else if (marks === "double" || marks === "groove" || marks === "ridge") { bits |= 3 << (L_DASH_AT + i * 2); v.rare = true; }
    first = line;
    lines += 1;
  }
  if (fixed) bits &= ~L_OVAL;
  if ((bits & L_BORDER) === 0) bits &= ~L_SIDES;
  // One color: every side reads the same one.
  if ((bits & L_SIDES) === 0) mem.writeI32(s, S_LINES, first);
  const gradient = backgroundOf(v, c), shadow = addShadows(wordOf(v.get(C_BOX_SHADOW)), c.ink, c.fontSize);
  c.shadow = wordOf(v.get(C_BOX_SHADOW));
  c.turn = transformText(v);
  mem.writeI32(s, S_GRADIENT, gradient);
  mem.writeI32(s, S_SHADOW, shadow);
  if (gradient !== 0) bits |= L_GRADIENT;
  if (shadow !== 0) bits |= L_SHADOW;
  const opacity = numberOf(v.get(C_OPACITY), 1), z = v.get(C_Z_INDEX), transform = transformText(v), sorted = z !== undefined && z.kind === "number" && (placed || item);
  mem.writeF32(s, S_OPACITY, opacity < 0 ? 0 : opacity > 1 ? 1 : opacity);
  if (sorted) mem.writeI32(s, S_Z, Math.round(z.value));
  const filtered = writeFilters(s, c, v);
  const group = sorted || layered || filtered || opacity < 1 || (transform !== "" && transform !== "none");
  if (group || placed) bits |= L_LAYER;
  if (group) bits |= L_GROUP;
  c.origin = wordOf(v.get(C_TRANSFORM_ORIGIN));
  if (transform !== "" && (mem.readI32(s, S_FLAGS) & (F_INLINE | F_ATOMIC)) !== F_INLINE) {
    const moved = addTransform(transform, c.origin, c.fontSize);
    mem.writeI32(s, S_TRANSFORM, moved);
    if (moved !== 0) bits |= L_MOVED;
  }
  if (mem.readI32(s, S_Z) < 0) { bits |= L_BEHIND; noteBehind(); }
  mem.writeI32(s, S_PAINT, bits | filterBits(s));
}
function saysFilter(v: ParsedValue | undefined): boolean { const word = wordOf(v); return word !== "" && word.trim().toLowerCase() !== "none"; }
// Whether it has any, even one that changes nothing: that is a stacking context too, and holds what is out of the flow inside it.
function writeFilters(s: number, c: ComputedStyle, v: CascadeValues): boolean {
  const filter = v.get(C_FILTER), backdrop = v.get(C_BACKDROP);
  c.filter = "";
  c.backdrop = "";
  if (filter === undefined && backdrop === undefined) return false;
  const pixels = (length: ParsedValue): number => pixelsOf(length, 0, 0), ink = hexOf(c.ink);
  c.filter = ntuiWebFilterText(wordOf(filter), pixels, ink);
  c.backdrop = ntuiWebFilterText(wordOf(backdrop), pixels, ink);
  mem.writeI32(s, S_FILTER, addFilters(c.filter, c.backdrop));
  return c.filter !== "" || c.backdrop !== "";
}

const horizontal: boolean[] = [false, true, false, true];
// Where the text of a field goes: what does not fit starts at the start, and is scrolled from there.
function alignOfText(word: string): number { return word === "center" ? 1 : word === "right" || word === "end" ? 2 : word === "justify" ? 3 : 0; }
// The two alignments of a text in the 4 bits of A_TEXT: that of its lines and, above it, that of the last one and of one that a break ends.
function textAlignBits(c: ComputedStyle): number { return c.align | ((c.alignLast !== 0 ? c.alignLast - 1 : c.align === 3 ? 0 : c.align) << 2); }
function unstretched(bits: number): number { return ((bits & 3) === 3 ? 0 : bits & 3) | ((bits >> 2) === 3 ? 0 : bits & 12); }
function fieldAlign(align: number): number { return align === 0 ? A_START : align === 1 ? A_AROUND : A_SAFE_END; }
function writeBox(s: number, c: ComputedStyle, v: CascadeValues, parent: ComputedStyle, tag: string, native: boolean, typed: boolean): void {
  const said = wordOf(v.get(C_DISPLAY)), clamp = said.startsWith("-webkit-") ? Math.min(CLAMP_LINES, Math.max(0, Math.floor(numberOf(v.get(C_LINE_CLAMP), 0)))) : 0;
  // The old boxes: with a limit of lines it is a block, and otherwise a flex container.
  const display = said === "-webkit-box" ? (clamp > 0 ? "flow-root" : "flex") : said === "-webkit-inline-box" ? (clamp > 0 ? "inline-block" : "inline-flex") : said;
  const position = wordOf(v.get(C_POSITION));
  const outside = position === "absolute" || position === "fixed", item = parent.flex && !outside;
  // The inside of a textarea is the lines of its text, and that of a <select> what it shows, whatever `display` they are given.
  const area = tag === "textarea", own = area || tag === "select";
  const flex = typed || (!own && (display === "flex" || display === "inline-flex")), grid = !typed && !own && (display === "grid" || display === "inline-grid"), replaced = tag === "img" || tag === "svg";
  let flags = 0;
  if (display === "none") flags |= F_NONE;
  const plain = display === "" || display === "inline", inline = plain && !replaced && !typed, atomic = (plain && !inline) || display === "inline-block" || display === "inline-flex" || display === "inline-grid";
  if ((inline || atomic) && !outside && !item) flags |= atomic ? F_INLINE | F_ATOMIC : F_INLINE;
  if (position === "absolute") flags |= F_ABSOLUTE;
  else if (position === "fixed") flags |= F_FIXED;
  else if (position === "sticky") flags |= F_STICKY;
  if (position !== "" && position !== "static") flags |= F_HOLDS_ABSOLUTE;
  const transform = transformText(v);
  if (transform !== "" && transform !== "none" && (flags & (F_INLINE | F_ATOMIC)) !== F_INLINE) flags |= F_HOLDS_ABSOLUTE | F_HOLDS_FIXED;
  if (saysFilter(v.get(C_FILTER)) || saysFilter(v.get(C_BACKDROP))) flags |= F_HOLDS_ABSOLUTE | F_HOLDS_FIXED;
  const over = wordOf(v.get(C_OVERFLOW_X)), overY = wordOf(v.get(C_OVERFLOW_Y));
  if ((over !== "" && over !== "visible") || (overY !== "" && overY !== "visible")) flags |= F_CLIPS | F_ROOT;
  const dots = (flags & F_CLIPS) !== 0 && wordOf(v.get(C_TEXT_OVERFLOW)) === "ellipsis";
  if (dots || clamp > 0) flags |= F_CUTS;
  if (over === "auto" || over === "scroll") flags |= F_PAN_X;
  if (overY === "auto" || overY === "scroll") flags |= F_PAN_Y;
  if (typed) flags |= F_FLEX | F_ROOT | F_CLIPS;
  else if (flex) {
    flags |= F_FLEX | F_ROOT;
    const direction = wordOf(v.get(C_FLEX_DIRECTION)), wrap = wordOf(v.get(C_FLEX_WRAP));
    if (direction.startsWith("column")) flags |= F_COLUMN;
    if (direction.endsWith("reverse")) flags |= F_REVERSE;
    if (wrap === "wrap") flags |= F_WRAP;
    if (wrap === "wrap-reverse") flags |= F_WRAP_REVERSE;
  }
  if (grid) flags |= F_GRID;
  if (item || outside || atomic || grid || display === "flow-root") flags |= F_ROOT;
  if (tag === "button" && !flex && !grid) flags |= F_MIDDLE;
  // What a <select> or a field of a date measures itself by counts in whole pixels, as in Chrome.
  if (tag.startsWith("option") || tag.startsWith("date-ghost")) flags |= F_KEEPS;
  if (native || replaced) flags |= F_BOTTOM_BASELINE;
  if (c.nowrap) flags |= F_NOWRAP;
  if (c.lineKind === LINE_NORMAL) flags |= F_LINE_NORMAL;
  if (wordOf(v.get(C_BOX_SIZING)) === "border-box") flags |= F_RATIO_BORDER;
  c.flex = flex || grid;
  c.hidden = display === "none";
  c.item = display === "list-item" ? c.listStyle : -1;
  c.grows = wordOf(v.get(C_FIELD_SIZING)) === "content";

  let across = 0, along = 0;
  for (let i = 0; i < 4; i++) {
    const border = borderOf(v, i), padding = lengthOf(v.get(C_PADDING + i), 0), inset = sumOf(padding, border);
    mem.writeI32(s, S_BT + i * 4, border);
    mem.writeI32(s, S_IT + i * 4, inset);
    mem.writeI32(s, S_MT + i * 4, lengthOf(v.get(C_MARGIN + i), 0));
    mem.writeI32(s, S_TOP + i * 4, lengthOf(v.get(C_INSET + i), AUTO_WORD));
    if ((inset & 1) !== 0) flags |= F_PERCENT_EDGES;
    if (horizontal[i] === true) across = sumOf(across, inset); else along = sumOf(along, inset);
  }
  // A relative box that is not moved is like any other.
  if (position === "relative" && (mem.readI32(s, S_TOP) !== AUTO_WORD || mem.readI32(s, S_RIGHT) !== AUTO_WORD
    || mem.readI32(s, S_BOTTOM) !== AUTO_WORD || mem.readI32(s, S_LEFT) !== AUTO_WORD)) flags |= F_RELATIVE;
  if ((flags & F_RATIO_BORDER) !== 0) { across = 0; along = 0; }
  if ((along & 1) !== 0) { along = 0; flags |= F_TALL_APART; }
  const basis = v.get(C_FLEX_BASIS);
  mem.writeI32(s, S_W, sumOf(lengthOf(v.get(C_WIDTH), AUTO_WORD), across));
  mem.writeI32(s, S_H, sumOf(tallOf(v.get(C_HEIGHT)), along));
  mem.writeI32(s, S_MIN_W, sumOf(lengthOf(v.get(C_MIN_WIDTH), AUTO_WORD), across));
  mem.writeI32(s, S_MAX_W, sumOf(lengthOf(v.get(C_MAX_WIDTH), AUTO_WORD), across));
  mem.writeI32(s, S_MIN_H, sumOf(lengthOf(v.get(C_MIN_HEIGHT), AUTO_WORD), along));
  mem.writeI32(s, S_MAX_H, sumOf(tallOf(v.get(C_MAX_HEIGHT)), along));
  const column = parent.flex && parent.column;
  mem.writeI32(s, S_BASIS, wordOf(basis) === "content" ? lengthWord(MAX_CONTENT) : column ? sumOf(tallOf(basis), along) : sumOf(lengthOf(basis, AUTO_WORD), across));
  mem.writeI32(s, S_ROW_GAP, gapOf(v.get(C_ROW_GAP)));
  mem.writeI32(s, S_COLUMN_GAP, gapOf(v.get(C_COLUMN_GAP)));
  mem.writeF32(s, S_GROW, numberOf(v.get(C_FLEX_GROW), 0));
  mem.writeF32(s, S_SHRINK, numberOf(v.get(C_FLEX_SHRINK), 1));
  mem.writeF32(s, S_RATIO, numberOf(v.get(C_ASPECT_RATIO), 0));
  mem.writeI32(s, S_ORDER, Math.round(numberOf(v.get(C_ORDER), 0)));
  c.column = (flags & F_COLUMN) !== 0;
  mem.writeI32(s, S_FLAGS, flags);
  writeLooks(s, c, v, item, position !== "" && position !== "static");

  const raised = v.get(C_VERTICAL_ALIGN), raise = raiseOf(raised);
  if (raise === R_SUB) mem.writeI32(s, S_RAISE, -sixtyFourths(parent.fontSize / 5 + 1));
  else if (raise === R_SUPER) mem.writeI32(s, S_RAISE, sixtyFourths(parent.fontSize / 3 + 1));
  else if (raise === R_LENGTH) mem.writeI32(s, S_RAISE, whole(pixelsOf(raised, c.line, 0) * PX));
  if (isPlainItem(s, flags)) flags |= F_PLAIN_ITEM;
  if (flex && (flags & (F_REVERSE | F_WRAP | F_WRAP_REVERSE | F_PERCENT_EDGES)) === 0 && ((mem.readI32(s, S_ROW_GAP) | mem.readI32(s, S_COLUMN_GAP)) & 1) === 0) flags |= F_PLAIN_LINE;
  mem.writeI32(s, S_FLAGS, flags);
  c.outside = (flags & (F_ABSOLUTE | F_FIXED)) !== 0;
  mem.writeI32(s, S_ALIGN, ((typed ? A_CENTER : alignCode(wordOf(v.get(C_ALIGN_ITEMS)), A_STRETCH)) << A_ITEMS) | (alignCode(wordOf(v.get(C_ALIGN_SELF)), A_AUTO) << A_SELF)
    | ((typed ? fieldAlign(c.align === 3 ? 0 : c.align) : alignCode(wordOf(v.get(C_JUSTIFY_CONTENT)), grid ? A_STRETCH : A_START)) << A_JUSTIFY) | (alignCode(wordOf(v.get(C_ALIGN_CONTENT)), A_STRETCH) << A_CONTENT)
    | ((typed ? unstretched(textAlignBits(c)) : textAlignBits(c)) << A_TEXT) | (raise << A_RAISE) | (c.white << A_WHITE) | (alignCode(wordOf(v.get(C_JUSTIFY_SELF)), A_AUTO) << A_JUSTIFY_SELF));
  c.axis = !item ? 0 : (mem.readI32(styleTable, parent.id * STYLE + S_FLAGS) & F_GRID) !== 0 ? 3 : parent.column ? 2 : 1;
  const self = field(s, A_SELF);
  c.stretched = c.axis !== 0 && c.axis !== 3 && (self === A_AUTO ? field(styleTable + parent.id * STYLE, A_ITEMS) : self) === A_STRETCH;
  c.wide = v.get(C_WIDTH) !== undefined;
  c.tall = v.get(C_HEIGHT) !== undefined;
  // A control is as wide as what is in it, in a block too; only what stretches it makes it wider.
  if (!typed && !native && mem.readI32(s, S_W) === AUTO_WORD && (flags & F_INLINE) === 0 && !item && !outside && (tag === "button" || tag === "select" || tag === "input")) mem.writeI32(s, S_W, FIT_WORD);
  if (parts !== undefined && !typed && !area && !replaced && tag !== "button") parts.after(s, c, v, parent, display, item || outside);
  writeRare(s, c, v, parent, replaced, typed);
  if ((flags & F_CUTS) !== 0) mem.writeI32(rareOf(s), RARE_CLAMP, clamp | (dots ? CLAMP_WIDE : 0));
  if (typed && !c.grows) writeNatural(s, c, undefined, fieldWidth(c.face, c.fontSize, mem.readI32(s, S_ASCENT) / PX), 0, 0, 0, true);
  if (!replaced) return;
  const fit = wordOf(v.get(C_OBJECT_FIT));
  mem.writeI32(s, S_FIT, fit === "contain" ? FIT_CONTAIN : fit === "cover" ? FIT_COVER : fit === "none" ? FIT_NONE : fit === "scale-down" ? FIT_DOWN : FIT_FILL);
}
function isFixed(word: number): boolean { return (word & 1) === 0 && word > FIT_WORD; }
function isPlainLength(word: number): boolean { return word === AUTO_WORD || isFixed(word); }
function isPlainItem(s: number, flags: number): boolean {
  if ((flags & (F_PERCENT_EDGES | F_TALL_APART)) !== 0 || mem.readF32(s, S_RATIO) > 0 || mem.readI32(s, S_ORDER) !== 0) return false;
  for (let i = 0; i < 4; i++) { const m = mem.readI32(s, S_MT + i * 4); if ((m & 1) !== 0 || m === AUTO_WORD) return false; }
  const w = mem.readI32(s, S_W), basis = mem.readI32(s, S_BASIS);
  return ((w & 1) !== 0 || isPlainLength(w)) && ((basis & 1) !== 0 || isPlainLength(basis)) && isPlainLength(mem.readI32(s, S_H)) && isPlainLength(mem.readI32(s, S_MIN_W))
    && isPlainLength(mem.readI32(s, S_MAX_W)) && isPlainLength(mem.readI32(s, S_MIN_H)) && isPlainLength(mem.readI32(s, S_MAX_H));
}
function gapOf(v: ParsedValue | undefined): number {
  const word = lengthOf(v, 0);
  return word === AUTO_WORD ? 0 : word;
}

// Kinds and books are told apart by number.
let lastNumber = 0;
function nextNumber(): number { lastNumber += 1; return lastNumber; }
// A kind of element: everything selectors read of it, below a kind of parent. Elements of the same kind share the style, so a
// selector is matched once per kind and not once per element.
export const PAGE = -2;
// REACTS: the states of touch and focus that change it or what is inside.
export interface StyleKind { node: SelectorNode; style: ComputedStyle; place: number; inside: StyleKind[]; number: number; at: number; reacts: number }
// The kinds of the last book, by `at`: a node keeps the number of its kind.
export const kindList: StyleKind[] = [];
// They go with the styles they have: the pages of an app with more than one window share both.
export function resetKinds(): void { kindList.length = 0; }
export function newKind(node: SelectorNode, style: ComputedStyle, place: number, reacts: number): StyleKind {
  const kind: StyleKind = { node, style, place, inside: [], number: nextNumber(), at: kindList.length, reacts };
  kindList.push(kind);
  return kind;
}
function sameAttributes(a: SelectorAttribute[] | undefined, b: SelectorAttribute[] | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i]?.name !== b[i]?.name || a[i]?.value !== b[i]?.value) return false;
  return true;
}

const WHITE = -1;
const NO_BOX: ParsedValue = { kind: "keyword", value: "none" }, ABSOLUTE: ParsedValue = { kind: "keyword", value: "absolute" };
// Among the states a kind reacts to: there is a box it makes that moves.
const MAKES_MOTION = 1 << 30;
const grayOf = (level: number, a: number, text: string): ParsedValue => ({ kind: "color", r: level, g: level, b: level, a, text });
// Measured in Chrome over white and over a dark background.
const CONTROL_BLUE: ParsedValue = { kind: "color", r: 0, g: 117, b: 255, a: 1, text: "#0075ff" };
const CONTROL_OFF = grayOf(248, 2 / 3, "#f8f8f8aa"), CONTROL_ON = grayOf(184, 1, "#b8b8b8"), CONTROL_EDGE = grayOf(57, 0.3, "#3939394d"), DOT_OFF = rgba(118, 118, 118, 0.3);
// The colors of a checkbox or a radio as the browser draws it.
function controlRules(dot: boolean, state: number, accent: ParsedValue | undefined): CascadeEntry[] {
  const out: CascadeEntry[] = [], checked = (state & SELECTOR_STATE_CHECKED) !== 0, disabled = (state & SELECTOR_STATE_DISABLED) !== 0;
  const strong = accent !== undefined && wordOf(accent) !== "auto" ? accent : CONTROL_BLUE;
  if (disabled || !dot) out.push({ id: C_BACKGROUND_COLOR, value: disabled ? (checked && !dot ? CONTROL_ON : CONTROL_OFF) : strong, name: "", raw: "", important: false });
  for (let i = 0; i < 4; i++) out.push({ id: C_BORDER_COLOR + i, value: disabled ? CONTROL_EDGE : strong, name: "", raw: "", important: false });
  return out;
}

const RING_RULES: CascadeEntry[] = [{ id: C_OUTLINE_STYLE, value: { kind: "keyword", value: "auto" }, name: "", raw: "", important: false }];
// The states of a control inside of `parent`: a <fieldset> that is off turns off what is in it.
export function statesIn(bits: number, parent: SelectorNode): number {
  if ((bits & (SELECTOR_STATE_DISABLED | SELECTOR_STATE_ENABLED)) === 0) return bits;
  let up: SelectorNode | undefined = parent;
  // The <legend> of a <fieldset> that is off is not off with it.
  while (up !== undefined && up.tagName !== "fieldset" && up.tagName !== "optgroup") up = up.tagName === "legend" && up.parent?.tagName === "fieldset" ? up.parent.parent : up.parent;
  const off = (bits & SELECTOR_STATE_OWN_DISABLED) !== 0 || (up !== undefined && ((up.stateBits ?? 0) & SELECTOR_STATE_DISABLED) !== 0);
  return (bits & ~(SELECTOR_STATE_DISABLED | SELECTOR_STATE_ENABLED)) | (off ? SELECTOR_STATE_DISABLED : SELECTOR_STATE_ENABLED);
}
// The states of an element that the browser itself draws in another way.
function drawnStates(n: SelectorNode, name: string): number {
  const bits = n.stateBits ?? 0;
  const ring = (bits & SELECTOR_STATE_TAKES_FOCUS) !== 0 ? bits & SELECTOR_STATE_FOCUS_VISIBLE : 0;
  if (n.tagName === "details") return ring | (bits & SELECTOR_STATE_OPEN);
  const theirs = stateDrawn === undefined ? -1 : stateDrawn(n.tagName, bits);
  if (theirs >= 0) return ring | theirs;
  return ring | (!name.includes("input-") ? 0 : bits & (SELECTOR_STATE_CHECKED | SELECTOR_STATE_DISABLED)) | (n.tagName === "input" || n.tagName === "textarea" || name === "summary" ? bits & SELECTOR_STATE_FOCUS_VISIBLE : name === "a-link" ? bits & (SELECTOR_STATE_ACTIVE | SELECTOR_STATE_FOCUS_VISIBLE) : 0);
}

// The parents `node` was made with, that know how many children they have, in the states and beside the elements of those it has now.
export function withStates(node: SelectorNode | undefined, now: SelectorNode | undefined): SelectorNode | undefined {
  return node === undefined || now === undefined ? undefined : { ...now, childCount: node.childCount, empty: node.empty };
}

// Makes OWN the record of the page, inside of that of <html>, and returns the color that goes to the window: that of <html>, or else its own, that it then
// does not have. The page neither leaves its place nor cuts what is in it: the window does.
export function pageRecord(html: number, own: number): number {
  const above = styleTable + html * STYLE, s = styleTable + own * STYLE;
  mem.writeI32(s, S_FLAGS, (mem.readI32(s, S_FLAGS) & ~(F_ABSOLUTE | F_FIXED | F_RELATIVE | F_STICKY | F_CLIPS | F_INLINE)) | F_ROOT);
  // A part of a height that <html> does not have.
  if (mem.readI32(above, S_H) === AUTO_WORD) for (const at of [S_H, S_MIN_H, S_MAX_H]) if ((mem.readI32(s, at) & 1) !== 0) mem.writeI32(s, at, AUTO_WORD);
  const outer = mem.readI32(above, S_FILL);
  if (outer >>> 24 !== 0) return outer;
  const fill = mem.readI32(s, S_FILL);
  mem.writeI32(s, S_FILL, 0);
  mem.writeI32(s, S_PAINT, mem.readI32(s, S_PAINT) & ~L_FILL);
  return fill;
}

// What the sheet of the browser calls a quote of a <q>: it is another one inside another <q>.
function quoteName(node: SelectorNode, which: number): string {
  let inner = false;
  for (let above = node.parent; above !== undefined; above = above.parent) if (above.tagName === "q") inner = true;
  return (which === M_BEFORE ? "q-open" : "q-close") + (inner ? "-inner" : "");
}

export class StyleBook {
  sheet: CascadeSheet;
  view: StyleViewport;
  values = new CascadeValues();
  known = new Map<string, ComputedStyle>();
  // The words of `content`, by the number of the style, and what the elements of a kind may make, by the number of the kind.
  words = new Map<number, string[]>();
  makes = new Map<number, number>();
  number = nextNumber();
  hidden = 0;
  // That of the page itself.
  page: StyleKind | undefined = undefined;
  // The color of the window behind it, as in S_FILL. Clear without one.
  canvas = 0;
  // What a style took with `inherit`, by its number, for a child that takes it too.
  taken = new Map<number, (ParsedValue | undefined)[]>();
  constructor(sheet: CascadeSheet, view: StyleViewport) {
    this.sheet = sheet;
    this.view = view;
  }

  // The record of a node that takes no room: what stands for something that is not there now.
  hiddenStyle(): number {
    if (this.hidden === 0) {
      this.hidden = newStyle();
      mem.writeI32(styleTable, this.hidden * STYLE + S_FLAGS, F_NONE);
    }
    return this.hidden;
  }
  // The kind of an element without attributes selectors ask for and without rules about places.
  kindFor(parent: StyleKind, tagName: string, defaultsName: string, givenId: string, className: string, stateBits: number): StyleKind {
    const id = givenId.length > 0 && this.sheet.ids.has(givenId) ? givenId : "";
    for (const kind of parent.inside) {
      const n = kind.node;
      if (n.className === className && n.tagName === tagName && n.stateBits === stateBits && n.id === id && n.defaultsName === defaultsName) return kind;
    }
    const node: SelectorNode = { tagName, id, className, defaultsName, stateBits, parent: parent.node };
    const made = newKind(node, this.styleFor(parent.style, node), 0, statesOf(this.sheet, node));
    parent.inside.push(made);
    return made;
  }
  // The kind of any element; `node` has its real parent and siblings.
  kindOf(parent: StyleKind, node: SelectorNode): StyleKind {
    const place = placeBits(this.sheet, node), id = this.sheet.ids.has(node.id) || this.sheet.ids.has("*") ? node.id : "";
    if (place >= 0) {
      for (const kind of parent.inside) {
        const n = kind.node;
        if (kind.place === place && n.className === node.className && n.tagName === node.tagName && n.stateBits === node.stateBits
          && (n.id === id || (id === "" && !this.sheet.ids.has(n.id))) && n.defaultsName === node.defaultsName && sameAttributes(n.attributes, node.attributes)) return kind;
      }
    }
    const made = newKind(node, this.styleFor(parent.style, node), place, statesOf(this.sheet, node));
    parent.inside.push(made);
    return made;
  }

  // The boxes that an element of a kind makes, M_BEFORE and M_AFTER. One whose own moves makes its element one that things happen to.
  makesFor(kind: StyleKind): number {
    const known = this.makes.get(kind.at);
    if (known !== undefined) return known;
    const bits = makesOf(this.sheet, kind.node) | (kind.node.tagName === "q" ? M_BEFORE | M_AFTER | M_WORDS : 0);
    for (const one of [M_BEFORE, M_AFTER]) if ((bits & one) !== 0) { const { turns, until } = this.madeKind(kind, one).style; if (turns !== undefined || until > 0) kind.reacts |= MAKES_MOTION; }
    this.makes.set(kind.at, bits);
    return bits;
  }
  madeKind(kind: StyleKind, which: number): StyleKind {
    const name = which === M_BEFORE ? "::before" : "::after";
    const born = kind.node.tagName === "q" ? quoteName(kind.node, which) : name;
    return this.kindOf(kind, { tagName: name, id: "", className: "", defaultsName: born, stateBits: 0, parent: kind.node });
  }
  // What such a box says: its strings and the attributes of its element.
  madeText(kind: StyleKind): string {
    let out = "";
    for (const part of this.words.get(kind.style.id) ?? []) out += part.charCodeAt(0) === 61 ? part.slice(1) : kind.node.parent?.attributes?.find((a) => a.name === part.slice(1))?.value ?? "";
    return out;
  }
  // The kind of the same element with other states or below another kind of parent.
  kindLike(kind: StyleKind, parent: StyleKind, states: number): StyleKind {
    const n = kind.node, stateBits = statesIn(states, parent.node);
    if (this.sheet.placed.length === 0 && this.sheet.source.attributeNames.length === 0) return this.kindFor(parent, n.tagName, n.defaultsName ?? n.tagName, n.id, n.className, stateBits);
    return this.kindOf(parent, { ...n, stateBits, parent: withStates(n.parent, parent.node) });
  }
  // The kind of the same element with one more class.
  kindWith(kind: StyleKind, parent: StyleKind, extra: string): StyleKind {
    const n = kind.node, className = n.className.length === 0 ? extra : n.className + " " + extra;
    if (this.sheet.placed.length === 0 && this.sheet.source.attributeNames.length === 0) return this.kindFor(parent, n.tagName, n.defaultsName ?? n.tagName, n.id, className, n.stateBits ?? 0);
    return this.kindOf(parent, { ...n, className, parent: withStates(n.parent, parent.node) });
  }
  // The style of an element at an instant of its animation, written over `into`.
  styleAt(kind: StyleKind, parent: ComputedStyle, matched: CascadeRule[], time: number, into: ComputedStyle): void {
    const n = kind.node, name = n.defaultsName ?? n.tagName, still = this.view;
    this.view = { ...still, time };
    this.compute(parent, n, name, matched, drawnStates(n, name), into);
    this.view = still;
  }
  // The same for one whose animation changes only what is painted, when `into` is already of it. Returns false if it takes styleAt.
  repaintAt(time: number, into: ComputedStyle): boolean {
    const t = into.track, s = styleTable + into.id * STYLE;
    if (t === undefined || (t.turns ? (mem.readI32(s, S_PAINT) & L_MOVED) === 0 : (mem.readI32(s, S_PAINT) & L_GROUP) === 0)) return false;
    if (!sampleTrack(t, time, into.origin, into.fontSize)) return false;
    if (t.fades) mem.writeF32(s, S_OPACITY, trackOpacity);
    return true;
  }
  // `parent` is the style of the parent; `node` is what selectors read.
  styleFor(parent: ComputedStyle, node: SelectorNode): ComputedStyle {
    const matched = matchedRules(this.sheet, node), name = node.defaultsName ?? node.tagName;
    let key = parent.id + "|" + name;
    for (const rule of matched) key += "," + rule.rule.order;
    // The marks of a control come from its state and not from a rule.
    const state = drawnStates(node, name);
    if (state !== 0) key += "#" + state;
    const known = this.known.get(key);
    if (known !== undefined) return known;
    const out = this.compute(parent, node, name, matched, state, undefined);
    this.known.set(key, out);
    return out;
  }

  // `inherit` of what is not inherited is the value of the parent. Its rules are read again, so only a style that says it costs something.
  private take(v: CascadeValues, out: ComputedStyle, parent: ComputedStyle, node: SelectorNode | undefined): void {
    const from = new CascadeValues(), above = this.taken.get(parent.id), own: (ParsedValue | undefined)[] = [], font = boxFont, text = boxText;
    if (node !== undefined) {
      from.put(uaRules(node.defaultsName ?? node.tagName), false, parent.env);
      putRules(from, matchedRules(this.sheet, node), parent.env);
    }
    boxFont = parent.fontSize;
    boxText = parent;
    for (let i = 0; i < v.values.length; i++) {
      own.push(undefined);
      if (v.get(i) !== INHERITED) continue;
      const said = from.get(i);
      own[i] = said === INHERITED ? above?.[i] : said === undefined ? undefined : said.kind === "list" ? { kind: "list", items: said.items.map(takenValue) } : takenValue(said);
      v.values[i] = own[i];
    }
    boxFont = font;
    boxText = text;
    if (out.id === 0) out.id = newStyle();
    this.taken.set(out.id, own);
  }
  compute(parent: ComputedStyle, node: SelectorNode, name: string, matched: CascadeRule[], states: number, into: ComputedStyle | undefined): ComputedStyle {
    const state = states & ~SELECTOR_STATE_FOCUS_VISIBLE, ring = state !== states, tag = node.tagName;
    const out = into ?? firstStyle(), v = this.values, names: string[] = [], raws: string[] = [];
    boxView = this.view;
    inherit(out, parent);
    customEntries(matched, names, raws);
    if (names.length > 0) out.env = extendCustomEnv(parent.env, names, raws);
    v.clear();
    const drawnAs = (state & SELECTOR_STATE_ACTIVE) !== 0 ? "a-active" : name;
    v.put(uaRules(stateName === undefined ? drawnAs : stateName(drawnAs, state)), false, out.env);
    if (ring) v.put(RING_RULES, false, out.env);
    putRules(v, matched, out.env);
    let native = name.includes("input-");
    if (native && wordOf(v.get(C_APPEARANCE)) === "none") {
      native = false;
      v.clear();
      v.put(uaRules(name + "-plain"), false, out.env);
      if (ring) v.put(RING_RULES, false, out.env);
      putRules(v, matched, out.env);
    }
    const accent = v.get(C_ACCENT), dot = name.endsWith("input-radio");
    if (native && state !== 0) {
      v.clear();
      v.put(uaRules(name), false, out.env);
      if (ring) v.put(RING_RULES, false, out.env);
      v.put(controlRules(dot, state, accent), false, out.env);
      putRules(v, matched, out.env);
    }
    if (tag === BAR && node.parent !== undefined) {
      const said = new CascadeValues(), holder = barHolder(name, node.parent);
      putRules(said, matchedRules(this.sheet, holder), parent.env);
      v.put(barRules(name, holder, said, parent), false, out.env);
    }
    if (v.takes) this.take(v, out, parent, node.parent);
    const said = isMadeName(tag) ? v.get(C_CONTENT) : undefined, words = said !== undefined && said.kind === "string" ? parseContent(said.value) : undefined;
    // Without `content` there is no box.
    if (isMadeName(tag) && words === undefined && tag !== BAR && tag !== BACKDROP) v.values[C_DISPLAY] = NO_BOX;
    const listed = stateBox === undefined ? 0 : stateBox(tag, state);
    if (listed === 1) v.values[C_DISPLAY] = NO_BOX;
    // What is over the page is out of the flow, whatever the sheet says.
    if ((tag === BACKDROP || name.endsWith("dialog-modal") || listed === 2) && !" absolute fixed ".includes(` ${wordOf(v.get(C_POSITION))} `)) v.values[C_POSITION] = ABSOLUTE;
    if (tag !== "summary" && !isMadeName(tag) && isClosed(node.parent)) v.values[C_DISPLAY] = NO_BOX;
    out.turns = undefined;
    if (v.rare && v.get(C_TRANSITION_DURATION) !== undefined) out.turns = turnsOf(wordOf(v.get(C_TRANSITION)) || "all", wordOf(v.get(C_TRANSITION_DURATION)), wordOf(v.get(C_TRANSITION_TIMING)) || "ease", wordOf(v.get(C_TRANSITION_DELAY)) || "0s");
    out.says = (v.get(C_COLOR) === undefined ? 0 : SAYS_COLOR) | (v.get(C_VISIBILITY) === undefined ? 0 : SAYS_SEEN) | (v.get(C_FONT_SIZE) === undefined ? 0 : SAYS_SIZE)
      | (v.get(C_LETTER_SPACING) === undefined ? 0 : SAYS_SPACING) | (v.get(C_LINE_HEIGHT) === undefined ? 0 : SAYS_LINE) | (isClosed(node) ? SAYS_SHUT : 0);
    out.until = putAnimations(v, this.sheet.source.keyframes, this.view.time, out.env);
    // What is important of a transform or an opacity goes before what the track says of them.
    const fade = v.get(C_OPACITY), move = v.get(C_TRANSFORM);
    if (out.until > 0) putImportant(v, matched, out.env);
    out.track = v.get(C_OPACITY) === fade && v.get(C_TRANSFORM) === move ? track : undefined;
    out.clock = clock;
    if (out.id === 0) out.id = newStyle(); else mem.fill(styleTable + out.id * STYLE, 0, STYLE);
    if (words !== undefined && into === undefined) this.words.set(out.id, words);
    const s = styleTable + out.id * STYLE;
    if (parts !== undefined) parts.before(out, v, parent);
    computeText(out, v, parent);
    const typed = name === "input";
    if (typed) { out.white = WHITE_PRE; out.nowrap = true; }
    // The cursor of a field goes letter by letter.
    if (typed || tag === "textarea") out.face &= ~WORD_FACE;
    computeLooks(out, v, parent);
    writeText(s, out);
    writeBox(s, out, v, parent, tag, native, typed);
    if (native && (state & SELECTOR_STATE_CHECKED) !== 0) {
      mem.writeI32(s, S_MARK, !dot ? WHITE : (state & SELECTOR_STATE_DISABLED) !== 0 ? DOT_OFF : mem.readI32(s, S_LINES));
      mem.writeI32(s, S_PAINT, mem.readI32(s, S_PAINT) | (dot ? L_DOT : L_CHECK));
    }
    return out;
  }
}
