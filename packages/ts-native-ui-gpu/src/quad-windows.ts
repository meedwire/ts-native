// The windows an app opens besides the one it starts with. They draw with the same GPU, letters and pictures, and one is at work at a time:
// whoever brings something from the system to a window enters it first and leaves it after, so between two calls the first one is at work.
// Only an app that opens windows has this. What makes a window of the system is `extra-windows` of `ts-native-ui-windows` and `ts-native-ui-macos`.
import { hasChangedWatchers } from "@meedwire/ts-native-ui";
import { pageOfWindow, registerWindowHost, type OpenedWindow } from "@meedwire/ts-native-ui/windows";
import { closeSeat, firstSeat, openSeat, takeSeat, type Seat } from "@meedwire/ts-native-ui-engine/box-tree/seats";
import { logFrameError, type Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import type { QuadRenderer } from "./quad-renderer.ts";
import { QuadWindow } from "./quad-window.ts";

export class ExtraWindow {
  page: QuadWindow;
  constructor(readonly opened: OpenedWindow, readonly seat: Seat, first: QuadWindow) {
    this.page = new QuadWindow(() => pageOfWindow(opened), first.sheet);
    this.page.dark = first.dark;
  }
}
/** What the system does. None of it is called while a window is at work. */
export interface WindowSystem {
  /** `settleWindows` is to be called, after what is running. */
  soon(): void;
  /** Makes the window, with its first frame in it. */
  open(extra: ExtraWindow): void;
  close(extra: ExtraWindow): void;
  focus(extra: ExtraWindow): void;
}

let firstWindow: QuadWindow | undefined = undefined, windowSystem: WindowSystem | undefined = undefined, runJobs = (): void => {};
export const extraWindows: ExtraWindow[] = [];
let windowAtWork: ExtraWindow | undefined = undefined;
const windowWork: (() => void)[] = [];

/** JOBS runs what an event left after an `await`. */
export function startWindows(first: QuadWindow, system: WindowSystem, jobs: () => void): void {
  firstWindow = first;
  windowSystem = system;
  runJobs = jobs;
  registerWindowHost({
    open: (one): void => later(() => makeExtra(one)),
    close: (one): void => later(() => { const extra = extraOf(one); if (extra !== undefined) closeExtra(extra); }),
    focus: (one): void => later(() => { const extra = extraOf(one); if (extra !== undefined) system.focus(extra); }),
  });
}
function later(work: () => void): void {
  windowWork.push(work);
  if (windowWork.length === 1) windowSystem?.soon();
}
/** Opens and closes what the app asked for. */
export function settleWindows(): void { while (windowWork.length > 0) windowWork.shift()?.(); }
function extraOf(one: OpenedWindow): ExtraWindow | undefined { return extraWindows.find((extra) => extra.opened === one); }

/** What is done from here on is done to this window, undefined for the first one. Returns the one that was at work. */
export function enterWindow(next: ExtraWindow | undefined): ExtraWindow | undefined {
  const before = windowAtWork;
  if (before === next) return before;
  before?.opened.around?.(false);
  const first = firstSeat(firstWindow?.screen);
  takeSeat(next === undefined ? first : next.seat);
  windowAtWork = next;
  QuadWindow.working = next?.page;
  next?.opened.around?.(true);
  return before;
}
/** Something the person did in a window. */
export function doInWindow(extra: ExtraWindow, work: (screen: Screen) => void): void {
  const before = enterWindow(extra);
  try {
    if (extra.page.screen !== undefined) work(extra.page.screen);
    runJobs();
  } finally { enterWindow(before); }
}
/** Brings its page to an instant and draws it if it looks different. Returns in how many ms the next frame is due, as `QuadWindow.frame`. */
export function frameOfWindow(extra: ExtraWindow, now: number): number {
  const before = enterWindow(extra);
  try {
    const wait = extra.page.frame(now);
    extra.seat.screen = extra.page.screen;
    runJobs();
    return isLate(extra.page) ? 0 : wait;
  } catch (error) { logFrameError(error); throw error; } finally { enterWindow(before); }
}
/** Something changed since its last frame, maybe in another window. */
export function isLate(page: QuadWindow): boolean { return hasChangedWatchers() || page.screen?.late === true; }

function screensOfWindows(): Screen[] {
  const all: Screen[] = [];
  for (const page of [firstWindow, ...extraWindows.map((extra) => extra.page)]) if (page?.screen !== undefined) all.push(page.screen);
  return all;
}
function makeExtra(one: OpenedWindow): void {
  const first = firstWindow, system = windowSystem, seat = one.isOpen ? openSeat() : undefined;
  if (first === undefined || system === undefined || seat === undefined) {
    logFrameError(new Error("openWindow: too many windows are open"));
    one.ended();
    return;
  }
  const extra = new ExtraWindow(one, seat, first);
  extraWindows.push(extra);
  first.pictures.screens = screensOfWindows;
  QuadWindow.keepLayers(otherLayers);
  system.open(extra);
}
// The layers of the windows of another size than the one that drew last: no more of them than there are other windows.
const aside: { layers: QuadRenderer["layers"]; width: number; height: number }[] = [];
function otherLayers(renderer: QuadRenderer, width: number, height: number): void {
  aside.push({ layers: renderer.layers, width: renderer.layerWidth, height: renderer.layerHeight });
  const known = aside.findIndex((one) => one.width === width && one.height === height);
  renderer.layers = known < 0 ? [] : aside.splice(known, 1)[0]!.layers;
  dropLayers(extraWindows.length);
}
function dropLayers(most: number): void { while (aside.length > most) for (const old of aside.shift()!.layers) old?.texture.destroy(); }
/** The window goes away, with its page and what the GPU had for it. */
export function closeExtra(extra: ExtraWindow): void {
  const at = extraWindows.indexOf(extra);
  if (at < 0) return;
  extraWindows.splice(at, 1);
  closeSeat(extra.seat);
  extra.page.detach();
  windowSystem?.close(extra);
  dropLayers(extraWindows.length);
  if (extraWindows.length === 0) {
    QuadWindow.keepLayers(undefined);
    if (firstWindow !== undefined) firstWindow.pictures.screens = undefined;
  }
  extra.opened.ended();
  runJobs();
}
