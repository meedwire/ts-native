// The address of the page that shows, those behind it, and what moves between them. Which page an address has is of the engine
// (`box-tree/routes.tsx`), told by `registerNavigationCallback`.
import type { Href, LinkHref } from "./app-routes.ts";
import { Map } from "native:map";
import "native:string";
import type { InlineStyle } from "./inline-style.ts";
import type { UIEventHandler, UILayoutEventHandler, UIPointerEvent, UIScrollEventHandler } from "./events.ts";
import { jsx, jsxComponent } from "./jsx.ts";
import { childrenOf, isComponentNode, isFragment, oneNode, type UIComponent, type UIComponentNode, type UINode, type UIPropChildren } from "./nodes.ts";
import type { Panes } from "./route-panes.ts";
import { hasChangedWatchers, runReactiveTransaction, signal, type Signal } from "./signals.ts";

export type Pathname = string;
// The open parts of an address (`/orders/[id]`) and what comes after its `?`, each by the name it has there. Of one name in both, the part.
export type RouterParams = Record<string, string | undefined>;
export interface RouterState {
  readonly pathname: Pathname;
  readonly stack: readonly Pathname[];
  readonly canGoBack: boolean;
  readonly params: RouterParams;
  readonly segments: readonly string[];
}
export interface Router {
  push(pathname: Href): void;
  replace(pathname: Href): void;
  back(): void;
  canGoBack(): boolean;
  navigate(pathname: Href): void;
  // Back to that page if it is behind this one, and in its place if it is not.
  dismissTo(pathname: Href): void;
  // Back to the first page.
  dismissAll(): void;
  // The pages are in the program already: there is nothing to load before going to one.
  preload(pathname: Href): void;
}
export interface UseRouterState extends Router {
  readonly pathname: Pathname;
  readonly stack: readonly Pathname[];
  readonly params: RouterParams;
  readonly segments: readonly string[];
}
export interface LinkProps {
  href: LinkHref;
  replace?: boolean;
  preload?: boolean;
  children?: UIPropChildren;
  onClick?: UIEventHandler;
  onPress?: UIEventHandler;
  onScroll?: UIScrollEventHandler;
  onLayout?: UILayoutEventHandler;
  target?: string;
  rel?: string;
  id?: string;
  className?: string;
}
export interface SlotProps { children?: UIPropChildren }
export type StackAnimation = "default" | "none" | "fade" | "slide_from_bottom" | "slide_from_right" | "slide_from_left";
export interface StackScreenOptions {
  title?: string;
  headerShown?: boolean;
  // "modal" opens the screen over the page, and "transparentModal" with the page still seen behind it. "window" opens it in a window of its own,
  // WIDTH x HEIGHT px, where the system has more than one: on a phone it is a page as any other.
  presentation?: "card" | "modal" | "transparentModal" | "window";
  // How it comes and goes: a modal from the bottom, and a page with no movement, when it does not say.
  animation?: StackAnimation;
  width?: number;
  height?: number;
  // In the header: in place of what goes back, and at its other end.
  headerLeft?: (props: HeaderButtonProps) => UINode;
  headerRight?: (props: HeaderButtonProps) => UINode;
  // Of what is under the header, in a Stack with `animation`.
  contentStyle?: InlineStyle;
}
export interface HeaderButtonProps { canGoBack: boolean }
export interface TabIconProps { focused: boolean; color: string; size: number }
export interface TabsScreenOptions extends StackScreenOptions {
  // In place of the title, in the bar.
  tabBarLabel?: string;
  tabBarIcon?: (props: TabIconProps) => UINode;
  tabBarBadge?: string | number;
  tabBarActiveTintColor?: string;
  tabBarInactiveTintColor?: string;
  // null: there is such a screen, but not in the bar.
  href?: null;
}
export interface DrawerScreenOptions extends StackScreenOptions {
  // In place of the title, in the list.
  drawerLabel?: string;
  drawerIcon?: (props: TabIconProps) => UINode;
  drawerActiveTintColor?: string;
  drawerInactiveTintColor?: string;
  href?: null;
}
export interface ScreenOptions extends TabsScreenOptions, DrawerScreenOptions {}
// In a layout, `name` is the file or the folder of the screen, from the folder of the layout. In a page there is no name: the options are of the page.
export interface StackScreenProps { name?: string; options?: StackScreenOptions }
export interface StackProtectedProps { guard: boolean; children?: UIPropChildren }
export interface StackProps extends SlotProps { screenOptions?: StackScreenOptions }
// The layouts and the page of the address it was last told. AT: its place among those behind it.
export interface RouteLine { show(path: Pathname, at: number, params: RouterParams): void; outlet(): UINode }
// What the engine knows of the pages. A layout goes by its number, and a screen by its name in it; "" is none.
export interface RouteHost {
  // The layout that is running.
  layout(): number;
  // Whether it is around the page of PATH, the one of now: one that is not does not run, so what it says of its screens is old.
  isShown(layout: number, path: Pathname): boolean;
  outlet(): UINode;
  screenOf(path: Pathname, layout: number): string;
  addressOf(layout: number, name: string): Pathname;
  // The closest one of COMPONENT around what is running, and if something is.
  around(component: UIComponent<never>): UIComponentNode | undefined;
  isRunning(): boolean;
  // For what shows an address apart from the page: from the layout inside of LAYOUT on, or all of them for -1.
  // HOLDER has the history.
  line(layout: number, own: Route): RouteLine;
  // Whether the layout that is running has none around it.
  isOuter(): boolean;
  // What keeps the screens of the layout that is running, from when it first ran.
  panes(make: (layout: number, holder: Route) => Panes): Panes;
  // The names of all the screens of a layout.
  screensOf(layout: number): string[];
  // What is in the open parts of an address.
  paramsOf(path: Pathname, named: Map<string, string>): void;
}

// Where a window is: its pages, one over the other, and the one that shows.
export class Route {
  at = 0;
  stack: Pathname[] = ["/"];
  path: Signal<Pathname> = signal("/");
  params: Signal<RouterParams> = signal({});
  segments: Signal<string[]> = signal([]);
  // What the page of now says of itself, and the same for who is not to run again because of it.
  options: Signal<StackScreenOptions | undefined> = signal(undefined);
  told: StackScreenOptions | undefined = undefined;
  // The address, for who is not to run again because of it.
  now: Pathname = "/";
  // Of a tab: who has its history, and where in it its addresses start.
  holder: Route | undefined = undefined;
  start = 0;
  // Of one that is not the page of the app: how its first page is left, and what moves in it.
  leave: (() => void) | undefined = undefined;
  moves: Router | undefined = undefined;
  // Of one that is not the page of the app: where it shows.
  line: RouteLine | undefined = undefined;
  // Of a modal: what it is over.
  under: Route | undefined = undefined;
}
// What opens addresses out of the page of the app (`route-windows.ts`). Only an app that has them has it.
export interface RouteOpener {
  // Whether the address went there. INSTEAD: in the place of the page of now.
  takes(next: Pathname, instead: boolean): boolean;
  // Closes what shows a page that a guard closed.
  leaveClosed(): void;
}
const openers: RouteOpener[] = [];
export function registerRouteOpener(own: RouteOpener): void { openers.push(own); }
function isTaken(next: Pathname, instead: boolean): boolean { return openers.some((one) => one.takes(next, instead)); }
export const mainRoute = new Route();
// Of the window that what is running is of.
let route = mainRoute;
export function atWork(): Route { return route; }
// That of the page that is running, which may be behind a modal, or the one at work when none is.
let findRoute: (() => Route | undefined) | undefined = undefined;
export function registerRouteFinder(own: () => Route | undefined): void { findRoute = own; }
function routeHere(): Route { return findRoute?.() ?? route; }
function historyHere(): Route { const own = routeHere(); return own.holder ?? own; }
/** Returns the one before. */
export function enterRoute(next: Route): Route { const before = route; route = next; return before; }
let routeRedirect = "";
// The pages of a Stack as cards that move (`route-cards.ts`). HELD: what stays under the one that shows, with its key. SHOWNKEY: "" for a page,
// that is another one at each address. SEEN: what it showed last. COVERED: the one that shows is all over the other.
export interface CardsOf {
  stack: StackScreens; route: Route; held: UINode | undefined; heldKey: string; shown: UINode; shownKey: string;
  seen: { key: string; at: number; way: string; name: string }; covered: () => void;
}
export interface RouteCards { moves(stack: StackScreens, name: string): boolean; show(own: CardsOf): UINode }
let cards: RouteCards | undefined;
export function registerRouteCards(own: RouteCards): void { cards = own; }
/** Those of the Stack of LAYOUT, if its pages move. */
export function cardsIn(layout: number): { stack: StackScreens; cards: RouteCards } | undefined {
  const stack = cards === undefined ? undefined : stacks.find((one) => one.layout === layout);
  return cards !== undefined && stack?.moves === true ? { stack, cards } : undefined;
}
let routeChanged: ((pathname: Pathname, params: RouterParams) => void) | undefined;

// Where the page of `/` is. An app that starts at `/` starts there, with nothing behind it.
export function __ntui_set_root_redirect(target: Pathname): void {
  routeRedirect = target;
  if (pathOnly(mainRoute.path.get()) === "/") openPath(mainRoute.path.get(), true);
}
// Told of every address that comes to show, before the page is.
export function registerNavigationCallback(callback: (pathname: Pathname, params: RouterParams) => void): void { routeChanged = callback; }

export function pathOnly(pathname: string): string {
  const query = pathname.indexOf("?"), hash = pathname.indexOf("#"), end = query < 0 ? hash : hash < 0 || query < hash ? query : hash;
  return end < 0 ? pathname : pathname.slice(0, end);
}
// `.` and `..`, as in an address of the web: nothing is above the first folder.
function withoutDots(path: string): string {
  if (path.indexOf("/.") < 0) return path;
  const kept: string[] = [];
  for (const part of path.slice(1).split("/")) {
    if (part === "..") kept.pop();
    else if (part !== ".") kept.push(part);
  }
  return "/" + kept.join("/");
}
function cleanPath(pathname: string): Pathname {
  const trimmed = pathname.trim(), whole = trimmed.startsWith("/") ? trimmed : "/" + trimmed;
  let path = pathOnly(whole);
  const rest = whole.slice(path.length);
  path = withoutDots(path);
  while (path.length > 1 && path.endsWith("/")) path = path.slice(0, path.length - 1);
  return (path === "/" && routeRedirect !== "" ? routeRedirect : path) + rest;
}
// As it was before it was put in an address. What is not well written stays as it is: anyone may write one, and a link that is wrong closes no app.
function decoded(text: string): string {
  if (text.indexOf("%") < 0) return text;
  try { return decodeURIComponent(text); } catch { return text; }
}
export function setRouteParam(named: Map<string, string>, name: string, value: string): void { named.set(name, decoded(value)); }
function sameParams(a: RouterParams, b: RouterParams): boolean {
  const own = Object.entries(a), others = Object.entries(b);
  return own.length === others.length && own.every(([name, value]) => others.some((one) => one[0] === name && one[1] === value));
}
function paramsAfter(pathname: Pathname): Map<string, string> {
  const named = new Map<string, string>(), start = pathname.indexOf("?");
  if (start < 0) return named;
  const hash = pathname.indexOf("#", start);
  for (const part of pathname.slice(start + 1, hash < 0 ? pathname.length : hash).split("&")) {
    if (part === "") continue;
    const spaced = part.split("+").join(" "), equal = spaced.indexOf("=");
    setRouteParam(named, decoded(equal < 0 ? spaced : spaced.slice(0, equal)), equal < 0 ? "" : spaced.slice(equal + 1));
  }
  return named;
}
/** Puts an address in the route at work, without a step in its history. */
export function goTo(pathname: Pathname): void {
  runReactiveTransaction((): void => {
    const path = pathOnly(pathname), named = paramsAfter(pathname);
    host?.paramsOf(path, named);
    const params: RouterParams = Object.fromEntries([...named]);
    if (route !== mainRoute) route.line?.show(path, route.at, params); else routeChanged?.(path, params);
    tellRoute(route, pathname, params);
  });
}
/** Only what is another tells who read it. */
export function tellRoute(own: Route, pathname: Pathname, params: RouterParams): void {
  if (own.told !== undefined && own.now !== pathname) tellOptions(own, undefined);
  own.now = pathname;
  own.path.set(pathname);
  const segments = pathOnly(pathname).split("/").filter((part) => part !== "");
  if (segments.join("/") !== own.segments.get().join("/")) own.segments.set(segments);
  if (!sameParams(own.params.get(), params)) own.params.set(params);
}

export function usePathname(): Pathname { return pathOnly(routeHere().path.get()); }
export function useLocalSearchParams(): RouterParams { return routeHere().params.get(); }
export function useParams(): RouterParams { return routeHere().params.get(); }
export function useSegments(): string[] { return routeHere().segments.get(); }
// The first page of a window of its own goes back to where it was opened: the window closes.
export function canGoBack(): boolean { const own = historyHere(); return own.at > 0 || own.leave !== undefined; }
export function getRouterState(): RouterState {
  const own = historyHere();
  return { pathname: usePathname(), stack: own.stack.slice(0, own.at + 1), canGoBack: canGoBack(), params: useParams(), segments: useSegments() };
}
export function useRouter(): UseRouterState {
  const { pathname, stack, params, segments } = getRouterState(), own = historyHere().moves ?? router;
  return {
    pathname, stack, params, segments, push: own.push, replace: own.replace, back: own.back, canGoBack: own.canGoBack, navigate: own.navigate,
    dismissTo: own.dismissTo, dismissAll: own.dismissAll, preload,
  };
}

export function isInternalHref(href: string): boolean {
  const address = href.trim();
  if (address === "" || address.startsWith("//")) return false;
  for (const outside of ["http://", "https://", "mailto:", "tel:", "javascript:", "sms:"]) if (address.startsWith(outside)) return false;
  return true;
}
export function resolveLinkPathname(href: string, from: Pathname = usePathname()): Pathname {
  if (href.startsWith("/")) return cleanPath(href);
  const base = pathOnly(from);
  return cleanPath((href.startsWith("?") || href.startsWith("#") ? base : base.slice(0, base.lastIndexOf("/") + 1)) + href);
}
export function preload(_pathname: Href): void {}
/** `push`, or `replace` with INSTEAD, of an address that is only known when it runs: a link of outside, a notification. */
export function openPath(pathname: string, instead = false): void {
  const next = addressToOpen(resolveLinkPathname(pathname));
  if (next === "" || !instead && route.stack[route.at] === next || isTaken(next, instead)) return;
  if (instead) route.stack[route.at] = next;
  else {
    route.stack.length = route.at + 1;
    route.stack.push(next);
    route.at += 1;
  }
  goTo(next);
}
export function push(pathname: Href): void { openPath(pathname); }
export function replace(pathname: Href): void { openPath(pathname, true); }
export function back(): void {
  if (route.at === 0) { route.leave?.(); return; }
  route.at -= 1;
  goTo(route.stack[route.at] ?? "/");
}
export function dismissTo(pathname: Href): void {
  const next = addressToOpen(resolveLinkPathname(pathname));
  for (let one: Route | undefined = route, from = route.at - 1; one !== undefined; one = one.under, from = one?.at ?? 0) {
    for (let at = from; at >= 0; at--) {
      if (one.stack[at] !== next) continue;
      while (route !== one) route.leave?.();
      if (at < one.at) { one.at = at; goTo(next); }
      return;
    }
  }
  openPath(pathname, true);
}
export function dismissAll(): void {
  while (route.under !== undefined) route.leave?.();
  if (route.at === 0) return;
  route.at = 0;
  goTo(route.stack[0] ?? "/");
}
export const router: Router = { push, replace, back, canGoBack, navigate: push, dismissTo, dismissAll, preload };

export function Link(props: LinkProps): UINode {
  const internal = isInternalHref(props.href), to = internal ? resolveLinkPathname(props.href) : props.href;
  const goes = (handler: UIEventHandler | undefined): UIEventHandler | undefined => !internal ? handler : (event: UIPointerEvent): void => {
    if (handler !== undefined) handler(event);
    openPath(to, props.replace === true);
  };
  return jsx("div", {
    children: props.children, id: props.id, className: props.className, onClick: goes(props.onClick), onPress: goes(props.onPress), onScroll: props.onScroll, onLayout: props.onLayout,
  });
}
// Where a layout puts the page it is around.
export function Slot(props?: SlotProps | null): UINode { return props?.children === undefined && host !== undefined ? host.outlet() : oneNode(props?.children); }

export interface StackScreen { name: string; options: ScreenOptions; open: boolean }
// `moves`: the pages of one come and go with an `animation`. `guarded`: a screen is closed. `titled`: the header shows in one. `beside`: they are not one over the other, and the header has nothing to go back to.
export interface StackScreens { beside: boolean; moves: boolean; layout: number; base: StackScreenOptions; screens: StackScreen[]; guarded: boolean; titled: boolean }
let host: RouteHost | undefined;
export function registerRouteHost(own: RouteHost): void { host = own; }
export function routeHost(): RouteHost | undefined { return host; }
export const stacks: StackScreens[] = [];
function tellOptions(own: Route, options: StackScreenOptions | undefined): void { own.told = options; own.options.set(options); }
// The screens of the Stack being read, and if what is around the next one is open.
let reading: StackScreen[] | undefined, readingOpen = true;

// Not from the signal: a Stack asks this while it runs, and would run again at every page.
export function pathShown(): Pathname { return pathOnly(mainRoute.stack[mainRoute.at] ?? "/"); }
// The Stack in which the page of an address is closed.
export function closedIn(path: Pathname): StackScreens | undefined {
  if (host === undefined) return undefined;
  const now = pathShown();
  for (const stack of stacks) {
    if (!stack.guarded) continue;
    const name = host.isShown(stack.layout, now) ? host.screenOf(path, stack.layout) : "";
    if (name !== "") for (const screen of stack.screens) if (screen.name === name && !screen.open) return stack;
  }
  return undefined;
}
// The address, or the first open screen beside it when it is closed: `index` before the others. "" when none is open.
function openAddress(pathname: Pathname): Pathname {
  let at = pathname;
  for (let turn = 0; turn <= stacks.length; turn++) {
    const stack = closedIn(pathOnly(at));
    if (stack === undefined) return at;
    at = firstOpen(stack);
    if (at === "") return "";
  }
  return "";
}
// Told when what the guards say may be old. Each layout that has them reads it, so it says its screens again before the next page runs.
const guardsAsked = signal(0);
let asks = 0;
// What a guard read may have changed in this very step, and its layout only runs again at the next frame. An address that is closed for now is
// taken as it is then, and the layout, which runs before the page, takes it out if it is still closed.
function addressToOpen(pathname: Pathname): Pathname {
  if (!hasChangedWatchers() || closedIn(pathOnly(pathname)) === undefined) return openAddress(pathname);
  // Not from the signal: who navigates while it runs would run again because of it.
  asks += 1;
  guardsAsked.set(asks);
  return pathname;
}
function firstOpen(stack: StackScreens): Pathname {
  let found = "";
  for (const screen of stack.screens) {
    const address = screen.open && host !== undefined ? host.addressOf(stack.layout, screen.name) : "";
    if (address !== "" && screen.name === "index") return address;
    if (found === "") found = address;
  }
  return found;
}
// Takes out of the history what a guard closed, and closes what shows it elsewhere. False when no page is left to show.
function leaveClosed(): boolean {
  for (const one of openers) one.leaveClosed();
  const main = mainRoute, now = main.stack[main.at] ?? "/", kept: Pathname[] = [];
  let at = 0;
  for (let i = 0; i < main.stack.length; i++) {
    if (closedIn(pathOnly(main.stack[i]!)) !== undefined) continue;
    kept.push(main.stack[i]!);
    if (i <= main.at) at = kept.length - 1;
  }
  const next = closedIn(pathOnly(now)) === undefined ? now : openAddress(now);
  if (next === "") return false;
  if (kept.length < main.stack.length) {
    if (kept.length === 0 || next !== now && kept[at] !== next) { kept.length = kept.length === 0 ? 0 : at + 1; kept.push(next); at = kept.length - 1; }
    main.stack = kept;
    main.at = at;
  }
  if (next !== now) { const before = enterRoute(main); try { goTo(next); } finally { enterRoute(before); } }
  return true;
}

export function ScreenOf(props: { name?: string; options?: ScreenOptions }): UINode {
  const options = props.options ?? {};
  if (reading !== undefined) reading.push({ name: props.name ?? "", options, open: readingOpen });
  else {
    const own = routeHere(), { told } = own;
    if (told === undefined || told.title !== options.title || told.headerShown !== options.headerShown || told.headerLeft !== options.headerLeft || told.headerRight !== options.headerRight) tellOptions(own, options);
  }
  return "";
}
export function StackProtectedOf(props: StackProtectedProps): UINode {
  if (reading === undefined) throw new Error("[ts-native-ui] Stack.Protected goes inside a Stack");
  const around = readingOpen;
  readingOpen = around && props.guard;
  const others = readScreens(childrenOf(props.children));
  readingOpen = around;
  if (others.length > 0) throw new Error("[ts-native-ui] only Stack.Screen and Stack.Protected go inside Stack.Protected");
  return "";
}
// Returns what is no screen.
function readScreens(nodes: UINode[]): UINode[] {
  const others: UINode[] = [];
  for (const node of nodes) {
    if (isComponentNode(node) && (node.component === ScreenOf || node.component === StackProtectedOf)) node.component(node.props);
    else if (isFragment(node)) for (const one of readScreens(node.children)) others.push(one);
    else others.push(node);
  }
  return others;
}
export function screenAt(stack: StackScreens, path: Pathname): string { return host?.screenOf(pathOnly(path), stack.layout) ?? ""; }
// What a page says of itself is for the closest Stack around it: an outer one runs before those in it.
function isClosest(stack: StackScreens, path: Pathname): boolean {
  for (let i = stacks.length - 1; i >= 0; i--) if (host?.isShown(stacks[i]!.layout, pathOnly(path)) === true) return stacks[i]!.layout === stack.layout;
  return true;
}
/** The bar over the page of a Stack, with what goes back. ROUTE: the page is of another one than what is around the bar. NAME: of one screen, also when another shows. */
export function StackHeader(props: { stack: StackScreens; route?: Route | undefined; name?: string }): UINode {
  const here = props.route ?? routeHere(), path = here.path.get(), told = here.options.get(), now = screenAt(props.stack, path), name = props.name ?? now, page = name === now && isClosest(props.stack, path) ? told : undefined, behind = here.holder === undefined ? canGoBack() : here.holder.at > here.start;
  if (page?.headerShown !== true && !props.stack.titled) return "";
  let { title, headerShown: shown, headerLeft: left, headerRight: right } = props.stack.base;
  for (const { name: own, options } of props.stack.screens) {
    if (own !== name) continue;
    title = options.title ?? title;
    shown = options.headerShown ?? shown;
    left = options.headerLeft ?? left;
    right = options.headerRight ?? right;
  }
  if ((page?.headerShown ?? shown) !== true) return "";
  const goes = { canGoBack: behind && !props.stack.beside };
  left = page?.headerLeft ?? left;
  right = page?.headerRight ?? right;
  return jsx("div", { className: "ntui-stack-header", style: { display: "flex", alignItems: "center", height: 48, flexShrink: 0, paddingHorizontal: 8 }, children: [
    left !== undefined ? left(goes) : goes.canGoBack ? jsx("div", { className: "ntui-stack-back", style: { width: 40, fontSize: 28, textAlign: "center" }, onPress: (): void => back(), children: "\u2039" }) : "",
    jsx("div", { className: "ntui-stack-title", style: { fontSize: 18, fontWeight: 600, paddingHorizontal: 8 }, children: page?.title ?? title ?? name }),
    right === undefined ? "" : jsx("div", { className: "ntui-stack-right", style: { marginLeft: "auto" }, children: right(goes) }),
  ] });
}
/** The screens written in a layout, and what is no screen. */
export function screensIn(children: UIPropChildren): { screens: StackScreen[]; others: UINode[] } {
  const screens: StackScreen[] = [];
  reading = screens;
  readingOpen = true;
  try { return { screens, others: readScreens(childrenOf(children)) }; } finally { reading = undefined; }
}
function animates(options: StackScreenOptions): boolean { return options.animation !== undefined && options.animation !== "none"; }
/** Tells who opens and closes them. Nothing when none is open. */
export function tellScreens(layout: number, screens: StackScreen[], base: StackScreenOptions, beside: boolean): StackScreens | undefined {
  const titled = base.headerShown === true || screens.some((one) => one.options.headerShown === true), at = stacks.findIndex((one) => one.layout === layout);
  const moves = cards !== undefined && !beside && (animates(base) || screens.some(({ options }) => animates(options) && (options.presentation ?? "card") === "card"));
  const stack: StackScreens = { layout, beside, moves, base, screens, guarded: screens.some((one) => !one.open), titled };
  if (stack.guarded) guardsAsked.get();
  if (at < 0) stacks.push(stack); else stacks[at] = stack;
  return leaveClosed() ? stack : undefined;
}
// The pages one over the other. With no page given it shows the one of the address, so it goes in the layout itself.
export function Stack(props?: StackProps | null): UINode {
  const { screens, others } = screensIn(props?.children);
  if (host === undefined || screens.length === 0 && props?.screenOptions === undefined) return others.length > 0 || host === undefined ? oneNode(others) : host.outlet();
  const stack = tellScreens(host.layout(), screens, props?.screenOptions ?? {}, false);
  if (stack === undefined) return "";
  const outlet = others.length > 0 ? oneNode(others) : host.outlet();
  // Each page has its header.
  if (stack.moves) return jsx("div", { className: "ntui-stack", style: { height: host.isOuter() ? "100vh" : "100%" }, children: outlet });
  return oneNode([jsxComponent(StackHeader, { stack }), outlet]);
}
const StackScreenOf: (props: StackScreenProps) => UINode = ScreenOf;
Stack.Screen = StackScreenOf;
Stack.Protected = StackProtectedOf;
