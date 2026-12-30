// Android: the window of the Activity. What the bars leave free comes back to the page as its new size.
import { activity } from "android:app";
import { Build_VERSION } from "android:android.os";
import { View, WindowInsets_Type, WindowInsetsController } from "android:android.view";

export type SystemBar = "status" | "navigation" | "all";

const STATUS = 1, NAVIGATION = 2;
function apply(which: SystemBar, on: boolean): void {
  const bits = which === "status" ? STATUS : which === "navigation" ? NAVIGATION : STATUS | NAVIGATION, window = activity.getWindow();
  if (window === null) return;
  // Before Android 11 they are marks of the window, where the host has its own: the dark icons, and the page behind the bars.
  if (Build_VERSION.SDK_INT < 30) {
    const view = window.getDecorView();
    if (view === null) return;
    const mine = ((bits & STATUS) === 0 ? 0 : View.SYSTEM_UI_FLAG_FULLSCREEN) | ((bits & NAVIGATION) === 0 ? 0 : View.SYSTEM_UI_FLAG_HIDE_NAVIGATION), was = view.getSystemUiVisibility();
    view.setSystemUiVisibility(on ? was & ~mine : was | mine | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    return;
  }
  const bars = window.getInsetsController();
  if (bars === null) return;
  const types = ((bits & STATUS) === 0 ? 0 : WindowInsets_Type.statusBars()) | ((bits & NAVIGATION) === 0 ? 0 : WindowInsets_Type.navigationBars());
  if (on) { bars.show(types); return; }
  bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
  bars.hide(types);
}

export const systemBars = {
  hide(which: SystemBar = "all"): void { apply(which, false); },
  show(which: SystemBar = "all"): void { apply(which, true); },
};
