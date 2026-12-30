// The bar of an app, one for every system: the strip is of the page, and the system has pieces of it (the buttons of a window, the clock of a
// phone). `AppBar` paints the whole strip and keeps what is in it out of those pieces. What moves the window, and what the pieces are, is of
// the host (`title-bar.ts` of each system): an app with no bar has none of it and its window has the one of the system.
import type { InlineStyle } from "./inline-style.ts";
import { jsx } from "./jsx.ts";
import type { UINode, UIPropChildren } from "./nodes.ts";
import { endWithOwner, signal, type Signal } from "./signals.ts";

export interface AppBarProps {
  id?: string;
  className?: string;
  style?: InlineStyle;
  // "bottom": the one of the tabs of a phone. Only the one at the top is the bar of a window. On a phone the color of each goes on behind what the system writes.
  side?: "top" | "bottom";
  children?: UIPropChildren;
}
export interface WindowControlsProps { className?: string }

/** What a system with windows does for the bar. */
export interface BarHost {
  // The page has a bar at the top now, or no longer has one. Called while the page is made: what it does to the window comes after.
  shown(on: boolean): void;
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
}
// Made by the first who asks: an app with no bar has none of it.
export interface BarState {
  host: BarHost | undefined;
  mounted: number;
  // px of the strip that the system has at each side, whether nobody else draws the buttons, and whether the window fills the screen.
  left: Signal<number>;
  right: Signal<number>;
  drawsControls: Signal<boolean>;
  fills: Signal<boolean>;
}
let barOfThisApp: BarState | undefined = undefined;
export function barOfApp(): BarState {
  let now = barOfThisApp;
  if (now === undefined) {
    now = { host: undefined, mounted: 0, left: signal(0), right: signal(0), drawsControls: signal(false), fills: signal(false) };
    barOfThisApp = now;
  }
  return now;
}

export function registerBarHost(host: BarHost, controls: boolean): void {
  const bar = barOfApp();
  bar.host = host;
  bar.drawsControls.set(controls);
}
export function setBarRoom(left: number, right: number): void {
  const bar = barOfApp();
  if (bar.left.get() !== left) bar.left.set(left);
  if (bar.right.get() !== right) bar.right.set(right);
}
export function setMaximized(on: boolean): void { const { fills } = barOfApp(); if (fills.get() !== on) fills.set(on); }

function heard(): void {}
function roomOf(px: number): UINode { return px > 0 ? jsx("div", { className: "ntui-bar-room", style: { width: px, flexShrink: 0 } }) : ""; }
/** The class of a bar that moves the window. */
export const BAR_CLASS = "ntui-app-bar", BOTTOM_CLASS = "ntui-bottom-bar";
export function AppBar(props: AppBarProps): UINode {
  const { id, className = "", style, side = "top", children } = props;
  if (side === "bottom") return jsx("nav", { id, className: BOTTOM_CLASS + " " + className, style, onLayout: heard, children });
  const bar = barOfApp();
  bar.mounted += 1;
  bar.host?.shown(true);
  endWithOwner((): void => {
    bar.mounted -= 1;
    if (bar.mounted === 0) bar.host?.shown(false);
  });
  // The page keeps where an element is only when it hears something, and the host has to find this one.
  return jsx("header", { id, className: BAR_CLASS + " " + className, style, onLayout: heard, children: [roomOf(bar.left.get()), children, roomOf(bar.right.get())] });
}

export const MINIMIZE_CLASS = "ntui-window-minimize", MAXIMIZE_CLASS = "ntui-window-maximize", CLOSE_CLASS = "ntui-window-close";
// The host does what each one says, as with the buttons of the system: over a modal too.
function windowButton(name: string, line: string): UINode {
  return jsx("button", {
    type: "button", tabIndex: -1, className: "ntui-window-control " + name,
    children: jsx("svg", { width: 10, height: 10, viewBox: "0 0 10 10", children: jsx("path", { d: line, fill: "none", stroke: "currentColor", strokeWidth: 1 }) }),
  });
}
/** Minimize, maximize and close, where the system draws none. */
export function WindowControls(props: WindowControlsProps): UINode {
  const { drawsControls, fills } = barOfApp();
  if (!drawsControls.get()) return "";
  const full = fills.get();
  return jsx("div", {
    className: "ntui-window-controls " + (props.className ?? ""), children: [
      windowButton(MINIMIZE_CLASS, "M0 5.5H10"),
      windowButton(MAXIMIZE_CLASS, full ? "M.5 2.5H7.5V9.5H.5ZM2.5 2.5V.5H9.5V7.5H7.5" : "M.5 .5H9.5V9.5H.5Z"),
      windowButton(CLOSE_CLASS, "M0 0L10 10M10 0L0 10"),
    ],
  });
}
