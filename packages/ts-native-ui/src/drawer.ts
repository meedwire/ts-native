// `Drawer`: the screens of a layout with a list, at a side, to change between them. Each stays as it was left, as those of `Tabs`.
import type { InlineStyle } from "./inline-style.ts";
import { jsx } from "./jsx.ts";
import type { UINode, UIPropChildren } from "./nodes.ts";
import { PanesHeader, PanesShown, listedIn, panesIn, type Panes } from "./route-panes.ts";
import { ScreenOf, StackProtectedOf, type DrawerScreenOptions, type StackScreen, type StackScreens } from "./router.ts";

// Without a name, the options are of the page that says them.
export interface DrawerScreenProps { name?: string; options?: DrawerScreenOptions }
export interface DrawerProps {
  screenOptions?: DrawerScreenOptions;
  // "permanent": the list is always there, beside the page.
  drawerType?: "front" | "permanent";
  drawerPosition?: "left" | "right";
  drawerStyle?: InlineStyle;
  children?: UIPropChildren;
}

// The one that ran last: the inner one, when one is in another.
let shown: Panes | undefined;
export function openDrawer(): void { shown?.listed.set(true); }
export function closeDrawer(): void { shown?.listed.set(false); }
export function toggleDrawer(): void { shown?.listed.set(!shown.listed.get()); }

const menu = (): UINode => jsx("div", { className: "ntui-drawer-menu", style: { width: 40, fontSize: 22, textAlign: "center" }, onPress: openDrawer, children: "\u2630" });
export function Drawer(props?: DrawerProps | null): UINode {
  const beside = props?.drawerType === "permanent", right = props?.drawerPosition === "right";
  // With no header there is nothing to open the list with.
  const base: DrawerScreenOptions = { headerShown: true, headerLeft: beside ? undefined : menu, ...props?.screenOptions }, own = panesIn(props?.children, base);
  if (own === undefined) return "";
  const { panes, stack } = own, style: InlineStyle = { display: "flex", flexDirection: "column", overflow: "auto", ...props?.drawerStyle }, list = { stack, base, panes, style };
  shown = panes;
  return jsx("div", {
    className: "ntui-drawer", style: { display: panes.hidden.get() ? "none" : "flex", flexDirection: right ? "row" : "row-reverse", height: "100vh", overflow: "hidden" }, children: [
      jsx("div", { className: "ntui-drawer-page", style: { display: "flex", flexDirection: "column", flex: 1, minWidth: 0, minHeight: 0 }, children: [jsx(PanesHeader, { panes, stack }), jsx(PanesShown, { panes })] }),
      beside ? jsx(DrawerList, list) : jsx(DrawerOver, { ...list, right }),
    ],
  });
}

interface DrawerListProps { stack: StackScreens; base: DrawerScreenOptions; panes: Panes; style: InlineStyle }
function DrawerOver({ stack, base, panes, style, right }: DrawerListProps & { right: boolean }): UINode {
  if (!panes.listed.get()) return "";
  const moves = right ? "ntui-moves-slide_from_right" : "ntui-moves-slide_from_left";
  return jsx("dialog", {
    open: true, modal: true, closedBy: "any", onClose: (): void => panes.listed.set(false), className: "ntui-drawer-over " + moves, leaveClassName: moves + "-out",
    style: { height: "100%", maxHeight: "100%", margin: 0, marginLeft: right ? "auto" : 0, padding: 0, borderWidth: 0 }, children: jsx(DrawerList, { stack, base, panes, style: { height: "100%", ...style } }),
  });
}
function DrawerList({ stack, base, panes, style }: DrawerListProps): UINode {
  const now = panes.active.get(), screens = listedIn(stack), first = screens[0]?.name ?? "";
  return jsx("div", { className: "ntui-drawer-list", style, children: screens.map((one) => itemOf(one, base, one.name === now, () => { panes.listed.set(false); panes.choose(one.name, first); })) });
}
function itemOf(screen: StackScreen, base: DrawerScreenOptions, focused: boolean, choose: () => void): UINode {
  const own: DrawerScreenOptions = { ...base, ...screen.options }, color = focused ? own.drawerActiveTintColor ?? "#007aff" : own.drawerInactiveTintColor ?? "#444";
  return jsx("div", {
    className: focused ? "ntui-drawer-item ntui-drawer-on" : "ntui-drawer-item", onPress: choose, style: { display: "flex", alignItems: "center", flexShrink: 0, color },
    children: [own.drawerIcon?.({ focused, color, size: 24 }) ?? "", jsx("div", { className: "ntui-drawer-label", children: own.drawerLabel ?? own.title ?? screen.name })],
  }, screen.name);
}
const DrawerScreenOf: (props: DrawerScreenProps) => UINode = ScreenOf;
Drawer.Screen = DrawerScreenOf;
Drawer.Protected = StackProtectedOf;
