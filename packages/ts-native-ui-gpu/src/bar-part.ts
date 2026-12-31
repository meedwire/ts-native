// What of the bar of the app (`ts-native-ui/app-bar`) is at a point of its window: only for the hosts of an app that has one.
import { BAR_CLASS, CLOSE_CLASS, MAXIMIZE_CLASS, MINIMIZE_CLASS } from "@meedwire/ts-native-ui/app-bar";
import type { UIElement } from "@meedwire/ts-native-ui";
import { nodeAt } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import type { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { PX } from "@meedwire/ts-native-ui-engine/box-tree/tables";

/** Nothing of the bar, or something in it that is of the page. */
export const PART_PAGE = 0;
/** Where the window is taken to be moved. */
export const PART_MOVE = 1, PART_MINIMIZE = 2, PART_MAXIMIZE = 3, PART_CLOSE = 4;

function hasClassName(e: UIElement, name: string): boolean { return (" " + e.className + " ").includes(" " + name + " "); }
function takesPress(e: UIElement): boolean {
  const { tagName, props } = e;
  return tagName === "button" || tagName === "a" || tagName === "input" || tagName === "textarea" || tagName === "select" || tagName === "label" || tagName === "summary"
    || props.onClick !== undefined || props.onPress !== undefined || props.onPointerDown !== undefined || props.tabIndex !== undefined;
}
// The node at a point as if no modal were open, 0 when the modal itself is there.
function behindModal(screen: Screen, x: number, y: number): number {
  const node = screen.at(x, y);
  return screen.modals.beside ? nodeAt(screen.root, Math.floor(x * PX), Math.floor(y * PX), screen.scale, 0) : screen.modals.top === undefined ? node : 0;
}
/** X and Y in px of the page. */
export function barPartAt(screen: Screen, x: number, y: number): number {
  const node = behindModal(screen, x, y);
  for (let place = screen.holderOf(node); place !== undefined; place = screen.above(place)) {
    const e = place.element;
    if (e === undefined) continue;
    if (hasClassName(e, MINIMIZE_CLASS)) return PART_MINIMIZE;
    if (hasClassName(e, MAXIMIZE_CLASS)) return PART_MAXIMIZE;
    if (hasClassName(e, CLOSE_CLASS)) return PART_CLOSE;
    if (hasClassName(e, BAR_CLASS)) return PART_MOVE;
    if (takesPress(e)) return PART_PAGE;
  }
  return PART_PAGE;
}
