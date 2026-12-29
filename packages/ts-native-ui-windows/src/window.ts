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

let pane: QuadWindow | undefined = undefined;
let paneFrame = (_ms: number, _us: number): number => -1;
let paneJobs = (): void => {};
let paneHandle = 0, paneOpen = false, paneScale = 1;
// Memory of the calls to the system: a rectangle, a message, what TrackMouseEvent takes, the clock.
let paneRoom = 0;
const R_RECT = 0, R_MESSAGE = 16, R_TRACK = 64, R_CLOCK = 88, R_TEXT = 256, PANE_ROOM = 65536;
let clockStart = 0, clockRate = 1;
// When the next frame and the next look at the garbage are due.
let frameAt = 0, stillAt = Infinity, atRest = false;
let sizing = false, hidden = false, held = false, inside = false, pressTaken = false;
let paneX = 0, paneY = 0, highHalf = 0, timersTaken = 0;

function paneNow(): number {
  paneClock(paneRoom + R_CLOCK);
  return (mem.readUsize(paneRoom, R_CLOCK) - clockStart) * 1000 / clockRate;
}
// The text as the system reads it, until the next one is asked.
function wideText(text: string): number { return paneWide(65001, 0, text, -1, paneRoom + R_TEXT, (PANE_ROOM - R_TEXT) / 2) > 0 ? paneRoom + R_TEXT : 0; }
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

// A point of the screen, in the window.
function pointInside(point: number): void {
  mem.writeI32(paneRoom, R_RECT, low16(point));
  mem.writeI32(paneRoom, R_RECT + 4, high16(point));
  paneToInside(paneHandle, paneRoom + R_RECT);
}
// Whether the page has something over the component of the system that is at a point of the screen.
function coversChild(point: number): boolean {
  pointInside(point);
  return pane?.screen?.nativeAt(mem.readI32(paneRoom, R_RECT) / paneScale, mem.readI32(paneRoom, R_RECT + 4) / paneScale) !== true;
}
function askFrame(): void { frameAt = 0; }
function stepPane(): void {
  const page = pane, now = paneNow();
  if (page === undefined) return;
  const shown = page.frames, wait = paneFrame(Math.floor(now), Math.floor(now % 1 * 1000));
  // While a side of the window is pulled this runs inside a call of the system: the garbage waits.
  if (!sizing) collectAfterFrame();
  if (timersTaken !== 0) paneSet(timersTaken);
  frameAt = wait < 0 ? Infinity : wait > 0 ? now + wait : page.frames === shown ? now + UNSEEN : now;
  stillAt = now + PAUSE_AFTER;
  atRest = false;
}
function sizePane(): void {
  const page = pane;
  if (page === undefined || paneInside(paneHandle, paneRoom + R_RECT) === 0) return;
  paneScale = paneDpi(paneHandle) / 96;
  page.resize(mem.readI32(paneRoom, R_RECT + 8), mem.readI32(paneRoom, R_RECT + 12), paneScale);
  askFrame();
}

// The window is on a screen of another density: the system says where it goes to look as large as before.
function movePane(rect: number): void {
  const left = mem.readI32(rect, 0), top = mem.readI32(rect, 4);
  panePlace(paneHandle, 0, left, top, mem.readI32(rect, 8) - left, mem.readI32(rect, 12) - top, 0x14);
  sizePane();
}

function sendMouse(what: number): void {
  pane?.screen?.pointer(what, 0, paneX / paneScale, paneY / paneScale, Math.floor(paneNow()), true);
  askFrame();
}
function mouseAt(long: number): void {
  paneX = low16(long);
  paneY = high16(long);
}
// Says when the mouse leaves the window, which the system does once for each time it is asked.
function watchMouse(): void {
  if (inside) return;
  inside = true;
  mem.writeU32(paneRoom, R_TRACK, 24);
  mem.writeU32(paneRoom, R_TRACK + 4, 2);
  mem.writeUsize(paneRoom, R_TRACK + 8, paneHandle);
  paneTrack(paneRoom + R_TRACK);
}
function turnWheel(point: number, across: number, along: number): void {
  // The window is not told of a mouse that moves over a component of the system.
  pointInside(point);
  paneX = mem.readI32(paneRoom, R_RECT);
  paneY = mem.readI32(paneRoom, R_RECT + 4);
  // A notch is 120 and moves a page by 100 px.
  pane?.screen?.wheel(paneX / paneScale, paneY / paneScale, across / 1.2, along / 1.2);
  askFrame();
}
function isDown(key: number): boolean { return paneKeyState(key) < 0; }

function writeBoard(text: string): void {
  if (text === "" || boardOpen(paneHandle) === 0) return;
  const units = paneWide(65001, 0, text, -1, 0, 0), data = mem.addr(boardAllocate(2, units * 2));
  if (data !== 0) {
    paneWide(65001, 0, text, -1, boardLock(data), units);
    boardUnlock(data);
    boardEmpty();
    boardWrite(UNICODE, data);
  }
  boardClose();
}
function readBoard(): string {
  if (boardOpen(paneHandle) === 0) return "";
  const data = mem.addr(boardRead(UNICODE)), at = data === 0 ? 0 : mem.addr(boardLock(data)), text = at === 0 ? "" : readWide(at);
  if (at !== 0) boardUnlock(data);
  boardClose();
  return text;
}
// With Ctrl a letter asks for something. Returns whether it is one of these.
function commandKey(key: number): boolean {
  const screen = pane?.screen;
  if (screen === undefined) return false;
  if (key === 0x41) screen.selectAll();
  else if (key === 0x5a) screen.undo(isDown(VK_SHIFT));
  else if (key === 0x59) screen.undo(true);
  else if (key === 0x43) writeBoard(screen.copy(false));
  else if (key === 0x58) writeBoard(screen.copy(true));
  else if (key === 0x56) screen.paste(readBoard());
  else return false;
  return true;
}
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
// What the key writes comes after it as a character: not when the key did something by itself.
function pressKey(key: number): void {
  const control = isDown(VK_CONTROL), alt = isDown(VK_ALT), code = keyCode(key);
  pressTaken = control && !alt && commandKey(key);
  if (!pressTaken && code !== 0) {
    pane?.screen?.key(code, (isDown(VK_SHIFT) ? 1 : 0) + (control ? 2 : 0) + (alt ? 4 : 0));
    pressTaken = true;
  }
  if (!pressTaken && control && !alt && isCharacter(key)) pressTaken = heldKey(key, 2);
  if (pressTaken) askFrame();
}
// The digits and the letters, by the number of the key.
function isCharacter(key: number): boolean { return (key >= 0x30 && key <= 0x39) || (key >= 0x41 && key <= 0x5a); }
// A shortcut of the app: the character of the key, with what is held. Says whether the app took it.
function heldKey(key: number, held: number): boolean { return pane?.screen?.key(key, held + (isDown(VK_SHIFT) ? 1 : 0)) === true; }
function writeUnit(unit: number): void {
  if (unit >= 0xd800 && unit < 0xdc00) { highHalf = unit; return; }
  const code = unit >= 0xdc00 && unit < 0xe000 ? 0x10000 + (highHalf - 0xd800) * 1024 + (unit - 0xdc00) : unit;
  if (pressTaken || code < 32 || code === 127) return;
  pane?.screen?.insert(String.fromCodePoint(code));
  askFrame();
}

// Returns whether the message ends here.
function takeMessage(message: number, wide: number, long: number): boolean {
  switch (message) {
    case WM_SIZE:
      hidden = wide === 1;
      if (!hidden) sizePane();
      // The system asks nothing more of a program while a side of its window is pulled.
      if (sizing) stepPane();
      return true;
    case WM_ENTERSIZEMOVE:
      sizing = true;
      paneTimer(paneHandle, 1, 10, 0);
      return false;
    case WM_EXITSIZEMOVE:
      sizing = false;
      paneNoTimer(paneHandle, 1);
      return false;
    case WM_TIMER:
      if (sizing && paneNow() >= frameAt) stepPane();
      return true;
    case WM_ERASE: return true;
    case WM_MOUSEMOVE:
      mouseAt(long);
      watchMouse();
      sendMouse(MOVE);
      return true;
    case WM_LBUTTONDOWN:
      mouseAt(long);
      held = true;
      paneCapture(paneHandle);
      sendMouse(DOWN);
      return true;
    case WM_LBUTTONUP:
      mouseAt(long);
      if (held) {
        held = false;
        sendMouse(UP);
        paneLetGo();
      }
      return true;
    // Another window took the mouse in the middle of a press.
    case WM_CAPTURECHANGED:
      if (held) {
        held = false;
        sendMouse(CANCEL);
      }
      return true;
    case WM_MOUSELEAVE:
      inside = false;
      if (!held) sendMouse(CANCEL);
      return true;
    case WM_MOUSEWHEEL:
      if (isDown(VK_SHIFT)) turnWheel(long, -high16(wide), 0);
      else turnWheel(long, 0, -high16(wide));
      return true;
    case WM_MOUSEHWHEEL:
      turnWheel(long, high16(wide), 0);
      return true;
    case WM_KEYDOWN:
      pressKey(wide);
      return true;
    // Alt and a character: what the app does not take is the menu's, as always.
    case WM_SYSKEYDOWN:
      pressTaken = isCharacter(wide) && !isDown(VK_CONTROL) && heldKey(wide, 4);
      if (pressTaken) askFrame();
      return pressTaken;
    case WM_SYSCHAR:
      return pressTaken;
    case WM_CHAR:
      writeUnit(wide);
      return true;
    case TIMER_MESSAGE:
      askFrame();
      return true;
    case WM_CLOSE:
      paneOpen = false;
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
// The program ends here: an error cannot go through a call of the system.
function endWith(error: unknown): void {
  paneDebug("uncaught: " + (error instanceof Error ? error.message : String(error)));
  paneExit(1);
}
function ntuiTakeMessage(message: u32, wide: u32, long: u32, at: ptr): i32 {
  try {
    if (message === CHILD_COVERED) return coversChild(long) ? 2 : 1;
    if (message === WM_DPICHANGED) movePane(mem.addr(at));
    else if (tellControl(message, wide, long, mem.addr(at))) return 1;
    else if (!takeMessage(message, wide, long)) return 0;
  } catch (error) { endWith(error); }
  return message === WM_ERASE ? 2 : 1;
}
abi.c(ntuiTakeMessage);

function makeWindow(title: string): number {
  const program = paneProgram(0), about = reserveRegion(4096), kind = about + 80, name = "NtuiWindow";
  for (let i = 0; i < name.length; i++) mem.writeU16(kind, i * 2, name.charCodeAt(i));
  mem.writeU32(about, 0, 80);
  mem.writeUsize(about, 8, foreign.addressOf(ntuiWindowProc));
  mem.writeUsize(about, 24, mem.addr(program));
  // The icon is the resource 1 of the program, if it has one, and the arrow is the cursor.
  mem.writeUsize(about, 32, mem.addr(paneIcon(program, 1)));
  mem.writeUsize(about, 40, mem.addr(paneCursor(0, 32512)));
  mem.writeUsize(about, 64, kind);
  if (paneRegister(about) === 0) return 0;
  // No larger than what the bar of the system leaves of the screen.
  const scale = paneSystemDpi() / 96;
  let width = WIDTH * scale, height = HEIGHT * scale, x = 0, y = 0;
  if (paneSystem(0x30, 0, paneRoom + R_RECT, 0) !== 0) {
    const left = mem.readI32(paneRoom, R_RECT), top = mem.readI32(paneRoom, R_RECT + 4), across = mem.readI32(paneRoom, R_RECT + 8) - left, along = mem.readI32(paneRoom, R_RECT + 12) - top;
    width = Math.min(width, across);
    height = Math.min(height, along);
    x = left + Math.floor((across - width) / 2);
    y = top + Math.floor((along - height) / 2);
  }
  // WS_OVERLAPPEDWINDOW and WS_CLIPCHILDREN, shown only when there is something in it.
  return mem.addr(paneCreate(0, kind, wideText(title), 0x02cf0000, x, y, Math.round(width), Math.round(height), 0, 0, program, 0));
}
// Only an app that uses timers has the function that waits for them.
function watchTimers(): void {
  const wait = mem.addr(paneSymbol(paneProgram(0), "ntsc_timer_wait_ready_host"));
  if (wait === 0) return;
  const job = reserveRegion(TIMER_JOB);
  timersTaken = mem.addr(paneEvent(0, 0, 0, 0));
  mem.writeUsize(job, TIMER_WAIT, wait);
  mem.writeUsize(job, TIMER_WINDOW, paneHandle);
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

// Opens the window and stays until it is closed. JOBS runs what an event left after an `await`. The name of the program is the title, and what the app brings is in `resources`, next to it.
export function runWindow(page: QuadWindow, frame: (ms: number, us: number) => number, jobs: () => void): void {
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
  paneHandle = makeWindow(path.slice(cut + 1).replace(".exe", ""));
  pane = page;
  paneFrame = frame;
  paneJobs = jobs;
  if (usesNativeViews()) { setControlsHome(paneHandle); page.showNatives(windowsNatives(paneHandle, askFrame)); }
  if (paneHandle === 0 || !page.attach(paneHandle)) {
    endWith(new Error("no window, or no GPU to draw with"));
    return;
  }
  paneKeep(paneHandle, WINDOW_TAKER, foreign.addressOf(ntuiTakeMessage));
  sizePane();
  stepPane();
  paneOpen = true;
  paneShow(paneHandle, 1);
  watchTimers();
  while (paneOpen) {
    pumpMessages();
    let now = paneNow();
    if (paneOpen && !hidden && now >= frameAt) {
      stepPane();
      now = paneNow();
    } else if (now >= stillAt) {
      const more = page.rest(atRest, 0);
      stillAt = more ? now : atRest ? Infinity : now + REST_AFTER;
      if (!more) atRest = true;
    }
    const next = Math.min(hidden ? Infinity : frameAt, stillAt) - now;
    if (paneOpen && next > 0) paneWait(0, 0, next < 1e9 ? Math.ceil(next) : 0xffffffff, 0x4ff, 4);
  }
  paneDestroy(paneHandle);
  paneExit(0);
}
