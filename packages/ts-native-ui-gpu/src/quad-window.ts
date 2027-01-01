// A page in a window of the system, drawn by the GPU. This is all a host calls: it says how large the window is, what the person does and
// what time it is, and asks for a frame when one is due. What depends on the system is in `quad-surface`.
import "native:string";
import type { GPUColor, GPUCommandEncoder, GPUDevice, GPUTextureView } from "@meedwire/native-webgpu";
import { hasChangedWatchers, onChangedWatchers, type UINode } from "@meedwire/ts-native-ui";
import { usesNativeViews } from "@meedwire/ts-native-ui/native";
import type { Stylesheet } from "@meedwire/ts-native-ui-css";
import { SHEET_WIDTH, clearCopies, colorHeight, copyCount, copyTable, sheetHeight, sheetTurn } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { gradientCount, gradientTable, gradientTurn } from "@meedwire/ts-native-ui-engine/box-tree/looks";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD, cutCount, cutTable, groupCount, groupTable, layerCount, matrixCount, matrixTable, patchCount, patchTable, spaceCount, spaceTable } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { pictureUploads } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { settleNatives, type NativeLayer } from "@meedwire/ts-native-ui-engine/box-tree/natives";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { collectWhenStill, PAGE_RAN } from "./quad-gc.ts";
import { PictureReader } from "./quad-pictures.ts";
import { QuadRenderer } from "./quad-renderer.ts";
import type { StrippedPage } from "./bar-strips.ts";
import type { QuadFrame, QuadStrips } from "./quad-frame.ts";
import { openQuadSurface, quadSurfaceFormat, closePicture, keepPrograms, openPicture, pictureState, type QuadSurface } from "./quad-surface";

const QUAD_ROOM = 1 << 16;
const AROUND_WHITE = { r: 1, g: 1, b: 1, a: 1 };
// ms between two looks at the pictures that are being decoded.
const PICTURE_LOOK = 4;
// ms until a frame that had no picture of the system to draw in is tried again. The system may hold the program for a second at each try.
const MISSED_LOOK = 500;

// One for all the windows of the app: the letters and the pictures are in the GPU once.
let quadRenderer: QuadRenderer | undefined = undefined;
// What an app uses besides its pages and can be made while nothing happens: says whether it made something.
let makesAtRest: ((renderer: QuadRenderer) => boolean) | undefined = undefined;
// For it, that may be made only after the other windows: it is at the first frame.
let othersLayers: QuadRenderer["otherLayers"] = undefined;
const quadReader = new PictureReader({ open: openPicture, state: pictureState, close: closePicture });
// Where a page is painted, on its way to the GPU.
const quadTable = reserveRegion(QUAD_ROOM * QUAD);

function isLight(color: GPUColor): boolean { return color.r * 0.299 + color.g * 0.587 + color.b * 0.114 > 0.5; }

export class QuadWindow {
  app: () => UINode;
  sheet: Stylesheet;
  screen: Screen | undefined = undefined;
  surface: QuadSurface | undefined = undefined;
  // Pixels.
  width = 0;
  height = 0;
  // Where the page is in the surface.
  left = 0;
  top = 0;
  outerWidth = 0;
  outerHeight = 0;
  scale = 1;
  // The person, or the hour, asks for dark.
  dark = false;
  // Of an app that has components of the system: what the window does with them.
  natives: NativeLayer | undefined = undefined;
  // Inside `frame`, which looks at what changed by itself.
  running = false;
  // The surface shows nothing yet, or not what it should.
  stale = true;
  frames = 0;
  // What the surface has where the page does not draw, and the same as the screen says it.
  around = AROUND_WHITE;
  backdrop = -1;
  // Of an app with a bar (`bar-strips.ts`): leaves two quads at an address, after those of the page, and says where they go.
  strips: ((page: StrippedPage, screen: Screen, quads: number) => QuadStrips | undefined) | undefined = undefined;
  // What the system writes over, above the page and below it.
  above = AROUND_WHITE;
  below = AROUND_WHITE;
  // Since the last look at the garbage.
  ran = false;
  // The instant of the last frame.
  now = 0;
  pictures = quadReader;

  constructor(app: () => UINode, sheet: Stylesheet) {
    this.app = app;
    this.sheet = sheet;
  }
  // The place of the system to draw in: a layer, or a native window.
  attach(handle: number, through = usesNativeViews()): boolean {
    this.detach();
    this.surface = openQuadSurface(handle, through);
    this.stale = true;
    this.surface?.fitTo(this.outerWidth, this.outerHeight);
    return this.surface !== undefined;
  }
  showNatives(layer: NativeLayer): void {
    this.natives = layer;
    onChangedWatchers((): void => { if (!this.running) layer.ask(); });
  }
  detach(): void {
    this.surface?.giveBack();
    this.surface = undefined;
  }
  // The size of the surface, and what the system covers of it at each side, all in pixels. The page is in the rest.
  resize(outerWidth: number, outerHeight: number, scale: number, left = 0, top = 0, right = 0, bottom = 0): void {
    const width = outerWidth - left - right, height = outerHeight - top - bottom;
    if (width <= 0 || height <= 0) return;
    if (outerWidth !== this.outerWidth || outerHeight !== this.outerHeight) this.surface?.fitTo(outerWidth, outerHeight);
    this.outerWidth = outerWidth;
    this.outerHeight = outerHeight;
    this.left = left;
    this.top = top;
    this.width = width;
    this.height = height;
    this.scale = scale;
    this.stale = true;
    this.screen?.resize(width / scale, height / scale, scale);
  }
  showDark(on: boolean): void {
    this.dark = on;
    this.screen?.showDark(on);
  }
  // The window at work in an app that opened more of them (`quad-windows.ts`), undefined for the first one.
  static working: QuadWindow | undefined = undefined;
  // Of an app with more than one window: where the renderer keeps the layers of those of another size.
  /** What draws the pages: one for all the windows. There is one once a page was recorded. */
  static get renderer(): QuadRenderer | undefined { return quadRenderer; }
  static makeAtRest(make: (renderer: QuadRenderer) => boolean): void { makesAtRest = make; }
  static keepLayers(others: QuadRenderer["otherLayers"]): void { othersLayers = others; if (quadRenderer !== undefined) quadRenderer.otherLayers = others; }
  // Brings the page to an instant and draws it if it looks different. Returns in how many ms the next frame is due: 0 = the next one of the
  // display, -1 = when something happens.
  frame(now: number): number {
    this.ran = true;
    if (this.width === 0) return -1;
    this.running = true;
    this.now = now;
    let screen = this.screen;
    if (screen === undefined) {
      screen = new Screen(this.app(), this.sheet, this.width / this.scale, this.height / this.scale, this.scale, this.dark);
      this.screen = screen;
    }
    this.pictures.arrive(screen);
    const looks = screen.frame(now);
    if (looks) this.stale = true;
    if (this.stale && this.surface !== undefined) this.draw(screen, this.surface);
    this.pictures.look(screen);
    this.running = false;
    // A component told something while the page moved it.
    if (this.natives !== undefined && hasChangedWatchers()) return 0;
    const missed = this.stale && this.surface !== undefined;
    const wait = Math.min(screen.wake, this.pictures.busy ? now + PICTURE_LOOK : Infinity, missed ? now + MISSED_LOOK : Infinity) - now;
    return wait <= 0 ? 0 : wait < 1e9 ? Math.ceil(wait) : -1;
  }
  // Whether what is written above the page is dark, and below it.
  get light(): boolean { return isLight(this.above); }
  get lightBelow(): boolean { return isLight(this.below); }
  // What is left for when there is no next frame, RESTED when there was none for a while. Returns whether there is more to do: it is called
  // again, and what the person does goes first. ENTRIES: 1 when the host calls the program for it, 0 when the loop is in the program.
  rest(rested: boolean, entries: 0 | 1): boolean {
    const ran = this.ran;
    this.ran = false;
    if (collectWhenStill(rested, ran ? PAGE_RAN : entries)) return true;
    const renderer = quadRenderer;
    if (!rested || renderer === undefined) return false;
    this.pictures.leave(this.now, (image): void => renderer.dropImage(image));
    const more = renderer.warm() || makesAtRest?.(renderer) === true;
    if (!more) keepPrograms();
    return more;
  }
  private draw(screen: Screen, surface: QuadSurface): void {
    const count = this.paint(screen), strips = this.stripsOf(screen, count);
    surface.presentQuads((device, target, encoder): void => {
      this.record(count, strips, device, target, encoder);
      this.stale = false;
      this.frames += 1;
    }, (): void => { if (this.natives !== undefined) settleNatives(screen.tree, this.natives, this.left, this.top); });
  }
  // Leaves the quads of the page in the table, and says how many.
  paint(screen: Screen): number {
    const count = screen.paint(quadTable, QUAD_ROOM), backdrop = screen.backdrop;
    if (backdrop !== this.backdrop) {
      this.backdrop = backdrop;
      this.around = { r: (backdrop & 255) / 255, g: ((backdrop >> 8) & 255) / 255, b: ((backdrop >> 16) & 255) / 255, a: 1 };
    }
    this.above = this.around;
    this.below = this.around;
    return count;
  }
  stripsOf(screen: Screen, count: number): QuadStrips | undefined { return count + 2 > QUAD_ROOM ? undefined : this.strips?.(this, screen, quadTable + count * QUAD); }
  // COUNT: what `paint` said, with nothing painted since.
  record(count: number, strips: QuadStrips | undefined, device: GPUDevice, target: GPUTextureView, encoder: GPUCommandEncoder): void {
    let renderer = quadRenderer;
    if (renderer === undefined) {
      renderer = new QuadRenderer(device, quadSurfaceFormat());
      renderer.otherLayers = othersLayers;
      quadRenderer = renderer;
    }
    for (const up of pictureUploads.splice(0)) {
      if (up.drops !== 0) renderer.dropImage(up.drops);
      renderer.setImage(up.image, up.width, up.height, up.address, up.solid);
    }
    this.pictures.uploaded();
    const frame: QuadFrame = {
      width: this.width, height: this.height, left: this.left, top: this.top, quads: quadTable, count, spaces: spaceTable, spaceCount, matrices: matrixTable, matrixCount, gradients: gradientTable, gradientCount, gradientTurn,
      groups: groupTable, groupCount, layerCount, cuts: cutTable, cutCount, copies: copyTable, copyCount, sheetWidth: SHEET_WIDTH, sheetHeight, colorHeight, patches: patchTable, patchCount, sheetTurn, strips,
    };
    renderer.encode(frame, target, this.around, encoder);
    clearCopies();
  }
}
