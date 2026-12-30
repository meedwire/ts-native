// The bars that a phone draws over the window of the app: the clock above and the buttons, or the gesture line, below. Each file is of one
// system, and the compiler takes the one of the target; this one is of the systems with windows, that have none.

/** "status": the one with the clock. "navigation": the buttons of Android, or the gesture line. "all": both. */
export type SystemBar = "status" | "navigation" | "all";

/** Hidden, the page takes their place, and the person has them back for a moment by sliding a finger from the edge. */
export const systemBars = {
  hide(_which: SystemBar = "all"): void {},
  show(_which: SystemBar = "all"): void {},
};
