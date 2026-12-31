// The bar of the system painted as `<AppBar system>` says (`ts-native-ui-gpu/system-bar`). The window goes on being the one of the system.
// Windows 11 takes any color. Windows 10 has a light bar and a dark one, and gets the one that goes with the color. Only an app with that has this.
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import type { QuadWindow } from "@meedwire/ts-native-ui-gpu/quad-window";
import { watchSystemBar } from "@meedwire/ts-native-ui-gpu/system-bar";
import { panes, wideText } from "./window.ts";

const systemBarUser = foreign.lib("user32");
const systemBarName = systemBarUser.fn<(window: ptr, title: ptr) => i32>("SetWindowTextW");
const systemBarNamed = systemBarUser.fn<(window: ptr, out: ptr, room: i32) => i32>("GetWindowTextW");
const systemBarSet = foreign.lib("dwmapi").fn<(window: ptr, what: u32, value: ptr, bytes: u32) => i32>("DwmSetWindowAttribute");
// DWMWA_USE_IMMERSIVE_DARK_MODE, and its number before Windows 10 2004. DWMWA_CAPTION_COLOR and DWMWA_TEXT_COLOR are of Windows 11.
const DARK = 20, DARK_BEFORE = 19, CAPTION = 35, TEXT = 36, OF_THE_SYSTEM = 0xffffffff;
const R_VALUE = 0, R_NAME = 8, NAME_ROOM = 512;
let systemBarRoom = 0;

function setBar(window: number, what: number, value: number): boolean {
  mem.writeU32(systemBarRoom, R_VALUE, value);
  return systemBarSet(window, what, systemBarRoom + R_VALUE, 4) === 0;
}
export function startSystemBar(page: QuadWindow): void {
  watchSystemBar(page, ({ color, light, title }): void => {
    const window = panes[0]?.handle ?? 0;
    if (window === 0) return;
    if (systemBarRoom === 0) {
      systemBarRoom = reserveRegion(R_NAME + NAME_ROOM * 2);
      // What it was called before the app said it.
      systemBarNamed(window, systemBarRoom + R_NAME, NAME_ROOM);
    }
    systemBarName(window, title === undefined ? systemBarRoom + R_NAME : wideText(title));
    const painted = color >= 0, dark = painted && !light ? 1 : 0;
    if (!setBar(window, DARK, dark)) setBar(window, DARK_BEFORE, dark);
    // A color of Windows has the red first.
    setBar(window, CAPTION, painted ? ((color & 255) << 16) | (color & 0xff00) | (color >> 16) : OF_THE_SYSTEM);
    setBar(window, TEXT, !painted ? OF_THE_SYSTEM : light ? 0 : 0xffffff);
  });
}
