// `Tabs`: the screens of a layout with a bar to change between them. Each stays as it was left, with its own pages behind it.
import type { InlineStyle } from "./inline-style.ts";
import { jsx } from "./jsx.ts";
import type { UINode, UIPropChildren } from "./nodes.ts";
import { PanesHeader, PanesShown, listedIn, panesIn, type Panes } from "./route-panes.ts";
import { ScreenOf, StackProtectedOf, type StackScreen, type StackScreens, type TabsScreenOptions } from "./router.ts";

// Without a name, the options are of the page that says them.
export interface TabsScreenProps { name?: string; options?: TabsScreenOptions }
export interface TabsProps {
  screenOptions?: TabsScreenOptions;
  tabBarPosition?: "bottom" | "top" | "left" | "right";
  tabBarStyle?: InlineStyle;
  children?: UIPropChildren;
}

const FLOW = { bottom: "column", top: "column-reverse", right: "row", left: "row-reverse" } as const;
export function Tabs(props?: TabsProps | null): UINode {
  const base = props?.screenOptions ?? {}, own = panesIn(props?.children, base);
  if (own === undefined) return "";
  const { panes, stack } = own;
  const position = props?.tabBarPosition ?? "bottom", beside = position === "left" || position === "right";
  return jsx("div", {
    className: "ntui-tabs", style: { display: panes.hidden.get() ? "none" : "flex", flexDirection: FLOW[position], height: "100vh", overflow: "hidden" }, children: [
      jsx("div", { className: "ntui-tabs-page", style: { display: "flex", flexDirection: "column", flex: 1, minWidth: 0, minHeight: 0 }, children: [jsx(PanesHeader, { panes, stack }), jsx(PanesShown, { panes })] }),
      jsx(TabBar, { stack, base, panes, beside, style: props?.tabBarStyle }),
    ],
  });
}
interface TabBarProps { stack: StackScreens; base: TabsScreenOptions; panes: Panes; beside: boolean; style: InlineStyle | undefined }
function TabBar({ stack, base, panes, beside, style }: TabBarProps): UINode {
  const now = panes.active.get(), screens = listedIn(stack), first = screens[0]?.name ?? "";
  return jsx("div", {
    className: "ntui-tab-bar", style: { display: "flex", flexDirection: beside ? "column" : "row", flexShrink: 0, ...style },
    children: screens.map((one) => tabOf(one, base, one.name === now, () => panes.choose(one.name, first))),
  });
}
function tabOf(screen: StackScreen, base: TabsScreenOptions, focused: boolean, choose: () => void): UINode {
  const own: TabsScreenOptions = { ...base, ...screen.options }, color = focused ? own.tabBarActiveTintColor ?? "#007aff" : own.tabBarInactiveTintColor ?? "#8e8e93";
  return jsx("div", {
    className: focused ? "ntui-tab ntui-tab-on" : "ntui-tab", onPress: choose, style: { display: "flex", flexDirection: "column", alignItems: "center", flex: 1, color }, children: [
      own.tabBarIcon?.({ focused, color, size: 24 }) ?? "",
      jsx("div", { className: "ntui-tab-label", children: own.tabBarLabel ?? own.title ?? screen.name }),
      own.tabBarBadge === undefined ? "" : jsx("div", { className: "ntui-tab-badge", children: String(own.tabBarBadge) }),
    ],
  }, screen.name);
}
const TabsScreenOf: (props: TabsScreenProps) => UINode = ScreenOf;
Tabs.Screen = TabsScreenOf;
Tabs.Protected = StackProtectedOf;
