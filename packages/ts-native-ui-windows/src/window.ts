// The window of an app on Windows. It passes on what the person and the system do, and asks for a frame when one is due: everything else
// is in `QuadWindow`. `ts-native-ui-macos/host/main.swift` is the same for macOS. The app and this are one program.
import "native:string";
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u16, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { setControlsHome, tellControl } from "@meedwire/native-win32/controls";
import type { QuadWindow } from "@meedwire/ts-native-ui-gpu/quad-window";
import { collectAfterFrame } from "@meedwire/ts-native-ui-gpu/quad-gc";
import { win32FileText, win32LocalFolder } from "@meedwire/native-win32/files";
import { setProgramFolder, setQuadResources } from "@meedwire/ts-native-ui-gpu/quad-surface.windows";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { usesNativeViews } from "@meedwire/ts-native-ui/native";
import { CHILD_COVERED } from "./child-proc.ts";
import { windowsNatives } from "./native-layer.ts";
import { TIMER_JOB, TIMER_MESSAGE, TIMER_TAKEN, TIMER_WAIT, TIMER_WINDOW, ntuiTimerThread } from "./timer-thread.ts";
import { WINDOW_TAKER, ntuiWindowProc } from "./window-proc.ts";

const paneUser = foreign.lib("user32"), paneKernel = foreign.lib("kernel32");
const paneRegister = paneUser.fn<(about: ptr) => u16>("RegisterClassExW");
const paneCreate = paneUser.fn<(extra: u32, kind: ptr, title: ptr, style: u32, x: i32, y: i32, width: i32, height: i32, parent: ptr, menu: ptr, program: ptr, own: ptr) => ptr>("CreateWindowExW");
const paneKeep = paneUser.fn<(window: ptr, what: i32, word: usize) => usize>("SetWindowLongPtrW");
const paneDestroy = paneUser.fn<(window: ptr) => i32>("DestroyWindow");
const paneShow = paneUser.fn<(window: ptr, how: i32) => i32>("ShowWindow");
const panePlace = paneUser.fn<(window: ptr, after: ptr, x: i32, y: i32, width: i32, height: i32, flags: u32) => i32>("SetWindowPos");
const paneIcon = paneUser.fn<(program: ptr, name: usize) => ptr>("LoadIconW");
const paneCursor = paneUser.fn<(program: ptr, name: usize) => ptr>("LoadCursorW");
const paneInside = paneUser.fn<(window: ptr, rect: ptr) => i32>("GetClientRect");
const paneToInside = paneUser.fn<(window: ptr, point: ptr) => i32>("ScreenToClient");
const paneDpi = paneUser.fn<(window: ptr) => u32>("GetDpiForWindow");
const paneSystemDpi = paneUser.fn<() => u32>("GetDpiForSystem");
const paneAware = paneUser.fn<(context: ptr) => i32>("SetProcessDpiAwarenessContext");
const paneSystem = paneUser.fn<(what: u32, number: u32, out: ptr, save: u32) => i32>("SystemParametersInfoW");
const panePeek = paneUser.fn<(message: ptr, window: ptr, from: u32, to: u32, take: u32) => i32>("PeekMessageW");
const paneTranslate = paneUser.fn<(message: ptr) => i32>("TranslateMessage");
const paneDispatch = paneUser.fn<(message: ptr) => void>("DispatchMessageW");
const paneWait = paneUser.fn<(count: u32, handles: ptr, ms: u32, what: u32, flags: u32) => u32>("MsgWaitForMultipleObjectsEx");
const paneKeyState = paneUser.fn<(key: i32) => i32>("GetKeyState");
const paneCapture = paneUser.fn<(window: ptr) => ptr>("SetCapture");
const paneLetGo = paneUser.fn<() => i32>("ReleaseCapture");
const paneTrack = paneUser.fn<(about: ptr) => i32>("TrackMouseEvent");
const paneTimer = paneUser.fn<(window: ptr, id: usize, ms: u32, then: ptr) => usize>("SetTimer");
const paneNoTimer = paneUser.fn<(window: ptr, id: usize) => i32>("KillTimer");
const boardOpen = paneUser.fn<(window: ptr) => i32>("OpenClipboard");
const boardEmpty = paneUser.fn<() => i32>("EmptyClipboard");
const boardRead = paneUser.fn<(format: u32) => ptr>("GetClipboardData");
const boardWrite = paneUser.fn<(format: u32, data: ptr) => ptr>("SetClipboardData");
const boardClose = paneUser.fn<() => i32>("CloseClipboard");
const boardAllocate = paneKernel.fn<(flags: u32, bytes: usize) => ptr>("GlobalAlloc");
const boardLock = paneKernel.fn<(data: ptr) => ptr>("GlobalLock");
const boardUnlock = paneKernel.fn<(data: ptr) => i32>("GlobalUnlock");
const paneWide = paneKernel.fn<(page: u32, flags: u32, text: utf8, bytes: i32, out: ptr, room: i32) => i32>("MultiByteToWideChar");
const paneProgram = paneKernel.fn<(name: ptr) => ptr>("GetModuleHandleW");
const paneProgramPath = paneKernel.fn<(program: ptr, out: ptr, room: u32) => u32>("GetModuleFileNameW");
const paneSymbol = paneKernel.fn<(program: ptr, name: utf8) => ptr>("GetProcAddress");
const paneThread = paneKernel.fn<(security: ptr, stack: usize, start: ptr, argument: ptr, flags: u32, id: ptr) => ptr>("CreateThread");
const paneEvent = paneKernel.fn<(security: ptr, byHand: i32, set: i32, name: ptr) => ptr>("CreateEventW");
const paneSet = paneKernel.fn<(event: ptr) => i32>("SetEvent");
const paneClock = paneKernel.fn<(out: ptr) => i32>("QueryPerformanceCounter");
const paneClockRate = paneKernel.fn<(out: ptr) => i32>("QueryPerformanceFrequency");
const paneDebug = paneKernel.fn<(text: utf8) => void>("OutputDebugStringA");
// The C library ends the program, not ExitProcess: only it runs what was left for the end (atexit), and it has to be the same library that keeps the list.
const paneExit = foreign.lib("c").fn<(code: i32) => void>("exit");

const DOWN = 0, MOVE = 1, UP = 2, CANCEL = 3;
// How long without a frame is a pause between two moves, how long after that the page is at rest, and how long until the next look when a
// frame that asked for another one showed nothing: only showing one waits for the display.
const PAUSE_AFTER = 40, REST_AFTER = 600, UNSEEN = 8;
const WIDTH = 1280, HEIGHT = 832;
const WM_DESTROY = 0x02, WM_SIZE = 0x05, WM_CLOSE = 0x10, WM_ENDSESSION = 0x16, WM_ERASE = 0x14, WM_KEYDOWN = 0x100, WM_CHAR = 0x102, WM_SYSKEYDOWN = 0x104, WM_SYSCHAR = 0x106, WM_TIMER = 0x113, WM_MOUSEMOVE = 0x200, WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202,
  WM_MOUSEWHEEL = 0x20a, WM_MOUSEHWHEEL = 0x20e, WM_CAPTURECHANGED = 0x215, WM_ENTERSIZEMOVE = 0x231, WM_EXITSIZEMOVE = 0x232, WM_MOUSELEAVE = 0x2a3, WM_DPICHANGED = 0x2e0;
const VK_SHIFT = 0x10, VK_CONTROL = 0x11, VK_ALT = 0x12;
const UNICODE = 13;

let paneJobs = (): void => {}, paneTimers = (): void => {};
let paneOpen = false;
// Memory of the calls to the system: a rectangle, a message, what TrackMouseEvent takes, the clock.
let paneRoom = 0;
const R_RECT = 0, R_MESSAGE = 16, R_TRACK = 64, R_CLOCK = 88, R_TEXT = 256, PANE_ROOM = 65536;
let clockStart = 0, clockRate = 1;
// When the next look at the garbage is due.
let stillAt = Infinity, atRest = false;
// A side of a window is being pulled: the system asks nothing more of a program meanwhile.
let sizing = false, timersTaken = 0;

/** What an app with more windows (`extra-windows.ts`) does with them. */
export interface PaneKeeper {
  /** What is done from here on is done to this window. Returns the one that was at work. */
  enter(next: Pane): Pane;
  /** The person closes one that is not the first. */
  closes(pane: Pane): void;
  /** Opens and closes what the app asked for since the last time. */
  settle(): void;
  /** Asks a frame of those that something changed in, and says whether there is something to settle. */
  look(): boolean;
}
let keeper: PaneKeeper | undefined = undefined;
export function keepPanes(own: PaneKeeper): void { keeper = own; }
/** What the bar of an app (`title-bar.ts`) does with the messages of the first window, before anything else: as `ntuiTakeMessage`. */
export type PaneBar = (pane: Pane, message: number, wide: number, long: number, at: number) => number;
let paneBar: PaneBar | undefined = undefined;
export function keepBar(own: PaneBar): void { paneBar = own; }
/** All the windows. The first one is the app: it closes with it. */
export const panes: Pane[] = [];

function paneNow(): number {
  paneClock(paneRoom + R_CLOCK);
  return (mem.readUsize(paneRoom, R_CLOCK) - clockStart) * 1000 / clockRate;
}
/** The text as the system reads it, until the next one is asked. */
export function wideText(text: string): number { return paneWide(65001, 0, text, -1, paneRoom + R_TEXT, (PANE_ROOM - R_TEXT) / 2) > 0 ? paneRoom + R_TEXT : 0; }
// Text of the system up to its zero, or to COUNT units.
function readWide(address: number, count = Infinity): string {
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    let code = mem.readU16(address, i * 2);
    if (code === 0) break;
    if (code >= 0xd800 && code < 0xdc00) {
      i += 1;
      code = 0x10000 + (code - 0xd800) * 1024 + (mem.readU16(address, i * 2) - 0xdc00);
    }
    // A line ends with two characters here and with one in a page.
    if (code !== 13) parts.push(String.fromCodePoint(code));
  }
  return parts.join("");
}
function low16(word: number): number { const low = word & 0xffff; return low >= 0x8000 ? low - 0x10000 : low; }
function high16(word: number): number { return low16(Math.floor(word / 65536)); }

function isDown(key: number): boolean { return paneKeyState(key) < 0; }
// The keys of `box-tree/screen.ts`.
function keyCode(key: number): number {
  switch (key) {
    case 0x08: return 1;
    case 0x2e: return 2;
    case 0x25: return 3;
    case 0x27: return 4;
    case 0x24: return 5;
    case 0x23: return 6;
    case 0x26: return 11;
    case 0x28: return 12;
    case 0x0d: return 7;
    case 0x09: return 8;
    case 0x1b: return 9;
    default: return 0;
  }
}
// The digits and the letters, by the number of the key.
function isCharacter(key: number): boolean { return (key >= 0x30 && key <= 0x39) || (key >= 0x41 && key <= 0x5a); }

/** A window. FRAME brings its page to an instant and says in how many ms the next one is due, as `QuadWindow.frame`. */
export class Pane {
  scale = 1;
  // When the next frame is due.
  frameAt = 0;
  hidden = false;
  held = false;
  inside = false;
  pressTaken = false;
  // The mouse, and the first half of a character that comes in two.
  x = 0;
  y = 0;
  highHalf = 0;
  constructor(readonly page: QuadWindow, readonly handle: number, readonly frame: (ms: number, us: number) => number) {}

  // A point of the screen, in the window.
  pointInside(point: number): void {
    mem.writeI32(paneRoom, R_RECT, low16(point));
    mem.writeI32(paneRoom, R_RECT + 4, high16(point));
    paneToInside(this.handle, paneRoom + R_RECT);
  }
  // Whether the page has something over the component of the system that is at a point of the screen.
  coversChild(point: number): boolean {
    this.pointInside(point);
    return this.page.screen?.nativeAt(mem.readI32(paneRoom, R_RECT) / this.scale, mem.readI32(paneRoom, R_RECT + 4) / this.scale) !== true;
  }
  askFrame(): void { this.frameAt = 0; }
  stepPane(): void {
    const page = this.page, now = paneNow(), shown = page.frames, wait = this.frame(Math.floor(now), Math.floor(now % 1 * 1000));
    // While a side of the window is pulled this runs inside a call of the system: the garbage waits.
    if (!sizing) collectAfterFrame();
    if (timersTaken !== 0) paneSet(timersTaken);
    this.frameAt = wait < 0 ? Infinity : wait > 0 ? now + wait : page.frames === shown ? now + UNSEEN : now;
    stillAt = now + PAUSE_AFTER;
    atRest = false;
  }
  // A frame, if one is due. Says whether there was one.
  stepDue(now: number): boolean {
    if (this.hidden || now < this.frameAt) return false;
    const before = keeper?.enter(this);
    this.stepPane();
    if (before !== undefined) keeper?.enter(before);
    return true;
  }
  sizePane(): void {
    if (paneInside(this.handle, paneRoom + R_RECT) === 0) return;
    this.scale = paneDpi(this.handle) / 96;
    this.page.resize(mem.readI32(paneRoom, R_RECT + 8), mem.readI32(paneRoom, R_RECT + 12), this.scale);
    this.askFrame();
  }
  // The window is on a screen of another density: the system says where it goes to look as large as before.
  movePane(rect: number): void {
    const left = mem.readI32(rect, 0), top = mem.readI32(rect, 4);
    panePlace(this.handle, 0, left, top, mem.readI32(rect, 8) - left, mem.readI32(rect, 12) - top, 0x14);
    this.sizePane();
  }
  sendMouse(what: number): void {
    this.page.screen?.pointer(what, 0, this.x / this.scale, this.y / this.scale, Math.floor(paneNow()), true);
    this.askFrame();
  }
  mouseAt(long: number): void {
    this.x = low16(long);
    this.y = high16(long);
  }
  // Says when the mouse leaves the window, which the system does once for each time it is asked.
  watchMouse(): void {
    if (this.inside) return;
    this.inside = true;
    mem.writeU32(paneRoom, R_TRACK, 24);
    mem.writeU32(paneRoom, R_TRACK + 4, 2);
    mem.writeUsize(paneRoom, R_TRACK + 8, this.handle);
    paneTrack(paneRoom + R_TRACK);
  }
  turnWheel(point: number, across: number, along: number): void {
    // The window is not told of a mouse that moves over a component of the system.
    this.pointInside(point);
    this.x = mem.readI32(paneRoom, R_RECT);
    this.y = mem.readI32(paneRoom, R_RECT + 4);
    // A notch is 120 and moves a page by 100 px.
    this.page.screen?.wheel(this.x / this.scale, this.y / this.scale, across / 1.2, along / 1.2);
    this.askFrame();
  }
  writeBoard(text: string): void {
    if (text === "" || boardOpen(this.handle) === 0) return;
    const units = paneWide(65001, 0, text, -1, 0, 0), data = mem.addr(boardAllocate(2, units * 2));
    if (data !== 0) {
      paneWide(65001, 0, text, -1, boardLock(data), units);
      boardUnlock(data);
      boardEmpty();
      boardWrite(UNICODE, data);
    }
    boardClose();
  }
  readBoard(): string {
    if (boardOpen(this.handle) === 0) return "";
    const data = mem.addr(boardRead(UNICODE)), at = data === 0 ? 0 : mem.addr(boardLock(data)), text = at === 0 ? "" : readWide(at);
    if (at !== 0) boardUnlock(data);
    boardClose();
    return text;
  }
  // With Ctrl a letter asks for something. Returns whether it is one of these.
  commandKey(key: number): boolean {
    const screen = this.page.screen;
    if (screen === undefined) return false;
    if (key === 0x41) screen.selectAll();
    else if (key === 0x5a) screen.undo(isDown(VK_SHIFT));
    else if (key === 0x59) screen.undo(true);
    else if (key === 0x43) this.writeBoard(screen.copy(false));
    else if (key === 0x58) this.writeBoard(screen.copy(true));
    else if (key === 0x56) screen.paste(this.readBoard());
    else return false;
    return true;
  }
  // What the key writes comes after it as a character: not when the key did something by itself.
  pressKey(key: number): void {
    const control = isDown(VK_CONTROL), alt = isDown(VK_ALT), code = keyCode(key);
    this.pressTaken = control && !alt && this.commandKey(key);
    if (!this.pressTaken && code !== 0) {
      this.page.screen?.key(code, (isDown(VK_SHIFT) ? 1 : 0) + (control ? 2 : 0) + (alt ? 4 : 0));
      this.pressTaken = true;
    }
    if (!this.pressTaken && control && !alt && isCharacter(key)) this.pressTaken = this.heldKey(key, 2);
    if (this.pressTaken) this.askFrame();
  }
  // A shortcut of the app: the character of the key, with what is held. Says whether the app took it.
  heldKey(key: number, held: number): boolean { return this.page.screen?.key(key, held + (isDown(VK_SHIFT) ? 1 : 0)) === true; }
  writeUnit(unit: number): void {
    if (unit >= 0xd800 && unit < 0xdc00) { this.highHalf = unit; return; }
    const code = unit >= 0xdc00 && unit < 0xe000 ? 0x10000 + (this.highHalf - 0xd800) * 1024 + (unit - 0xdc00) : unit;
    if (this.pressTaken || code < 32 || code === 127) return;
    this.page.screen?.insert(String.fromCodePoint(code));
    this.askFrame();
  }
  // Returns whether the message ends here.
  takeMessage(message: number, wide: number, long: number): boolean {
    switch (message) {
      case WM_SIZE:
        this.hidden = wide === 1;
        if (!this.hidden) this.sizePane();
        // The system asks nothing more of a program while a side of its window is pulled.
        if (sizing) this.stepPane();
        return true;
      case WM_ENTERSIZEMOVE:
        sizing = true;
        paneTimer(this.handle, 1, 10, 0);
        return false;
      case WM_EXITSIZEMOVE:
        sizing = false;
        paneNoTimer(this.handle, 1);
        return false;
      case WM_TIMER:
        if (sizing) {
          keeper?.look();
          for (const one of panes) one.stepDue(paneNow());
        }
        return true;
      case WM_ERASE: return true;
      case WM_MOUSEMOVE:
        this.mouseAt(long);
        this.watchMouse();
        this.sendMouse(MOVE);
        return true;
      case WM_LBUTTONDOWN:
        this.mouseAt(long);
        this.held = true;
        paneCapture(this.handle);
        this.sendMouse(DOWN);
        return true;
      case WM_LBUTTONUP:
        this.mouseAt(long);
        if (this.held) {
          this.held = false;
          this.sendMouse(UP);
          paneLetGo();
        }
        return true;
      // Another window took the mouse in the middle of a press.
      case WM_CAPTURECHANGED:
        if (this.held) {
          this.held = false;
          this.sendMouse(CANCEL);
        }
        return true;
      case WM_MOUSELEAVE:
        this.inside = false;
        if (!this.held) this.sendMouse(CANCEL);
        return true;
      case WM_MOUSEWHEEL:
        if (isDown(VK_SHIFT)) this.turnWheel(long, -high16(wide), 0);
        else this.turnWheel(long, 0, -high16(wide));
        return true;
      case WM_MOUSEHWHEEL:
        this.turnWheel(long, high16(wide), 0);
        return true;
      case WM_KEYDOWN:
        this.pressKey(wide);
        return true;
      // Alt and a character: what the app does not take is the menu's, as always.
      case WM_SYSKEYDOWN:
        this.pressTaken = isCharacter(wide) && !isDown(VK_CONTROL) && this.heldKey(wide, 4);
        if (this.pressTaken) this.askFrame();
        return this.pressTaken;
      case WM_SYSCHAR:
        return this.pressTaken;
      case WM_CHAR:
        this.writeUnit(wide);
        return true;
      case TIMER_MESSAGE:
        this.askFrame();
        // Out of view it draws nothing: only its timers run.
        if (this.hidden) {
          paneTimers();
          if (timersTaken !== 0) paneSet(timersTaken);
        }
        return true;
      case WM_CLOSE:
        if (this === panes[0]) paneOpen = false; else keeper?.closes(this);
        return true;
      // The person is leaving the system, and it ends the program as soon as this returns: what an app does at its end has to run now.
      case WM_ENDSESSION:
        if (wide !== 0) paneExit(0);
        return false;
      case WM_DESTROY:
        paneOpen = false;
        return true;
      default: return false;
    }
  }
}
// The program ends here: an error cannot go through a call of the system.
function endWith(error: unknown): void {
  paneDebug("uncaught: " + (error instanceof Error ? error.message : String(error)));
  paneExit(1);
}
function paneOf(handle: number): Pane | undefined { return panes.find((one) => one.handle === handle); }
function ntuiTakeMessage(window: usize, message: u32, wide: u32, long: u32, at: ptr): i32 {
  const pane = paneOf(window);
  if (pane === undefined) return 0;
  let taken = true;
  try {
    const before = keeper?.enter(pane);
    if (paneBar !== undefined && pane === panes[0]) {
      const answer = paneBar(pane, message, wide, long, mem.addr(at));
      if (answer !== 0) return answer;
    }
    if (message === CHILD_COVERED) return pane.coversChild(long) ? 2 : 1;
    if (message === WM_DPICHANGED) pane.movePane(mem.addr(at));
    else if (!tellControl(message, wide, long, mem.addr(at))) taken = pane.takeMessage(message, wide, long);
    if (before !== undefined && before !== pane) {
      paneJobs();
      keeper?.enter(before);
    }
  } catch (error) { endWith(error); }
  return !taken ? 0 : message === WM_ERASE ? 2 : 1;
}
abi.c(ntuiTakeMessage);

// What the windows of the app are, to the system.
let paneKind = 0;
function registerPanes(): void {
  const program = paneProgram(0), about = reserveRegion(4096), kind = about + 80, name = "NtuiWindow";
  for (let i = 0; i < name.length; i++) mem.writeU16(kind, i * 2, name.charCodeAt(i));
  mem.writeU32(about, 0, 80);
  mem.writeUsize(about, 8, foreign.addressOf(ntuiWindowProc));
  mem.writeUsize(about, 24, mem.addr(program));
  // The icon is the resource 1 of the program, if it has one, and the arrow is the cursor.
  mem.writeUsize(about, 32, mem.addr(paneIcon(program, 1)));
  mem.writeUsize(about, 40, mem.addr(paneCursor(0, 32512)));
  mem.writeUsize(about, 64, kind);
  if (paneRegister(about) !== 0) paneKind = kind;
}
/** Pixels, the frame included. DOWN: how far below and to the right of the middle of the screen. Returns 0 when there is no window. */
export function makeWindow(title: string, width: number, height: number, down: number): number {
  if (paneKind === 0) registerPanes();
  if (paneKind === 0) return 0;
  let x = 0, y = 0;
  // No larger than what the bar of the system leaves of the screen.
  if (paneSystem(0x30, 0, paneRoom + R_RECT, 0) !== 0) {
    const left = mem.readI32(paneRoom, R_RECT), top = mem.readI32(paneRoom, R_RECT + 4), across = mem.readI32(paneRoom, R_RECT + 8) - left, along = mem.readI32(paneRoom, R_RECT + 12) - top;
    width = Math.min(width, across);
    height = Math.min(height, along);
    x = left + Math.min(Math.floor((across - width) / 2) + down, across - width);
    y = top + Math.min(Math.floor((along - height) / 2) + down, along - height);
  }
  // WS_OVERLAPPEDWINDOW and WS_CLIPCHILDREN, shown only when there is something in it.
  return mem.addr(paneCreate(0, paneKind, wideText(title), 0x02cf0000, Math.round(x), Math.round(y), Math.round(width), Math.round(height), 0, 0, paneProgram(0), 0));
}
/** Puts a window that was made on the screen, with its first frame in it. */
export function showPane(pane: Pane): void {
  panes.push(pane);
  paneKeep(pane.handle, WINDOW_TAKER, foreign.addressOf(ntuiTakeMessage));
  pane.sizePane();
  pane.stepPane();
  paneShow(pane.handle, 1);
}
// Only an app that uses timers has the function that waits for them.
function watchTimers(window: number): void {
  const wait = mem.addr(paneSymbol(paneProgram(0), "ntsc_timer_wait_ready_host"));
  if (wait === 0) return;
  const job = reserveRegion(TIMER_JOB);
  timersTaken = mem.addr(paneEvent(0, 0, 0, 0));
  mem.writeUsize(job, TIMER_WAIT, wait);
  mem.writeUsize(job, TIMER_WINDOW, window);
  mem.writeUsize(job, TIMER_TAKEN, timersTaken);
  paneThread(0, 0, foreign.addressOf(ntuiTimerThread), job, 0, 0);
}
function pumpMessages(): void {
  const message = paneRoom + R_MESSAGE;
  while (paneOpen && panePeek(message, 0, 0, 0, 1) !== 0) {
    paneTranslate(message);
    paneDispatch(message);
    paneJobs();
  }
}

// Opens the window and stays until it is closed. JOBS runs what an event left after an `await`, TIMERS the timers that are due. The name of the program is the title, and what the app brings is in `resources`, next to it.
export function runWindow(page: QuadWindow, frame: (ms: number, us: number) => number, jobs: () => void, timers: () => void): void {
  paneRoom = reserveRegion(PANE_ROOM);
  paneAware(-4);
  paneClockRate(paneRoom + R_CLOCK);
  clockRate = mem.readUsize(paneRoom, R_CLOCK);
  paneClock(paneRoom + R_CLOCK);
  clockStart = mem.readUsize(paneRoom, R_CLOCK);
  const path = readWide(paneRoom + R_TEXT, paneProgramPath(0, paneRoom + R_TEXT, 4096)), cut = path.lastIndexOf("\\");
  const resources = path.slice(0, cut) + "\\resources", id = win32FileText(resources + "\\app.txt").split("\n")[0] ?? "", kept = /^[\w.-]+$/.test(id) ? win32LocalFolder(id) : "";
  setQuadResources(resources);
  if (kept !== "") setProgramFolder(kept);
  const scale = paneSystemDpi() / 96, title = path.slice(cut + 1).replace(".exe", ""), handle = makeWindow(title, WIDTH * scale, HEIGHT * scale, 0), pane = new Pane(page, handle, frame);
  paneJobs = jobs;
  paneTimers = timers;
  if (usesNativeViews()) { setControlsHome(handle); page.showNatives(windowsNatives(handle, (): void => pane.askFrame())); }
  if (handle === 0 || !page.attach(handle)) {
    endWith(new Error("no window, or no GPU to draw with"));
    return;
  }
  showPane(pane);
  paneOpen = true;
  watchTimers(handle);
  while (paneOpen) {
    pumpMessages();
    keeper?.settle();
    const start = paneNow();
    let ran = false;
    for (const one of panes) if (paneOpen && one.stepDue(start)) ran = true;
    const now = ran ? paneNow() : start;
    if (!ran && now >= stillAt) {
      const more = page.rest(atRest, 0);
      stillAt = more ? now : atRest ? Infinity : now + REST_AFTER;
      if (!more) atRest = true;
    }
    let next = keeper?.look() === true ? now : stillAt;
    for (const one of panes) if (!one.hidden) next = Math.min(next, one.frameAt);
    next -= now;
    if (paneOpen && next > 0) paneWait(0, 0, next < 1e9 ? Math.ceil(next) : 0xffffffff, 0x4ff, 4);
  }
  paneDestroy(handle);
  paneExit(0);
}
