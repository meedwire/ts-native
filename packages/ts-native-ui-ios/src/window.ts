// The window of an app on iOS. It passes on what the person and the system do, and asks for a frame when one is due: everything else is in
// `QuadWindow`. `ts-native-ui-macos/host/main.swift` is the same for macOS. The app and this are one program, all of it on the main thread.
import { navigationHidden, statusHidden } from "@meedwire/ts-native-ui/hidden-bars";
import "native:string";
import { abi, foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { NSDate, NSNotificationCenter, NSRunLoop, NSRunLoopCommonModes, NSTimer, type NSSet } from "apple:Foundation";
import { CACurrentMediaTime, CADisplayLink, CAMetalLayer, CATransaction } from "apple:QuartzCore";
import {
  UIApplicationMain, UIKeyboardWillChangeFrameNotification, UISceneDidEnterBackgroundNotification, UISceneWillConnectNotification, UISceneWillEnterForegroundNotification, UIStatusBarStyleDarkContent, UIStatusBarStyleLightContent, UITouch,
  UIUserInterfaceStyleDark, UIView, UIViewAutoresizingFlexibleHeight, UIViewAutoresizingFlexibleWidth, UIViewController, UIWindow, UIWindowScene,
} from "apple:UIKit";
import type { QuadWindow } from "@meedwire/ts-native-ui-gpu/quad-window";
import { setPictureReader } from "@meedwire/ts-native-ui-gpu/quad-surface";
import { usesNativeViews } from "@meedwire/ts-native-ui/native";
import { collectAfterFrame } from "@meedwire/ts-native-ui-gpu/quad-gc";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { coverPage, followText, openKeyboard, sizeKeyboard, touchedText } from "./keyboard.ts";
import { iosNatives } from "./native-layer.ts";
import { leavePicture, readPicture, readState } from "@meedwire/ts-native-ui-macos/pictures";
import { TIMER_JOB, TIMER_QUEUE, TIMER_RUN, TIMER_TAKEN, TIMER_WAIT, ntuiTimerThread } from "./timer-thread.ts";

/** What the program of the app gives to its window. */
export interface AppCalls {
  /** Brings the page to an instant and draws it. In how many ms the next frame is due: 0 = the next one of the display, -1 = when something happens. */
  frame(ms: number, us: number): number;
  /** Runs what is due and draws nothing: the app is out of view. */
  tick(): void;
  /** Runs what an event left after an `await`. */
  jobs(): void;
  /** Whether the person sees the app. */
  visible(on: boolean): void;
}

const system = foreign.lib("c");
const symbolOf = system.fn<(library: isize, name: utf8) => ptr>("dlsym");
const newSemaphore = system.fn<(count: isize) => usize>("dispatch_semaphore_create");
const signal = system.fn<(semaphore: usize) => isize>("dispatch_semaphore_signal");
const onMain = system.fn<(queue: usize, given: usize, run: ptr) => void>("dispatch_async_f");
const startThread = system.fn<(thread: ptr, about: ptr, run: ptr, given: ptr) => i32>("pthread_create");
const EVERYWHERE = -2;
const mainQueue = mem.addr(symbolOf(EVERYWHERE, "_dispatch_main_q"));

// How long without a frame is a pause between two moves, and how long after that the page is at rest, in ms.
const PAUSE_AFTER = 40, REST_AFTER = 600;
const NEVER = 1e9;
const DOWN = 0, MOVE = 1, UP = 2, CANCEL = 3;

let page: QuadWindow | undefined = undefined;
let calls: AppCalls | undefined = undefined;
let shown: UIWindow | null = null;
// When the program started, by the clock of the system, in seconds: the times of a frame and of a touch are of the same clock.
const start = CACurrentMediaTime();
const metal = CAMetalLayer.new();
let seen = false;
// When the next frame and the next look at the garbage are due, and when the clock below rings.
let frameAt = Infinity, stillAt = Infinity, ringAt = Infinity, atRest = false;
// The next piece of the collection is already asked for.
let collects = false;
// Says that the timers that were due have run.
let timersTaken = 0, timersDue = false;
// The touches that are on the screen: the place of one in the list is its number.
const fingers: number[] = [];
let light = true, noStatus = false, noNavigation = false;

function now(): number { return (CACurrentMediaTime() - start) * 1000; }

const link = CADisplayLink.displayLinkWithTargetSelector((): void => { draw(link.targetTimestamp); });
// One clock for all that waits. It is only set again to ring earlier: when it rings too early, it is set for what is left.
const clock = NSTimer.timerWithTimeIntervalRepeatsBlock(NEVER, true, (_timer): void => { ring(); });

function wakeBy(at: number): void {
  if (at >= ringAt) return;
  ringAt = at;
  clock.fireDate = NSDate.dateWithTimeIntervalSinceNow(Math.max(0, at - now()) / 1000);
}
function ring(): void {
  ringAt = Infinity;
  const at = now();
  if (at >= frameAt) { frameAt = Infinity; ask(); }
  if (at >= stillAt) collect();
  wakeBy(collects ? frameAt : Math.min(frameAt, stillAt));
}
// A piece of the collection. The one after it comes in a call of its own, straight from the system: the mark starts again when the program
// was entered more than once since the last piece, and a block of `apple:` enters it twice.
function collect(): void {
  if (collects || page === undefined) return;
  if (page.rest(atRest, 1)) {
    collects = true;
    onMain(mainQueue, 0, foreign.addressOf(ntuiCollect));
    return;
  }
  stillAt = atRest ? Infinity : now() + REST_AFTER;
  atRest = true;
}
function ntuiCollect(_given: usize): void {
  collects = false;
  if (now() >= stillAt) collect();
  if (!collects) wakeBy(stillAt);
}
abi.c(ntuiCollect);
function still(): void {
  collectAfterFrame();
  if (timersDue) { timersDue = false; signal(timersTaken); }
  stillAt = now() + PAUSE_AFTER;
  atRest = false;
}

function ask(): void {
  if (seen) { link.paused = false; return; }
  calls?.tick();
  still();
  wakeBy(stillAt);
}
/** TIME is when the picture reaches the person, in seconds. */
function draw(time: number): void {
  if (!seen || calls === undefined || page === undefined) return;
  const since = Math.max(0, time - start) * 1000, wait = calls.frame(Math.floor(since), Math.floor(since % 1 * 1000));
  followText();
  still();
  link.paused = wait !== 0;
  frameAt = wait > 0 ? now() + wait : Infinity;
  if (wait !== 0) wakeBy(Math.min(frameAt, stillAt));
  if (statusHidden !== noStatus || navigationHidden !== noNavigation) {
    noStatus = statusHidden;
    noNavigation = navigationHidden;
    controller.setNeedsStatusBarAppearanceUpdate();
    controller.setNeedsUpdateOfHomeIndicatorAutoHidden();
  }
  if (page.light !== light) {
    light = page.light;
    controller.setNeedsStatusBarAppearanceUpdate();
  }
}

/** The person, or the hour, chose between light and dark. The system also changes it by itself for the pictures it takes of an app that left the front. */
function tint(): void {
  if (!seen || page === undefined) return;
  page.showDark(view.traitCollection?.userInterfaceStyle === UIUserInterfaceStyleDark);
  ask();
}

/** The surface is as large as the view, and the page is in what the bars and the corners of the system leave of it. */
function size(): void {
  if (page === undefined) return;
  const { width, height } = view.bounds.size, scale = view.traitCollection?.displayScale ?? 1, { left, top, right, bottom } = view.safeAreaInsets;
  if (width <= 0 || height <= 0) return;
  CATransaction.begin();
  CATransaction.setDisableActions(true);
  metal.frame = view.bounds;
  metal.contentsScale = scale;
  CATransaction.commit();
  sizeKeyboard(view.bounds);
  page.resize(Math.round(width * scale), Math.round(height * scale), scale, Math.round(left * scale), Math.round(top * scale), Math.round(right * scale), Math.round(bottom * scale));
  // The page changes together with the view, also while the system turns it.
  metal.presentsWithTransaction = true;
  draw(CACurrentMediaTime());
  metal.presentsWithTransaction = usesNativeViews();
}

function touch(what: number, touches: NSSet): void {
  const screen = page?.screen;
  for (const object of touches.allObjects) {
    const one = UITouch.cast(object);
    if (one === null) continue;
    const known = fingers.indexOf(one.nativeReference), at = one.locationInView(view);
    if (known < 0 && what !== DOWN) continue;
    const free = fingers.indexOf(0), id = known >= 0 ? known : free >= 0 ? free : fingers.length;
    fingers[id] = what === UP || what === CANCEL ? 0 : one.nativeReference;
    screen?.pointer(what, id, at.x - (page?.left ?? 0) / (page?.scale ?? 1), at.y - (page?.top ?? 0) / (page?.scale ?? 1), Math.floor(Math.max(0, one.timestamp - start) * 1000), false);
  }
  if (what === UP) touchedText();
  settle();
}
/** What an event left to do, and the frame that shows it. */
function settle(): void {
  calls?.jobs();
  followText();
  ask();
}

const view = UIView.implement({
  // A touch where a component of the system is seen is its own.
  hitTestWithEvent: (point, _event, base): UIView | null => {
    const scale = page?.scale ?? 1;
    return usesNativeViews() && page?.screen?.nativeAt(point.x - page.left / scale, point.y - page.top / scale) === true ? null : base();
  },
  layoutSubviews: (base): void => { base(); size(); },
  safeAreaInsetsDidChange: (base): void => { base(); size(); },
  traitCollectionDidChange: (_before, base): void => { base(); tint(); },
  touchesBeganWithEvent: (touches): void => { touch(DOWN, touches); },
  touchesMovedWithEvent: (touches): void => { touch(MOVE, touches); },
  touchesEndedWithEvent: (touches): void => { touch(UP, touches); },
  touchesCancelledWithEvent: (touches): void => { touch(CANCEL, touches); },
});
const controller = UIViewController.implement({
  preferredStatusBarStyle: () => light ? UIStatusBarStyleDarkContent : UIStatusBarStyleLightContent,
  prefersStatusBarHidden: () => noStatus,
  prefersHomeIndicatorAutoHidden: () => noNavigation,
});

function see(on: boolean): void {
  if (on === seen) return;
  seen = on;
  calls?.visible(on);
  if (on) tint();
  else { link.paused = true; ask(); }
}

/** On the main thread, asked by `timer-thread.ts`. */
function ntuiTimersDue(_given: usize): void {
  timersDue = true;
  ask();
}
abi.c(ntuiTimersDue);
// Only an app that uses timers has the function that waits for them.
function watchTimers(): void {
  const wait = mem.addr(symbolOf(EVERYWHERE, "ntsc_timer_wait_ready_host"));
  if (wait === 0) return;
  const job = reserveRegion(TIMER_JOB);
  timersTaken = newSemaphore(0);
  mem.writeUsize(job, TIMER_WAIT, wait);
  mem.writeUsize(job, TIMER_QUEUE, mainQueue);
  mem.writeUsize(job, TIMER_RUN, mem.addr(foreign.addressOf(ntuiTimersDue)));
  mem.writeUsize(job, TIMER_TAKEN, timersTaken);
  startThread(reserveRegion(8), 0, foreign.addressOf(ntuiTimerThread), job);
}

/** The components of the system go under the page, which is open where they are seen, and move in the same picture of the screen. */
function overNatives(made: QuadWindow): UIView {
  // The page keeps out of the bars of the system: a component that scrolls under one must not move what it shows out of it again.
  const both = UIView.new(), natives = UIView.implement({ safeAreaInsets: () => ({ top: 0, left: 0, bottom: 0, right: 0 }) });
  natives.insetsLayoutMarginsFromSafeArea = false;
  for (const one of [natives, view]) {
    one.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    both.addSubview(one);
  }
  made.showNatives(iosNatives(natives.nativeReference, (): number => made.scale, ask));
  metal.presentsWithTransaction = true;
  return both;
}
function open(scene: UIWindowScene): void {
  const made = page;
  if (shown !== null || made === undefined) return;
  view.multipleTouchEnabled = true;
  view.layer.addSublayer(metal);
  if (!made.attach(metal.nativeReference)) throw new Error("no GPU to draw with");
  openKeyboard(made, view, settle);
  controller.view = usesNativeViews() ? overNatives(made) : view;
  const window = UIWindow.initWithWindowScene(scene);
  window.rootViewController = controller;
  shown = window;
  see(true);
  window.makeKeyAndVisible();
  const loop = NSRunLoop.mainRunLoop;
  link.addToRunLoopForMode(loop, NSRunLoopCommonModes);
  loop.addTimerForMode(clock, NSRunLoopCommonModes);
  watchTimers();
}

/** Gives the thread to the system, which opens the window and never comes back. */
export function runWindow(shows: QuadWindow, app: AppCalls): void {
  page = shows;
  calls = app;
  setPictureReader({ open: readPicture, state: readState, close: leavePicture });
  link.paused = true;
  // A display that goes to 120 Hz stays at 60 for an app that does not ask.
  link.preferredFrameRateRange = { minimum: 60, maximum: 120, preferred: 120 };
  const center = NSNotificationCenter.defaultCenter, hear = (name: string, run: (scene: UIWindowScene) => void): void => {
    center.addObserverForNameObjectQueueUsingBlock(name, null, null, (note): void => {
      const scene = note.object === null ? null : UIWindowScene.cast(note.object);
      if (scene !== null) run(scene);
    });
  };
  center.addObserverForNameObjectQueueUsingBlock(UIKeyboardWillChangeFrameNotification, null, null, coverPage);
  hear(UISceneWillConnectNotification, open);
  hear(UISceneDidEnterBackgroundNotification, (): void => { see(false); });
  hear(UISceneWillEnterForegroundNotification, (): void => { see(true); });
  UIApplicationMain(0, null, null, null);
}
