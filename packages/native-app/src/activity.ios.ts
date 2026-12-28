// iOS: the application is active while the person touches it: a call, the list of apps and the Control Center take it out of the front.
import { setTimeout } from "native:timers";
import { NSNotificationCenter } from "apple:Foundation";
import { UIApplication, UIApplicationDidBecomeActiveNotification, UIApplicationStateActive, UIApplicationWillResignActiveNotification } from "apple:UIKit";
import { activityState, type ActivityState } from "./activity-state.ts";

let state: ActivityState | undefined;

function watch(): ActivityState {
  // Asked before the application is there, it is being opened.
  const application = UIApplication.sharedApplication, made = activityState(application === null || application.applicationState === UIApplicationStateActive);
  const hear = (name: string, active: boolean): void => {
    NSNotificationCenter.defaultCenter.addObserverForNameObjectQueueUsingBlock(name, null, null, (_notification): void => {
      made.tell(active);
      // A call of the system by itself does not wake the page; a timer does.
      setTimeout((): void => {}, 0);
    });
  };
  hear(UIApplicationDidBecomeActiveNotification, true);
  hear(UIApplicationWillResignActiveNotification, false);
  return made;
}
function watched(): ActivityState {
  const made = state ?? watch();
  state = made;
  return made;
}

export function isActive(): boolean { return watched().isActive(); }
export function onActiveChange(listener: (active: boolean) => void): () => void { return watched().onChange(listener); }
