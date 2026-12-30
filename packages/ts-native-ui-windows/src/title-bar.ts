// The bar of the app in the place of the one of the window (`ts-native-ui/app-bar`). The window keeps its frame, so the system goes on doing
// what it does with it (its edges, its shadow, the places it snaps to): it is only told what is where. Only an app with a bar has this.
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { registerBarHost, setMaximized } from "@meedwire/ts-native-ui/app-bar";
import { PART_CLOSE, PART_MAXIMIZE, PART_MINIMIZE, PART_MOVE, PART_PAGE, barPartAt } from "@meedwire/ts-native-ui-gpu/bar-part";
import type { QuadWindow } from "@meedwire/ts-native-ui-gpu/quad-window";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { keepBar, panes, type Pane } from "./window.ts";

const barUser = foreign.lib("user32");
const barPost = barUser.fn<(window: ptr, message: u32, wide: usize, long: usize) => i32>("PostMessageW");
const barPlace = barUser.fn<(window: ptr, after: ptr, x: i32, y: i32, width: i32, height: i32, flags: u32) => i32>("SetWindowPos");
const barMetric = barUser.fn<(what: i32, dpi: u32) => i32>("GetSystemMetricsForDpi");
const barZoomed = barUser.fn<(window: ptr) => i32>("IsZoomed");
const barInside = barUser.fn<(window: ptr, rect: ptr) => i32>("GetClientRect");
const barToInside = barUser.fn<(window: ptr, point: ptr) => i32>("ScreenToClient");
const barTrack = barUser.fn<(about: ptr) => i32>("TrackMouseEvent");

const WM_SIZE = 0x05, WM_SHOWWINDOW = 0x18, WM_NCCALCSIZE = 0x83, WM_NCHITTEST = 0x84, WM_NCMOUSEMOVE = 0xa0, WM_NCLBUTTONDOWN = 0xa1, WM_NCLBUTTONUP = 0xa2, WM_NCLBUTTONDBLCLK = 0xa3,
  WM_SYSCOMMAND = 0x112, WM_LBUTTONUP = 0x202, WM_NCMOUSELEAVE = 0x2a2, BAR_CHANGED = 0x8000 + 77;
const HTCLIENT = 1, HTCAPTION = 2, HTMINBUTTON = 8, HTMAXBUTTON = 9, HTTOP = 12, HTTOPLEFT = 13, HTTOPRIGHT = 14, HTCLOSE = 20;
const SC_MINIMIZE = 0xf020, SC_MAXIMIZE = 0xf030, SC_CLOSE = 0xf060, SC_RESTORE = 0xf120;
const DOWN = 0, MOVE = 1, UP = 2, CANCEL = 3;
// px of the top edge that pull the window.
const EDGE = 5;
// What the bar asks for, and what the window has.
let wants = false, has = false;
// The button of the bar that is pressed, by its number in the system.
let pressed = 0, watched = false;
// A rectangle, or a point, and what TrackMouseEvent takes.
let barRoom = 0;
const R_TRACK = 16;

function ask(command: number): void { const pane = panes[0]; if (pane !== undefined) barPost(pane.handle, WM_SYSCOMMAND, command, 0); }
function commandOf(hit: number): number { return hit === HTMINBUTTON ? SC_MINIMIZE : hit === HTCLOSE ? SC_CLOSE : barZoomed(panes[0]!.handle) !== 0 ? SC_RESTORE : SC_MAXIMIZE; }
function isButton(hit: number): boolean { return hit === HTMINBUTTON || hit === HTMAXBUTTON || hit === HTCLOSE; }

/** What the system calls a place of the window. X and Y in pixels from the corner of the page, WIDTH of the page, SCALE pixels of a px. */
export function hitOf(part: number, x: number, y: number, width: number, scale: number, fills: boolean): number {
  const edge = EDGE * scale;
  if (!fills && y < edge) return x < edge * 2 ? HTTOPLEFT : x >= width - edge * 2 ? HTTOPRIGHT : HTTOP;
  return part === PART_MOVE ? HTCAPTION : part === PART_MINIMIZE ? HTMINBUTTON : part === PART_MAXIMIZE ? HTMAXBUTTON : part === PART_CLOSE ? HTCLOSE : HTCLIENT;
}
function settle(pane: Pane): void {
  if (wants === has) return;
  has = wants;
  // Same place and size: only the frame is asked again.
  barPlace(pane.handle, 0, 0, 0, 0, 0, 0x37);
}
function place(long: number): void {
  const x = long & 0xffff, y = Math.floor(long / 65536) & 0xffff;
  mem.writeI32(barRoom, 0, x >= 0x8000 ? x - 0x10000 : x);
  mem.writeI32(barRoom, 4, y >= 0x8000 ? y - 0x10000 : y);
  barToInside(panes[0]!.handle, barRoom);
}
function takeBar(pane: Pane, message: number, wide: number, long: number, at: number): number {
  if (message === WM_SHOWWINDOW || message === BAR_CHANGED) { settle(pane); return 0; }
  if (message === WM_SIZE) { if (wide !== 1) setMaximized(wide === 2); return 0; }
  if (!has) return 0;
  switch (message) {
    case WM_NCCALCSIZE: {
      if (wide === 0) return 0;
      const dpi = Math.round(pane.scale * 96), pad = barMetric(92, dpi), across = barMetric(32, dpi) + pad, along = barMetric(33, dpi) + pad;
      mem.writeI32(at, 0, mem.readI32(at, 0) + across);
      mem.writeI32(at, 8, mem.readI32(at, 8) - across);
      mem.writeI32(at, 12, mem.readI32(at, 12) - along);
      // One that fills the screen goes over its edges by as much as the frame.
      if (barZoomed(pane.handle) !== 0) mem.writeI32(at, 4, mem.readI32(at, 4) + along);
      return 1;
    }
    case WM_NCHITTEST: {
      place(long);
      const x = mem.readI32(barRoom, 0), y = mem.readI32(barRoom, 4);
      barInside(pane.handle, barRoom);
      const width = mem.readI32(barRoom, 8), height = mem.readI32(barRoom, 12), { screen } = pane.page;
      if (x < 0 || y < 0 || x >= width || y >= height) return 0;
      return hitOf(screen === undefined ? PART_PAGE : barPartAt(screen, x / pane.scale, y / pane.scale), x, y, width, pane.scale, barZoomed(pane.handle) !== 0) + 1;
    }
    case WM_NCMOUSEMOVE:
      place(long);
      tellHere(pane, MOVE);
      if (!watched) {
        watched = true;
        mem.writeU32(barRoom, R_TRACK, 24);
        // Leaving, and of what is not the page to the system.
        mem.writeU32(barRoom, R_TRACK + 4, 0x12);
        mem.writeUsize(barRoom, R_TRACK + 8, pane.handle);
        barTrack(barRoom + R_TRACK);
      }
      return isButton(wide) ? 1 : 0;
    case WM_NCMOUSELEAVE:
      watched = false;
      pressed = 0;
      if (!pane.inside) pane.sendMouse(CANCEL);
      return 0;
    case WM_NCLBUTTONDOWN:
    case WM_NCLBUTTONDBLCLK:
      if (!isButton(wide)) return 0;
      pressed = wide;
      if (pane.page.screen?.modals.top === undefined) { place(long); tellHere(pane, DOWN); }
      return 1;
    case WM_NCLBUTTONUP: {
      const was = pressed;
      pressed = 0;
      if (was === 0) return 0;
      if (pane.page.screen?.modals.top === undefined) { place(long); tellHere(pane, UP); }
      if (was === wide) ask(commandOf(was));
      return 1;
    }
    // Let go over the page.
    case WM_LBUTTONUP:
      if (pressed === 0) return 0;
      pressed = 0;
      pane.sendMouse(CANCEL);
      return 1;
    default: return 0;
  }
}
// The mouse over the bar, told to the page as if it were in it: it is, only the system does not know.
function tellHere(pane: Pane, what: number): void {
  pane.x = mem.readI32(barRoom, 0);
  pane.y = mem.readI32(barRoom, 4);
  pane.sendMouse(what);
}

export function startBar(_page: QuadWindow): void {
  if (barRoom === 0) barRoom = reserveRegion(64);
  keepBar(takeBar);
  registerBarHost({
    // Before the window is on the screen `WM_SHOWWINDOW` does it.
    shown: (on): void => {
      wants = on;
      const pane = panes[0];
      if (pane !== undefined) barPost(pane.handle, BAR_CHANGED, 0, 0);
    },
    minimize: (): void => ask(SC_MINIMIZE),
    toggleMaximize: (): void => ask(commandOf(HTMAXBUTTON)),
    close: (): void => ask(SC_CLOSE),
  }, true);
}
