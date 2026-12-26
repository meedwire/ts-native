// If the person can see the app. It is `false` while its window is closed to the menu bar, covered or minimized: what only serves the eyes
// (a clock, a countdown) stops then, and comes back up to date. A host that does not say it leaves it `true`.
import { signal } from "./signals.ts";

const visible = signal(true);

export function isAppVisible(): boolean { return visible.get(); }
export function __ntui_set_visible(now: boolean): void { visible.set(now); }
