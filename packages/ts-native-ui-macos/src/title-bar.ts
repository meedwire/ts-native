// The bar of the app in the place of the one of the window (`ts-native-ui/app-bar`). The three buttons go on being of the system, over the
// page, and the bar leaves their place to them. Only an app with a bar has this. All of it runs on the main thread.
import {
  NSEvent, NSEventMaskLeftMouseDown, NSEventMaskLeftMouseDragged, NSEventMaskLeftMouseUp, NSEventTypeLeftMouseDown, NSEventTypeLeftMouseUp, NSView, NSWindow, NSWindowDidEnterFullScreenNotification, NSWindowDidResizeNotification,
  NSWindowDidExitFullScreenNotification, NSWindowStyleMaskFullSizeContentView, NSWindowTitleHidden, NSWindowTitleVisible, NSWindowWillEnterFullScreenNotification, NSWindowZoomButton,
} from "apple:AppKit";
import { NSNotificationCenter, NSOperationQueue } from "apple:Foundation";
import { registerBarHost, setBarRoom, setMaximized } from "@meedwire/ts-native-ui/app-bar";
import { PART_MOVE, barPartAt } from "@meedwire/ts-native-ui-gpu/bar-part";
import type { QuadWindow } from "@meedwire/ts-native-ui-gpu/quad-window";

// px between the last button of the system and what the app writes.
const AFTER_BUTTONS = 12;
let barPage: QuadWindow | undefined = undefined, wants = false, has = false, asked = false, hears = false, holds = false;

function barView(): NSView | null {
  const holder = barPage?.surface?.own.layer.delegate ?? null;
  return holder === null ? null : NSView.cast(holder);
}
function barWindow(): NSWindow | null { return barView()?.window ?? null; }
function leaveRoom(window: NSWindow, full: boolean): void {
  const last = window.standardWindowButton(NSWindowZoomButton);
  setBarRoom(!has || full || last === null ? 0 : Math.ceil(last.frame.origin.x + last.frame.size.width + AFTER_BUTTONS), 0);
  // Between two frames nobody else says that the page changed.
  barPage?.surface?.own.layer.setNeedsDisplay();
}
/** The bar takes the presses itself: over the page the system keeps a strip that is still its own. */
function hear(window: NSWindow): void {
  if (hears) return;
  hears = true;
  const tell = (name: string, full: boolean): void => {
    NSNotificationCenter.defaultCenter.addObserverForNameObjectQueueUsingBlock(name, window, null, (): void => { leaveRoom(window, full); });
  };
  tell(NSWindowWillEnterFullScreenNotification, true);
  tell(NSWindowDidEnterFullScreenNotification, true);
  tell(NSWindowDidExitFullScreenNotification, false);
  NSNotificationCenter.defaultCenter.addObserverForNameObjectQueueUsingBlock(NSWindowDidResizeNotification, window, null, (): void => { setMaximized(window.zoomed); });
  NSEvent.addLocalMonitorForEventsMatchingMaskHandler(NSEventMaskLeftMouseDown | NSEventMaskLeftMouseDragged | NSEventMaskLeftMouseUp, (event) => {
    const view = barView(), screen = barPage?.screen;
    if (!has || view === null || screen === undefined || event.windowNumber !== window.windowNumber) return event;
    if (event.type !== NSEventTypeLeftMouseDown) {
      if (!holds) return event;
      if (event.type === NSEventTypeLeftMouseUp) { holds = false; view.mouseUp(event); } else view.mouseDragged(event);
      return null;
    }
    const at = view.convertPointFromView(event.locationInWindow, null), strip = window.frame.size.height - window.contentLayoutRect.size.height, last = window.standardWindowButton(NSWindowZoomButton);
    if (at.y < strip && last !== null && at.x < last.frame.origin.x + last.frame.size.width) return event;
    if (barPartAt(screen, at.x, at.y) === PART_MOVE) {
      if (event.clickCount === 2) window.performZoom(null); else window.performWindowDragWithEvent(event);
      return null;
    }
    if (at.y >= strip) return event;
    holds = true;
    view.mouseDown(event);
    return null;
  });
}
function settle(): void {
  asked = false;
  const window = barWindow();
  if (window === null || wants === has) return;
  has = wants;
  window.titlebarAppearsTransparent = has;
  window.titleVisibility = has ? NSWindowTitleHidden : NSWindowTitleVisible;
  window.styleMask = has ? window.styleMask | NSWindowStyleMaskFullSizeContentView : window.styleMask & ~NSWindowStyleMaskFullSizeContentView;
  leaveRoom(window, false);
  hear(window);
}

export function startBar(page: QuadWindow): void {
  barPage = page;
  registerBarHost({
    // The page is being made: the window changes after it.
    shown: (on): void => {
      wants = on;
      if (asked) return;
      asked = true;
      NSOperationQueue.mainQueue.addOperationWithBlock(settle);
    },
    minimize: (): void => { barWindow()?.miniaturize(null); },
    toggleMaximize: (): void => { barWindow()?.performZoom(null); },
    close: (): void => { barWindow()?.performClose(null); },
  }, false);
}
