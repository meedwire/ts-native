// The address of the page that shows, those behind it, and what moves between them. Which page an address has is of the engine
// (`box-tree/routes.tsx`), told by `registerNavigationCallback`.
import "native:string";
import type { UIEventHandler, UILayoutEventHandler, UIPointerEvent, UIScrollEventHandler } from "./events.ts";
import { jsx, jsxComponent } from "./jsx.ts";
import { childrenOf, isComponentNode, isFragment, oneNode, type UINode, type UIPropChildren } from "./nodes.ts";
import { runReactiveTransaction, signal, type Signal } from "./signals.ts";

export type Pathname = string;
export type Href = string;
// The open parts of an address (`/orders/[id]`) and what comes after its `?`.
export interface RouterParams { id?: string; slug?: string; tab?: string; value?: string; name?: string; query?: string }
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
  href: Href;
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
export interface StackScreenOptions { title?: string; headerShown?: boolean }
// In a layout, `name` is the file or the folder of the screen, from the folder of the layout. In a page there is no name: the options are of the page.
export interface StackScreenProps { name?: string; options?: StackScreenOptions }
export interface StackProtectedProps { guard: boolean; children?: UIPropChildren }
export interface StackProps extends SlotProps { screenOptions?: StackScreenOptions }
// What the engine knows of the pages. A layout goes by its number, and a screen by its name in it; "" is none.
export interface RouteHost {
  // The layout that is running.
  layout(): number;
  // Whether it is around the page of PATH, the one of now: one that is not does not run, so what it says of its screens is old.
  isShown(layout: number, path: Pathname): boolean;
  outlet(): UINode;
  screenOf(path: Pathname, layout: number): string;
  addressOf(layout: number, name: string): Pathname;
}

let routeRedirect = "", routeAt = 0;
const routeStack: Pathname[] = ["/"];
const routePath: Signal<Pathname> = signal("/"), routeParams: Signal<RouterParams> = signal({}), routeSegments: Signal<string[]> = signal([]);
let routeChanged: ((pathname: Pathname, params: RouterParams) => void) | undefined;

// Where the page of `/` is. An app that starts at `/` starts there, with nothing behind it.
export function __ntui_set_root_redirect(target: Pathname): void {
  routeRedirect = target;
  if (pathOnly(routePath.get()) === "/") replace(routePath.get());
}
// Told of every address that comes to show, before the page is, to add to `params` what is in its open parts.
export function registerNavigationCallback(callback: (pathname: Pathname, params: RouterParams) => void): void { routeChanged = callback; }

function pathOnly(pathname: string): string {
  const query = pathname.indexOf("?"), hash = pathname.indexOf("#"), end = query < 0 ? hash : hash < 0 || query < hash ? query : hash;
  return end < 0 ? pathname : pathname.slice(0, end);
}
function cleanPath(pathname: string): Pathname {
  const trimmed = pathname.trim(), whole = trimmed.startsWith("/") ? trimmed : "/" + trimmed;
  let path = pathOnly(whole);
  const rest = whole.slice(path.length);
  while (path.length > 1 && path.endsWith("/")) path = path.slice(0, path.length - 1);
  return (path === "/" && routeRedirect !== "" ? routeRedirect : path) + rest;
}
export function setRouteParam(params: RouterParams, name: string, value: string): void {
  if (name === "id") params.id = value;
  else if (name === "slug") params.slug = value;
  else if (name === "tab") params.tab = value;
  else if (name === "value") params.value = value;
  else if (name === "name") params.name = value;
  else if (name === "query") params.query = value;
}
function sameParams(a: RouterParams, b: RouterParams): boolean {
  return a.id === b.id && a.slug === b.slug && a.tab === b.tab && a.value === b.value && a.name === b.name && a.query === b.query;
}
function paramsAfter(pathname: Pathname): RouterParams {
  const params: RouterParams = { id: undefined, slug: undefined, tab: undefined, value: undefined, name: undefined, query: undefined }, start = pathname.indexOf("?");
  if (start < 0) return params;
  const hash = pathname.indexOf("#", start);
  for (const part of pathname.slice(start + 1, hash < 0 ? pathname.length : hash).split("&")) {
    const equal = part.indexOf("="), name = equal < 0 ? part : part.slice(0, equal);
    setRouteParam(params, name.split("+").join(" "), equal < 0 ? "" : part.slice(equal + 1).split("+").join(" "));
  }
  return params;
}
function goTo(pathname: Pathname): void {
  runReactiveTransaction((): void => {
    if (ownOptions !== undefined) tellOptions(undefined);
    const path = pathOnly(pathname), segments = path.split("/").filter((part) => part !== ""), params = paramsAfter(pathname);
    routePath.set(pathname);
    if (routeChanged !== undefined) routeChanged(path, params);
    // Only what is another tells who read it.
    if (segments.join("/") !== routeSegments.get().join("/")) routeSegments.set(segments);
    if (!sameParams(routeParams.get(), params)) routeParams.set(params);
  });
}

export function usePathname(): Pathname { return pathOnly(routePath.get()); }
export function useLocalSearchParams(): RouterParams { return routeParams.get(); }
export function useParams(): RouterParams { return routeParams.get(); }
export function useSegments(): string[] { return routeSegments.get(); }
export function canGoBack(): boolean { return routeAt > 0; }
export function getRouterState(): RouterState {
  return { pathname: usePathname(), stack: routeStack.slice(0, routeAt + 1), canGoBack: canGoBack(), params: useParams(), segments: useSegments() };
}
export function useRouter(): UseRouterState {
  const { pathname, stack, params, segments } = getRouterState();
  return { pathname, stack, params, segments, push, replace, back, canGoBack, navigate: push, dismissTo, dismissAll, preload };
}

export function isInternalHref(href: string): boolean {
  const address = href.trim();
  if (address === "" || address.startsWith("//")) return false;
  for (const outside of ["http://", "https://", "mailto:", "tel:", "javascript:", "sms:"]) if (address.startsWith(outside)) return false;
  return true;
}
export function resolveLinkPathname(href: Href, from: Pathname = usePathname()): Pathname {
  if (href.startsWith("/")) return cleanPath(href);
  const base = pathOnly(from);
  return cleanPath((href.startsWith("?") || href.startsWith("#") ? base : base.slice(0, base.lastIndexOf("/") + 1)) + href);
}
export function preload(_pathname: Href): void {}
export function push(pathname: Href): void {
  const next = openAddress(resolveLinkPathname(pathname));
  if (next === "") return;
  routeStack.length = routeAt + 1;
  if (routeStack[routeAt] === next) return;
  routeStack.push(next);
  routeAt += 1;
  goTo(next);
}
export function replace(pathname: Href): void {
  const next = openAddress(resolveLinkPathname(pathname));
  if (next === "") return;
  routeStack[routeAt] = next;
  goTo(next);
}
export function back(): void {
  if (routeAt === 0) return;
  routeAt -= 1;
  goTo(routeStack[routeAt] ?? "/");
}
export function dismissTo(pathname: Href): void {
  const next = openAddress(resolveLinkPathname(pathname));
  for (let at = routeAt - 1; at >= 0; at--) if (routeStack[at] === next) { routeAt = at; goTo(next); return; }
  replace(pathname);
}
export function dismissAll(): void {
  if (routeAt === 0) return;
  routeAt = 0;
  goTo(routeStack[0] ?? "/");
}
export const router: Router = { push, replace, back, canGoBack, navigate: push, dismissTo, dismissAll, preload };

export function Link(props: LinkProps): UINode {
  const internal = isInternalHref(props.href), to = internal ? resolveLinkPathname(props.href) : props.href;
  const goes = (handler: UIEventHandler | undefined): UIEventHandler | undefined => !internal ? handler : (event: UIPointerEvent): void => {
    if (handler !== undefined) handler(event);
    if (props.replace === true) replace(to); else push(to);
  };
  return jsx("div", {
    children: props.children, id: props.id, className: props.className, onClick: goes(props.onClick), onPress: goes(props.onPress), onScroll: props.onScroll, onLayout: props.onLayout,
  });
}
// Where a layout puts the page it is around.
export function Slot(props?: SlotProps | null): UINode { return props?.children === undefined && host !== undefined ? host.outlet() : oneNode(props?.children); }

interface StackScreen { name: string; options: StackScreenOptions; open: boolean }
// `guarded`: a screen is closed. `titled`: the header shows in one.
interface StackScreens { layout: number; screens: StackScreen[]; guarded: boolean; titled: boolean }
let host: RouteHost | undefined;
export function registerRouteHost(own: RouteHost): void { host = own; }
const stacks: StackScreens[] = [];
const pageOptions: Signal<StackScreenOptions | undefined> = signal(undefined);
// The same, for who is not to run again because of it.
let ownOptions: StackScreenOptions | undefined;
function tellOptions(options: StackScreenOptions | undefined): void { ownOptions = options; pageOptions.set(options); }
// The screens of the Stack being read, and if what is around the next one is open.
let reading: StackScreen[] | undefined, readingOpen = true;

// The Stack in which the page of an address is closed.
function closedIn(path: Pathname): StackScreens | undefined {
  if (host === undefined) return undefined;
  // Not from the signal: a Stack asks this while it runs, and would run again at every page.
  const now = pathOnly(routeStack[routeAt] ?? "/");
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
function firstOpen(stack: StackScreens): Pathname {
  let found = "";
  for (const screen of stack.screens) {
    const address = screen.open && host !== undefined ? host.addressOf(stack.layout, screen.name) : "";
    if (address !== "" && screen.name === "index") return address;
    if (found === "") found = address;
  }
  return found;
}
// Takes out of the history what a guard closed. False when no page is left to show.
function leaveClosed(): boolean {
  const now = routeStack[routeAt] ?? "/", kept: Pathname[] = [];
  let at = 0;
  for (let i = 0; i < routeStack.length; i++) {
    if (closedIn(pathOnly(routeStack[i]!)) !== undefined) continue;
    kept.push(routeStack[i]!);
    if (i <= routeAt) at = kept.length - 1;
  }
  const next = closedIn(pathOnly(now)) === undefined ? now : openAddress(now);
  if (next === "") return false;
  if (kept.length < routeStack.length) {
    if (kept.length === 0 || next !== now && kept[at] !== next) { kept.length = kept.length === 0 ? 0 : at + 1; kept.push(next); at = kept.length - 1; }
    routeStack.length = 0;
    for (const one of kept) routeStack.push(one);
    routeAt = at;
  }
  if (next !== now) goTo(next);
  return true;
}

function StackScreenOf(props: StackScreenProps): UINode {
  const options = props.options ?? {};
  if (reading !== undefined) reading.push({ name: props.name ?? "", options, open: readingOpen });
  else if (ownOptions === undefined || ownOptions.title !== options.title || ownOptions.headerShown !== options.headerShown) tellOptions(options);
  return "";
}
function StackProtectedOf(props: StackProtectedProps): UINode {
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
    if (isComponentNode(node) && (node.component === StackScreenOf || node.component === StackProtectedOf)) node.component(node.props);
    else if (isFragment(node)) for (const one of readScreens(node.children)) others.push(one);
    else others.push(node);
  }
  return others;
}
function StackHeader(props: { stack: StackScreens; base: StackScreenOptions }): UINode {
  const page = pageOptions.get();
  if (page?.headerShown !== true && !props.stack.titled) return "";
  const path = usePathname(), name = host?.screenOf(path, props.stack.layout) ?? "";
  let title = props.base.title, shown = props.base.headerShown;
  for (const screen of props.stack.screens) if (screen.name === name) { title = screen.options.title ?? title; shown = screen.options.headerShown ?? shown; }
  if ((page?.headerShown ?? shown) !== true) return "";
  return jsx("div", { className: "ntui-stack-header", style: { display: "flex", alignItems: "center", height: 48, flexShrink: 0, paddingHorizontal: 8 }, children: [
    canGoBack() ? jsx("div", { className: "ntui-stack-back", style: { width: 40, fontSize: 28, textAlign: "center" }, onPress: (): void => back(), children: "\u2039" }) : "",
    jsx("div", { className: "ntui-stack-title", style: { fontSize: 18, fontWeight: 600, paddingHorizontal: 8 }, children: page?.title ?? title ?? name }),
  ] });
}
// The pages one over the other. With no page given it shows the one of the address, so it goes in the layout itself.
export function Stack(props?: StackProps | null): UINode {
  const screens: StackScreen[] = [];
  reading = screens;
  readingOpen = true;
  let others: UINode[] = [];
  try { others = readScreens(childrenOf(props?.children)); } finally { reading = undefined; }
  if (host === undefined || screens.length === 0 && props?.screenOptions === undefined) return others.length > 0 || host === undefined ? oneNode(others) : host.outlet();
  const layout = host.layout(), own: StackScreens = { layout, screens, guarded: screens.some((one) => !one.open), titled: props?.screenOptions?.headerShown === true || screens.some((one) => one.options.headerShown === true) }, outlet = others.length > 0 ? oneNode(others) : host.outlet(), at = stacks.findIndex((one) => one.layout === layout);
  if (at < 0) stacks.push(own); else stacks[at] = own;
  if (!leaveClosed()) return "";
  return oneNode([jsxComponent(StackHeader, { stack: own, base: props?.screenOptions ?? {} }), outlet]);
}
Stack.Screen = StackScreenOf;
Stack.Protected = StackProtectedOf;
