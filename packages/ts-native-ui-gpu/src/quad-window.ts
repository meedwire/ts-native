// A page in a window of the system, drawn by the GPU. This is all a host calls: it says how large the window is, what the person does and
// what time it is, and asks for a frame when one is due. What depends on the system is in `quad-surface`.
import "native:string";
import { hasChangedWatchers, onChangedWatchers, type UINode } from "@meedwire/ts-native-ui";
import { usesNativeViews } from "@meedwire/ts-native-ui/native";
import type { Stylesheet } from "@meedwire/ts-native-ui-css";
import { APP_FACE_FIRST_ID, appFaceBake } from "@meedwire/ts-native-ui-engine/text/app-fonts";
import { appFaceDecodeAtlasInto } from "@meedwire/ts-native-ui-engine/text/app-font-atlas-device";
import { COLOR_SOURCE, SHEET_WIDTH, SYSTEM_SOURCE, atlasOf, clearCopies, colorHeight, copyCount, copyTable, sheetHeight, sheetTurn } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { gradientCount, gradientTable, gradientTurn } from "@meedwire/ts-native-ui-engine/box-tree/looks";
import { forgetRegion, reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD, cutCount, cutTable, groupCount, groupTable, layerCount, matrixCount, matrixTable, patchCount, patchTable, spaceCount, spaceTable } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { pictureRead, pictureSized, pictureUploads, pictures, sheetCovers, wantedPictures } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { settleNatives, type NativeLayer } from "@meedwire/ts-native-ui-engine/box-tree/natives";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { SYSTEM_HEIGHT, SYSTEM_WIDTH, systemColors, systemMasks } from "@meedwire/ts-native-ui-engine/box-tree/system-letters";
import { collectWhenStill, PAGE_RAN } from "./quad-gc.ts";
import { QuadRenderer } from "./quad-renderer.ts";
import type { QuadFrame } from "./quad-frame.ts";
import type { FaceBitmap } from "./quad-renderer.ts";
import { closeQuadSurface, openQuadSurface, presentQuads, quadFaceAddress, quadSurfaceFormat, closePicture, keepPrograms, openPicture, pictureState, sizeQuadSurface } from "./quad-surface";
import type { PictureFile } from "./quad-surface";

const QUAD_ROOM = 1 << 16;
const AROUND_WHITE = { r: 1, g: 1, b: 1, a: 1 };
// ms between two looks at the pictures that are being decoded.
const PICTURE_LOOK = 4;
const appFaceBitmaps: number[] = [];

// Where the bitmap of a face is, of the letters of the system, or of a picture that goes to the sheet of the glyphs.
function quadFaceBitmap(face: number): FaceBitmap {
  if (face < 0) {
    const cover = sheetCovers[-1 - face]!;
    return { address: cover.address, width: cover.across, height: cover.down };
  }
  if (face === SYSTEM_SOURCE) return { address: systemMasks, width: SYSTEM_WIDTH, height: SYSTEM_HEIGHT };
  if (face === COLOR_SOURCE) return { address: systemColors, width: SYSTEM_WIDTH, height: SYSTEM_HEIGHT };
  const atlas = atlasOf(face)!;
  if (face < APP_FACE_FIRST_ID) return { address: quadFaceAddress(face), width: atlas.atlasWidth, height: atlas.atlasHeight };
  while (appFaceBitmaps.length <= face) appFaceBitmaps.push(0);
  if (appFaceBitmaps[face] === 0 && appFaceBake(face) !== undefined) {
    const address = reserveRegion(atlas.atlasWidth * atlas.atlasHeight);
    appFaceDecodeAtlasInto(face, address);
    appFaceBitmaps[face] = address;
  }
  return { address: appFaceBitmaps[face]!, width: atlas.atlasWidth, height: atlas.atlasHeight };
}

export class QuadWindow {
  app: () => UINode;
  sheet: Stylesheet;
  screen: Screen | undefined = undefined;
  renderer: QuadRenderer | undefined = undefined;
  quads = reserveRegion(QUAD_ROOM * QUAD);
  // Pixels.
  width = 0;
  height = 0;
  // Where the page is in the surface.
  left = 0;
  top = 0;
  outerWidth = 0;
  outerHeight = 0;
  scale = 1;
  open = false;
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
  // Since the last look at the garbage.
  ran = false;
  // The pictures that are being decoded, those whose texels are not in a texture yet, and the layout they were last looked for in.
  reading: { id: number; file: PictureFile }[] = [];
  taken: PictureFile[] = [];
  asked = -1;
  // How many pictures there were then: a change of looks brings one without a layout.
  known = 0;

  constructor(app: () => UINode, sheet: Stylesheet) {
    this.app = app;
    this.sheet = sheet;
  }
  // The place of the system to draw in: a layer, or a native window.
  attach(handle: number): boolean {
    this.open = openQuadSurface(handle, usesNativeViews());
    this.stale = true;
    if (this.open) sizeQuadSurface(this.outerWidth, this.outerHeight);
    return this.open;
  }
  showNatives(layer: NativeLayer): void {
    this.natives = layer;
    onChangedWatchers((): void => { if (!this.running) layer.ask(); });
  }
  detach(): void {
    this.open = false;
    closeQuadSurface();
  }
  // The size of the surface, and what the system covers of it at each side, all in pixels. The page is in the rest.
  resize(outerWidth: number, outerHeight: number, scale: number, left = 0, top = 0, right = 0, bottom = 0): void {
    const width = outerWidth - left - right, height = outerHeight - top - bottom;
    if (width <= 0 || height <= 0) return;
    if (outerWidth !== this.outerWidth || outerHeight !== this.outerHeight) sizeQuadSurface(outerWidth, outerHeight);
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
  // Brings the page to an instant and draws it if it looks different. Returns in how many ms the next frame is due: 0 = the next one of the
  // display, -1 = when something happens.
  frame(now: number): number {
    this.ran = true;
    if (this.width === 0) return -1;
    this.running = true;
    let screen = this.screen;
    if (screen === undefined) {
      screen = new Screen(this.app(), this.sheet, this.width / this.scale, this.height / this.scale, this.scale);
      this.screen = screen;
    }
    const looks = screen.frame(now);
    if ((looks || this.stale) && this.open) this.draw(screen);
    if (wantedPictures.length > 0 && (screen.tree.laid !== this.asked || pictures.length !== this.known)) this.openPictures(screen);
    if (this.reading.length > 0) this.takePictures(screen);
    this.running = false;
    // A component told something while the page moved it.
    if (this.natives !== undefined && hasChangedWatchers()) return 0;
    const wait = Math.min(screen.wake, this.reading.length > 0 ? now + PICTURE_LOOK : Infinity) - now;
    return wait <= 0 ? 0 : wait < 1e9 ? Math.ceil(wait) : -1;
  }
  // Whether what is written over the color around the page is dark.
  get light(): boolean { return this.around.r * 0.299 + this.around.g * 0.587 + this.around.b * 0.114 > 0.5; }
  // What is left for when there is no next frame, RESTED when there was none for a while. Returns whether there is more to do: it is called
  // again, and what the person does goes first. ENTRIES: 1 when the host calls the program for it, 0 when the loop is in the program.
  rest(rested: boolean, entries: 0 | 1): boolean {
    const ran = this.ran;
    this.ran = false;
    if (collectWhenStill(rested, ran ? PAGE_RAN : entries)) return true;
    const renderer = this.renderer;
    if (!rested || renderer === undefined) return false;
    const more = renderer.warm();
    keepPrograms();
    return more;
  }
  // Only a picture that takes a place is read, and it has its size at once: the page does not move when the texels come.
  private openPictures(screen: Screen): void {
    this.asked = screen.tree.laid;
    this.known = pictures.length;
    screen.tree.seePictures();
    for (const picture of wantedPictures.splice(0)) {
      if (!screen.tree.pictureShows(picture.id)) { wantedPictures.push(picture); continue; }
      const file = openPicture(picture.source);
      if (file === undefined) { screen.tree.pictureFailed(picture.id, "the file could not be opened"); screen.changed(); continue; }
      this.reading.push({ id: picture.id, file });
      pictureSized(picture.id, file.width, file.height);
      screen.tree.pictureArrived(picture.id);
      screen.changed();
    }
  }
  private takePictures(screen: Screen): void {
    for (const read of this.reading.splice(0)) {
      const state = pictureState(read.file);
      if (state === 0) { this.reading.push(read); continue; }
      if (state > 0) {
        pictureRead(read.id, read.file.width, read.file.height, read.file.address);
        this.taken.push(read.file);
        screen.changed();
      } else {
        screen.tree.pictureFailed(read.id, "the file could not be decoded");
        screen.changed();
      }
      closePicture(read.file);
    }
  }
  private draw(screen: Screen): void {
    const count = screen.paint(this.quads, QUAD_ROOM), backdrop = screen.backdrop;
    if (backdrop !== this.backdrop) {
      this.backdrop = backdrop;
      this.around = { r: (backdrop & 255) / 255, g: ((backdrop >> 8) & 255) / 255, b: ((backdrop >> 16) & 255) / 255, a: 1 };
    }
    presentQuads((device, target, encoder): void => {
      let renderer = this.renderer;
      if (renderer === undefined) {
        renderer = new QuadRenderer(device, quadSurfaceFormat(), quadFaceBitmap);
        this.renderer = renderer;
      }
      for (const up of pictureUploads.splice(0)) {
        if (up.drops !== 0) renderer.dropImage(up.drops);
        renderer.setImage(up.image, up.width, up.height, up.address);
      }
      // The texture has them now.
      for (const file of this.taken.splice(0)) forgetRegion(file.address, file.width * file.height * 4);
      const frame: QuadFrame = {
        width: this.width, height: this.height, left: this.left, top: this.top, quads: this.quads, count, spaces: spaceTable, spaceCount, matrices: matrixTable, matrixCount, gradients: gradientTable, gradientCount, gradientTurn,
        groups: groupTable, groupCount, layerCount, cuts: cutTable, cutCount, copies: copyTable, copyCount, sheetWidth: SHEET_WIDTH, sheetHeight, colorHeight, patches: patchTable, patchCount, sheetTurn,
      };
      renderer.encode(frame, target, this.around, encoder);
      clearCopies();
      this.stale = false;
      this.frames += 1;
    }, (): void => { if (this.natives !== undefined) settleNatives(screen.tree, this.natives, this.left, this.top); });
  }
}
