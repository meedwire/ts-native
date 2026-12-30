// The windows an app on macOS opens besides the first (`ts-native-ui-gpu/quad-windows`), which `host/main.swift` makes and which does the
// same for its own page. Only an app that opens windows has this. All of it runs on the main thread.
import {
  NSApplication, NSApplicationActivationPolicyRegular, NSBackingStoreBuffered, NSEventModifierFlagCommand, NSEventModifierFlagControl, NSEventModifierFlagOption, NSEventModifierFlagShift,
  NSPasteboard, NSPasteboardTypeString, NSTextInputClient, NSTrackingActiveInKeyWindow, NSTrackingArea, NSTrackingInVisibleRect, NSTrackingMouseEnteredAndExited, NSTrackingMouseMoved,
  NSView, NSWindow, NSWindowDelegate, NSWindowOcclusionStateVisible, NSWindowStyleMaskClosable, NSWindowStyleMaskMiniaturizable, NSWindowStyleMaskResizable, NSWindowStyleMaskTitled,
  NSWindowWillCloseNotification, type NSEvent,
} from "apple:AppKit";
import { NSAttributedString, NSNotFound, NSNotificationCenter, NSOperationQueue, NSRunLoop, NSRunLoopCommonModes, NSString, NSTimer, type NSObject } from "apple:Foundation";
import { CACurrentMediaTime, CAMetalLayer, CATransaction, type CADisplayLink } from "apple:QuartzCore";
import { onChangedWatchers } from "@meedwire/ts-native-ui";
import { collectAfterFrame } from "@meedwire/ts-native-ui-gpu/quad-gc";
import type { QuadWindow } from "@meedwire/ts-native-ui-gpu/quad-window";
import { doInWindow, extraWindows, frameOfWindow, isLate, settleWindows, startWindows, type ExtraWindow } from "@meedwire/ts-native-ui-gpu/quad-windows";

const PANE_WIDTH = 800, PANE_HEIGHT = 600, CASCADE = 28;
const PANE_DOWN = 0, PANE_MOVE = 1, PANE_UP = 2, PANE_CANCEL = 3;
// How long without a frame is a pause between two moves, and how long after that the page is at rest, in seconds.
const PANE_PAUSE = 0.04, PANE_REST = 0.6;
const paneStart = CACurrentMediaTime();

/** The numbers of the engine for the keys that write nothing. */
function paneKey(code: number): number {
  switch (code) {
    case 0x7f: return 1;
    case 0xf728: return 2;
    case 0xf702: return 3;
    case 0xf703: return 4;
    case 0xf729: return 5;
    case 0xf72b: return 6;
    case 0xf700: return 11;
    case 0xf701: return 12;
    case 0x0d: case 0x03: return 7;
    case 0x09: case 0x19: return 8;
    case 0x1b: return 9;
    default: return 0;
  }
}
function paneText(given: NSObject): string { return NSAttributedString.cast(given)?.string ?? NSString.cast(given)?.nativeValue ?? ""; }
function runSoon(work: () => void): void { NSOperationQueue.mainQueue.addOperationWithBlock(work); }

// What the system has of a window. The blocks of its view hold this and nothing else, and `drop` empties it: a view and what it calls
// would keep one another for good.
class MacPane {
  view: NSView | undefined = undefined;
  window: NSWindow | undefined = undefined;
  metal: CAMetalLayer | undefined = CAMetalLayer.new();
  link: CADisplayLink | undefined = undefined;
  clock: NSTimer | undefined = undefined;
  seen = true;
  drawing = false;
  composing = "";
  constructor(readonly extra: ExtraWindow) {}

  drop(): void {
    this.clock?.invalidate();
    this.link?.invalidate();
    const window = this.window;
    if (window !== undefined) {
      window.delegate = null;
      window.close();
      window.contentView = null;
    }
    this.clock = undefined;
    this.link = undefined;
    this.window = undefined;
    this.view = undefined;
    this.metal = undefined;
  }
  ask(): void { if (this.seen && this.link !== undefined) this.link.paused = false; }
  see(on: boolean): void {
    if (on === this.seen) return;
    this.seen = on;
    if (on) this.ask();
    else if (this.link !== undefined) this.link.paused = true;
  }
  /** TIME is when the picture reaches the person, in seconds. TOGETHER: with the window, which takes another size. */
  draw(time: number, together: boolean): void {
    const { metal, link } = this;
    if (!this.seen || this.drawing || metal === undefined) return;
    this.drawing = true;
    if (metal.presentsWithTransaction !== together) metal.presentsWithTransaction = together;
    try {
      const wait = frameOfWindow(this.extra, Math.max(0, time - paneStart) * 1000);
      collectAfterFrame();
      if (link !== undefined) link.paused = wait !== 0;
      this.clock?.invalidate();
      this.clock = wait <= 0 ? undefined : NSTimer.timerWithTimeIntervalRepeatsBlock(wait / 1000, false, (): void => { this.ask(); });
      if (this.clock !== undefined) NSRunLoop.mainRunLoop.addTimerForMode(this.clock, NSRunLoopCommonModes);
      if (wait !== 0) restLater(false, PANE_PAUSE);
    } finally { this.drawing = false; }
  }
  size(): void {
    const { view, window, metal } = this;
    if (view === undefined || window === undefined || metal === undefined) return;
    const { width, height } = view.bounds.size, scale = window.backingScaleFactor;
    CATransaction.begin();
    CATransaction.setDisableActions(true);
    metal.frame = view.bounds;
    metal.contentsScale = scale;
    CATransaction.commit();
    this.extra.page.resize(Math.round(width * scale), Math.round(height * scale), scale);
    this.draw(CACurrentMediaTime(), true);
  }
  pointer(what: number, event: NSEvent): void {
    const at = this.view?.convertPointFromView(event.locationInWindow, null), ms = Math.floor(Math.max(0, event.timestamp - paneStart) * 1000);
    if (at === undefined) return;
    doInWindow(this.extra, (screen) => screen.pointer(what, 0, at.x, at.y, ms, true));
    this.ask();
  }
  wheel(event: NSEvent): void {
    const at = this.view?.convertPointFromView(event.locationInWindow, null), unit = event.hasPreciseScrollingDeltas ? 1 : 10;
    if (at === undefined) return;
    doInWindow(this.extra, (screen) => screen.wheel(at.x, at.y, -event.scrollingDeltaX * unit, -event.scrollingDeltaY * unit));
    this.ask();
  }
  key(event: NSEvent): void {
    const flags = event.modifierFlags, shift = (flags & NSEventModifierFlagShift) !== 0, option = (flags & NSEventModifierFlagOption) !== 0;
    const held = (shift ? 1 : 0) | ((flags & NSEventModifierFlagControl) !== 0 ? 2 : 0) | (option ? 4 : 0), written = event.charactersIgnoringModifiers ?? "";
    if ((flags & NSEventModifierFlagCommand) !== 0) { this.command(written.toLowerCase(), shift, held); return; }
    if (this.composing === "" && written !== "") {
      // With option the system writes another character ("¡"): the app hears the one on the key first.
      const letter = written.charCodeAt(0), code = paneKey(letter);
      let taken = code !== 0;
      if (taken) doInWindow(this.extra, (screen) => { screen.key(code, held); });
      else if (option) doInWindow(this.extra, (screen) => { taken = screen.key(letter, held); });
      if (taken) { this.ask(); return; }
    }
    // The system puts accents and what an input method composes together and gives it back as text.
    this.view?.interpretKeyEvents([event]);
  }
  command(letter: string, again: boolean, held: number): void {
    if (letter === "") return;
    if (letter === "w") { this.window?.performClose(null); return; }
    if (letter === "q") { NSApplication.sharedApplication.terminate(null); return; }
    const board = NSPasteboard.generalPasteboard;
    doInWindow(this.extra, (screen) => {
      if (letter === "a") screen.selectAll();
      else if (letter === "z") screen.undo(again);
      else if (letter === "v") screen.paste(board.stringForType(NSPasteboardTypeString) ?? "");
      else if (letter === "c" || letter === "x") {
        const text = screen.copy(letter === "x");
        if (text === "") return;
        board.clearContents();
        board.setStringForType(text, NSPasteboardTypeString);
      } else {
        // A shortcut of the app: a key by its number, a letter by its character.
        const code = letter.charCodeAt(0), known = paneKey(code);
        screen.key(known === 0 ? code : known, held);
      }
    });
    this.ask();
  }
  write(what: "insert" | "compose" | "commit", text: string): void {
    this.composing = what === "compose" ? text : "";
    doInWindow(this.extra, (screen) => {
      if (what === "insert") screen.insert(text);
      else if (what === "compose") screen.compose(text);
      else screen.commit();
    });
    this.ask();
  }
}
const macPanes: MacPane[] = [];
let firstPage: QuadWindow | undefined = undefined, restClock: NSTimer | undefined = undefined, looks = false;

function restLater(rested: boolean, seconds: number): void {
  restClock?.invalidate();
  restClock = NSTimer.timerWithTimeIntervalRepeatsBlock(seconds, false, (): void => {
    restClock = undefined;
    if (firstPage?.rest(rested, 1) === true) restLater(rested, 0);
    else if (!rested) restLater(true, PANE_REST);
  });
  NSRunLoop.mainRunLoop.addTimerForMode(restClock, NSRunLoopCommonModes);
}
function viewOf(pane: MacPane): NSView {
  return NSView.implement({
    acceptsFirstResponder: () => true,
    // The first click on a window that is not in front is for the page too.
    acceptsFirstMouse: () => true,
    isFlipped: () => true,
    setFrameSize: (_size, base): void => { base(); pane.size(); },
    viewDidChangeBackingProperties: (base): void => { base(); pane.size(); },
    mouseDown: (event): void => { pane.pointer(PANE_DOWN, event); },
    mouseDragged: (event): void => { pane.pointer(PANE_MOVE, event); },
    mouseUp: (event): void => { pane.pointer(PANE_UP, event); },
    mouseMoved: (event): void => { pane.pointer(PANE_MOVE, event); },
    mouseExited: (event): void => { pane.pointer(PANE_CANCEL, event); },
    scrollWheel: (event): void => { pane.wheel(event); },
    keyDown: (event): void => { pane.key(event); },
  }, NSTextInputClient.conform({
    insertTextReplacementRange: (text): void => { pane.write("insert", paneText(text)); },
    setMarkedTextSelectedRangeReplacementRange: (text): void => { pane.write("compose", paneText(text)); },
    unmarkText: (): void => { pane.write("commit", ""); },
    hasMarkedText: () => pane.composing !== "",
    markedRange: () => pane.composing === "" ? { location: NSNotFound, length: 0 } : { location: 0, length: pane.composing.length },
    selectedRange: () => ({ location: pane.composing.length, length: 0 }),
    attributedSubstringForProposedRangeActualRange: () => null,
    validAttributesForMarkedText: () => [],
    characterIndexForPoint: () => 0,
    // Where the window of the input method goes.
    firstRectForCharacterRangeActualRange: () => {
      const { view, window } = pane;
      if (view === undefined || window === undefined) return { origin: { x: 0, y: 0 }, size: { width: 0, height: 0 } };
      return window.convertRectToScreen(view.convertRectToView(view.bounds, null));
    },
    doCommandBySelector: (): void => {},
  }));
}
/** The view that shows the first page, by the layer it draws in. */
function firstView(): NSView | null {
  const holder = firstPage?.surface?.own.layer.delegate ?? null;
  return holder === null ? null : NSView.cast(holder);
}

function openMacPane(extra: ExtraWindow): void {
  const { title, width, height } = extra.opened.options, pane = new MacPane(extra), metal = pane.metal, behind = firstView()?.window ?? null;
  macPanes.push(pane);
  // Nothing to draw in: it closes as if the person had closed it.
  if (metal === undefined || !extra.page.attach(metal.nativeReference, false)) { extra.opened.close(); return; }
  if (macPanes.length === 1) hearFirst(behind);
  const style = NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable;
  const place = { origin: { x: 0, y: 0 }, size: { width: width ?? PANE_WIDTH, height: height ?? PANE_HEIGHT } };
  const window = NSWindow.initWithContentRectStyleMaskBackingDefer(place, style, NSBackingStoreBuffered, false), view = viewOf(pane);
  window.releasedWhenClosed = false;
  window.title = title ?? "";
  view.wantsLayer = true;
  view.layer?.addSublayer(metal);
  view.addTrackingArea(NSTrackingArea.initWithRectOptionsOwnerUserInfo(place, NSTrackingMouseMoved | NSTrackingMouseEnteredAndExited | NSTrackingActiveInKeyWindow | NSTrackingInVisibleRect, view, null));
  pane.view = view;
  pane.window = window;
  window.contentView = view;
  window.delegate = NSWindowDelegate.implement({
    windowShouldClose: () => { extra.opened.close(); return false; },
    windowDidChangeOcclusionState: (): void => { if (pane.window !== undefined) pane.see((pane.window.occlusionState & NSWindowOcclusionStateVisible) !== 0); },
  });
  if (behind === null) window.center();
  else {
    const { origin, size } = behind.frame, step = macPanes.length * CASCADE;
    window.setFrameTopLeftPoint({ x: origin.x + step, y: origin.y + size.height - step });
  }
  // The first picture is there before the window is.
  pane.size();
  const link = view.displayLinkWithTargetSelector((): void => { if (pane.link !== undefined) pane.draw(pane.link.targetTimestamp, false); });
  pane.link = link;
  link.addToRunLoopForMode(NSRunLoop.mainRunLoop, NSRunLoopCommonModes);
  window.makeKeyAndOrderFront(null);
  window.makeFirstResponder(view);
}

let hearsFirst = false;
/** What a change in one window does to the others, and the end of the app with its first window. */
function hearFirst(behind: NSWindow | null): void {
  if (hearsFirst) return;
  hearsFirst = true;
  onChangedWatchers((): void => {
    const first = firstPage;
    if (first?.natives !== undefined && !first.running) first.natives.ask();
    if (looks || extraWindows.length === 0) return;
    looks = true;
    runSoon(lookAtPanes);
  });
  if (behind === null || NSApplication.sharedApplication.activationPolicy() !== NSApplicationActivationPolicyRegular) return;
  NSNotificationCenter.defaultCenter.addObserverForNameObjectQueueUsingBlock(NSWindowWillCloseNotification, behind, null, (): void => { NSApplication.sharedApplication.terminate(null); });
}
function lookAtPanes(): void {
  looks = false;
  if (firstPage !== undefined && isLate(firstPage)) firstPage.surface?.own.layer.setNeedsDisplay();
  for (const pane of macPanes) if (isLate(pane.extra.page)) pane.ask();
}

/** Lets the app open windows. JOBS runs what an event left after an `await`. */
export function openWindows(page: QuadWindow, jobs: () => void): void {
  firstPage = page;
  startWindows(page, {
    soon: (): void => { runSoon(settleWindows); },
    open: openMacPane,
    close: (extra): void => {
      const at = macPanes.findIndex((one) => one.extra === extra), pane = macPanes[at];
      if (pane === undefined) return;
      macPanes.splice(at, 1);
      pane.drop();
    },
    focus: (extra): void => {
      const window = macPanes.find((one) => one.extra === extra)?.window;
      if (window === undefined) return;
      if (window.miniaturized) window.deminiaturize(null);
      window.makeKeyAndOrderFront(null);
    },
  }, jobs);
}
