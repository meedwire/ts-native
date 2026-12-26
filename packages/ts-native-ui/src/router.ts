// The address of the page that shows, those behind it, and what moves between them. Which page an address has is of the engine
// (`box-tree/routes.tsx`), told by `registerNavigationCallback`.
import "native:string";
import type { UIEventHandler, UILayoutEventHandler, UIPointerEvent, UIScrollEventHandler } from "./events.ts";
import { jsx } from "./jsx.ts";
import { oneNode, type UINode, type UIPropChildren } from "./nodes.ts";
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
export type StackProps = SlotProps;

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
  return { pathname, stack, params, segments, push, replace, back, canGoBack, preload };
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
  const next = resolveLinkPathname(pathname);
  routeStack.length = routeAt + 1;
  if (routeStack[routeAt] === next) return;
  routeStack.push(next);
  routeAt += 1;
  goTo(next);
}
export function replace(pathname: Href): void {
  const next = resolveLinkPathname(pathname);
  routeStack[routeAt] = next;
  goTo(next);
}
export function back(): void {
  if (routeAt === 0) return;
  routeAt -= 1;
  goTo(routeStack[routeAt] ?? "/");
}
export const router: Router = { push, replace, back, canGoBack, preload };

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
export function Slot(props?: SlotProps | null): UINode { return oneNode(props?.children); }
export function Stack(props?: StackProps | null): UINode { return Slot(props); }
