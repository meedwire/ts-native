// A page of a test over the engine: what a person does to it, and what can be asked about it — the box of each element, the lines of text,
// the shapes that were painted and the pixels. All in px of the window.
import "native:string";
import { mem } from "native:mem";
import { __ntsc_json_plain_get_property_api as scenePlainGetProperty } from "native:ts";
import { matchesSelector, parseSelector, parseValue, type Stylesheet } from "@meedwire/ts-native-ui-css";
import { hasChangedWatchers, isInternalHref, openPath, type UINode } from "@meedwire/ts-native-ui";
import { firstDifferenceNow } from "@meedwire/ts-native-ui-engine/box-tree/as-new";
import { clearTree, disabledOf, nodesWritten } from "@meedwire/ts-native-ui-engine/box-tree/compose";
import { copyCount } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { boxesArranged } from "@meedwire/ts-native-ui-engine/box-tree/layout";
import { colorOf } from "@meedwire/ts-native-ui-engine/box-tree/looks";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { stickyShift } from "@meedwire/ts-native-ui-engine/box-tree/out-of-flow";
import {
  CUT, LINE, Q_BITS, Q_BOX, Q_EDGES, Q_FILL, Q_GRADIENT, Q_IMAGE, Q_LINE, Q_RECT, Q_RING, Q_SHAPE, QUAD, SPACE, S_CORNERS, S_MATRIX, S_ROUND, cutCount, cutTable, lineCount, logLines, matrixCount, spaceTable,
} from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { pictureRead, pictureSized, pictureUploads, pictures, wantedPictures, type Picture } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { fillSheet, rasterize, textures, type Coverage } from "@meedwire/ts-native-ui-engine/box-tree/raster";
import { useTables } from "@meedwire/ts-native-ui-engine/box-tree/table-layout";
import { useLegends } from "@meedwire/ts-native-ui-engine/box-tree/legend";
import { useLetterCases } from "@meedwire/ts-native-ui-engine/box-tree/letter-case";
import { useLists } from "@meedwire/ts-native-ui-engine/box-tree/ordinals";
import { useSelects } from "@meedwire/ts-native-ui-engine/box-tree/select";
import { POINTER_DOWN, POINTER_MOVE, POINTER_UP, Screen, setLinks } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import type { StyleKind } from "@meedwire/ts-native-ui-engine/box-tree/styles";
import {
  F_ABSOLUTE, F_FIXED, F_FLEX, FINE, F_HOLDS_ABSOLUTE, F_HOLDS_FIXED, F_INLINE, F_NONE, F_STICKY, N_CONTAINER, N_H, N_UP, N_W, N_X, N_Y, NODE, PX, S_BB,
  S_BL, S_BR, S_BT, S_FILL, S_FLAGS, S_IB, S_IL, S_INK, S_IR, S_IT, S_LINE, S_RADII, S_ROW_GAP, S_SIZE, S_UP, STYLE, A_WHITE, field,
  nodeTable, resolve, resolveFixed, styleOf, styleTable,
} from "@meedwire/ts-native-ui-engine/box-tree/tables";
import { PIECE, P_END, TEXT, T_FIRST, WHITE_NORMAL, WHITE_PRE_LINE, pieceTable, textContent, WHITE_KIND, textTable, writtenText } from "@meedwire/ts-native-ui-engine/box-tree/text";
import { P_ELEMENT, addressOf, placeEveryElement, type Place } from "@meedwire/ts-native-ui-engine/box-tree/tree";
import { ntuiInputModelReset } from "@meedwire/ts-native-ui-engine/input/text-editing";
import type { SceneTestImageAsset } from "./scene-types.ts";

const ROOM = 20000, sceneQuads = reserveRegion(ROOM * QUAD), LINES = 8192, sceneLines = reserveRegion(LINES * LINE);
// Where the page has nothing: that of the hosts.
const BEHIND: number[] = [16, 19, 23];
let sceneSheet: Coverage = { width: 1, height: 1, data: new Uint8Array(1) };

export interface SceneBox { x: number; y: number; width: number; height: number }
export interface SceneElement { place: Place; name: string; box: SceneBox }
export interface SceneLine { text: string; x: number; y: number; width: number; height: number; color: number; fontSize: number; align: string; family: string; weight: number; italic: string; clip: SceneBox; seen: boolean }
// CORNERS: from the top left. A picture has its source, and the part of it that is seen, from 0 to 1.
export interface SceneShape {
  kind: "rect" | "box" | "image"; box: SceneBox; clip: SceneBox; round: number; color: number; line: number; edge: number; radius: number; space: number;
  source: string; part: SceneBox;
}
export interface SceneTouch { handled: boolean; handler: "onClick" | "onPress" | ""; target: string; currentTarget: string }

export function sceneColor(text: string): number { return colorOf(parseValue("color", text), 0, 0); }
const DIGITS = "0123456789abcdef";
export function sceneHex(color: number): string {
  let out = "#";
  for (let i = 0; i < 4; i++) {
    const part = (color >>> (i * 8)) & 255;
    if (i < 3 || part < 255) out += DIGITS.charAt(part >> 4) + DIGITS.charAt(part & 15);
  }
  return out;
}
export function sceneNameOf(place: Place | undefined): string {
  const e = place?.element;
  return e === undefined ? "" : e.id.length > 0 ? "#" + e.id : e.className.length > 0 ? "." + e.className : e.tagName;
}
export interface SceneStyle { display: string; width: number; height: number; edgesX: number; edgesY: number; padding: number; gap: number; borderRadius: number; backgroundColor: number; color: number; fontSize: number; lineHeight: number }
const NO_BOX: SceneBox = { x: 0, y: 0, width: 0, height: 0 };

export class ScenePage {
  screen: Screen;
  app: UINode;
  sheet: Stylesheet;
  clock = 1000;
  assets: Record<string, SceneTestImageAsset>;
  // The last frame, 0 = it has to be painted again.
  painted = 0;
  count = 0;
  uploads = 0;
  // The color where the page has nothing.
  behind: number[] = BEHIND;
  // What links opened outside of the app.
  opened: string[] = [];

  constructor(app: UINode, sheet: Stylesheet, width: number, height: number, scale: number, assets: Record<string, SceneTestImageAsset>, dark = false) {
    this.app = app;
    this.sheet = sheet;
    this.assets = assets;
    ntuiInputModelReset();
    placeEveryElement(true);
    setLinks((address: string): void => { if (isInternalHref(address)) openPath(address); else this.opened.push(address); });
    useTables();
    useSelects();
    useLists();
    useLegends();
    useLetterCases();
    this.screen = new Screen(app, sheet, width, height, scale, dark);
    this.frames();
  }
  close(): void {
    this.screen.setFocus(undefined, false);
    this.screen.tree.unmount();
    clearTree();
    ntuiInputModelReset();
    placeEveryElement(false);
  }

  // Until nothing more changes at this instant.
  frames(): void {
    this.painted = 0;
    for (let i = 0; i < 8; i++) {
      const drawn = this.screen.frame(this.clock), read = this.readPictures();
      if (!drawn && !read && !this.screen.tree.waitsShown()) return;
    }
  }
  // What the test changed on its own.
  catchUp(): void { if (hasChangedWatchers()) this.frames(); }
  wait(ms: number): void {
    // One frame of the display at a time: what follows the finger and what an app does between frames see the ones in between.
    for (let left = ms; left > 0; left -= 16) { this.clock += left < 16 ? left : 16; this.screen.frame(this.clock); }
    this.frames();
  }
  // What a host does with the files of the page; the test says how large they are and of what color.
  readPictures(): boolean {
    let any = false;
    if (wantedPictures.length > 0) this.screen.tree.seePictures(this.screen.scale);
    for (const picture of wantedPictures.splice(0)) {
      if (!this.screen.tree.pictureShows(picture.id)) { wantedPictures.push(picture); continue; }
      const asset = scenePlainGetProperty<SceneTestImageAsset>(this.assets, picture.source);
      if (asset === undefined || asset.failure !== undefined) {
        this.screen.tree.pictureFailed(picture.id, asset?.failure ?? "arquivo nao encontrado");
        this.screen.changed();
        any = true;
        continue;
      }
      const count = asset.width * asset.height, address = reserveRegion(count * 4 + 4), color = sceneColor(asset.fill);
      for (let i = 0; i < count; i++) mem.writeI32(address, i * 4, color);
      pictureSized(picture.id, asset.width, asset.height);
      this.screen.tree.pictureArrived(picture.id);
      pictureRead(picture.id, asset.width, asset.height, address);
      this.screen.changed();
      any = true;
    }
    return any;
  }
  sendPictures(): void { for (const up of pictureUploads.splice(0)) { textures[up.image] = { width: up.width, height: up.height, address: up.address }; this.uploads += 1; } }

  // Elements.
  places(selector: string): Place[] {
    const wanted = parseSelector(selector);
    return this.screen.tree.places.filter((place) => {
      const e = place.element;
      if (place.kind !== P_ELEMENT || e === undefined) return false;
      // Elements that look the same share the node of the style book: the names are those of this one.
      return matchesSelector(wanted, { ...place.inside.node, id: e.id, className: e.className });
    });
  }
  elements(selector: string): SceneElement[] { return this.places(selector).map((place) => ({ place, name: sceneNameOf(place), box: this.boxOf(place) })); }
  elementCount(): number { let count = 0; for (const place of this.screen.tree.places) if (place.kind === P_ELEMENT) count += 1; return count; }
  styleOf(place: Place): StyleKind { return place.inside; }
  // The border box, with everything around it scrolled as it is.
  boxOf(place: Place): SceneBox {
    const root = this.screen.root, tree = this.screen.tree, page = tree.places[0];
    let n = addressOf(place.node), x = 0, y = 0, out = 0;
    const width = mem.readI32(n, N_W) / PX, height = mem.readI32(n, N_H) / PX;
    while (n !== root) {
      const flags = mem.readI32(styleOf(n), S_FLAGS);
      if ((flags & F_NONE) !== 0) return NO_BOX;
      if ((flags & F_STICKY) !== 0) y += stickyShift(root, n, this.scrollAround(n));
      // What scrolls a box is a scroller between it and its containing block, or that one.
      if (out === 0) out = flags & (F_FIXED | F_ABSOLUTE);
      x += mem.readI32(n, N_X);
      y += mem.readI32(n, N_Y);
      n -= mem.readI32(n, N_UP) * NODE;
      if (out !== 0 && (mem.readI32(styleOf(n), S_FLAGS) & (out === F_FIXED ? F_HOLDS_FIXED : F_HOLDS_ABSOLUTE)) !== 0) out = 0;
      const around = n === root || out !== 0 ? undefined : tree.placeOf(numberOf(n));
      if (around !== undefined) { x -= around.x; y -= around.y; }
    }
    if (out !== F_FIXED && page !== undefined) { x -= page.x; y -= page.y; }
    return { x: x / PX, y: y / PX, width, height };
  }
  scrollAround(n: number): number {
    const tree = this.screen.tree;
    for (let c = n - mem.readI32(n, N_UP) * NODE; c !== this.screen.root; c -= mem.readI32(c, N_UP) * NODE) {
      const around = tree.placeOf(numberOf(c));
      if (around !== undefined && around.y !== 0) return around.y;
    }
    return tree.places[0]?.y ?? 0;
  }
  // The width of the padding when it is the same on the four sides, -1 when it is not.
  paddingOf(place: Place): number {
    const s = styleOf(addressOf(place.node)), side = (whole: number, line: number): number => (resolveFixed(mem.readI32(s, whole)) - resolveFixed(mem.readI32(s, line))) / PX;
    const top = side(S_IT, S_BT);
    return top === side(S_IR, S_BR) && top === side(S_IB, S_BB) && top === side(S_IL, S_BL) ? top : -1;
  }
  // What layout and paint read of its style, with the used size (the border box, and the edges in it).
  computed(place: Place): SceneStyle {
    const n = addressOf(place.node), s = styleOf(n), flags = mem.readI32(s, S_FLAGS), base = mem.readI32(n, N_CONTAINER), edges = (at: number): number => resolve(mem.readI32(s, at), base) / PX, gap = (at: number): number => resolveFixed(mem.readI32(s, at)) / PX;
    return {
      display: (flags & F_FLEX) !== 0 ? ((flags & F_INLINE) !== 0 ? "inline-flex" : "flex") : (flags & F_INLINE) !== 0 ? "inline" : "block",
      width: mem.readI32(n, N_W) / PX, height: mem.readI32(n, N_H) / PX, edgesX: edges(S_IL) + edges(S_IR), edgesY: edges(S_IT) + edges(S_IB), padding: this.paddingOf(place), gap: gap(S_ROW_GAP), borderRadius: resolveFixed(mem.readI32(s, S_RADII)) / PX,
      backgroundColor: mem.readI32(s, S_FILL), color: place.inside.style.ink, fontSize: place.inside.style.fontSize, lineHeight: mem.readI32(s, S_LINE) / PX,
    };
  }
  nameAt(x: number, y: number): string { return sceneNameOf(this.screen.holderOf(this.screen.at(x, y))); }

  // What a person does.
  tap(x: number, y: number): SceneTouch {
    const screen = this.screen, target = screen.holderOf(screen.at(x, y)), out: SceneTouch = { handled: false, handler: "", target: sceneNameOf(target), currentTarget: "" };
    for (let place = target; place !== undefined; place = screen.above(place)) {
      const e = place.element;
      if (e === undefined) continue;
      const press = e.props.onPress !== undefined, control = e.tagName === "input" || e.tagName === "textarea" || e.tagName === "label";
      if (!press && !control && e.props.onClick === undefined) continue;
      if (disabledOf(e)) break;
      out.handled = true;
      out.handler = press ? "onPress" : e.props.onClick === undefined ? "" : "onClick";
      out.currentTarget = sceneNameOf(place);
      break;
    }
    // Never the second one of a double click.
    screen.lastClick = -Infinity;
    screen.pointer(POINTER_DOWN, 1, x, y, this.clock, true);
    screen.pointer(POINTER_UP, 1, x, y, this.clock, true);
    this.frames();
    return out;
  }
  press(x: number, y: number): void { this.screen.pointer(POINTER_DOWN, 1, x, y, this.clock, true); this.frames(); }
  drag(x: number, y: number, toX: number, toY: number): void {
    const screen = this.screen;
    screen.lastClick = -Infinity;
    screen.pointer(POINTER_DOWN, 1, x, y, this.clock, true);
    for (let i = 1; i <= 4; i++) { this.clock += 16; screen.pointer(POINTER_MOVE, 1, x + (toX - x) * i / 4, y + (toY - y) * i / 4, this.clock, true); screen.frame(this.clock); }
    screen.pointer(POINTER_UP, 1, toX, toY, this.clock, true);
    this.frames();
  }
  release(): void { this.screen.pointer(POINTER_UP, 1, this.screen.x, this.screen.y, this.clock, true); this.frames(); }
  // With no button, as a host says it: the host id of what is down, if something is, and another one if not.
  hover(x: number, y: number): void { this.screen.pointer(POINTER_MOVE, this.screen.finger < 0 ? 0 : 1, x, y, this.clock, true); this.frames(); }
  // A finger of its own, of those of a touch screen.
  finger(what: number, x: number, y: number, id: number): void { this.clock += 16; this.screen.pointer(what, id, x, y, this.clock, false); this.frames(); }
  // Returns what moved, if anything did.
  wheel(x: number, y: number, dx: number, dy: number): Place | undefined {
    const places = this.screen.tree.places.slice(), from: number[] = [];
    for (const place of places) from.push(place.x, place.y);
    this.screen.wheel(x, y, dx, dy);
    this.screen.rest();
    const moved = places.find((place, i) => place.x !== from[i * 2] || place.y !== from[i * 2 + 1]);
    this.frames();
    return moved;
  }
  showDark(on: boolean): void { this.screen.showDark(on); this.frames(); }
  undo(): void { this.screen.undo(false); this.frames(); }
  paste(text: string): void { this.screen.paste(text); this.frames(); }
  type(text: string): void { this.screen.insert(text); this.frames(); }
  key(code: number, modifiers: number): void { this.screen.key(code, modifiers); this.frames(); }
  resize(width: number, height: number): void { this.screen.resize(width, height, this.screen.scale); this.frames(); }

  // What is painted: of the window, or of the whole page, with what is below it.
  paint(whole = false): void {
    const want = whole ? 2 : 1, screen = this.screen, height = screen.height;
    if (this.painted === want) return;
    if (whole) screen.height = Math.max(height, this.bottom());
    logLines(sceneLines, LINES);
    this.count = screen.paint(sceneQuads, ROOM);
    screen.height = height;
    if (copyCount > 0) sceneSheet = fillSheet(sceneSheet);
    this.sendPictures();
    this.painted = want;
  }
  bottom(): number {
    let most = 0;
    for (const place of this.screen.tree.places) if (place.kind === P_ELEMENT) { const box = this.boxOf(place); most = Math.max(most, box.y + box.height); }
    return Math.min(most, 100000);
  }
  lines(whole = true): SceneLine[] {
    this.paint(whole);
    const out: SceneLine[] = [], kinds = this.screen.tree.places;
    for (let i = 0; i < sceneLineCount(); i++) {
      const at = sceneLines + i * LINE, s = styleTable + mem.readI32(at, 0), text = mem.readI32(at, 4), style = styleNamed(kinds, mem.readI32(at, 0));
      out.push({
        text: wordsOf(text, mem.readI32(at, 8), mem.readI32(at, 12), field(s, A_WHITE)), x: mem.readI32(at, 16) / PX, y: (mem.readI32(at, 20) - mem.readI32(s, S_UP)) / PX, width: mem.readI32(at, 24) / PX, height: mem.readI32(s, S_LINE) / PX,
        color: mem.readI32(s, S_INK), fontSize: mem.readI32(s, S_SIZE) / FINE, clip: this.clipOf(mem.readI32(at, 28)),
        seen: false,
        ...style,
      });
      const line = out[out.length - 1]!;
      line.seen = this.seen(line, mem.readI32(at, 28));
    }
    return out;
  }
  clipOf(space: number): SceneBox {
    const at = spaceTable + space * SPACE, scale = this.screen.scale, x = mem.readF32(at, 0) / scale, y = mem.readF32(at, 4) / scale;
    return { x, y, width: mem.readF32(at, 8) / scale - x, height: mem.readF32(at, 12) / scale - y };
  }
  // Whether something of a box is inside the clip of its space. A turned box is on the screen elsewhere: it always counts.
  seen(box: SceneBox, space: number): boolean {
    if (mem.readF32(spaceTable + space * SPACE, S_MATRIX) !== 0) return true;
    const part = shared(box, this.clipOf(space));
    return part.width > 0 && part.height > 0;
  }
  shapes(whole = true): SceneShape[] {
    this.paint(whole);
    const out: SceneShape[] = [], scale = this.screen.scale;
    for (let i = 0; i < this.count; i++) {
      const q = sceneQuads + i * QUAD, bits = mem.readI32(q, Q_BITS), kind = bits & 15, space = bits >>> 16;
      if (kind !== Q_RECT && kind !== Q_BOX && kind !== Q_RING && kind !== Q_IMAGE && kind !== Q_GRADIENT) continue;
      const x = mem.readF32(q, 0) / scale, y = mem.readF32(q, 4) / scale, box: SceneBox = { x, y, width: mem.readF32(q, 8) / scale, height: mem.readF32(q, 12) / scale };
      if (!this.seen(box, space)) continue;
      // A rounded box of one color is painted as its middle and the two strips with the corners.
      const last = out[out.length - 1], before = out[out.length - 2], color = mem.readI32(q, Q_FILL);
      if (kind === Q_BOX && last !== undefined && before !== undefined && last.kind === "box" && before.kind === "rect" && last.color === color && before.color === color && before.space === space && last.space === space
        && box.x === before.box.x && box.width === before.box.width && last.box.width === box.width && last.box.y + last.box.height === before.box.y && before.box.y + before.box.height === y) {
        out.splice(out.length - 2, 2, { ...last, box: { x, y: last.box.y, width: box.width, height: y + box.height - last.box.y } });
        continue;
      }
      const clip = this.clipOf(space), rounded = mem.readF32(spaceTable + space * SPACE, S_ROUND + 8) > mem.readF32(spaceTable + space * SPACE, S_ROUND);
      const picture = kind === Q_IMAGE ? pictureOfQuad(i) : undefined;
      out.push({
        kind: kind === Q_IMAGE ? "image" : kind === Q_RECT ? "rect" : "box", box: picture === undefined ? box : shared(box, clip), clip, space,
        round: rounded ? mem.readF32(spaceTable + space * SPACE, S_CORNERS) / scale : 0, color, line: mem.readI32(q, Q_LINE),
        edge: kind === Q_BOX || kind === Q_RING ? mem.readU8(q, Q_EDGES) / scale : 0, radius: kind === Q_BOX || kind === Q_RING || kind === Q_GRADIENT ? mem.readU16(q, Q_SHAPE) / 16 / scale : 0,
        source: picture?.source ?? "", part: picture === undefined ? NO_BOX : partOf(box, shared(box, clip)),
      });
    }
    return out;
  }
  goesOn(): boolean { const tree = this.screen.tree; return tree.changing.length > 0 || tree.places.some((place) => place.motion !== undefined && !place.motion.done); }
  // How many shapes are turned, moved or scaled.
  moved(): number { this.paint(); return matrixCount - 1; }
  // Only what is inside `area` (x0, y0, x1, y1, in pixels) is drawn: it is made pixel by pixel, and a question is about few of them.
  pixels(area?: number[]): Uint8Array {
    const width = Math.round(this.screen.width * this.screen.scale), height = Math.round(this.screen.height * this.screen.scale), all = [0, 0, width, height];
    this.paint();
    const given = this.screen.canvas, behind = given === -1 ? this.behind : [given & 255, (given >> 8) & 255, (given >> 16) & 255];
    return rasterize(sceneQuads, this.count, width, height, sceneSheet, behind, area === undefined ? all : area.map((v, i) => Math.max(0, Math.min(i < 2 ? Math.floor(v) : Math.ceil(v), all[2 + i % 2]!))));
  }
  // What is different from the same page made now, "" = nothing.
  differs(): string {
    const why = firstDifferenceNow(this.screen, this.app, this.sheet, this.clock);
    this.frames();
    return why;
  }
}

// What the last frame is made of besides the tables of the painter, for a tool that draws it on the GPU.
export function sceneFrame(): { quads: number; sheet: Coverage } { return { quads: sceneQuads, sheet: sceneSheet }; }
export function sceneNodesWritten(): number { return nodesWritten; }
export function sceneBoxesArranged(): number { return boxesArranged; }
function sceneLineCount(): number { return lineCount; }
function numberOf(n: number): number { return (n - nodeTable) / NODE; }
const ALIGNS: string[] = ["left", "center", "right"];
interface LineStyle { align: string; family: string; weight: number; italic: string }
function styleNamed(places: Place[], record: number): LineStyle {
  for (const place of places) {
    const style = place.inside.style;
    if (style.id * STYLE === record || style.textStyle * STYLE === record || style.hintStyle * STYLE === record) return { align: ALIGNS[style.align] ?? "", family: style.family, weight: style.weight, italic: style.italic };
  }
  return { align: "", family: "", weight: 0, italic: "" };
}
// The words of a line, with the spaces between them as they are seen.
function wordsOf(text: number, first: number, end: number, white: number): string {
  const all = textContent[text] ?? "", pieces = pieceTable + mem.readI32(textTable + text * TEXT, T_FIRST) * PIECE;
  const words = writtenText(bytesOf(all, first <= 0 ? 0 : mem.readI32(pieces, (first - 1) * PIECE + P_END), end <= 0 ? 0 : mem.readI32(pieces, (end - 1) * PIECE + P_END)));
  const kind = white & WHITE_KIND;
  return kind === WHITE_NORMAL || kind === WHITE_PRE_LINE ? words.trim().replace(/\s+/g, " ") : words;
}
// A string is a sequence of bytes when compiled, and of 16 bits under Bun.
function bytesOf(text: string, from: number, end: number): string {
  if ("é".length === 2) return text.slice(from, end);
  let at = 0, first = -1, last = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (at >= from && at < end) { if (first < 0) first = i; last = i + 1; }
    at += c < 128 ? 1 : c < 2048 ? 2 : c >= 0xd800 && c < 0xe000 ? 2 : 3;
  }
  return first < 0 ? "" : text.slice(first, last);
}
function pictureOfQuad(quad: number): Picture | undefined {
  for (let i = 0; i < cutCount; i++) {
    if (mem.readI32(cutTable, i * CUT) !== quad) continue;
    const image = mem.readI32(cutTable, i * CUT + 4);
    return pictures.find((picture) => picture.covers.some((cover) => cover.image === image));
  }
  return undefined;
}
export function shared(a: SceneBox, b: SceneBox): SceneBox {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return { x, y, width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x), height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y) };
}
function partOf(whole: SceneBox, seen: SceneBox): SceneBox {
  return { x: (seen.x - whole.x) / whole.width, y: (seen.y - whole.y) / whole.height, width: seen.width / whole.width, height: seen.height / whole.height };
}
