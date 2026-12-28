// macOS: the application is active while one of its windows or its menu has the keyboard.
import { setTimeout } from "native:timers";
import { NSApplication, NSApplicationDidBecomeActiveNotification, NSApplicationDidResignActiveNotification } from "apple:AppKit";
import { NSNotificationCenter } from "apple:Foundation";
import { activityState, type ActivityState } from "./activity-state.ts";

let state: ActivityState | undefined;

function watch(): ActivityState {
  const made = activityState(NSApplication.sharedApplication.active);
  const hear = (name: string, active: boolean): void => {
    NSNotificationCenter.defaultCenter.addObserverForNameObjectQueueUsingBlock(name, null, null, (_notification): void => {
      made.tell(active);
      // A call of the system by itself does not wake the page; a timer does.
      setTimeout((): void => {}, 0);
    });
  };
  hear(NSApplicationDidBecomeActiveNotification, true);
  hear(NSApplicationDidResignActiveNotification, false);
  return made;
}
function watched(): ActivityState {
  const made = state ?? watch();
  state = made;
  return made;
}

export function isActive(): boolean { return watched().isActive(); }
export function onActiveChange(listener: (active: boolean) => void): () => void { return watched().onChange(listener); }
