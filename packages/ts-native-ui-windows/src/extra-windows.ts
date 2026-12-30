// The windows an app on Windows opens besides the first (`ts-native-ui-gpu/quad-windows`). Only an app that opens windows has this.
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { mem } from "native:mem";
import type { QuadWindow } from "@meedwire/ts-native-ui-gpu/quad-window";
import { enterWindow, extraWindows, frameOfWindow, isLate, settleWindows, startWindows, type ExtraWindow } from "@meedwire/ts-native-ui-gpu/quad-windows";
import { Pane, keepPanes, makeWindow, panes, showPane } from "./window.ts";

const extraUser = foreign.lib("user32");
const extraFront = extraUser.fn<(window: ptr) => i32>("SetForegroundWindow");
const extraShow = extraUser.fn<(window: ptr, how: i32) => i32>("ShowWindow");
const extraDestroy = extraUser.fn<(window: ptr) => i32>("DestroyWindow");
const extraSmall = extraUser.fn<(window: ptr) => i32>("IsIconic");
const extraFrame = extraUser.fn<(rect: ptr, style: u32, menu: i32, extra: u32, dpi: u32) => i32>("AdjustWindowRectExForDpi");
const extraDpi = extraUser.fn<(window: ptr) => u32>("GetDpiForWindow");
const EXTRA_WIDTH = 800, EXTRA_HEIGHT = 600, STEP = 28;

interface Shown { pane: Pane; extra: ExtraWindow }
const shownExtras: Shown[] = [];
let extraRect = 0, wanted = false;

function openExtraWindow(extra: ExtraWindow): void {
  const { title, width, height } = extra.opened.options, first = panes[0];
  if (first === undefined) return;
  const dpi = extraDpi(first.handle), scale = dpi / 96;
  if (extraRect === 0) extraRect = reserveRegion(16);
  mem.fill(extraRect, 0, 16);
  mem.writeI32(extraRect, 8, Math.round((width ?? EXTRA_WIDTH) * scale));
  mem.writeI32(extraRect, 12, Math.round((height ?? EXTRA_HEIGHT) * scale));
  extraFrame(extraRect, 0x02cf0000, 0, 0, dpi);
  const across = mem.readI32(extraRect, 8) - mem.readI32(extraRect, 0), along = mem.readI32(extraRect, 12) - mem.readI32(extraRect, 4);
  const handle = makeWindow(title ?? "", across, along, Math.round(extraWindows.length * STEP * scale));
  const pane = new Pane(extra.page, handle, (ms, us) => frameOfWindow(extra, ms + us / 1000));
  shownExtras.push({ pane, extra });
  // Nothing to draw in: it closes as if the person had closed it.
  if (handle === 0 || !extra.page.attach(handle, false)) { extra.opened.close(); return; }
  const before = enterWindow(extra);
  showPane(pane);
  enterWindow(before);
  extraFront(handle);
}

/** Lets the app open windows. JOBS as in `runWindow`. */
export function openWindows(page: QuadWindow, jobs: () => void): void {
  startWindows(page, {
    soon: (): void => { wanted = true; },
    open: openExtraWindow,
    close: (extra): void => {
      const at = shownExtras.findIndex((one) => one.extra === extra), found = shownExtras[at];
      if (found === undefined) return;
      shownExtras.splice(at, 1);
      panes.splice(panes.indexOf(found.pane), 1);
      extraDestroy(found.pane.handle);
    },
    focus: (extra): void => {
      const found = shownExtras.find((one) => one.extra === extra);
      if (found === undefined) return;
      if (extraSmall(found.pane.handle) !== 0) extraShow(found.pane.handle, 9);
      extraFront(found.pane.handle);
    },
  }, jobs);
  const paneOf = (extra: ExtraWindow | undefined): Pane => shownExtras.find((one) => one.extra === extra)?.pane ?? panes[0]!;
  keepPanes({
    enter: (next): Pane => paneOf(enterWindow(shownExtras.find((one) => one.pane === next)?.extra)),
    closes: (pane): void => shownExtras.find((one) => one.pane === pane)?.extra.opened.close(),
    settle: (): void => {
      if (!wanted) return;
      wanted = false;
      settleWindows();
    },
    look: (): boolean => {
      for (const one of panes) if (isLate(one.page)) one.askFrame();
      return wanted;
    },
  });
}
