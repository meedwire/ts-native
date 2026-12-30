// iOS: the window asks this at each frame (`ts-native-ui-ios/window`). The gesture line is a wish: the system hides it when nobody touches the screen.
import { hideBars } from "./hidden-bars.ts";

export type SystemBar = "status" | "navigation" | "all";

export const systemBars = {
  hide(which: SystemBar = "all"): void { hideBars(which !== "navigation", which !== "status", true); },
  show(which: SystemBar = "all"): void { hideBars(which !== "navigation", which !== "status", false); },
};
