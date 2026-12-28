// Android: the Activity between `onResume` and `onPause`, which the Application tells.
import { setTimeout } from "native:timers";
import { activity } from "android:app";
import { ActivityManager, ActivityManager_RunningAppProcessInfo, Application_ActivityLifecycleCallbacks } from "android:android.app";
import { activityState, type ActivityState } from "./activity-state.ts";

let state: ActivityState | undefined;

function watch(): ActivityState {
  const process = new ActivityManager_RunningAppProcessInfo();
  ActivityManager.getMyMemoryState(process);
  const made = activityState(process.importance === ActivityManager_RunningAppProcessInfo.IMPORTANCE_FOREGROUND);
  const tell = (active: boolean): void => {
    made.tell(active);
    // A call of the system by itself does not wake the page; a timer does.
    setTimeout((): void => {}, 0);
  };
  const application = activity.getApplication();
  if (application === null) throw new Error("native-app: the Activity has no Application");
  application.registerActivityLifecycleCallbacks(Application_ActivityLifecycleCallbacks.implement({
    onActivityCreated: (_activity, _saved): void => {},
    onActivityStarted: (_activity): void => {},
    onActivityResumed: (_activity): void => tell(true),
    onActivityPaused: (_activity): void => tell(false),
    onActivityStopped: (_activity): void => {},
    onActivitySaveInstanceState: (_activity, _out): void => {},
    onActivityDestroyed: (_activity): void => {},
  }));
  return made;
}
function watched(): ActivityState {
  const made = state ?? watch();
  state = made;
  return made;
}

export function isActive(): boolean { return watched().isActive(); }
export function onActiveChange(listener: (active: boolean) => void): () => void { return watched().onChange(listener); }
