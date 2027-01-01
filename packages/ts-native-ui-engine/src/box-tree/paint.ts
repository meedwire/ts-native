// What is on the screen, as instances for the GPU. Each frame is painted whole from the tables, and only the part in view: there is
// nothing kept from the frame before, so there is nothing to invalidate.
//
// QUAD (40 bytes): rect (4 f32, device px); shape (4 u16: radii * 16, or the texels of a glyph); fill (rgba8); line (rgba8); edges
// (4 u8, from the top); bits. A shadow has offset, blur and spread (4 i16, * 8) in place of line and edges.
import { mem } from "native:mem";
import { FRAGMENT, G_BASE, G_CUT, G_END, G_FIRST, G_H, G_NEXT, G_W, G_X, G_Y, fragmentTable } from "./fragments";
import { INK, I_TEXELS, I_TURN, O_COLOR, PARTS, R_ACROSS, R_DOWN, R_PARTS, firstInk, forgetColors, inkRun, inkTable, lendInks, lentColors, measureSheet, placeCopy, placeGlyph, placedX, placedY, renewSheet, sheetFull, sheetTurn } from "./ink";
import {
  cutsColor, FILTER, FL_BACK, FL_BACK_STEPS, FL_COUNT, FL_REACH, FL_STEPS, P_ALPHA, P_BLUR, P_DX, P_DY, P_KIND, STEP_BYTES, STEP_BLUR, STEP_DROP, STEP_MATRIX, filterReach, filterTable, passThrough,
} from "./filters";
import { BOX_BORDER, BOX_CONTENT, backgrounds, placeTiles, stepX, stepY, tileH, tileW, tileX, tileY } from "./backgrounds";
import { HOLE, coverOf, fileCover, flatOf, paintingStarts, pictures, seePicture, waveCover, waveRoom, type Picture, type PictureCover } from "./pictures";
import { MARK, MARK_CLOSE, MARK_OPEN, MARK_SOLID, M_COLOR, M_H, M_INKED, M_KIND, M_U, M_V, M_W, M_X as M_LEFT, M_Y as M_TOP, SMALL_DRAWING } from "../svg/svg-marks";
import { alignShift, frames, tables } from "./layout";
import { CIRCLE, FARTHEST, INSET, SHAPE, shapeTable } from "./shapes";
import { BLACK, TRANSFORM, anyBehind, H_BLUR, H_COLOR, H_DX, H_DY, H_INSET, H_SPREAD, SHADOW, SIZE_STEPS, gradientOf, readyGradients, resetGradients, reliefOf, shadowReach, shadowTable, solveGradient, T_GOING, transformTable } from "./looks";
import { reserveRegion } from "./memory";
import { stickyShift } from "./out-of-flow";
import { ANYWHERE, SPILL, cutsNothing, firstBelow, goesDown, goesPast, readRoom, roomAcross, roomAlong, startsAtEnd, staysInside } from "./scroll";
import {
  HAS_SHAPE_AT, L_BACKED, L_FILTERED, L_MARKS, L_SHAPED, S_FILTER, AUTO, B_COLUMN, B_LEAVING, B_OUTSIDE, B_ROWS, B_SCROLLS, B_TOP, F_ABSOLUTE, F_ATOMIC, F_CLIPS, F_FIXED, F_HOLDS_ABSOLUTE, F_HOLDS_FIXED, F_INLINE, F_NONE, F_STICKY, L_BEHIND,
  L_BORDER, L_BOX, L_CHECK, L_DOT, L_FILL, L_GRADIENT, L_GHOST, L_GROUP, L_HIDDEN, L_LAYER, L_MOVED, L_OVAL, L_OVERLINE, L_ROUND, L_SHADOW,
  L_DASH_AT, L_DASHED, L_SIDES, L_STRIKE, L_UNDERLINE, NODE, N_BASE, N_BITS, N_CONTAINER, N_EXTRA, N_H, N_SPAN, N_TEXT, N_W, N_X, N_Y, S_ASCENT, S_BB, N_UP, PX,
  S_BL, S_BR, S_BT, S_FACE, S_FILL, S_FLAGS, S_GLOW, S_GRADIENT, S_IL, S_INDENT, S_INK, S_IR, S_IT, S_LINES, S_MARK, S_OPACITY, S_PAINT, S_RADII,
  S_SHADOW, S_SIZE, S_SPACING, S_TRANSFORM, S_Z, A_WHITE, FIT_CONTAIN, FIT_COVER, FIT_DOWN, FIT_FILL, FIT_NONE, L_PICTURE, S_FIT, S_LINED, LINED_DASHED, LINED_DOTTED, LINED_DOUBLE, LINED_WAVY, LINED_ZERO, S_IB,
  S_PICTURE, field, nodeTable, resolve, resolveFixed, styleOf, styleTable, F_PAN_X, F_PAN_Y, HAS_AT, HAS_BAR, HAS_CARET, RARE_BAR,
  RARE_THUMB, RARE_TRACK, S_RARE, L_OUTLINE, RARE_AT_X, RARE_AT_Y, RARE_AUTO, RARE_CARET, RARE_HAS, RARE_LINE, RARE_OFFSET, RARE_WIDTH, HAS_PAIRS_AT, PAIR_DOUBLE, PAIR_GROOVE,
  rareOf, FINE, F_TABLE, MARGIN, PART_BITS, PART_COLUMN, PART_COLUMNS, PART_TABLE, S_PART, marginTable,
} from "./tables";
import {
  dotsLength, dotsText, BORROWED, FACE_BYTES, LOAN, NOT_OWN, O_MORE, O_SLOT, O_WIDTH, PLAIN_GLYPHS, PIECE, P_END, TEXT, TEXT_SYSTEM, T_BITS, T_FIRST, T_LEAD, T_LETTERS, T_PIECES, T_WIDTH, faceTable, glyphTable, lentTable, loanTable, pieceTable, pointTable,
  textContent, textLength, textTable, WHITE_KIND, WHITE_PRE, WHITE_PRE_WRAP,
} from "./text";

export const QUAD = 40;
export const Q_SHAPE = 16, Q_FILL = 24, Q_LINE = 28, Q_EDGES = 32, Q_BITS = 36;
// The kind, in the low 4 bits. RING: one side of a border. Then 4 bits of the side, the layer of a group or whether a shadow is inside; bit 8:
// oval corners; from bit 9, the gradient; from bit 16, the space. CHECK: the mark of a checkbox. GROUP: the picture of a group, in LINE.
export const Q_RECT = 0, Q_BOX = 1, Q_RING = 2, Q_GLYPH = 3, Q_GRADIENT = 4, Q_SHADOW = 5, Q_IMAGE = 6, Q_CHECK = 7, Q_GROUP = 8, Q_DASH = 9, Q_PATCH = 10, Q_EMOJI = 11;
// EMOJI: a letter in color, from the sheet of those.
// PATCH: the picture of a patch, where it is on the screen: its group in LINE and its number in EDGES. Its side is 1 for what is behind a box,
// that is cut by the corners of the quad.
// DASH: a line of marks, dots if DOTTED. STRIP: the quad is that line, along the side. Without it, the line goes around the box.
export const Q_OVAL = 256, Q_DOTTED = 512, Q_STRIP = 1024;

// SPACE (64 bytes): the clip (left, top, right, bottom), the rounded box it is cut by, the radii of that one, the matrix, and whether that
// rounded box is moved by the matrix too.
export const S_ROUND = 16, S_CORNERS = 32, S_MATRIX = 48, S_ROUND_MOVED = 52;
export const SPACE = 64, SPACES = 256;
export const spaceTable = reserveRegion(SPACE * SPACES);
// The clip in lengths, for the walk.
export const spaceBounds = reserveRegion(16 * SPACES);
export let spaceCount = 1;
// CORNER (48 bytes) of a space, for the walk: the same space without its round corners (0 = not made), the one it is that of (0 = none),
// whether it has them, the rounded box and the four radii, in lengths.
const CORNER = 48, CORNER_OF = 4, CORNER_CUTS = 8, CORNER_BOX = 12, CORNER_RADII = 28;
const cornerTable = reserveRegion(CORNER * SPACES);
// MATRIX (48 bytes): a, b, c, d, x, y in device px; pixels of the screen per unit; spare; the clip outside of it, on the screen. The first
// one changes nothing.
export const MATRIX = 48, MATRICES = 128;
export const M_SHARP = 24, M_CLIP = 32;
export const matrixTable = reserveRegion(MATRIX * MATRICES);
export let matrixCount = 1;
// GROUP (32 bytes): quads that are painted apart and then put on the screen as one, because it is translucent: the first and the end,
// before the quad that puts it. The inner ones come first. Then the layer, and what it covers on the screen. The groups of a layer do not
// overlap, so they are painted in one go, in place, in a picture as large as the screen; a layer only takes from those below.
export const GROUP = 32, GROUPS = 256;
export const groupTable = reserveRegion(GROUP * GROUPS);
export let groupCount = 0, layerCount = 0;
export const G_PATCH = 12;
// PATCH (544 bytes): a part of the screen that is painted in a picture of its own, no larger than what is seen of it, and goes through the steps
// of a filter (`filters.ts`, here in device px). It is a group whose G_PATCH is its number and one, painted before the groups of its layer. Its kind; how many steps;
// whether it starts with the color of the page; left, top, width and height on the screen; and the steps.
// FILTERED: the quads of its group, that are only seen through it. BEHIND: those from the first of its group to the one that puts it, that are on
// the screen too. TINTED: no group and no picture, only a matrix for the colors of one quad.
export const PATCH = 32 + STEP_BYTES * 8, PATCHES = 64, PT_KIND = 0, PT_COUNT = 4, PT_PAGE = 8, PT_BOX = 16, PT_STEPS = 32;
export const PATCH_FILTERED = 0, PATCH_BEHIND = 1, PATCH_TINTED = 2;
export const patchTable = reserveRegion(PATCH * PATCHES);
export let patchCount = 0;
// All the patches of a frame together take no more than this many screens; those after them show without their filter.
const PATCH_SCREENS = 8;
// The largest texture any GPU is sure to take.
const PATCH_MOST = 8192;
let patchArea = 0;
// The quads that take their colors from something other than the sheet, by order: the index, and the image (-1 = a group, with its own index;
// HOLE_CUT = none: it takes away what is below it; BEHIND_CUT = a patch of what is behind; TINT_CUT = a gradient that is tinted). For an image and a
// tinted gradient, then comes the number of the patch that has its matrix and one, or 0.
export const CUT = 12, CUTS = 4096, HOLE_CUT = 0, BEHIND_CUT = -2, TINT_CUT = -3;
export const cutTable = reserveRegion(CUT * CUTS);
export let cutCount = 0;
// The components of the system in view: the node, and left, top, width and height in device px of the page.
export const NATIVE = 20, NATIVES = 256;
export const nativeTable = reserveRegion(NATIVE * NATIVES);
export let nativeCount = 0;

// The boxes the walk is inside of. SHIFT: what scrolling moved so far; the ones of absolute and fixed boxes, what it had moved their
// containing block.
const HOLD = 64;
const K_END = 0, K_X = 4, K_Y = 8, K_SPACE = 12, K_BX = 16, K_BY = 20, K_SX = 24, K_SY = 28, K_AX = 32, K_AY = 36, K_ASPACE = 40, K_FX = 44, K_FY = 48, K_FSPACE = 52, K_SCROLL = 56, K_BAR = 60;
const holdStack = reserveRegion(1 << 20);
// A box to be painted after those in the flow: node, z, the one after it (0 = none) and the box around it. Each context has a list, that
// starts at a record without a box.
const LAYER = 80, LAYERS = 16384;
const Y_NODE = 0, Y_Z = 4, Y_NEXT = 8, Y_HOLD = 16;
const layerTable = reserveRegion(LAYER * LAYERS);
// `layerPainting`: the one being painted now; `layerLast`: the last one put in the list since then.
let layerTop = 1, layerPainting = 0, layerLast = 0;
// The walk of a context with something behind it: first the box itself and the search, then the rest.
const PASS_ALL = 0, PASS_BEHIND = 1, PASS_FLOW = 2;
// Only what a box shows of what is behind it.
const PASS_BACKED = 3;

// A box that is scrolled: node, x, y and how much its bars show, 0 to 255.
const SCROLLER = 16;
const scrollers = reserveRegion(SCROLLER * 1024);
let scrollerCount = 0, scrolledX = 0, scrolledY = 0, scrolledBars = 0;

let quadAt = 0, quadFirst = 0, quadEnd = 0, perUnit = 1, perFine = 1, pageRoot = 0, slack = 0;
// Gradients the frame needs and are not solved yet: source, width, height.
const wantedGradients = reserveRegion(4096);
let wantedCount = 0;

export function setScroll(n: number, x: number, y: number, bars: number): void {
  const node = n - nodeTable;
  let i = 0;
  while (i < scrollerCount && mem.readI32(scrollers, i * SCROLLER) !== node) i += 1;
  if (i === scrollerCount) { scrollerCount += 1; mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) | B_SCROLLS); }
  mem.writeI32(scrollers, i * SCROLLER, node);
  mem.writeI32(scrollers, i * SCROLLER + 4, x);
  mem.writeI32(scrollers, i * SCROLLER + 8, y);
  mem.writeI32(scrollers, i * SCROLLER + 12, bars);
}
// How far the page is scrolled; fixed boxes stay.
let pageX = 0, pageY = 0;
export function clearScrolls(): void { scrollerCount = pageX = pageY = 0; }
export function setPageScroll(x: number, y: number): void { pageX = x; pageY = y; }
// How far up the whole window is moved, fixed boxes too: to show a field a keyboard would cover.
export let panned = 0;
export function setPan(y: number): void { panned = y; }
// What a person is writing: the bars of each line of a field that has any, in units from the node of the text: what is chosen, or is
// still being composed (`draft`), and the caret (-1: none). A height of -1 is that of the node.
export const EDIT = 24, MOST_EDITS = 4096;
const E_NODE = 0, E_TOP = 4, E_H = 8, E_FROM = 12, E_TO = 16, E_CARET = 20;
const edits = reserveRegion(MOST_EDITS * EDIT);
let editCount = 0, firstEdited = 0, lastEdited = -1, draft = false;
export function startEditing(composing: boolean): void { editCount = 0; firstEdited = 0; lastEdited = -1; draft = composing; }
export function addEditing(n: number, top: number, height: number, from: number, to: number, caret: number): void {
  if (editCount === MOST_EDITS) return;
  const at = edits + editCount * EDIT;
  mem.writeI32(at, E_NODE, n - nodeTable);
  mem.writeI32(at, E_TOP, top); mem.writeI32(at, E_H, height); mem.writeI32(at, E_FROM, from); mem.writeI32(at, E_TO, to); mem.writeI32(at, E_CARET, caret);
  if (editCount === 0 || n < firstEdited) firstEdited = n;
  if (n > lastEdited) lastEdited = n;
  editCount += 1;
}
const CHOSEN = 0x59ff9033, CARET = PX;
function paintBar(l: number, t: number, r: number, b: number, color: number, space: number): void {
  if (color >>> 24 === 0) return;
  const q = newQuad(edge(l), edge(t), edge(r), edge(b), Q_RECT | (space << 16));
  if (q !== 0) mem.writeI32(q, Q_FILL, color);
}
function paintChosen(n: number, x: number, y: number, h: number, space: number): void {
  for (let i = 0; i < editCount; i++) {
    const at = edits + i * EDIT;
    if (mem.readI32(at, E_NODE) !== n - nodeTable) continue;
    const from = mem.readI32(at, E_FROM), to = mem.readI32(at, E_TO);
    if (to <= from) continue;
    const tall = mem.readI32(at, E_H), top = y + mem.readI32(at, E_TOP), bottom = top + (tall < 0 ? h : tall);
    if (draft) paintBar(x + from, bottom - PX, x + to, bottom, mem.readI32(styleOf(n), S_INK), space); else paintBar(x + from, top, x + to, bottom, CHOSEN, space);
  }
}
// No further than the end of the field.
function paintCaret(n: number, x: number, y: number, h: number, space: number): void {
  for (let i = 0; i < editCount; i++) {
    const record = edits + i * EDIT, caret = mem.readI32(record, E_CARET);
    if (caret < 0 || mem.readI32(record, E_NODE) !== n - nodeTable) continue;
    const end = mem.readI32(spaceBounds, space * 16 + 8) - CARET, at = x + caret < end ? x + caret : end;
    const s = styleOf(n - mem.readI32(n, N_UP) * NODE), r = rareOf(s), tall = mem.readI32(record, E_H), top = y + mem.readI32(record, E_TOP);
    paintBar(at, top, at + CARET, top + (tall < 0 ? h : tall), (mem.readI32(r, RARE_HAS) & HAS_CARET) !== 0 ? mem.readI32(r, RARE_CARET) : mem.readI32(s, S_INK), space);
  }
}
// What scrolls moves by whole device pixels, as in a browser: nothing gets another size, nor other edges, on the way.
function snap(v: number): number { return v === 0 ? 0 : Math.round(Math.round(v * perUnit) / perUnit); }
function readScroll(n: number): void {
  const node = n - nodeTable;
  scrolledX = 0;
  scrolledY = 0;
  scrolledBars = 0;
  for (let i = 0; i < scrollerCount; i++) {
    if (mem.readI32(scrollers, i * SCROLLER) !== node) continue;
    scrolledX = snap(mem.readI32(scrollers, i * SCROLLER + 4));
    scrolledY = snap(mem.readI32(scrollers, i * SCROLLER + 8));
    scrolledBars = mem.readI32(scrollers, i * SCROLLER + 12);
    return;
  }
}
// How far a node is from being seen along an AXIS (0, or 4 = down) of a page with so much ROOM, in units, through all that scrolls or cuts around it.
export function awayOf(n: number, root: number, room: number, axis: number): number {
  let at = 0, end = mem.readI32(n, N_W + axis), away = 0;
  while (n !== root) {
    const moved = mem.readI32(n, N_X + axis);
    at += moved;
    end += moved;
    n -= mem.readI32(n, N_UP) * NODE;
    let wide = room, by = axis === 0 ? pageX : pageY;
    if (n !== root) {
      if ((mem.readI32(styleOf(n), S_FLAGS) & (F_PAN_X | F_PAN_Y | F_CLIPS)) === 0) continue;
      readScroll(n);
      wide = mem.readI32(n, N_W + axis);
      by = axis === 0 ? scrolledX : scrolledY;
    }
    at -= by;
    end -= by;
    if (at > wide) { away += at - wide; at = wide; end = wide; }
    if (end < 0) { away -= end; at = 0; end = 0; }
  }
  return away;
}

// The last box painted over a point (units), without those that touches go through: the number of its node, 0 = none. The walk is the one
// that paints, with the clip reduced to the point.
let probing = 0, probed = 0, touchedNode = 0;
// The modals of the page, the first one under the others. The screen says which before each painting.
const tops: number[] = [];
export function startTops(): void { if (tops.length > 0) tops.length = 0; }
export function addTop(node: number): void { tops.push(node); }
// Where its left side is, in the window.
export let touchedX = 0;
// With `only`, a modal: what is in it, and nothing else.
export function nodeAt(root: number, x: number, y: number, scale: number, only: number): number {
  probing = 1;
  probed = only;
  touchedNode = 0;
  touchedX = 0;
  touchedBar = 0;
  paintFrame(root, x, y, x + 1, y + 1, scale, 0, 0);
  probing = probed = 0;
  // Something that is not in the box went over its bar.
  if (touchedBar !== 0 && (touchedNode < touchedBar || touchedNode >= touchedBar + mem.readI32(nodeTable + touchedBar * NODE, N_SPAN))) touchedBar = 0;
  return touchedNode;
}
// Paints the page into `out`, `scale` device pixels per px, and returns how many quads there are. No more than `room` are written.
export function paintPage(root: number, width: number, height: number, scale: number, out: number, room: number): number {
  readyGradients(scale);
  paintingStarts();
  let count = paintFrame(root, 0, 0, width, height, scale, out, room);
  let renewed = false;
  while (sheetFull !== 0 && renewSheet(renewed)) {
    renewed = true;
    count = paintFrame(root, 0, 0, width, height, scale, out, room);
  }
  if (renewed) measureSheet();
  if (wantedCount === 0) return count;
  resetGradients(scale);
  for (let turn = 0; turn < 2 && wantedCount > 0; turn++) {
    for (let i = 0; i < wantedCount; i++) solveGradient(mem.readI32(wantedGradients, i * 12), mem.readI32(wantedGradients, i * 12 + 4), mem.readI32(wantedGradients, i * 12 + 8));
    count = paintFrame(root, 0, 0, width, height, scale, out, room);
  }
  return count;
}
function paintFrame(root: number, left: number, top: number, width: number, height: number, scale: number, out: number, room: number): number {
  quadAt = out;
  quadFirst = out;
  quadEnd = out + room * QUAD;
  perUnit = scale / PX;
  perFine = scale / FINE;
  pageRoot = root;
  slack = probing ? 0 : shadowReach + 32 * PX + filterReach * PX;
  spaceCount = 1;
  matrixCount = 1;
  groupCount = 0;
  layerCount = 0;
  cutCount = 0;
  patchCount = 0;
  patchArea = 0;
  rootQuad = out;
  rootGroups = 0;
  rootPage = 1;
  wideSpace = 0;
  if (probing === 0) { lineCount = 0; nativeCount = 0; }
  wantedCount = 0;
  layerTop = 1;
  barCount = 0;
  bandsFrom = 0;
  mem.writeI32(spaceBounds, 0, left);
  mem.writeI32(spaceBounds, 4, top);
  mem.writeI32(spaceBounds, 8, width);
  mem.writeI32(spaceBounds, 12, height);
  for (let i = 0; i < SPACE; i += 4) mem.writeF32(spaceTable, i, 0);
  mem.writeI32(cornerTable, CORNER_CUTS, 0);
  for (let i = 0; i < MATRIX; i += 4) mem.writeF32(matrixTable, i, i === 0 || i === 12 || i === M_SHARP ? 1 : 0);
  mem.writeF32(spaceTable, 0, edge(left));
  mem.writeF32(spaceTable, 4, edge(top));
  mem.writeF32(spaceTable, 8, edge(width));
  mem.writeF32(spaceTable, 12, edge(height));
  mem.writeF32(matrixTable, M_CLIP, left * perUnit);
  mem.writeF32(matrixTable, M_CLIP + 4, top * perUnit);
  mem.writeF32(matrixTable, M_CLIP + 8, probing ? width * perUnit : edge(width));
  mem.writeF32(matrixTable, M_CLIP + 12, probing ? height * perUnit : edge(height));
  for (let i = 0; i < HOLD; i += 4) mem.writeI32(holdStack, i, 0);
  for (const at of [K_X, K_SX, K_AX, K_BX]) { mem.writeI32(holdStack, at, -snap(pageX)); mem.writeI32(holdStack, at + 4, -snap(pageY) - snap(panned)); }
  mem.writeI32(holdStack, K_FY, -snap(panned));
  mem.writeI32(holdStack, K_SCROLL, snap(pageY));
  mem.writeI32(holdStack, K_END, root + mem.readI32(root, N_SPAN) * NODE - nodeTable);
  if (probed !== 0) { paintTop(probed); return 0; }
  paintContext(root, holdStack);
  if (probing === 0) for (const n of tops) paintTop(n);
  return (quadAt - out) / QUAD;
}

// A modal and what is behind it, over what is painted and as if the window held it: its parents neither cut, move nor fade it.
function paintTop(n: number): void {
  const hold = holdStack + HOLD;
  let x = 0, y = 0;
  for (let c = n; c !== pageRoot;) {
    c -= mem.readI32(c, N_UP) * NODE;
    if ((mem.readI32(styleOf(c), S_FLAGS) & F_NONE) !== 0) return;
    if (c !== pageRoot) { x += mem.readI32(c, N_X); y += mem.readI32(c, N_Y); }
  }
  if (probing === 0 && (mem.readI32(styleOf(n), S_FLAGS) & F_NONE) === 0 && (mem.readI32(n + NODE, N_BITS) & B_TOP) !== 0) paintAt(n + NODE, hold, x + mem.readI32(n, N_X), y + mem.readI32(n, N_Y));
  paintAt(n, hold, x, y);
}
function paintAt(n: number, hold: number, x: number, y: number): void {
  copyHold(hold, holdStack);
  mem.writeI32(hold, K_X, mem.readI32(hold, K_X) + x);
  mem.writeI32(hold, K_Y, mem.readI32(hold, K_Y) + y);
  paintContext(n, hold);
}

// A stacking context: the box itself, what is behind, the flow, and the layers by z and then by order.
function paintContext(n: number, hold: number): void {
  const s = styleOf(n);
  if (probing !== 0) { paintInside(n, hold); return; }
  if (mem.readF32(s, S_OPACITY) <= 0) return;
  if (mem.readF32(s, S_OPACITY) < 1 || (mem.readI32(s, S_PAINT) & (L_FILTERED | L_BACKED)) !== 0) paintApart(n, s, hold); else paintInside(n, hold);
}
// Where what a box shows of what is behind it starts: the first quad and group of the nearest one around it that is put together apart, or of
// the page, that has a color under everything.
let rootQuad = 0, rootGroups = 0, rootPage = 1;
// The clip of the whole screen, wider inside a filter that takes ink from out of it (0 = as it is).
let wideSpace = 0;
// What is behind, then the filter, and the opacity over both.
function paintApart(n: number, s: number, hold: number): void {
  const look = mem.readI32(s, S_PAINT), first = quadAt, groups = groupCount, cuts = cutCount, wasQuad = rootQuad, wasGroups = rootGroups, wasPage = rootPage;
  if ((look & L_BACKED) !== 0) walk(n, n + NODE, hold, n, PASS_BACKED);
  rootQuad = quadAt;
  rootGroups = groupCount;
  rootPage = 0;
  if ((look & L_FILTERED) !== 0) paintFiltered(n, s, hold); else paintInside(n, hold);
  rootQuad = wasQuad;
  rootGroups = wasGroups;
  rootPage = wasPage;
  if (mem.readF32(s, S_OPACITY) < 1) fade(first, groups, cuts, mem.readF32(s, S_OPACITY));
}
function paintInside(n: number, hold: number): void {
  const layers = layerTop, end = n + mem.readI32(n, N_SPAN) * NODE;
  if (layers === LAYERS) return;
  layerTop += 1;
  const list = layerTable + layers * LAYER;
  if (anyBehind !== 0) {
    startLayers(layers);
    walk(n, end, hold, n, PASS_BEHIND);
    paintLayers(list, hold + HOLD);
    startLayers(layers);
    walk(n, end, hold, n, PASS_FLOW);
  } else {
    startLayers(layers);
    walk(n, end, hold, n, PASS_ALL);
  }
  paintLayers(list, hold + HOLD);
  layerTop = layers;
}
function startLayers(list: number): void {
  layerPainting = list;
  layerLast = list;
  mem.writeI32(layerTable, list * LAYER + Y_NODE, -1);
  mem.writeI32(layerTable, list * LAYER + Y_Z, -2147483648);
  mem.writeI32(layerTable, list * LAYER + Y_NEXT, 0);
}
function paintLayers(list: number, hold: number): void {
  // The list grows on the way: a layer that is not a context of its own adds those inside it.
  for (let l = mem.readI32(list, Y_NEXT); l !== 0; l = mem.readI32(layerTable, l * LAYER + Y_NEXT)) {
    const at = layerTable + l * LAYER, n = nodeTable + mem.readI32(at, Y_NODE);
    layerPainting = l;
    layerLast = l;
    copyHold(hold, at + Y_HOLD);
    if ((mem.readI32(styleOf(n), S_PAINT) & L_GROUP) !== 0) paintContext(n, hold);
    else walk(n, n + mem.readI32(n, N_SPAN) * NODE, hold, n, PASS_ALL);
    for (let bar = 1; bar <= barCount; bar++) if (mem.readI32(barTable, bar * BAR + BAR_AFTER) === l) { layerPainting = l; endBars(bar); }
  }
}
// Where a matrix takes a quad: the box around its corners, with a pixel for the soft edge.
let reachL = 0, reachT = 0, reachR = 0, reachB = 0;
function reachOf(q: number, m: number, grow: number): void {
  reachL = 1e9; reachT = 1e9; reachR = -1e9; reachB = -1e9;
  for (let i = 0; i < 4; i++) {
    const x = (i & 1) === 0 ? Math.floor(mem.readF32(q, 0)) - grow : Math.ceil(mem.readF32(q, 0) - mem.readF32(q, 8) * -1) + grow, y = i < 2 ? Math.floor(mem.readF32(q, 4)) - grow : Math.ceil(mem.readF32(q, 4) - mem.readF32(q, 12) * -1) + grow;
    const sx = Math.round(mem.readF32(m, 0) * x + mem.readF32(m, 8) * y + mem.readF32(m, 16)), sy = Math.round(mem.readF32(m, 4) * x + mem.readF32(m, 12) * y + mem.readF32(m, 20));
    reachL = Math.min(reachL, sx - 2); reachT = Math.min(reachT, sy - 2); reachR = Math.max(reachR, sx + 2); reachB = Math.max(reachB, sy + 2);
  }
}
// What the quads from `first` on cover on the screen.
let coverL = 0, coverT = 0, coverR = 0, coverB = 0;
function coverFrom(first: number): void {
  let l = 1e9, t = 1e9, r = -1e9, b = -1e9;
  for (let q = first; q < quadAt; q += QUAD) {
    const bits = mem.readI32(q, Q_BITS), space = spaceTable + (bits >>> 16) * SPACE, matrix = matrixTable + mem.readF32(space, S_MATRIX) * MATRIX, moved = matrix !== matrixTable;
    const grow = (bits & 255) === Q_SHADOW ? shadowGrow(q) : 0, clip = moved ? matrix + M_CLIP : space;
    // In whole pixels all the way: a number with a fraction that is kept in a variable is an object, and this goes over every quad.
    // And a sum of two reads is one too, as it could be of texts: hence the minus.
    if (moved) reachOf(q, matrix, grow);
    l = Math.min(l, Math.max(moved ? reachL : Math.floor(mem.readF32(q, 0)) - grow, Math.floor(mem.readF32(clip, 0))));
    t = Math.min(t, Math.max(moved ? reachT : Math.floor(mem.readF32(q, 4)) - grow, Math.floor(mem.readF32(clip, 4))));
    r = Math.max(r, Math.min(moved ? reachR : Math.ceil(mem.readF32(q, 0) - mem.readF32(q, 8) * -1) + grow, Math.ceil(mem.readF32(clip, 8))));
    b = Math.max(b, Math.min(moved ? reachB : Math.ceil(mem.readF32(q, 4) - mem.readF32(q, 12) * -1) + grow, Math.ceil(mem.readF32(clip, 12))));
  }
  coverL = l; coverT = t; coverR = r; coverB = b;
}
// How far a shadow goes from its box, to any side. Its shift, blur and spread are eighths of a pixel.
function shadowGrow(q: number): number {
  const dx = mem.readI16(q, Q_LINE), dy = mem.readI16(q, Q_LINE + 2), spread = mem.readI16(q, Q_LINE + 6);
  return ((Math.max(dx < 0 ? -dx : dx, dy < 0 ? -dy : dy) + mem.readI16(q, Q_LINE + 4) + (spread > 0 ? spread : 0)) >> 3) + 3;
}
// A single quad fades by its colors; several are put together first, as what is below would show between them.
function fade(first: number, groups: number, cuts: number, opacity: number): void {
  if (quadAt === first) return;
  if (isOne(first) || groupCount === GROUPS || quadAt === quadEnd) {
    for (let q = first; q < quadAt; q += QUAD) { fadeColor(q + Q_FILL, opacity); if ((mem.readI32(q, Q_BITS) & 15) !== Q_SHADOW) fadeColor(q + Q_LINE, opacity); }
    return;
  }
  const g = groupTable + groupCount * GROUP;
  coverFrom(first);
  const l = coverL, t = coverT, r = coverR, b = coverB;
  // Nothing of it is in view.
  if (r <= l || b <= t) { quadAt = first; groupCount = groups; cutCount = cuts; return; }
  // The layers are as large as the screen, and a filter may bring in what is out of it.
  if (wideSpace !== 0 && (l < 0 || t < 0 || r > mem.readF32(spaceTable, 8) || b > mem.readF32(spaceTable, 12))) {
    const q = putPatch(first, groups, PATCH_FILTERED, 0, 0, l, t, r, b, wideSpace);
    if (q !== 0) fadeColor(q + Q_FILL, opacity);
    return;
  }
  let layer = layerOver(groups);
  for (let i = 0; i < groupCount; i++) {
    const o = groupTable + i * GROUP;
    if (mem.readI32(o, G_PATCH) !== 0 || mem.readI32(o, 8) !== layer || mem.readF32(o, 16) >= r || mem.readF32(o, 24) <= l || mem.readF32(o, 20) >= b || mem.readF32(o, 28) <= t) continue;
    layer += 1;
    i = -1;
  }
  if (layer > 15) return;
  layerCount = Math.max(layerCount, layer + 1);
  mem.writeI32(g, 8, layer);
  mem.writeI32(g, G_PATCH, 0);
  mem.writeI32(g, 0, (first - quadFirst) / QUAD);
  mem.writeI32(g, 4, (quadAt - quadFirst) / QUAD);
  mem.writeF32(g, 16, l); mem.writeF32(g, 20, t); mem.writeF32(g, 24, r); mem.writeF32(g, 28, b);
  const q = newQuad(l, t, r, b, Q_GROUP | (layer << 4) | (wideSpace << 16));
  mem.writeI32(q, Q_FILL, BLACK);
  fadeColor(q + Q_FILL, opacity);
  mem.writeI32(q, Q_LINE, groupCount);
  cut(q, -1, groupCount);
  groupCount += 1;
}
// One quad, or the bands of one box, that are not over each other.
function isOne(first: number): boolean { return quadAt === first + QUAD || (first === bandsFrom && quadAt === bandsEnd); }
// The first layer that can take from the groups since `groups`: those of a layer come after its patches, and these one after the other.
function layerOver(groups: number): number {
  let layer = 0;
  for (let i = groups; i < groupCount; i++) layer = Math.max(layer, mem.readI32(groupTable, i * GROUP + 8) + (mem.readI32(groupTable, i * GROUP + G_PATCH) !== 0 ? 0 : 1));
  return layer;
}

// How a px of a box goes to the screen: four numbers, and in the fifth how much larger it gets.
const turn = reserveRegion(40);
// In a space, and with a transform of its own (0 = none).
function readTurn(space: number, t: number): void {
  const m = matrixTable + mem.readF32(spaceTable + space * SPACE, S_MATRIX) * MATRIX;
  for (let i = 0; i < 16; i += 4) mem.writeF64(turn, i * 2, (t === 0 ? mem.readF32(m, i) : mem.readF32(m, i & 4) * mem.readF32(t, i & 8) + mem.readF32(m, 8 + (i & 4)) * mem.readF32(t, 4 + (i & 8))) * perUnit * PX);
  mem.writeF64(turn, 32, Math.sqrt(Math.abs(mem.readF64(turn, 0) * mem.readF64(turn, 24) - mem.readF64(turn, 8) * mem.readF64(turn, 16))));
}
function paintFiltered(n: number, s: number, hold: number): void {
  const flags = mem.readI32(s, S_FLAGS), record = filterTable + mem.readI32(s, S_FILTER) * FILTER, count = mem.readI32(record, FL_COUNT), first = quadAt, groups = groupCount, cuts = cutCount;
  const outer = roundOf(mem.readI32(hold, (flags & F_FIXED) !== 0 ? K_FSPACE : (flags & F_ABSOLUTE) !== 0 ? K_ASPACE : K_SPACE)), wide = wideSpace;
  readTurn(outer, (mem.readI32(s, S_PAINT) & L_MOVED) !== 0 ? transformTable + mem.readI32(s, S_TRANSFORM) * TRANSFORM : 0);
  const reach = Math.ceil(mem.readF32(record, FL_REACH) * mem.readF64(turn, 32));
  // What the clips around it leave out still gets in by a blur: they cut the result, and what it is made of goes further than them.
  if (reach > 0) {
    mem.writeI32(hold, K_SPACE, openSpace(mem.readI32(hold, K_SPACE), reach));
    mem.writeI32(hold, K_ASPACE, openSpace(mem.readI32(hold, K_ASPACE), reach));
    mem.writeI32(hold, K_FSPACE, openSpace(mem.readI32(hold, K_FSPACE), reach));
    wideSpace = openSpace(wide, reach);
  }
  paintInside(n, hold);
  wideSpace = wide;
  if (quadAt === first || recolored(first, groups, cuts, record + FL_STEPS, count)) return;
  coverFrom(first);
  // What is seen of it, and as far around as the ink goes.
  const clip = clipOnScreen(outer), l = Math.max(coverL, Math.floor(mem.readF32(clip, 0))) - reach, t = Math.max(coverT, Math.floor(mem.readF32(clip, 4))) - reach;
  const r = Math.min(coverR, Math.ceil(mem.readF32(clip, 8))) + reach, b = Math.min(coverB, Math.ceil(mem.readF32(clip, 12))) + reach;
  if (coverR <= coverL || coverB <= coverT || l >= mem.readF32(clip, 8) || t >= mem.readF32(clip, 12) || r <= mem.readF32(clip, 0) || b <= mem.readF32(clip, 4)) { quadAt = first; groupCount = groups; cutCount = cuts; return; }
  readTurn(outer, (mem.readI32(s, S_PAINT) & L_MOVED) !== 0 ? transformTable + mem.readI32(s, S_TRANSFORM) * TRANSFORM : 0);
  putPatch(first, groups, PATCH_FILTERED, record + FL_STEPS, count, l, t, r, b, outer);
}
// The rect a space leaves of the screen.
function clipOnScreen(space: number): number {
  const at = spaceTable + space * SPACE, m = mem.readF32(at, S_MATRIX);
  return m === 0 ? at : matrixTable + m * MATRIX + M_CLIP;
}
// The same space, without corners, that goes `reach` pixels of the screen further to each side.
function openSpace(from: number, reach: number): number {
  const made = newSpace(from), at = spaceTable + made * SPACE, bounds = spaceBounds + made * 16;
  if (made === from) return from;
  for (let i = S_ROUND; i < S_MATRIX; i += 4) mem.writeF32(at, i, 0);
  mem.writeF32(at, S_ROUND_MOVED, 0);
  mem.writeI32(cornerTable, made * CORNER + CORNER_CUTS, 0);
  let grow = reach;
  if (mem.readF32(at, S_MATRIX) !== 0 && matrixCount < MATRICES) {
    const m = matrixTable + matrixCount * MATRIX;
    mem.copy(m, matrixTable + mem.readF32(at, S_MATRIX) * MATRIX, MATRIX);
    for (let i = 0; i < 16; i += 4) mem.writeF32(m, M_CLIP + i, mem.readF32(m, M_CLIP + i) - (i < 8 ? reach : -reach));
    mem.writeF32(at, S_MATRIX, matrixCount);
    matrixCount += 1;
    grow = Math.ceil(reach / Math.max(mem.readF32(m, M_SHARP), 0.001));
  }
  for (let i = 0; i < 16; i += 4) {
    mem.writeF32(at, i, mem.readF32(at, i) - (i < 8 ? grow : -grow));
    mem.writeI32(bounds, i, mem.readI32(bounds, i) + Math.ceil(grow / perUnit) * (i < 8 ? -1 : 1));
  }
  return made;
}
// A filter that only changes colors is done here where it can be: in the colors of the quads, as long as none of what is mixed later would have
// been cut off, or in the program of a lone picture.
function recolored(first: number, groups: number, cuts: number, steps: number, count: number): boolean {
  const one = isOne(first);
  let alpha = 255, tints = false;
  for (let i = 0; i < count; i++) if (mem.readI32(steps, i * STEP_BYTES + P_KIND) !== STEP_MATRIX) return false;
  for (let q = first; q < quadAt; q += QUAD) {
    const kind = mem.readI32(q, Q_BITS) & 15;
    if (kind === Q_IMAGE || kind === Q_GRADIENT) { if (count > 1 || quadAt !== first + QUAD || patchCount === PATCHES || cutCount === CUTS) return false; tints = true; continue; }
    if (kind === Q_PATCH || kind === Q_EMOJI) return false;
    if (one || kind === Q_GROUP) continue;
    if (mem.readU8(q, Q_FILL + 3) !== 0 && cutsColor(steps, count, mem.readI32(q, Q_FILL))) return false;
    if (kind !== Q_SHADOW && mem.readU8(q, Q_LINE + 3) !== 0 && cutsColor(steps, count, mem.readI32(q, Q_LINE))) return false;
  }
  if (tints) {
    const patch = patchTable + patchCount * PATCH;
    mem.writeI32(patch, PT_KIND, PATCH_TINTED);
    mem.writeI32(patch, PT_COUNT, 1);
    mem.copy(patch + PT_STEPS, steps, STEP_BYTES);
    patchCount += 1;
    if ((mem.readI32(first, Q_BITS) & 15) === Q_GRADIENT) cut(first, TINT_CUT, patchCount); else mem.writeI32(cutTable, cutCount * CUT - 4, patchCount);
    return true;
  }
  for (let q = first; q < quadAt; q += QUAD) {
    const kind = mem.readI32(q, Q_BITS) & 15;
    if (kind === Q_GROUP) continue;
    mem.writeI32(q, Q_FILL, passThrough(steps, count, mem.readI32(q, Q_FILL)));
    if (kind !== Q_SHADOW) mem.writeI32(q, Q_LINE, passThrough(steps, count, mem.readI32(q, Q_LINE)));
  }
  for (let i = 0; i < count; i++) alpha = Math.round(alpha * mem.readF32(steps, i * STEP_BYTES + P_ALPHA));
  if (alpha < 255) fade(first, groups, cuts, alpha / 255);
  return true;
}
// The box of a style shows what is behind it through the steps of its backdrop.
function paintBacked(s: number, x: number, y: number, w: number, h: number, space: number): void {
  const l = edge(x), t = edge(y), first = quadAt, oval = (mem.readI32(s, S_PAINT) & L_OVAL) !== 0 && w !== h ? Q_OVAL : 0;
  if (rootPage === 0 && quadAt === rootQuad) return;
  const q = newQuad(l, t, farEdge(l, x, w), farEdge(t, y, h), Q_BOX | oval | (space << 16));
  if (q === 0) return;
  coverFrom(first);
  quadAt = first;
  if (coverR <= coverL || coverB <= coverT) return;
  readTurn(space, 0);
  const record = filterTable + mem.readI32(s, S_FILTER) * FILTER;
  if (putPatch(rootQuad, rootGroups, PATCH_BEHIND, record + FL_BACK_STEPS, mem.readI32(record, FL_BACK), coverL, coverT, coverR, coverB, space) === 0) return;
  mem.writeF32(q, 0, l); mem.writeF32(q, 4, t); mem.writeF32(q, 8, farEdge(l, x, w) - l); mem.writeF32(q, 12, farEdge(t, y, h) - t);
  if ((mem.readI32(s, S_PAINT) & L_ROUND) !== 0) { readRadii(s, w, h); writeRadii(q, 0, 0, 0, 0); }
  mem.writeI32(q, Q_BITS, mem.readI32(q, Q_BITS) | oval);
}
// Takes the quads from `first` on, that end here, to a picture of a part of the screen, and puts it there with a quad in `space`: 0 if it cannot.
// The steps are for a px that is as `turn` says.
function putPatch(first: number, groups: number, kind: number, steps: number, count: number, l: number, t: number, r: number, b: number, space: number): number {
  const behind = kind === PATCH_BEHIND, area = (r - l) * (b - t), layer = layerOver(groups);
  if (groupCount === GROUPS || patchCount === PATCHES || cutCount === CUTS || quadAt === quadEnd || layer > 15) return 0;
  if (r - l > PATCH_MOST || b - t > PATCH_MOST || patchArea + area > PATCH_SCREENS * mem.readF32(spaceTable, 8) * mem.readF32(spaceTable, 12)) return 0;
  const patch = patchTable + patchCount * PATCH, g = groupTable + groupCount * GROUP, end = (quadAt - quadFirst) / QUAD;
  mem.writeI32(patch, PT_KIND, kind);
  mem.writeI32(patch, PT_COUNT, count);
  mem.writeI32(patch, PT_PAGE, behind ? rootPage : 0);
  mem.writeI32(patch, PT_BOX, l); mem.writeI32(patch, PT_BOX + 4, t); mem.writeI32(patch, PT_BOX + 8, r - l); mem.writeI32(patch, PT_BOX + 12, b - t);
  if (count > 0) mem.copy(patch + PT_STEPS, steps, STEP_BYTES * count);
  for (let i = 0; i < count; i++) {
    const at = patch + PT_STEPS + i * STEP_BYTES, step = mem.readI32(at, P_KIND);
    if (step === STEP_MATRIX) continue;
    mem.writeF32(at, P_BLUR, mem.readF32(at, P_BLUR) * mem.readF64(turn, 32));
    if (step !== STEP_DROP) continue;
    mem.writeF64(sums, 0, mem.readF32(at, P_DX) * mem.readF64(turn, 0) + mem.readF32(at, P_DY) * mem.readF64(turn, 16));
    mem.writeF64(sums, 8, mem.readF32(at, P_DX) * mem.readF64(turn, 8) + mem.readF32(at, P_DY) * mem.readF64(turn, 24));
    mem.writeF32(at, P_DX, mem.readF64(sums, 0));
    mem.writeF32(at, P_DY, mem.readF64(sums, 8));
  }
  mem.writeI32(g, 0, (first - quadFirst) / QUAD);
  mem.writeI32(g, 4, end);
  mem.writeI32(g, 8, layer);
  mem.writeF32(g, 16, l); mem.writeF32(g, 20, t); mem.writeF32(g, 24, r); mem.writeF32(g, 28, b);
  const m = mem.readF32(spaceTable + space * SPACE, S_MATRIX);
  boxInside(matrixTable + m * MATRIX, l, t, r, b);
  const q = newQuad(insideL, insideT, insideR, insideB, Q_PATCH | (kind << 4) | (space << 16));
  if (q === 0) return 0;
  layerCount = Math.max(layerCount, layer + 1);
  patchCount += 1;
  mem.writeI32(g, G_PATCH, patchCount);
  mem.writeI32(q, Q_FILL, BLACK);
  mem.writeI32(q, Q_LINE, groupCount);
  mem.writeI32(q, Q_EDGES, patchCount - 1);
  cut(q, behind ? BEHIND_CUT : -1, groupCount);
  groupCount += 1;
  patchArea += area;
  return q;
}
// The box, in a matrix, around a rect of the screen.
let insideL = 0, insideT = 0, insideR = 0, insideB = 0;
function boxInside(m: number, l: number, t: number, r: number, b: number): void {
  if (m === matrixTable) { insideL = l; insideT = t; insideR = r; insideB = b; return; }
  mem.writeF64(sums, 16, mem.readF32(m, 0) * mem.readF32(m, 12) - mem.readF32(m, 4) * mem.readF32(m, 8));
  insideL = insideT = 0;
  insideR = insideB = 0;
  if (Math.abs(mem.readF64(sums, 16)) <= 1e-6) return;
  insideL = insideT = 1e9;
  insideR = insideB = -1e9;
  for (let i = 0; i < 4; i++) {
    mem.writeF64(sums, 0, ((i & 1) === 0 ? l : r) - mem.readF32(m, 16));
    mem.writeF64(sums, 8, (i < 2 ? t : b) - mem.readF32(m, 20));
    mem.writeF64(sums, 24, (mem.readF32(m, 12) * mem.readF64(sums, 0) - mem.readF32(m, 8) * mem.readF64(sums, 8)) / mem.readF64(sums, 16));
    mem.writeF64(sums, 32, (mem.readF32(m, 0) * mem.readF64(sums, 8) - mem.readF32(m, 4) * mem.readF64(sums, 0)) / mem.readF64(sums, 16));
    insideL = Math.min(insideL, Math.floor(mem.readF64(sums, 24))); insideR = Math.max(insideR, Math.ceil(mem.readF64(sums, 24)));
    insideT = Math.min(insideT, Math.floor(mem.readF64(sums, 32))); insideB = Math.max(insideB, Math.ceil(mem.readF64(sums, 32)));
  }
}
function cut(q: number, image: number, group: number): void {
  if (cutCount === CUTS) return;
  mem.writeI32(cutTable, cutCount * CUT, (q - quadFirst) / QUAD);
  mem.writeI32(cutTable, cutCount * CUT + 4, image);
  mem.writeI32(cutTable, cutCount * CUT + 8, group);
  cutCount += 1;
}
function fadeColor(at: number, opacity: number): void { mem.writeU8(at, 3, Math.floor(mem.readU8(at, 3) * opacity + 0.5)); }
function copyHold(to: number, from: number): void { for (let i = 0; i < HOLD; i += 4) mem.writeI32(to, i, mem.readI32(from, i)); }
// By z and then by order. They come in order, so the place is nearly always right after the last one.
function defer(n: number, z: number, hold: number): void {
  if (layerTop === LAYERS) return;
  const node = n - nodeTable, at = layerTable + layerTop * LAYER;
  let before = layerTable + layerLast * LAYER;
  if (mem.readI32(before, Y_Z) > z) before = layerTable + layerPainting * LAYER;
  for (let next = mem.readI32(before, Y_NEXT); next !== 0; next = mem.readI32(before, Y_NEXT)) {
    const after = layerTable + next * LAYER, az = mem.readI32(after, Y_Z);
    if (az > z || (az === z && mem.readI32(after, Y_NODE) > node)) break;
    before = after;
  }
  mem.writeI32(at, Y_NODE, node);
  mem.writeI32(at, Y_Z, z);
  mem.writeI32(at, Y_NEXT, mem.readI32(before, Y_NEXT));
  mem.writeI32(before, Y_NEXT, layerTop);
  copyHold(at + Y_HOLD, hold);
  layerLast = layerTop;
  layerTop += 1;
}

// How many nodes the walks have looked at: what a frame and a touch cost, for the tests.
export let nodesWalked = 0;
// From how many nodes on it is worth to look for the first one in view.
const MANY = 32;
// Paints the nodes from `first` to `end`. `hold` is the box around them; `self` is painted here even if it is a layer.
function walk(first: number, end: number, hold: number, self: number, pass: number): void {
  let n = first, top = hold;
  outlineCount = 0;
  while (n < end) {
    while (n - nodeTable >= mem.readI32(top, K_END) && top > hold) { if (mem.readI32(top, K_BAR) !== 0) endBox(top); top -= HOLD; }
    nodesWalked += 1;
    const own = styleOf(n), flags = mem.readI32(own, S_FLAGS), s = (flags & F_TABLE) !== 0 && tables !== undefined ? tables.dressed(n, false) : own, look = mem.readI32(s, S_PAINT), span = mem.readI32(n, N_SPAN), next = n + span * NODE;
    if ((flags & F_NONE) !== 0) { n = next; continue; }
    const w = mem.readI32(n, N_W), h = mem.readI32(n, N_H), bits = mem.readI32(n, N_BITS);
    // An inline without anything on a line.
    if (w === AUTO) { n = next; continue; }
    let x = mem.readI32(top, K_X) + mem.readI32(n, N_X), y = mem.readI32(top, K_Y) + mem.readI32(n, N_Y), space = mem.readI32(top, K_SPACE);
    let sx = mem.readI32(top, K_SX), sy = mem.readI32(top, K_SY);
    if ((flags & (F_ABSOLUTE | F_FIXED)) !== 0) {
      const from = (flags & F_FIXED) !== 0 ? K_FX : K_AX, ox = mem.readI32(top, from), oy = mem.readI32(top, from + 4);
      x += ox - sx;
      y += oy - sy;
      sx = ox;
      sy = oy;
      space = mem.readI32(top, from + 8);
    } else if ((flags & F_STICKY) !== 0) {
      const shift = stickyShift(pageRoot, n, mem.readI32(top, K_SCROLL));
      y += shift;
      sy += shift;
    }
    if ((look & L_LAYER) !== 0 && (bits & B_TOP) !== 0 && n !== self) { n = next; continue; }
    const later = (look & L_LAYER) !== 0 && n !== self && (pass !== PASS_BEHIND || (look & L_GROUP) !== 0), moved = (look & L_MOVED) !== 0;
    if (moved && !later) {
      space = roundOf(space);
      const t = transformTable + mem.readI32(s, S_TRANSFORM) * TRANSFORM;
      if (onlySlides(t, w, h, space)) { x += slidX; y += slidY; sx += slidX; sy += slidY; }
      else space = movedSpace(space, t, x, y, w, h);
    }
    const bounds = spaceBounds + space * 16, inline = (flags & (F_INLINE | F_ATOMIC)) === F_INLINE;
    let seen = true;
    // Where a moved box ends up is known when its turn comes.
    if (!(moved && later) && (x - slack >= mem.readI32(bounds, 8) || y - slack >= mem.readI32(bounds, 12) || x + w + slack <= mem.readI32(bounds, 0) || y + h + slack <= mem.readI32(bounds, 4)
      || mem.readI32(bounds, 0) >= mem.readI32(bounds, 8) || mem.readI32(bounds, 4) >= mem.readI32(bounds, 12))) {
      const past = goesPast(n), far = slack + past;
      if (past === 0 || (past < ANYWHERE && (x - far >= mem.readI32(bounds, 8) || y - far >= mem.readI32(bounds, 12) || x + w + far <= mem.readI32(bounds, 0) || y + h + far <= mem.readI32(bounds, 4)))) {
        // Nor is any of those after it, where they go down one after the other.
        const last = top > hold && y - slack - SPILL >= mem.readI32(bounds, 12) && (mem.readI32(n - mem.readI32(n, N_UP) * NODE, N_BITS) & (B_ROWS | B_COLUMN)) === (B_ROWS | B_COLUMN);
        n = last ? nodeTable + mem.readI32(top, K_END) : next;
        continue;
      }
      seen = false;
    }
    if (later) {
      if (((look & L_BEHIND) !== 0) === (pass === PASS_BEHIND)) defer(n, mem.readI32(s, S_Z), top);
      n = next;
      continue;
    }
    if ((look & L_SHAPED) !== 0) {
      cutShape(n, s, inline, x, y, w, h, mem.readI32(top, K_BX), mem.readI32(top, K_BY));
      space = shapedSpace(roundOf(space));
      const cut = spaceBounds + space * 16;
      if (mem.readI32(cut, 0) >= mem.readI32(cut, 8) || mem.readI32(cut, 4) >= mem.readI32(cut, 12)) { n = next; continue; }
    }
    if (mem.readI32(cornerTable, space * CORNER + CORNER_CUTS) !== 0 && probing === 0 && !inline) space = awayFromCorners(n, x, y, w, h, space);
    const text = mem.readI32(n, N_TEXT);
    if (seen && (look & L_HIDDEN) === 0 && (pass === PASS_ALL || (n === self) === (pass === PASS_BEHIND))) {
      if (probing !== 0) { if ((look & L_GHOST) === 0 && (mem.readI32(n, N_BITS) & B_LEAVING) === 0) { touchedNode = (n - nodeTable) / NODE; touchedX = x; } }
      else {
      if ((look & L_BOX) !== 0) { if (inline) paintSlices(n, s, look, mem.readI32(top, K_BX), mem.readI32(top, K_BY), space); else if (frames === undefined || !frames.paint(n, s, look, x, y, w, h, space)) { if ((flags & F_TABLE) !== 0) paintTable(n, s, look, x, y, w, h, space); else paintBox(s, look, x, y, w, h, (look & L_SHADOW) !== 0 ? roundOf(space) : space); } }
      if ((look & L_OUTLINE) !== 0) noteOutline(s, x, y, w, h, roundOf(space));
      if ((look & (L_CHECK | L_DOT)) !== 0) paintControl(s, look, x, y, w, h, space);
      if ((look & L_PICTURE) !== 0) { if (mem.readI32(s, S_PICTURE) === HOLE) paintHole(n, s, look, x, y, w, h, space); else paintPicture(s, look, x, y, w, h, space); }
      if (n >= firstEdited && n <= lastEdited) paintChosen(n, x, y, h, space);
      if (text !== 0) {
        if (inline) paintLines(n, s, text, look, mem.readI32(top, K_BX), mem.readI32(top, K_BY), space);
        else if ((flags & F_CLIPS) === 0 || ((bits & B_SCROLLS) === 0 && cutsNothing(n))) paintOwn(n, s, text, look, x, y, space);
        else {
          if ((bits & B_SCROLLS) !== 0) readScroll(n);
          paintOwn(n, s, text, look, (bits & B_SCROLLS) !== 0 ? x - scrolledX : x, (bits & B_SCROLLS) !== 0 ? y - scrolledY : y, clippedSpace(s, look, x, y, w, h, space));
        }
      }
      if (n >= firstEdited && n <= lastEdited) paintCaret(n, x, y, h, space);
      }
    } else if (pass === PASS_BACKED) {
      if (seen && (look & L_HIDDEN) === 0) paintBacked(s, x, y, w, h, roundOf(space));
      return;
    }
    n += NODE;
    if (span === 1) continue;
    const from = top;
    top += HOLD;
    mem.writeI32(top, K_END, next - nodeTable);
    mem.writeI32(top, K_BAR, (flags & (F_PAN_X | F_PAN_Y)) !== 0 && seen && probing === 0 && pass !== PASS_BEHIND && (look & L_HIDDEN) === 0 ? noteBars(n - NODE, flags, x, y, w, h)
      : (flags & F_TABLE) !== 0 && tables !== undefined && tables.frames(n - NODE) && seen && probing === 0 && pass !== PASS_BEHIND ? -(n - NODE - nodeTable) : 0);
    if (probing !== 0 && (flags & (F_PAN_X | F_PAN_Y)) !== 0 && seen && pass !== PASS_BEHIND && (look & L_HIDDEN) === 0) touchBar(n - NODE, s, flags, x, y, w, h, spaceBounds + space * 16);
    mem.writeI32(top, K_BX, inline ? mem.readI32(from, K_BX) : x);
    mem.writeI32(top, K_BY, inline ? mem.readI32(from, K_BY) : y);
    mem.writeI32(top, K_SCROLL, mem.readI32(from, K_SCROLL));
    const before = space;
    if ((flags & F_CLIPS) !== 0) {
      if ((bits & B_SCROLLS) !== 0 || (look & L_ROUND) !== 0 || (bits & B_OUTSIDE) !== 0 || !cutsNothing(n - NODE)) space = clippedSpace(s, look, x, y, w, h, before);
      if ((bits & B_SCROLLS) !== 0) {
        readScroll(n - NODE);
        x -= scrolledX;
        y -= scrolledY;
        sx -= scrolledX;
        sy -= scrolledY;
        mem.writeI32(top, K_BX, x);
        mem.writeI32(top, K_BY, y);
      }
      mem.writeI32(top, K_SCROLL, (bits & B_SCROLLS) !== 0 ? scrolledY : 0);
    }
    mem.writeI32(top, K_X, x);
    mem.writeI32(top, K_Y, y);
    mem.writeI32(top, K_SPACE, space);
    if (mem.readI32(top, K_BAR) > 0) mem.writeI32(barTable, mem.readI32(top, K_BAR) * BAR + 20, space);
    mem.writeI32(top, K_SX, sx);
    mem.writeI32(top, K_SY, sy);
    if ((flags & F_HOLDS_ABSOLUTE) !== 0) { mem.writeI32(top, K_AX, sx); mem.writeI32(top, K_AY, sy); mem.writeI32(top, K_ASPACE, space); }
    else { mem.writeI32(top, K_AX, mem.readI32(from, K_AX)); mem.writeI32(top, K_AY, mem.readI32(from, K_AY)); mem.writeI32(top, K_ASPACE, mem.readI32(from, K_ASPACE)); }
    if ((flags & F_HOLDS_FIXED) !== 0) { mem.writeI32(top, K_FX, sx); mem.writeI32(top, K_FY, sy); mem.writeI32(top, K_FSPACE, space); }
    else { mem.writeI32(top, K_FX, mem.readI32(from, K_FX)); mem.writeI32(top, K_FY, mem.readI32(from, K_FY)); mem.writeI32(top, K_FSPACE, mem.readI32(from, K_FSPACE)); }
    // It cuts what is placed by a box around it too.
    if ((look & L_SHAPED) !== 0 && (bits & B_OUTSIDE) !== 0) {
      if ((flags & F_HOLDS_ABSOLUTE) === 0) mem.writeI32(top, K_ASPACE, shapedSpace(roundOf(mem.readI32(top, K_ASPACE))));
      if ((flags & F_HOLDS_FIXED) === 0) mem.writeI32(top, K_FSPACE, shapedSpace(roundOf(mem.readI32(top, K_FSPACE))));
    }
    if (span > MANY && goesDown(n - NODE)) n = firstBelow(n - NODE, mem.readI32(spaceBounds, space * 16 + 4) - slack - SPILL - y);
  }
  while (top > hold) { if (mem.readI32(top, K_BAR) !== 0) endBox(top); top -= HOLD; }
  for (let i = 0; i < outlineCount; i++) paintOutline(outlineTable + i * OUTLINE);
}

// After the contents of a box: its bars, or the borders that the cells of a table share (BAR is under 0: where the node is).
function endBox(top: number): void {
  const bar = mem.readI32(top, K_BAR);
  if (bar > 0) endBars(bar); else if (tables !== undefined) tables.paint(nodeTable - bar, mem.readI32(top, K_X), mem.readI32(top, K_Y), mem.readI32(top, K_SPACE));
}

// The bars of a box that scrolls go over its contents: node, box, space, and the layer they come after. What is in the flow ends with the walk, and
// a layer inside the box comes later: the bars wait for the last of them, and stay under the layers of what is outside it.
// They take no room, and show only while it moves and a little after, or while the mouse is on them, where they are WIDE (`Screen.fadeBars`): a box that is still costs nothing here.
const BAR = 28, BARS = 1024, BAR_AFTER = 24, THICK = 4 * PX, THIN = 3 * PX, WIDE = 8 * PX, AWAY = 2 * PX, SHORTEST = 32 * PX;
// The gray of the middle, which is seen over light and over dark. There is a track only where `scrollbar-color` gives it a color.
const THUMB = 0xa0808080, NO_TRACK = 0;
const barTable = reserveRegion(BAR * BARS);
let barCount = 0;
function noteBars(n: number, flags: number, x: number, y: number, w: number, h: number): number {
  const s = styleOf(n);
  if (barCount === BARS - 1 || (mem.readI32(s, S_RARE) !== 0 && mem.readI32(rareOf(s), RARE_BAR) === 2)) return 0;
  if ((mem.readI32(n, N_BITS) & B_SCROLLS) === 0) return 0;
  readScroll(n);
  if (scrolledBars === 0) return 0;
  readRoom(n);
  if (((flags & F_PAN_X) === 0 || roomAcross === 0) && ((flags & F_PAN_Y) === 0 || roomAlong === 0)) return 0;
  barCount += 1;
  const at = barTable + barCount * BAR;
  mem.writeI32(at, 0, n - nodeTable); mem.writeI32(at, 4, x); mem.writeI32(at, 8, y); mem.writeI32(at, 12, w); mem.writeI32(at, 16, h); mem.writeI32(at, BAR_AFTER, 0);
  return barCount;
}
function endBars(bar: number): void {
  const at = barTable + bar * BAR, from = mem.readI32(at, 0), end = from + mem.readI32(nodeTable + from, N_SPAN) * NODE;
  let after = 0;
  for (let l = mem.readI32(layerTable, layerPainting * LAYER + Y_NEXT); l !== 0; l = mem.readI32(layerTable, l * LAYER + Y_NEXT)) {
    const node = mem.readI32(layerTable, l * LAYER + Y_NODE);
    if (node > from && node < end) after = l;
  }
  mem.writeI32(at, BAR_AFTER, after);
  if (after === 0) paintBars(bar);
}
function faded(color: number, shows: number): number { return (Math.round((color >>> 24) * shows / 255) << 24) | (color & 0xffffff); }
// Along a bar, in units from where the contents begin: how much way there is, how long the thumb is, and where it starts. `seen`: how much of the contents shows, that go `room` further.
let barWay = 0, barLong = 0, barFrom = 0;
function placeBar(n: number, axis: number, seen: number, room: number, scrolled: number, corner: number): void {
  const all = seen - AWAY - corner;
  barLong = Math.round(Math.min(all, Math.max(SHORTEST, all * (seen / (seen + room)))));
  barWay = all - barLong;
  barFrom = AWAY + Math.round(barWay * (scrolled / room + (startsAtEnd(n, axis) ? 1 : 0)));
}
function cornerOf(along: boolean, across: boolean, thick: number): number { return along && across ? thick + AWAY : AWAY; }
function thicknessOf(s: number): number { return mem.readI32(s, S_RARE) !== 0 && mem.readI32(rareOf(s), RARE_BAR) === 1 ? THIN : THICK; }
// The bar the mouse is on, or holds: the number of the node that scrolls, 0 = none, and which one.
let mouseBar = 0, mouseAcross = false;
export function setMouseBar(node: number, across: boolean): void { mouseBar = node; mouseAcross = across; }
// Whether the last point that was looked for (`nodeAt`) is on a bar of the node with this number, 0 = none; along which side; where the point is from the start of the contents, and how much of them shows.
export let touchedBar = 0, touchedAcross = false, touchedAlong = 0, touchedSeen = 0;
// A bar takes the mouse where it is when it is WIDE, whether it shows or not.
function touchBar(n: number, s: number, flags: number, x: number, y: number, w: number, h: number, bounds: number): void {
  if (mem.readI32(s, S_RARE) !== 0 && mem.readI32(rareOf(s), RARE_BAR) === 2) return;
  const atX = mem.readI32(bounds, 0), atY = mem.readI32(bounds, 4), left = x + resolveFixed(mem.readI32(s, S_BL)), top = y + resolveFixed(mem.readI32(s, S_BT));
  const right = x + w - resolveFixed(mem.readI32(s, S_BR)), bottom = y + h - resolveFixed(mem.readI32(s, S_BB)), down = atX >= right - WIDE - AWAY, across = atY >= bottom - WIDE - AWAY;
  if ((!down && !across) || atX < left || atX >= right || atY < top || atY >= bottom) return;
  readRoom(n);
  if (down && (flags & F_PAN_Y) !== 0 && roomAlong > 0) { touchedAcross = false; touchedAlong = atY - top; touchedSeen = bottom - top; }
  else if (across && (flags & F_PAN_X) !== 0 && roomAcross > 0) { touchedAcross = true; touchedAlong = atX - left; touchedSeen = right - left; }
  else return;
  touchedBar = (n - nodeTable) / NODE;
}
// How far the point `along` is into the thumb of a bar with `seen` of the contents in view: less than nothing or more than the length of the thumb beside it.
export let thumbLong = 0;
export function intoThumb(n: number, axis: number, along: number, seen: number, scrolled: number): number {
  readRoom(n);
  placeBar(n, axis, seen, axis === N_X ? roomAcross : roomAlong, scrolled, cornerOf(roomAlong > 0, roomAcross > 0, thicknessOf(styleOf(n))));
  thumbLong = barLong;
  return along - barFrom;
}
// How far N is scrolled when its thumb starts at `from`.
export function scrollOfThumb(n: number, axis: number, from: number, seen: number): number {
  readRoom(n);
  const room = axis === N_X ? roomAcross : roomAlong;
  if (room === 0) return 0;
  placeBar(n, axis, seen, room, 0, cornerOf(roomAlong > 0, roomAcross > 0, thicknessOf(styleOf(n))));
  const part = barWay <= 0 ? 0 : Math.max(0, Math.min(barWay, from - AWAY));
  return barWay <= 0 ? 0 : Math.round(room * part / barWay) - (startsAtEnd(n, axis) ? room : 0);
}
function paintBars(bar: number): void {
  const at = barTable + bar * BAR, n = nodeTable + mem.readI32(at, 0), s = styleOf(n), flags = mem.readI32(s, S_FLAGS), space = mem.readI32(at, 20), rare = mem.readI32(s, S_RARE) !== 0, r = rareOf(s);
  const own = rare && (mem.readI32(r, RARE_HAS) & HAS_BAR) !== 0, thick = thicknessOf(s), mouse = mouseBar !== 0 && mem.readI32(at, 0) === mouseBar * NODE;
  const left = mem.readI32(at, 4) + resolveFixed(mem.readI32(s, S_BL)), top = mem.readI32(at, 8) + resolveFixed(mem.readI32(s, S_BT));
  const right = mem.readI32(at, 4) + mem.readI32(at, 12) - resolveFixed(mem.readI32(s, S_BR)), bottom = mem.readI32(at, 8) + mem.readI32(at, 16) - resolveFixed(mem.readI32(s, S_BB));
  readRoom(n);
  readScroll(n);
  const thumb = faded(own ? mem.readI32(r, RARE_THUMB) : THUMB, scrolledBars), track = faded(own ? mem.readI32(r, RARE_TRACK) : NO_TRACK, scrolledBars);
  const along = (flags & F_PAN_Y) !== 0 && roomAlong > 0, across = (flags & F_PAN_X) !== 0 && roomAcross > 0, corner = cornerOf(along, across, thick);
  if (along && bottom - top > 2 * corner) {
    const wide = mouse && !mouseAcross ? WIDE : thick;
    placeBar(n, N_Y, bottom - top, roomAlong, scrolledY, corner);
    paintPill(right - AWAY - wide, top + AWAY, right - AWAY, bottom - corner, track, space);
    paintPill(right - AWAY - wide, top + barFrom, right - AWAY, top + barFrom + barLong, thumb, space);
  }
  if (across && right - left > 2 * corner) {
    const wide = mouse && mouseAcross ? WIDE : thick;
    placeBar(n, N_X, right - left, roomAcross, scrolledX, corner);
    paintPill(left + AWAY, bottom - AWAY - wide, right - corner, bottom - AWAY, track, space);
    paintPill(left + barFrom, bottom - AWAY - wide, left + barFrom + barLong, bottom - AWAY, thumb, space);
  }
}
// A bar with round ends.
function paintPill(l: number, t: number, r: number, b: number, color: number, space: number): void {
  if (color >>> 24 === 0) return;
  const q = newQuad(edge(l), edge(t), edge(r), edge(b), Q_BOX | (space << 16));
  if (q === 0) return;
  r0 = r1 = r2 = r3 = Math.min(r - l, b - t) / 2;
  writeRadii(q, 0, 0, 0, 0);
  mem.writeI32(q, Q_FILL, color);
}

// The lines around boxes go over everything else of their walk: style, box and space.
const OUTLINE = 24, OUTLINES = 128;
const outlineTable = reserveRegion(OUTLINE * OUTLINES);
let outlineCount = 0;
function noteOutline(s: number, x: number, y: number, w: number, h: number, space: number): void {
  if (outlineCount === OUTLINES) return;
  const at = outlineTable + outlineCount * OUTLINE;
  mem.writeI32(at, 0, s - styleTable); mem.writeI32(at, 4, x); mem.writeI32(at, 8, y); mem.writeI32(at, 12, w); mem.writeI32(at, 16, h); mem.writeI32(at, 20, space);
  outlineCount += 1;
}
function paintOutline(at: number): void {
  const s = styleTable + mem.readI32(at, 0), r = rareOf(s), x = mem.readI32(at, 4), y = mem.readI32(at, 8), w = mem.readI32(at, 12), h = mem.readI32(at, 16), space = mem.readI32(at, 20);
  const width = mem.readI32(r, RARE_WIDTH), offset = mem.readI32(r, RARE_OFFSET), auto = mem.readI32(r, RARE_AUTO) === 1;
  // The one of the browser is seen over any color: it has a white line around it.
  if (auto) paintRing(s, x, y, w, h, offset + width, PX, -1, space);
  paintRing(s, x, y, w, h, offset, width, mem.readI32(r, RARE_LINE), space);
}
function paintRing(s: number, x: number, y: number, w: number, h: number, away: number, width: number, line: number, space: number): void {
  const far = away + width, l = edge(x - away), t = edge(y - away), r = edge(x + w + away), b = edge(y + h + away), thick = borderEdge(width);
  if (r < l || b < t) return;
  if ((mem.readI32(s, S_PAINT) & L_ROUND) !== 0) readRadii(s, w, h); else { r0 = 0; r1 = 0; r2 = 0; r3 = 0; }
  r0 = r0 > 0 ? Math.max(0, r0 + far) : 0; r1 = r1 > 0 ? Math.max(0, r1 + far) : 0; r2 = r2 > 0 ? Math.max(0, r2 + far) : 0; r3 = r3 > 0 ? Math.max(0, r3 + far) : 0;
  const marks = mem.readI32(rareOf(s), RARE_AUTO) - 1;
  if (marks > 0) {
    const round = (mem.readI32(s, S_PAINT) & L_ROUND) !== 0;
    for (let side = 0; side < (round ? 1 : 4); side++) paintDashes(l - thick, t - thick, r + thick, b + thick, side, marks, line, thick, thick, thick, thick, round, space << 16);
    return;
  }
  if (mem.readF32(spaceTable + space * SPACE, S_MATRIX) === 0) { paintBands(l - thick, t - thick, r + thick, b + thick, 0, line, thick, thick, thick, thick, space << 16); return; }
  const q = newQuad(l - thick, t - thick, r + thick, b + thick, Q_BOX | (space << 16));
  if (q === 0) return;
  writeRadii(q, 0, 0, 0, 0);
  mem.writeI32(q, Q_LINE, line);
  mem.writeI32(q, Q_EDGES, thick | (thick << 8) | (thick << 16) | (thick << 24));
}

// A unit is not a whole part of a device pixel, so a scroll of whole pixels is up to half a unit off. An edge halfway between two pixels, which
// is common, has to fall to the same side anyway: that is what goes over the half.
export function edge(v: number): number { return Math.floor(v * perUnit + 0.503); }
// Where a box that begins at the pixel `near` ends. One with a size that shows is a pixel at least, as in Chrome: a line of half a px does not
// come and go with the place it falls on.
function farEdge(near: number, from: number, size: number): number { const far = edge(from + size); return far === near && size > PX / 16 ? near + 1 : far; }
function newSpace(from: number): number {
  if (spaceCount === SPACES) return from;
  const to = spaceTable + spaceCount * SPACE, at = spaceTable + from * SPACE;
  for (let i = 0; i < SPACE; i += 4) mem.writeI32(to, i, mem.readI32(at, i));
  for (let i = 0; i < 16; i += 4) mem.writeI32(spaceBounds, spaceCount * 16 + i, mem.readI32(spaceBounds, from * 16 + i));
  const row = cornerTable + spaceCount * CORNER, old = cornerTable + from * CORNER;
  for (let i = CORNER_CUTS; i < CORNER; i += 4) mem.writeI32(row, i, mem.readI32(old, i));
  mem.writeI32(row, 0, 0);
  mem.writeI32(row, CORNER_OF, 0);
  spaceCount += 1;
  return spaceCount - 1;
}
// A clip with round corners takes what is in it to the long program of the GPU, and only what is near a corner needs it: the first box on
// the way down that is away from all of them, with everything in it, goes on with the same clip without them. Two px are for ink that goes
// past its line. A shadow and an outline go past their box, and what is moved leaves it: those ask for the round one again (`roundOf`).
const INK_PAST = 2 * PX;
function awayFromCorners(n: number, x: number, y: number, w: number, h: number, space: number): number {
  const c = cornerTable + space * CORNER, l = x - INK_PAST - mem.readI32(c, CORNER_BOX), t = y - INK_PAST - mem.readI32(c, CORNER_BOX + 4);
  const r = mem.readI32(c, CORNER_BOX + 8) - x - w - INK_PAST, b = mem.readI32(c, CORNER_BOX + 12) - y - h - INK_PAST;
  const c0 = mem.readI32(c, CORNER_RADII), c1 = mem.readI32(c, CORNER_RADII + 4), c2 = mem.readI32(c, CORNER_RADII + 8), c3 = mem.readI32(c, CORNER_RADII + 12);
  if ((l < c0 && t < c0) || (r < c1 && t < c1) || (r < c2 && b < c2) || (l < c3 && b < c3) || !staysInside(n)) return space;
  const known = mem.readI32(c, 0);
  if (known !== 0) return known;
  const made = newSpace(space);
  if (made === space) return space;
  for (let i = S_ROUND; i < S_MATRIX; i += 4) mem.writeF32(spaceTable, made * SPACE + i, 0);
  mem.writeF32(spaceTable, made * SPACE + S_ROUND_MOVED, 0);
  mem.writeI32(cornerTable, made * CORNER + CORNER_OF, space);
  mem.writeI32(cornerTable, made * CORNER + CORNER_CUTS, 0);
  mem.writeI32(c, 0, made);
  return made;
}
export function roundOf(space: number): number { const from = mem.readI32(cornerTable, space * CORNER + CORNER_OF); return from !== 0 ? from : space; }
// A box that is only shifted needs no matrix: it is painted where it ends up, as what scrolls is, and its quads go to the short programs of
// the GPU. On the way it goes by whole device pixels, as a scroll does; one that rests between two pixels keeps its matrix.
let slidX = 0, slidY = 0;
function onlySlides(t: number, w: number, h: number, space: number): boolean {
  if (mem.readF32(t, 0) !== 1 || mem.readF32(t, 4) !== 0 || mem.readF32(t, 8) !== 0 || mem.readF32(t, 12) !== 1 || mem.readF32(spaceTable + space * SPACE, S_MATRIX) !== 0) return false;
  const k = perUnit * PX, across = (mem.readF32(t, 16) + mem.readF32(t, 20) * w / PX + mem.readF32(t, 24) * h / PX) * k, along = (mem.readF32(t, 28) + mem.readF32(t, 32) * w / PX + mem.readF32(t, 36) * h / PX) * k;
  const px = Math.round(across), py = Math.round(along);
  if (mem.readF32(t, T_GOING) === 0 && (Math.abs(across - px) > 0.01 || Math.abs(along - py) > 0.01)) return false;
  slidX = Math.round(px / perUnit);
  slidY = Math.round(py / perUnit);
  return true;
}
const sums = reserveRegion(40);
// The space of a box with a transform. Inside, everything is where it would be without it, and the matrix takes it to the screen.
function movedSpace(from: number, t: number, x: number, y: number, w: number, h: number): number {
  if (matrixCount === MATRICES || spaceCount === SPACES) return from;
  const old = spaceTable + from * SPACE, outer = matrixTable + mem.readF32(old, S_MATRIX) * MATRIX, made = newSpace(from), at = spaceTable + made * SPACE, m = matrixTable + matrixCount * MATRIX;
  // The matrix is about the corner of the box: to it, the matrix, and back. What is in the middle of a sum is written down and not kept in a
  // variable, where a number with a fraction is an object: this is done for each box that moves, in every frame.
  mem.writeF64(sums, 0, (mem.readF32(t, 16) - mem.readF32(t, 20) * w / -PX - mem.readF32(t, 24) * h / -PX) * perUnit * PX + x * perUnit - mem.readF32(t, 0) * x * perUnit - mem.readF32(t, 8) * y * perUnit);
  mem.writeF64(sums, 8, (mem.readF32(t, 28) - mem.readF32(t, 32) * w / -PX - mem.readF32(t, 36) * h / -PX) * perUnit * PX + y * perUnit - mem.readF32(t, 4) * x * perUnit - mem.readF32(t, 12) * y * perUnit);
  for (let i = 0; i < 8; i += 4) {
    mem.writeF32(m, i, mem.readF32(outer, i) * mem.readF32(t, 0) + mem.readF32(outer, 8 + i) * mem.readF32(t, 4));
    mem.writeF32(m, 8 + i, mem.readF32(outer, i) * mem.readF32(t, 8) + mem.readF32(outer, 8 + i) * mem.readF32(t, 12));
    mem.writeF32(m, 16 + i, mem.readF32(outer, i) * mem.readF64(sums, 0) + mem.readF32(outer, 8 + i) * mem.readF64(sums, 8) + mem.readF32(outer, 16 + i));
  }
  mem.writeF64(sums, 16, mem.readF32(m, 0) * mem.readF32(m, 12) - mem.readF32(m, 4) * mem.readF32(m, 8));
  mem.writeF32(m, M_SHARP, Math.sqrt(Math.abs(mem.readF64(sums, 16))));
  mem.writeF32(m, 28, 0);
  // A clip is rounded to whole pixels, which leaves nothing of a single point: that one is taken from the bounds.
  for (let i = 0; i < 16; i += 4) mem.writeF32(m, M_CLIP + i, probing !== 0 && outer === matrixTable ? mem.readI32(spaceBounds, from * 16 + i) * perUnit : mem.readF32(outer === matrixTable ? old : outer + M_CLIP, i));
  mem.writeF32(at, S_MATRIX, matrixCount);
  mem.writeI32(cornerTable, made * CORNER + CORNER_CUTS, 0);
  // A rounded box inside another matrix is left out.
  if (outer !== matrixTable) for (let i = 0; i < 32; i += 4) mem.writeF32(at, S_ROUND + i, 0);
  mem.writeF32(at, S_ROUND_MOVED, 0);
  matrixCount += 1;
  // A clip with nothing in it has nothing in here either. The box around its corners, that are the other way around, would have something.
  const around = spaceBounds + from * 16;
  if (mem.readI32(around, 0) >= mem.readI32(around, 8) || mem.readI32(around, 4) >= mem.readI32(around, 12)) return made;
  // What the clip outside is in here, as a box around it.
  boxInside(m, mem.readF32(m, M_CLIP), mem.readF32(m, M_CLIP + 4), mem.readF32(m, M_CLIP + 8), mem.readF32(m, M_CLIP + 12));
  const bounds = spaceBounds + made * 16;
  setBound(at, bounds, 0, insideL);
  setBound(at, bounds, 4, insideT);
  setBound(at, bounds, 8, insideR);
  setBound(at, bounds, 12, insideB);
  return made;
}
function setBound(space: number, bounds: number, at: number, px: number): void {
  const v = px < -1e5 ? -1e5 : px > 1e5 ? 1e5 : px;
  mem.writeF32(space, at, v);
  mem.writeI32(bounds, at, Math.floor(v / perUnit));
}
// The padding box of a box that clips, inside the clip it is in. Of two rounded clips, one in the other, only the inner one is round.
function clippedSpace(s: number, look: number, x: number, y: number, w: number, h: number, from: number): number {
  return spaceWithin(s, look, x, y, w, h, resolveFixed(mem.readI32(s, S_BT)), resolveFixed(mem.readI32(s, S_BR)), resolveFixed(mem.readI32(s, S_BB)), resolveFixed(mem.readI32(s, S_BL)), from);
}
// The same for a part of the box, that is as far from each edge as it says.
function spaceWithin(s: number, look: number, x: number, y: number, w: number, h: number, bt: number, br: number, bb: number, bl: number, from: number): number {
  const round = (look & L_ROUND) !== 0;
  if (round) {
    readRadii(s, w, h);
    r0 = inner(r0, bl > bt ? bl : bt); r1 = inner(r1, br > bt ? br : bt); r2 = inner(r2, br > bb ? br : bb); r3 = inner(r3, bl > bb ? bl : bb);
  }
  return spaceOf(x + bl, y + bt, x + w - br, y + h - bb, round, from);
}
// What `clip-path` leaves of a box, for `shapedSpace`. Of one in a line it is the piece of its first line that counts, as in Chrome.
// Its top, right, bottom and left, and the four radii.
const leftTable = reserveRegion(32);
function cutShape(n: number, s: number, inline: boolean, x: number, y: number, w: number, h: number, bx: number, by: number): void {
  const first = inline ? mem.readI32(n, N_EXTRA) : 0;
  if (first !== 0) {
    const at = fragmentTable + first * FRAGMENT, own = mem.readI32(n, N_TEXT) !== 0 && mem.readI32(n, N_SPAN) === 1;
    const it = own ? resolveFixed(mem.readI32(s, S_IT)) : 0, il = own ? resolveFixed(mem.readI32(s, S_IL)) : 0, ir = own && mem.readI32(at, G_NEXT) === 0 ? resolveFixed(mem.readI32(s, S_IR)) : 0;
    x = bx + mem.readI32(at, G_X) - il;
    y = by + mem.readI32(at, G_Y) - it;
    w = mem.readI32(at, G_W) + il + ir;
    h = mem.readI32(at, G_H) + it + it;
  }
  const at = shapeTable + (mem.readI32(rareOf(s), RARE_HAS) >>> HAS_SHAPE_AT) * SHAPE, kind = mem.readI32(at, 0);
  if (kind === INSET) {
    for (let i = 0; i < 4; i++) {
      const from = (i & 1) === 1 ? x : y, room = (i & 1) === 1 ? w : h, cut = resolve(mem.readI32(at, 4 + i * 4), room);
      mem.writeI32(leftTable, i * 4, from + (i % 3 === 0 ? cut : room - cut));
    }
    fourRadii(at + 20, w, mem.readI32(leftTable, 4) - mem.readI32(leftTable, 12), mem.readI32(leftTable, 8) - mem.readI32(leftTable, 0));
  } else {
    const one = mem.readI32(at, 4), across = resolve(mem.readI32(at, 8), w), down = resolve(mem.readI32(at, 12), h), l = Math.abs(across), r = Math.abs(w - across), t = Math.abs(down), b = Math.abs(h - down);
    r0 = kind === CIRCLE ? resolve(one, Math.sqrt((w * w + h * h) / 2)) : kind === FARTHEST ? Math.max(Math.max(l, r), Math.max(t, b)) : Math.min(Math.min(l, r), Math.min(t, b));
    r1 = r0; r2 = r0; r3 = r0;
    for (let i = 0; i < 4; i++) mem.writeI32(leftTable, i * 4, ((i & 1) === 1 ? x + across : y + down) + (i % 3 === 0 ? -r0 : r0));
  }
  mem.writeF32(leftTable, 16, r0); mem.writeF32(leftTable, 20, r1); mem.writeF32(leftTable, 24, r2); mem.writeF32(leftTable, 28, r3);
}
function shapedSpace(from: number): number {
  r0 = mem.readF32(leftTable, 16); r1 = mem.readF32(leftTable, 20); r2 = mem.readF32(leftTable, 24); r3 = mem.readF32(leftTable, 28);
  return spaceOf(mem.readI32(leftTable, 12), mem.readI32(leftTable, 0), mem.readI32(leftTable, 4), mem.readI32(leftTable, 8), r0 + r1 + r2 + r3 > 0, from);
}
// The part of a space from (l, t) to (r, b), and ROUND: its corners are those in `r0` to `r3`.
export function spaceOf(l: number, t: number, r: number, b: number, round: boolean, from: number): number {
  const made = newSpace(from);
  if (made === from) return from;
  const at = spaceTable + made * SPACE, bounds = spaceBounds + made * 16;
  if (l > mem.readI32(bounds, 0)) { mem.writeI32(bounds, 0, l); mem.writeF32(at, 0, edge(l)); }
  if (t > mem.readI32(bounds, 4)) { mem.writeI32(bounds, 4, t); mem.writeF32(at, 4, edge(t)); }
  if (r < mem.readI32(bounds, 8)) { mem.writeI32(bounds, 8, r); mem.writeF32(at, 8, edge(r)); }
  if (b < mem.readI32(bounds, 12)) { mem.writeI32(bounds, 12, b); mem.writeF32(at, 12, edge(b)); }
  if (!round) return made;
  mem.writeF32(at, S_ROUND_MOVED, 1);
  mem.writeF32(at, 16, edge(l));
  mem.writeF32(at, 20, edge(t));
  mem.writeF32(at, 24, edge(r));
  mem.writeF32(at, 28, edge(b));
  const row = cornerTable + made * CORNER;
  mem.writeI32(row, CORNER_CUTS, mem.readF32(at, S_MATRIX) === 0 ? 1 : 0);
  mem.writeI32(row, CORNER_BOX, l); mem.writeI32(row, CORNER_BOX + 4, t); mem.writeI32(row, CORNER_BOX + 8, r); mem.writeI32(row, CORNER_BOX + 12, b);
  writeCorner(at, row, 0, r0);
  writeCorner(at, row, 4, r1);
  writeCorner(at, row, 8, r2);
  writeCorner(at, row, 12, r3);
  return made;
}
function writeCorner(space: number, row: number, at: number, radius: number): void {
  mem.writeF32(space, S_CORNERS + at, radius * perUnit);
  mem.writeI32(row, CORNER_RADII + at, Math.ceil(radius));
}
function inner(radius: number, border: number): number { return radius > border ? radius - border : 0; }

let r0 = 0, r1 = 0, r2 = 0, r3 = 0;
// The radii of a box, reduced together when two do not fit on a side.
function readRadii(s: number, w: number, h: number): void { fourRadii(s + S_RADII, w, w, (mem.readI32(s, S_PAINT) & L_OVAL) !== 0 ? w : h); }
// The four radii at AT, their percentages of BASE.
function fourRadii(at: number, base: number, w: number, h: number): void {
  r0 = resolve(mem.readI32(at, 0), base);
  r1 = resolve(mem.readI32(at, 4), base);
  r2 = resolve(mem.readI32(at, 8), base);
  r3 = resolve(mem.readI32(at, 12), base);
  let f = 1;
  if (r0 + r1 > w) f = w / (r0 + r1);
  if (r2 + r3 > w && w / (r2 + r3) < f) f = w / (r2 + r3);
  if (r0 + r3 > h && h / (r0 + r3) < f) f = h / (r0 + r3);
  if (r1 + r2 > h && h / (r1 + r2) < f) f = h / (r1 + r2);
  if (f < 1) { r0 *= f; r1 *= f; r2 *= f; r3 *= f; }
}
function sixteenths(v: number): number { const px = Math.floor(v * perUnit * 16 + 0.5); return px < 0 ? 0 : px > 65535 ? 65535 : px; }

// A quad with a rect, or 0 when there is no room or it is empty.
export function newQuad(l: number, t: number, r: number, b: number, bits: number): number {
  if (quadAt === quadEnd || r <= l || b <= t) return 0;
  const q = quadAt;
  quadAt += QUAD;
  mem.writeF32(q, 0, l);
  mem.writeF32(q, 4, t);
  mem.writeF32(q, 8, r - l);
  mem.writeF32(q, 12, b - t);
  mem.writeF64(q, Q_SHAPE, 0);
  mem.writeF64(q, Q_FILL, 0);
  mem.writeI32(q, Q_EDGES, 0);
  mem.writeI32(q, Q_BITS, bits);
  return q;
}
function writeRadii(q: number, less0: number, less1: number, less2: number, less3: number): void {
  mem.writeU16(q, Q_SHAPE, sixteenths(inner(r0, less0)));
  mem.writeU16(q, Q_SHAPE + 2, sixteenths(inner(r1, less1)));
  mem.writeU16(q, Q_SHAPE + 4, sixteenths(inner(r2, less2)));
  mem.writeU16(q, Q_SHAPE + 6, sixteenths(inner(r3, less3)));
}
export function borderEdge(v: number): number { const px = edge(v); return px > 255 ? 255 : v > 0 && px < 1 ? 1 : px; }

// The box of a table is around its captions too, and what it paints is not.
function paintTable(n: number, s: number, look: number, x: number, y: number, w: number, h: number, space: number): void {
  const part = mem.readI32(s, S_PART) & PART_BITS;
  if (tables !== undefined && (part === PART_COLUMN || part === PART_COLUMNS)) {
    for (let c = tables.cellIn(n, 0); c !== 0; c = tables.cellIn(n, c)) paintBox(s, look, x + tables.x, y + tables.y, mem.readI32(c, N_W), mem.readI32(c, N_H), space);
    return;
  }
  // A text has its lines there.
  const extra = part === PART_TABLE && mem.readI32(n, N_TEXT) === 0 ? mem.readI32(n, N_EXTRA) * MARGIN : 0, above = extra === 0 ? 0 : mem.readI32(marginTable, extra + 8), last = extra === 0 ? 0 : mem.readI32(marginTable, extra + 12);
  const below = last < 0 && tables !== undefined ? tables.below(last) : last;
  paintBox(s, look, x, y + above, w, h - above - below, (look & L_SHADOW) !== 0 ? roundOf(space) : space);
}
export function paintBox(s: number, painted: number, x: number, y: number, w: number, h: number, space: number): void {
  const l = edge(x), t = edge(y), r = farEdge(l, x, w), b = farEdge(t, y, h), fill = mem.readI32(s, S_FILL), source = mem.readI32(s, S_GRADIENT), cutFill = source < 0 && backgrounds[-source]!.clip !== BOX_BORDER;
  const look = cutFill ? painted & ~L_FILL : painted;
  // The common case: a color behind the contents.
  if ((look & (L_BOX | L_ROUND)) === L_FILL) {
    const q = newQuad(l, t, r, b, (mem.readF32(spaceTable + space * SPACE, S_MATRIX) === 0 ? Q_RECT : Q_BOX) | (space << 16));
    if (q !== 0) mem.writeI32(q, Q_FILL, fill);
    return;
  }
  const oval = (look & L_OVAL) !== 0 && w !== h ? Q_OVAL : 0, at = (space << 16) | oval;
  if ((look & L_ROUND) !== 0) readRadii(s, w, h); else { r0 = 0; r1 = 0; r2 = 0; r3 = 0; }
  if ((look & L_SHADOW) !== 0) paintShadows(s, l, t, r, b, at, 0);
  const bt = resolveFixed(mem.readI32(s, S_BT)), br = resolveFixed(mem.readI32(s, S_BR)), bb = resolveFixed(mem.readI32(s, S_BB)), bl = resolveFixed(mem.readI32(s, S_BL));
  const framed = (look & L_BORDER) !== 0, apart = (look & (L_SIDES | L_GRADIENT | L_DASHED)) !== 0;
  // Two sides or more with the color of the top go in one quad with the fill, and the others over it. A translucent one would show both.
  const most = framed && (look & (L_SIDES | L_GRADIENT | L_DASHED)) === L_SIDES && mem.readI32(s, S_LINES) === mem.readI32(s, S_LINES + 12)
    && mem.readU8(s, S_LINES + 3) + mem.readU8(s, S_LINES + 7) + mem.readU8(s, S_LINES + 11) === 765;
  if ((look & L_FILL) !== 0 || (framed && !apart) || most) {
    const lines = framed && (!apart || most);
    // The sides over it are as big as the box, so to leave its middle out of the first quad saves little and costs two more.
    if (!most && oval === 0 && mem.readF32(spaceTable + space * SPACE, S_MATRIX) === 0) {
      if (lines) paintBands(l, t, r, b, fill, mem.readI32(s, S_LINES), borderEdge(bt), borderEdge(br), borderEdge(bb), borderEdge(bl), at); else paintBands(l, t, r, b, fill, 0, 0, 0, 0, 0, at);
    } else {
      const q = newQuad(l, t, r, b, Q_BOX | at);
      if (q !== 0) {
        mem.writeI32(q, Q_FILL, fill);
        writeRadii(q, 0, 0, 0, 0);
        if (lines) { mem.writeI32(q, Q_LINE, mem.readI32(s, S_LINES)); writeEdges(q, bt, br, bb, bl); }
      }
    }
  }
  if (source < 0) {
    if (cutFill && fill >>> 24 !== 0) {
      cutBox(s, backgrounds[-source]!.clip, bt, br, bb, bl);
      const q = newQuad(edge(x + cutL), edge(y + cutT), edge(x + w - cutR), edge(y + h - cutB), Q_BOX | at);
      if (q !== 0) { mem.writeI32(q, Q_FILL, fill); writeRadii(q, cutL > cutT ? cutL : cutT, cutR > cutT ? cutR : cutT, cutR > cutB ? cutR : cutB, cutL > cutB ? cutL : cutB); }
    }
    paintBackground(s, look, source, x, y, w, h, bt, br, bb, bl, space);
    // What is inside the layers may have used the radii of the box.
    if ((look & L_ROUND) !== 0) readRadii(s, w, h);
  } else if ((look & L_GRADIENT) !== 0) {
    const wide = ((w - bl - br) * SIZE_STEPS / PX) | 0, tall = ((h - bt - bb) * SIZE_STEPS / PX) | 0;
    const known = gradientFor(source, wide, tall);
    if (known !== 0) {
      const q = newQuad(edge(x + bl), edge(y + bt), edge(x + w - br), edge(y + h - bb), Q_GRADIENT | at | (known << 9));
      if (q === 0) return;
      mem.writeI32(q, Q_FILL, BLACK);
      writeRadii(q, bl > bt ? bl : bt, br > bt ? br : bt, br > bb ? br : bb, bl > bb ? bl : bb);
    }
  }
  if (framed && apart) {
    for (let side = 0; side < 4; side++) {
      const wide = side === 0 ? bt : side === 1 ? br : side === 2 ? bb : bl, line = mem.readI32(s, S_LINES + ((look & L_SIDES) !== 0 ? side * 4 : 0));
      if (wide === 0 || line >>> 24 === 0 || (most && line === mem.readI32(s, S_LINES))) continue;
      const marks = (look >>> (L_DASH_AT + side * 2)) & 3;
      if (marks === 3 && borderEdge(wide) > 1) {
        // All of them at once when they are alike, and double.
        const whole = (look & (L_SIDES | L_DASHED)) === L_DASHED && bt === br && bt === bb && bt === bl && mem.readU8(rareOf(s), RARE_HAS + HAS_PAIRS_AT / 8) === 0;
        paintPair(s, whole ? 4 : side, l, t, r, b, line, at);
        if (whole) break;
        continue;
      }
      if (marks === 1 || marks === 2) {
        // All the sides alike, around corners: one line. The marks of a box without them start again in each side.
        const round = (look & L_ROUND) !== 0;
        if (round && side > 0) continue;
        paintDashes(l, t, r, b, side, marks, line, borderEdge(bt), borderEdge(br), borderEdge(bb), borderEdge(bl), round, at);
        continue;
      }
      const q = newQuad(l, t, r, b, Q_RING | (side << 4) | at);
      if (q === 0) continue;
      mem.writeI32(q, Q_LINE, line);
      writeRadii(q, 0, 0, 0, 0);
      writeEdges(q, bt, br, bb, bl);
    }
  }
  if ((look & L_SHADOW) !== 0) paintShadows(s, edge(x + bl), edge(y + bt), edge(x + w - br), edge(y + h - bb), at, 1);
}
// The number of a gradient at a size, or 0 when it is not solved yet: the frame is painted again once it is.
function gradientFor(source: number, wide: number, tall: number): number {
  const known = gradientOf(source, wide, tall);
  if (known !== 0 || wantedCount >= 120) return known;
  mem.writeI32(wantedGradients, wantedCount * 12, source);
  mem.writeI32(wantedGradients, wantedCount * 12 + 4, wide);
  mem.writeI32(wantedGradients, wantedCount * 12 + 8, tall);
  wantedCount += 1;
  return 0;
}
// How far the box BOX_BORDER, BOX_PADDING or BOX_CONTENT is from the edges of the element.
let cutT = 0, cutR = 0, cutB = 0, cutL = 0;
function cutBox(s: number, box: number, bt: number, br: number, bb: number, bl: number): void {
  const more = box === BOX_CONTENT, none = box === BOX_BORDER;
  cutT = none ? 0 : more ? resolveFixed(mem.readI32(s, S_IT)) : bt;
  cutR = none ? 0 : more ? resolveFixed(mem.readI32(s, S_IR)) : br;
  cutB = none ? 0 : more ? resolveFixed(mem.readI32(s, S_IB)) : bb;
  cutL = none ? 0 : more ? resolveFixed(mem.readI32(s, S_IL)) : bl;
}
// The layers of a background, the last one first. Each is as many quads as it has tiles in sight.
function paintBackground(s: number, look: number, source: number, x: number, y: number, w: number, h: number, bt: number, br: number, bb: number, bl: number, space: number): void {
  const layers = backgrounds[-source]!.layers, seen = spaceBounds + space * 16;
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i]!, picture = layer.picture === 0 ? undefined : pictures[layer.picture];
    // How large a tile is depends on the file.
    if (picture !== undefined && picture.svg < 0 && picture.box !== Infinity) seePicture(picture, Infinity, Infinity, Infinity);
    if (layer.gradient === 0 && (picture === undefined || picture.state !== 1)) continue;
    cutBox(s, layer.origin, bt, br, bb, bl);
    const left = x + cutL, top = y + cutT;
    placeTiles(layer, w - cutL - cutR, h - cutT - cutB, PX);
    if (tileW === 0) continue;
    cutBox(s, layer.clip, bt, br, bb, bl);
    const l = x + cutL, t = y + cutT, r = x + w - cutR, b = y + h - cutB, still = mem.readF32(spaceTable + space * SPACE, S_MATRIX) === 0;
    const wide = tileW, tall = tileH, alongX = stepX, alongY = stepY;
    // The tiles that are in sight, of those that are in the box.
    const fromX = still ? Math.max(l, mem.readI32(seen, 0)) : l, fromY = still ? Math.max(t, mem.readI32(seen, 4)) : t, toX = still ? Math.min(r, mem.readI32(seen, 8)) : r, toY = still ? Math.min(b, mem.readI32(seen, 12)) : b;
    const firstX = alongX === 0 ? left + tileX : left + tileX + Math.floor((fromX - left - tileX - wide) / alongX + 1) * alongX, firstY = alongY === 0 ? top + tileY : top + tileY + Math.floor((fromY - top - tileY - tall) / alongY + 1) * alongY;
    const gradient = layer.gradient === 0 ? 0 : gradientFor(layer.gradient, Math.round(wide * SIZE_STEPS / PX), Math.round(tall * SIZE_STEPS / PX));
    if (picture === undefined && gradient === 0) continue;
    // One tile over all of the box has its corners; any other that goes over an edge, or meets a corner, is cut by a space.
    const whole = edge(firstX) === edge(l) && edge(firstY) === edge(t) && edge(firstX + wide) === edge(r) && edge(firstY + tall) === edge(b) && (picture === undefined || picture.svg < 0);
    const over = (look & L_ROUND) !== 0 || firstX < l || firstY < t || (alongX === 0 ? firstX + wide > r : (r - firstX) % alongX !== 0) || (alongY === 0 ? firstY + tall > b : (b - firstY) % alongY !== 0);
    const within = whole || !over ? space : spaceWithin(s, look, x, y, w, h, cutT, cutR, cutB, cutL, space);
    if (whole && (look & L_ROUND) !== 0) readRadii(s, w, h); else { r0 = 0; r1 = 0; r2 = 0; r3 = 0; }
    for (let ty = firstY; ty < toY; ty += alongY) {
      for (let tx = firstX; tx < toX; tx += alongX) {
        const tl = edge(tx), tt = edge(ty), tr = edge(tx + wide), tb = edge(ty + tall);
        if (picture === undefined || !paintPictureAt(picture, tl, tt, tr, tb, mem.readI32(s, S_INK), within)) {
          const cover = picture === undefined ? undefined : flatOf(picture, tr - tl, tb - tt, mem.readI32(s, S_INK));
          const q = picture !== undefined && cover === undefined ? 0 : newQuad(tl, tt, tr, tb, (cover === undefined ? Q_GRADIENT | (gradient << 9) : Q_IMAGE) | (within << 16));
          if (q !== 0) {
            mem.writeI32(q, Q_FILL, BLACK);
            writeRadii(q, cutL > cutT ? cutL : cutT, cutR > cutT ? cutR : cutT, cutR > cutB ? cutR : cutB, cutL > cutB ? cutL : cutB);
            if (cover !== undefined) cut(q, cover.image, 0);
          }
        }
        if (alongX === 0 || quadAt === quadEnd) break;
      }
      if (alongY === 0 || quadAt === quadEnd) break;
    }
  }
}
// A small svg that is neither turned nor scaled, as marks. False: it has to be a texture.
function paintPictureAt(picture: Picture, l: number, t: number, r: number, b: number, ink: number, space: number): boolean {
  if (picture.svg < 0 || (mem.readF32(spaceTable + space * SPACE, S_MATRIX) !== 0 && (r - l > SMALL_DRAWING || b - t > SMALL_DRAWING))) return false;
  const marks = coverOf(picture, r - l, b - t);
  if (marks === undefined) return false;
  paintDrawing(marks, l, t, ink, space);
  return true;
}
// A side of 2 px or more in two lines, one ring inside another; SIDE 4 = all of them, of one color.
function paintPair(s: number, side: number, l: number, t: number, r: number, b: number, line: number, at: number): void {
  const pair = (mem.readI32(rareOf(s), RARE_HAS) >> (HAS_PAIRS_AT + (side & 3) * 2)) & 3;
  // The widths of the four sides in device px, a byte each, and what they take of the outer and of the inner line.
  let wides = 0, outs = 0, ins = 0;
  for (let i = 0; i < 4; i++) {
    const wide = borderEdge(resolveFixed(mem.readI32(s, S_BT + i * 4))), out = pair === PAIR_DOUBLE ? Math.floor((wide + 1) / 3) : (wide + (i % 3 === 0 ? 1 : 0)) >> 1;
    wides |= wide << (i * 8);
    outs |= out << (i * 8);
    ins |= (pair === PAIR_DOUBLE ? out : wide - out) << (i * 8);
  }
  for (let ring = 0; ring < 2; ring++) {
    const d = ring * (wides - ins), dt = d & 255, dr = (d >>> 8) & 255, db = (d >>> 16) & 255, dl = d >>> 24;
    const q = newQuad(l + dl, t + dt, r - dr, b - db, (side === 4 ? Q_BOX : Q_RING | (side << 4)) | at);
    if (q === 0) return;
    mem.writeI32(q, Q_LINE, pair === PAIR_DOUBLE ? line : reliefOf(line, ((side % 3 === 0) === (ring === 0)) === (pair === PAIR_GROOVE)));
    writeRadii(q, Math.max(dl, dt) / perUnit, Math.max(dr, dt) / perUnit, Math.max(dr, db) / perUnit, Math.max(dl, db) / perUnit);
    // Two that touch leave no seam at a corner when the outer one goes below the other.
    mem.writeI32(q, Q_EDGES, ring === 1 ? ins : pair === PAIR_DOUBLE || line >>> 24 !== 255 ? outs : wides);
  }
}
export function paintDashes(l: number, t: number, r: number, b: number, side: number, marks: number, line: number, bt: number, br: number, bb: number, bl: number, round: boolean, at: number): void {
  const bits = Q_DASH | (marks === 2 ? Q_DOTTED : 0) | at;
  // The marks of two sides meet in the corner, that a translucent color has to paint once.
  const once = !round && (side & 1) === 1 && line >>> 24 !== 255, high = once ? bt : 0, low = once ? bb : 0;
  const q = round ? newQuad(l, t, r, b, bits) : newQuad(side === 1 ? r - br : l, side === 2 ? b - bb : t + high, side === 3 ? l + bl : r, side === 0 ? t + bt : b - low, bits | (side << 4) | Q_STRIP);
  if (q === 0) return;
  if (once) mem.writeI32(q, Q_SHAPE, (high * 16) | ((low * 16) << 16));
  mem.writeI32(q, Q_LINE, line);
  if (!round) return;
  writeRadii(q, 0, 0, 0, 0);
  mem.writeI32(q, Q_EDGES, bt | (br << 8) | (bb << 16) | (bl << 24));
}
// The quads of the last box that took more than one: none is over another, so they fade like one.
let bandsFrom = 0, bandsEnd = 0;
// Only the ends of a box have corners. What is between them is plain rects, that cost the GPU a fraction of what a corner does for each
// pixel, and a frame without fill has nothing there but its sides. All in device px, whole.
function paintBands(l: number, t: number, r: number, b: number, fill: number, line: number, bt: number, br: number, bb: number, bl: number, bits: number): void {
  const from = quadAt, top = t + Math.max(Math.ceil((r0 > r1 ? r0 : r1) * perUnit), bt), bottom = b - Math.max(Math.ceil((r2 > r3 ? r2 : r3) * perUnit), bb);
  if (bottom - top < 32) { paintBand(l, t, r, b, fill, line, bt, br, bb, bl, bits, 3); return; }
  if (fill >>> 24 !== 0) paintPlain(l + bl, top, r - br, bottom, fill, bits);
  if (bl !== 0) paintPlain(l, top, l + bl, bottom, line, bits);
  if (br !== 0) paintPlain(r - br, top, r, bottom, line, bits);
  paintBand(l, t, r, top, fill, line, bt, br, 0, bl, bits, 1);
  paintBand(l, bottom, r, b, fill, line, 0, br, bb, bl, bits, 2);
  bandsFrom = from;
  bandsEnd = quadAt;
}
function paintPlain(l: number, t: number, r: number, b: number, color: number, bits: number): void {
  const q = newQuad(l, t, r, b, Q_RECT | bits);
  if (q !== 0) mem.writeI32(q, Q_FILL, color);
}
// ENDS: 1 = it has the corners of the top, 2 = those of the bottom.
function paintBand(l: number, t: number, r: number, b: number, fill: number, line: number, bt: number, br: number, bb: number, bl: number, bits: number, ends: number): void {
  const q = newQuad(l, t, r, b, Q_BOX | bits);
  if (q === 0) return;
  mem.writeI32(q, Q_FILL, fill);
  writeRadii(q, 0, 0, 0, 0);
  if ((ends & 1) === 0) mem.writeI32(q, Q_SHAPE, 0);
  if ((ends & 2) === 0) mem.writeI32(q, Q_SHAPE + 4, 0);
  mem.writeI32(q, Q_LINE, line);
  mem.writeI32(q, Q_EDGES, bt | (br << 8) | (bb << 16) | (bl << 24));
}
function paintControl(s: number, look: number, x: number, y: number, w: number, h: number, space: number): void {
  const dot = (look & L_DOT) !== 0, side = (w < h ? w : h) * 0.6, l = x * perUnit, t = y * perUnit, wide = w * perUnit, tall = h * perUnit, r = side * perUnit / 2;
  const q = dot ? newQuad(l + wide / 2 - r, t + tall / 2 - r, l + wide / 2 + r, t + tall / 2 + r, Q_BOX | (space << 16)) : newQuad(l, t, l + wide, t + tall, Q_CHECK | (space << 16));
  if (q === 0) return;
  mem.writeI32(q, Q_FILL, mem.readI32(s, S_MARK));
  r0 = side / 2; r1 = r0; r2 = r0; r3 = r0;
  if (dot) writeRadii(q, 0, 0, 0, 0);
}
// Where a component of the system is the page is open: the quad takes away what was painted before it, with the corners of the box.
function paintHole(n: number, s: number, look: number, x: number, y: number, w: number, h: number, space: number): void {
  const l = edge(x + resolveFixed(mem.readI32(s, S_IL))), t = edge(y + resolveFixed(mem.readI32(s, S_IT))), r = edge(x + w - resolveFixed(mem.readI32(s, S_IR))), b = edge(y + h - resolveFixed(mem.readI32(s, S_IB)));
  if (r <= l || b <= t || nativeCount === NATIVES || cutCount === CUTS) return;
  const q = newQuad(l, t, r, b, Q_RECT | (((look & L_ROUND) !== 0 ? clippedSpace(s, look, x, y, w, h, space) : space) << 16));
  if (q === 0) return;
  mem.writeI32(q, Q_FILL, BLACK);
  cut(q, HOLE_CUT, 0);
  // Moved by a transform, it has the upright box around where it is.
  const m = matrixTable + mem.readF32(spaceTable + space * SPACE, S_MATRIX) * MATRIX, at = nativeTable + nativeCount * NATIVE;
  let left = 1e9, top = 1e9, right = -1e9, bottom = -1e9;
  for (let i = 0; i < 4; i++) {
    const cx = (i & 1) === 0 ? l : r, cy = i < 2 ? t : b, px = mem.readF32(m, 0) * cx + mem.readF32(m, 8) * cy + mem.readF32(m, 16), py = mem.readF32(m, 4) * cx + mem.readF32(m, 12) * cy + mem.readF32(m, 20);
    left = Math.min(left, px); right = Math.max(right, px); top = Math.min(top, py); bottom = Math.max(bottom, py);
  }
  mem.writeI32(at, 0, (n - nodeTable) / NODE);
  mem.writeI32(at, 4, Math.round(left));
  mem.writeI32(at, 8, Math.round(top));
  mem.writeI32(at, 12, Math.round(right) - Math.round(left));
  mem.writeI32(at, 16, Math.round(bottom) - Math.round(top));
  nativeCount += 1;
}
// How many times larger a matrix makes what it takes, along the side it makes the largest.
export function largerBy(m: number): number {
  const a = mem.readF32(m, 0), b = mem.readF32(m, 4), c = mem.readF32(m, 8), d = mem.readF32(m, 12);
  const x = a * a + b * b, y = c * c + d * d;
  return Math.sqrt(x > y ? x : y);
}
// The same, of the boxes painted in a space.
function spaceLarger(space: number): number {
  const m = mem.readF32(spaceTable + space * SPACE, S_MATRIX);
  return m === 0 ? 1 : largerBy(matrixTable + m * MATRIX);
}
function paintPicture(s: number, look: number, x: number, y: number, w: number, h: number, space: number): void {
  const picture = pictures[mem.readI32(s, S_PICTURE)];
  if (picture === undefined) return;
  let l = edge(x + resolveFixed(mem.readI32(s, S_IL))), t = edge(y + resolveFixed(mem.readI32(s, S_IT))), r = edge(x + w - resolveFixed(mem.readI32(s, S_IR))), b = edge(y + h - resolveFixed(mem.readI32(s, S_IB)));
  const wide = r - l, tall = b - t, file = picture.svg < 0, fit = mem.readI32(s, S_FIT);
  const box = fit === FIT_NONE ? Infinity : wide * 65536 + tall;
  if (file && (picture.box !== box || (space !== 0 && mem.readF32(spaceTable + space * SPACE, S_MATRIX) !== 0))) {
    // One of the app is as sharp as its transform makes it large.
    const k = fit === FIT_NONE ? Infinity : picture.far ? 1 : spaceLarger(space);
    seePicture(picture, r > l ? wide * k : 0, b > t ? tall * k : 0, box);
  }
  if (r <= l || b <= t) return;
  if (!file) {
    const small = wide <= SMALL_DRAWING && tall <= SMALL_DRAWING, still = small || mem.readF32(spaceTable + space * SPACE, S_MATRIX) === 0, marks = still ? coverOf(picture, wide, tall) : undefined;
    if (marks !== undefined) { paintDrawing(marks, l, t, mem.readI32(s, S_INK), (look & L_ROUND) !== 0 ? clippedSpace(s, look, x, y, w, h, space) : space); return; }
  }
  const cover = file ? fileCover(picture) : flatOf(picture, wide, tall, mem.readI32(s, S_INK));
  if (cover === undefined) return;
  const how = file ? fit : FIT_FILL, rare = rareOf(s), placed = (mem.readI32(rare, RARE_HAS) & HAS_AT) !== 0;
  let within = space;
  if (how !== FIT_FILL) {
    const width = picture.width, height = picture.height, across = wide / width, along = tall / height, own = perUnit * PX, less = across < along ? across : along;
    const k = how === FIT_CONTAIN ? less : how === FIT_COVER ? (across > along ? across : along) : how === FIT_NONE || (how === FIT_DOWN && own < less) ? own : less;
    const free = wide - width * k, over = tall - height * k;
    l += placed ? resolve(mem.readI32(rare, RARE_AT_X), Math.round(free / perUnit)) * perUnit : free / 2;
    t += placed ? resolve(mem.readI32(rare, RARE_AT_Y), Math.round(over / perUnit)) * perUnit : over / 2;
    r = l + width * k; b = t + height * k;
  }
  if ((look & L_ROUND) !== 0 || how === FIT_COVER || how === FIT_NONE || (placed && how !== FIT_FILL)) within = clippedSpace(s, look, x, y, w, h, space);
  const q = newQuad(l, t, r, b, Q_IMAGE | (within << 16));
  if (q === 0) return;
  mem.writeI32(q, Q_FILL, BLACK);
  cut(q, cover.image, 0);
}
// A svg, as the rects and the masks it is made of. Each mark is where it was drawn, and those out of the clip are left out.
let drawnFrom = 0, drawnEnd = 0, drawnInk = 0, drawnSpace = 0, drawnX = 0, drawnY = 0, drawnU = 0, drawnV = 0;
function placeCover(cover: PictureCover): boolean {
  if (cover.placed === sheetTurn || cover.down === 0) return true;
  if (!placeCopy(-1 - cover.source, 0, 0, cover.across, cover.down)) return false;
  cover.placed = sheetTurn;
  cover.left = placedX;
  cover.top = placedY;
  return true;
}
function paintDrawing(cover: PictureCover, l: number, t: number, ink: number, space: number): void {
  if (!placeCover(cover)) return;
  const from = quadAt;
  drawnFrom = cover.marks;
  drawnEnd = cover.marks + cover.count * MARK;
  drawnInk = ink;
  drawnSpace = space;
  drawnX = l;
  drawnY = t;
  drawnU = cover.left;
  drawnV = cover.top;
  paintDrawn();
  if (!cover.apart) return;
  bandsFrom = from;
  bandsEnd = quadAt;
}
// Until the end of the group, or of all.
function paintDrawn(): void {
  const clip = spaceTable + drawnSpace * SPACE, cl = mem.readF32(clip, 0) - drawnX, ct = mem.readF32(clip, 4) - drawnY, cr = mem.readF32(clip, 8) - drawnX, cb = mem.readF32(clip, 12) - drawnY;
  while (drawnFrom < drawnEnd) {
    const m = drawnFrom, kind = mem.readU16(m, M_KIND);
    drawnFrom += MARK;
    if (kind === MARK_CLOSE) return;
    if (kind === MARK_OPEN) {
      const quad = quadAt, groups = groupCount, cuts = cutCount;
      paintDrawn();
      fade(quad, groups, cuts, mem.readU8(m, M_COLOR + 3) / 255);
      continue;
    }
    const x = mem.readU16(m, M_LEFT), y = mem.readU16(m, M_TOP), w = mem.readU16(m, M_W), h = mem.readU16(m, M_H);
    if (x >= cr || y >= cb || x + w <= cl || y + h <= ct) continue;
    const q = newQuad(drawnX + x, drawnY + y, drawnX + x + w, drawnY + y + h, (kind === MARK_SOLID ? Q_RECT : Q_GLYPH) | (drawnSpace << 16));
    if (q === 0) return;
    if (kind !== MARK_SOLID) {
      const u = drawnU + mem.readU16(m, M_U), v = drawnV + mem.readU16(m, M_V);
      mem.writeU16(q, Q_SHAPE, u);
      mem.writeU16(q, Q_SHAPE + 2, v);
      mem.writeU16(q, Q_SHAPE + 4, u + w);
      mem.writeU16(q, Q_SHAPE + 6, v + h);
    }
    if (mem.readU16(m, M_INKED) === 0) { mem.writeI32(q, Q_FILL, mem.readI32(m, M_COLOR)); continue; }
    mem.writeI32(q, Q_FILL, drawnInk);
    fadeColor(q + Q_FILL, mem.readU8(m, M_COLOR + 3) / 255);
  }
}
function writeEdges(q: number, top: number, right: number, bottom: number, left: number): void {
  mem.writeU8(q, Q_EDGES, borderEdge(top));
  mem.writeU8(q, Q_EDGES + 1, borderEdge(right));
  mem.writeU8(q, Q_EDGES + 2, borderEdge(bottom));
  mem.writeU8(q, Q_EDGES + 3, borderEdge(left));
}
// The shadows outside the box, or those inside. The first one is on top.
function paintShadows(s: number, l: number, t: number, r: number, b: number, at: number, inset: number): void {
  const list = mem.readI32(s, S_SHADOW), first = list & 0xffffff;
  for (let i = first + (list >>> 24) - 1; i >= first; i--) {
    const shadow = shadowTable + i * SHADOW;
    if (mem.readI32(shadow, H_INSET) !== inset) continue;
    const q = newQuad(l, t, r, b, Q_SHADOW | (inset << 4) | at);
    if (q === 0) return;
    const less = inset === 0 ? 0 : resolveFixed(mem.readI32(s, S_BT));
    writeRadii(q, less, less, less, less);
    mem.writeI32(q, Q_FILL, mem.readI32(shadow, H_COLOR));
    mem.writeI16(q, Q_LINE, eighths(mem.readI32(shadow, H_DX)));
    mem.writeI16(q, Q_LINE + 2, eighths(mem.readI32(shadow, H_DY)));
    mem.writeI16(q, Q_LINE + 4, eighths(mem.readI32(shadow, H_BLUR)));
    mem.writeI16(q, Q_LINE + 6, eighths(mem.readI32(shadow, H_SPREAD)));
  }
}
function eighths(v: number): number { return Math.floor(v * perUnit * 8 + 0.5); }

// The box of an inline, line by line: only the first piece has its left side and only the last one its right side.
function paintSlices(n: number, s: number, look: number, bx: number, by: number, space: number): void {
  const own = mem.readI32(n, N_TEXT) !== 0 && mem.readI32(n, N_SPAN) === 1;
  const it = own ? resolveFixed(mem.readI32(s, S_IT)) : 0, il = own ? resolveFixed(mem.readI32(s, S_IL)) : 0, ir = own ? resolveFixed(mem.readI32(s, S_IR)) : 0;
  const first = mem.readI32(n, N_EXTRA);
  for (let g = first; g !== 0; g = mem.readI32(fragmentTable, g * FRAGMENT + G_NEXT)) {
    const at = fragmentTable + g * FRAGMENT, before = g === first ? il : 0, after = mem.readI32(at, G_NEXT) === 0 ? ir : 0;
    paintBox(s, look, bx + mem.readI32(at, G_X) - before, by + mem.readI32(at, G_Y) - it, mem.readI32(at, G_W) + before + after, mem.readI32(at, G_H) + it + it, space);
  }
}

function paintLines(n: number, s: number, text: number, look: number, ox: number, oy: number, space: number): void {
  const bounds = spaceBounds + space * 16, top = mem.readI32(bounds, 4) - oy, bottom = mem.readI32(bounds, 12) - oy;
  for (let g = mem.readI32(n, N_EXTRA); g !== 0; g = mem.readI32(fragmentTable, g * FRAGMENT + G_NEXT)) {
    const at = fragmentTable + g * FRAGMENT, y = mem.readI32(at, G_Y);
    if (y - slack > bottom || y + mem.readI32(at, G_H) + slack < top) continue;
    const cut = mem.readI32(at, G_CUT);
    if (cut === 0) paintLine(s, text, look, mem.readI32(at, G_FIRST), mem.readI32(at, G_END), ox + mem.readI32(at, G_X), oy + mem.readI32(at, G_BASE), mem.readI32(at, G_W), space);
    else if (cut > 0) paintCut(n, s, text, look, mem.readI32(at, G_FIRST), mem.readI32(at, G_END), ox + mem.readI32(at, G_X), oy + mem.readI32(at, G_BASE), cut, space);
    else if (cut < -1) {
      glyphGap = (-1 - cut) * perUnit;
      paintLine(s, text, look, mem.readI32(at, G_FIRST), mem.readI32(at, G_END), ox + mem.readI32(at, G_X), oy + mem.readI32(at, G_BASE), mem.readI32(at, G_W), space);
      glyphGap = 0;
    }
  }
}
// The glyphs that fit and the ellipsis, that is of the block and not of what is inside it.
function paintCut(n: number, s: number, text: number, look: number, first: number, end: number, x: number, base: number, room: number, space: number): void {
  glyphRoom = room * perUnit;
  glyphEnd = -1;
  if (mem.readI32(s, S_GLOW) !== 0) paintGlows(s, text, look & ~L_MARKS, first, end, x, base, room, space);
  glyphEnd = -1;
  const letters = quadAt;
  paintGlyphs(textContent[text]!, s, textTable + text * TEXT, first, end, x * perUnit, base * perUnit, space << 16, mem.readI32(s, S_INK), -1);
  if (lentColors > 0) markColors(letters);
  glyphRoom = 0;
  const wide = Math.round(glyphEnd / perUnit);
  if (lineLog !== 0) logLine(s, text, first, end, x, base, wide, space);
  if ((look & L_MARKS) !== 0) paintMarks(s, look, x, base, wide, space, -1);
  let block = n;
  while ((mem.readI32(styleOf(block), S_FLAGS) & (F_INLINE | F_ATOMIC)) === F_INLINE) block -= mem.readI32(block, N_UP) * NODE;
  const bs = styleOf(block);
  paintLine(bs, dotsText(mem.readI32(bs, S_FACE)), mem.readI32(bs, S_PAINT), 0, 1, x + wide, base, dotsLength(bs), space);
}
// A text alone in its box.
function paintOwn(n: number, s: number, text: number, look: number, x: number, y: number, space: number): void {
  if (mem.readI32(n, N_EXTRA) !== 0) { paintLines(n, s, text, look, x, y, space); return; }
  const record = textTable + text * TEXT, pieces = mem.readI32(record, T_PIECES), container = mem.readI32(n, N_CONTAINER), indent = mem.readI32(s, S_INDENT);
  if (pieces === 0) return;
  const left = resolve(mem.readI32(s, S_IL), container), right = resolve(mem.readI32(s, S_IR), container), wide = textLength(mem.readI32(record, T_WIDTH), mem.readI32(record, T_LETTERS), s);
  paintLine(s, text, look, 0, pieces, x + left + indent + alignShift(s, mem.readI32(n, N_W) - left - right - indent - wide, true), y + mem.readI32(n, N_BASE), wide, space);
}
// For tests, that have no fonts: the lines of text of the frame, 0 = not wanted. LINE: style, text, first piece, end, x, baseline, width, space.
export const LINE = 32;
let lineLog = 0, lineRoom = 0;
export let lineCount = 0;
export function logLines(at: number, room: number): void { lineLog = at; lineRoom = room; lineCount = 0; }
function logLine(s: number, text: number, first: number, end: number, x: number, base: number, wide: number, space: number): void {
  if (lineCount === lineRoom) return;
  const at = lineLog + lineCount * LINE;
  mem.writeI32(at, 0, s - styleTable); mem.writeI32(at, 4, text); mem.writeI32(at, 8, first); mem.writeI32(at, 12, end);
  mem.writeI32(at, 16, x); mem.writeI32(at, 20, base); mem.writeI32(at, 24, wide); mem.writeI32(at, 28, space);
  lineCount += 1;
}
function paintLine(s: number, text: number, look: number, first: number, end: number, x: number, base: number, wide: number, space: number): void {
  if (lineLog !== 0 && probing === 0) logLine(s, text, first, end, x, base, wide, space);
  if (mem.readI32(s, S_GLOW) !== 0) paintGlows(s, text, look, first, end, x, base, wide, space);
  if ((look & (L_UNDERLINE | L_OVERLINE)) !== 0) paintMarks(s, look & ~L_STRIKE, x, base, wide, space, -1);
  const letters = quadAt;
  paintGlyphs(textContent[text]!, s, textTable + text * TEXT, first, end, x * perUnit, base * perUnit, space << 16, mem.readI32(s, S_INK), -1);
  if (lentColors > 0) markColors(letters);
  if ((look & L_STRIKE) !== 0) paintMarks(s, L_STRIKE, x, base, wide, space, -1);
}
// The shadows of a line of text, from the last one: each has all of the line behind what comes after.
function paintGlows(s: number, text: number, look: number, first: number, end: number, x: number, base: number, wide: number, space: number): void {
  const list = mem.readI32(s, S_GLOW), from = list & 0xffffff;
  for (let i = from + (list >>> 24) - 1; i >= from; i--) {
    const glow = shadowTable + i * SHADOW, dx = mem.readI32(glow, H_DX), dy = mem.readI32(glow, H_DY), blur = mem.readI32(glow, H_BLUR), color = mem.readI32(glow, H_COLOR);
    if (color >>> 24 === 0) continue;
    const quad = quadAt;
    // Out of focus, a line is one rect whatever its style.
    if ((look & L_MARKS) !== 0) paintMarks(s, look, x + dx, base + dy, wide, space, blur > 0 ? -8 : -1);
    for (let q = quad; q < quadAt; q += QUAD) {
      mem.writeI32(q, (mem.readI32(q, Q_BITS) & 15) === Q_DASH ? Q_LINE : Q_FILL, color);
      if (blur > 0) blurRect(q, blur);
    }
    paintGlyphs(textContent[text]!, s, textTable + text * TEXT, first, end, (x + dx) * perUnit, (base + dy) * perUnit, space << 16, color, blur * perUnit / 2);
  }
}
// A rect as the shadow of itself.
function blurRect(q: number, blur: number): void {
  mem.writeI32(q, Q_BITS, (mem.readI32(q, Q_BITS) & -65536) | Q_SHADOW);
  mem.writeI32(q, Q_SHAPE, 0);
  mem.writeI32(q, Q_SHAPE + 4, 0);
  mem.writeI32(q, Q_LINE, 0);
  mem.writeI32(q, Q_LINE + 4, eighths(blur));
}
// KEPT: which bits of S_LINED count.
function paintMarks(s: number, look: number, x: number, base: number, wide: number, space: number, kept: number): void {
  const lined = mem.readI32(s, S_LINED) & kept, how = lined & 7, own = (lined >> 3) & 8191, under = lined >>> 16, dashed = how === LINED_DOTTED || how === LINED_DASHED;
  const unit = perUnit * PX / 32, thick = Math.max(1, own === 0 ? mem.readI32(s, S_SIZE) * perFine / 10 : Math.floor(own * unit + 0.5)), tall = Math.floor(dashed ? thick + 0.5 : thick);
  const ascent = mem.readI32(s, S_ASCENT) * perUnit, l = edge(x), r = edge(x + wide), color = mem.readI32(s, S_MARK), at = space << 16;
  for (let mark = L_UNDERLINE; mark <= L_STRIKE; mark += mark) {
    if ((look & mark) === 0) continue;
    let top = base * perUnit + (mark === L_UNDERLINE ? (under === 0 ? Math.ceil(thick / 2) : Math.floor((under - LINED_ZERO) * unit + 0.5)) : mark === L_OVERLINE ? -ascent - Math.floor(thick) : -ascent / 3 - thick / 2);
    const next = mark === L_UNDERLINE ? thick + 1 : mark === L_OVERLINE ? -thick - 1 : how === LINED_DOUBLE ? thick + 1 : 0;
    if (how === LINED_WAVY) { paintWave(l, r, top + next + 0.5, thick, color, at); continue; }
    for (let i = how === LINED_DOUBLE ? 2 : 1; i > 0; i--) {
      const from = Math.floor(top + 0.5), t = dashed ? Math.floor(from + thick / 2) - (tall >> 1) : from;
      const q = newQuad(l, t, r, t + tall, (dashed ? Q_DASH | Q_STRIP | (how === LINED_DOTTED ? Q_DOTTED : 0) : Q_RECT) | at);
      if (q === 0) return;
      mem.writeI32(q, dashed ? Q_LINE : Q_FILL, color);
      // Under a text small dots are not spread to end with it: the line is that of whole ones, and what is past the text is not painted.
      if (how === LINED_DOTTED && tall <= 3) mem.writeU16(q, Q_SHAPE + 2, (Math.max(Math.ceil((r - l) / tall / 2 + 0.5), 2) * tall * 2 - tall - r + l) * 16);
      if (thick < tall) fadeColor(q + Q_LINE, thick / tall);
      top += next;
    }
  }
}
function paintWave(l: number, r: number, middle: number, thick: number, color: number, at: number): void {
  const room = waveRoom(thick), t = Math.floor(middle) - room, cover = waveCover(thick, middle - t);
  if (cover === undefined || !placeCover(cover)) return;
  for (let x = l; x < r; x += cover.across) {
    const w = Math.min(cover.across, r - x), q = newQuad(x, t, x + w, t + cover.down, Q_GLYPH | at);
    if (q === 0) return;
    mem.writeU16(q, Q_SHAPE, cover.left);
    mem.writeU16(q, Q_SHAPE + 2, cover.top);
    mem.writeU16(q, Q_SHAPE + 4, cover.left + w);
    mem.writeU16(q, Q_SHAPE + 6, cover.top + cover.down);
    mem.writeI32(q, Q_FILL, color);
  }
}

// After `paintGlyphs`, whose loop has no register to spare: the quads from START on that are letters in color. One with no place in the sheet has none.
function markColors(start: number): void {
  for (let i = 0; i < lentColors; i++) {
    const loan = loanTable + i * LOAN, far = mem.readI32(loan, O_COLOR), q = start + far - 1;
    if (far > 0 && q < quadAt && mem.readI32(q, Q_SHAPE) === mem.readI32(inkTable + mem.readI32(loan, O_SLOT) * INK, I_TEXELS)) mem.writeI32(q, Q_BITS, (mem.readI32(q, Q_BITS) & -16) | Q_EMOJI);
  }
  forgetColors();
}
// The glyphs of the pieces from `first` to `end`, with the pen at (x, y) in device px. The characters are read like `scanText` does.
// Each goes to the nearest part of a px that its size tells apart, and the baseline to a whole px, as in Chrome: its texels are the px of the screen.
// GLOW: how far out of focus a shadow is, in px; -1 for the text itself. ROOM: how far they may go in a line that is cut, 0 = all the way; at least one is painted. END: where they stopped.
let glyphRoom = 0, glyphEnd = 0;
// What each space of a justified line is wider by, in px.
let glyphGap = 0;
const LETTER = INK * PARTS;
function paintGlyphs(text: string, s: number, record: number, first: number, end: number, x: number, y: number, bits: number, color: number, glow: number): void {
  const face = faceTable + mem.readI32(s, S_FACE) * FACE_BYTES, size = mem.readI32(s, S_SIZE) * perFine, matrix = matrixTable + mem.readF32(spaceTable + (bits >>> 16) * SPACE, S_MATRIX) * MATRIX;
  const run = inkRun(mem.readI32(s, S_FACE), size, mem.readF32(matrix, M_SHARP), glow);
  if (run === 0) return;
  // A matrix that only shifts says where the px of the screen are.
  const shifts = matrix !== matrixTable && mem.readF32(matrix, 0) === 1 && mem.readF32(matrix, 4) === 0 && mem.readF32(matrix, 8) === 0 && mem.readF32(matrix, 12) === 1;
  const byX = shifts ? mem.readF32(matrix, 16) : 0, byY = shifts ? mem.readF32(matrix, 20) : 0, across = mem.readF32(run, R_ACROSS), down = mem.readF32(run, R_DOWN), parts = mem.readI32(run, R_PARTS), turn = sheetTurn;
  const ink = firstInk(run), widen = glyphGap * across;
  let penX = (x + byX) * across + 0.5;
  const penY = Math.floor((y + byY) * down + 0.5) / down - byY;
  const own = mem.readI32(face, 0), glyphs = glyphTable + own * 4, kerns = glyphTable + mem.readI32(face, 4) * 4, columns = mem.readI32(face, 8);
  const perPoint = size / mem.readI32(face, 12), spacing = mem.readI32(s, S_SPACING) * perFine;
  const pieces = pieceTable + mem.readI32(record, T_FIRST) * PIECE, stop = mem.readI32(pieces, (end - 1) * PIECE + P_END), tag = Q_GLYPH | bits, white = field(s, A_WHITE) & WHITE_KIND, keeps = white === WHITE_PRE || white === WHITE_PRE_WRAP;
  let i = first <= 0 ? 0 : mem.readI32(pieces, (first - 1) * PIECE + P_END), points = 0, letters = 0, row = 0, gap = 0, solid = 0, q = quadAt;
  if (first < 0) { points = mem.readI32(record, T_LEAD); letters = 1; penX += widen; }
  // The letters that the system lends, 0 = none.
  let loan = 0;
  if ((mem.readI32(record, T_BITS) & TEXT_SYSTEM) !== 0) { lendInks(text, i, stop, mem.readI32(s, S_FACE), run, glow >= 0); loan = loanTable; }
  while (i < stop) {
    let c = text.byteAt(i), g = 0, at = 0;
    i += 1;
    if (c >= 128) {
      if (c < 224) { c = ((c & 31) << 6) | (text.byteAt(i) & 63); i += 1; }
      else if (c < 240) { c = ((c & 15) << 12) | ((text.byteAt(i) & 63) << 6) | (text.byteAt(i + 1) & 63); i += 2; }
      else { c = ((c & 7) << 18) | ((text.byteAt(i) & 63) << 12) | ((text.byteAt(i + 1) & 63) << 6) | (text.byteAt(i + 2) & 63); i += 3; }
      if (c >= PLAIN_GLYPHS) {
        const far = mem.readU16(pointTable, c * 2);
        if (far === 0 || (text.byteAt(i) === 0xef && text.byteAt(i + 1) === 0xb8 && text.byteAt(i + 2) === 0x8f)) g = NOT_OWN;
        c = far === 0 ? 63 : far;
      }
      const asked = g;
      g |= mem.readI32(glyphs, c * 4);
      at = ink + c * LETTER;
      if (g < 0) {
        g &= ~NOT_OWN;
        if (loan > 0 && (asked !== 0 || mem.readU8(lentTable, own + c) !== BORROWED)) {
          const width = mem.readI32(loan, O_WIDTH);
          if (width >= 0) {
            i += mem.readI32(loan, O_MORE) & 127;
            g = width & 65535;
            at = inkTable + mem.readI32(loan, O_SLOT) * INK;
            if (mem.readI32(loan, O_COLOR) !== 0) mem.writeI32(loan, O_COLOR, q - quadAt + 1);
          }
          loan += LOAN;
        }
      }
    } else {
      if (c <= 32 && (c === 32 || c === 10 || c === 9 || c === 13)) {
        if (!keeps) { gap = solid; continue; }
        if (c === 10) continue;
        c = 32;
      }
      g = mem.readI32(glyphs, c * 4);
      at = ink + c * LETTER;
    }
    if (gap !== 0) {
      gap = 0;
      if (glyphRoom > 0) glyphEnd = points * perPoint + letters * spacing;
      const space = mem.readI32(glyphs, 128);
      points += (space & 65535) + mem.readI32(kerns, (row * columns + ((space >> 16) & 255)) * 4);
      letters += 1;
      row = space >> 24;
      penX += widen;
    }
    points += mem.readI32(kerns, (row * columns + ((g >> 16) & 255)) * 4);
    if (glyphRoom > 0) {
      const before = points * perPoint + letters * spacing;
      if (solid !== 0 && before + (g & 65535) * perPoint + spacing > glyphRoom + 0.01) { if (before <= glyphRoom || glyphEnd < 0) glyphEnd = before; quadAt = q; return; }
    }
    solid = 1;
    const place = Math.floor(penX + (points * perPoint + letters * spacing) * across);
    at += (place & parts) * INK;
    if (q < quadEnd && (mem.readI32(at, I_TURN) === turn || placeGlyph(run, at)) && mem.readF32(at, 8) > 0) {
      mem.writeF32(q, 0, place / across - byX + mem.readF32(at, 0));
      mem.writeF32(q, 4, penY + mem.readF32(at, 4));
      mem.writeF32(q, 8, mem.readF32(at, 8));
      mem.writeF32(q, 12, mem.readF32(at, 12));
      mem.writeI32(q, Q_SHAPE, mem.readI32(at, I_TEXELS));
      mem.writeI32(q, Q_SHAPE + 4, mem.readI32(at, I_TEXELS + 4));
      mem.writeI32(q, Q_FILL, color);
      mem.writeI32(q, Q_LINE, 0);
      mem.writeI32(q, Q_EDGES, 0);
      mem.writeI32(q, Q_BITS, tag);
      q += QUAD;
    }
    points += g & 65535;
    letters += 1;
    row = g >> 24;
  }
  quadAt = q;
  if (glyphRoom > 0) glyphEnd = points * perPoint + letters * spacing;
}
