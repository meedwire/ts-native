// The pages of an app by address. A layout that two pages share stays as it is, with its state, when one takes the place of the other.
import "native:string";
import { __ntui_set_root_redirect, getRouterState, registerNavigationCallback, replace, setRouteParam, signal, type RouterParams, type Signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { tellPage, tellSlot } from "./page-scroll";

export type Layout = (props: { children: UINode }) => UINode;
export interface Route {
  // "/orders/[id]"; empty for the page of an address that is no other's.
  path: string;
  // From the outside in.
  layouts: Layout[];
  page: () => UINode;
}

function parts(path: string): string[] {
  const all: string[] = [];
  let from = 1;
  for (let i = 1; i <= path.length; i++) {
    if (i < path.length && path.charCodeAt(i) !== 47) continue;
    if (i > from) all.push(path.slice(from, i));
    from = i + 1;
  }
  return all;
}
function isOpen(part: string): boolean { return part.charCodeAt(0) === 91 && part.charCodeAt(part.length - 1) === 93; }
function fits(route: string[], path: string[], exact: boolean): boolean {
  if (route.length !== path.length) return false;
  for (let i = 0; i < route.length; i++) if (route[i] !== path[i] && (exact || !isOpen(route[i]!))) return false;
  return true;
}

let routes: Route[] = [];
// The one that shows at an address. A page with that very name comes before one with an open part.
export function routeAt(pathname: string): Route {
  const path = parts(pathname);
  for (const exact of [true, false]) for (const route of routes) if (route.path !== "" && fits(parts(route.path), path, exact)) return route;
  for (const route of routes) if (route.path === "") return route;
  return routes[0]!;
}
// What shows at each depth: a layout by its place in `layouts`, or the page of a route, as -1 - its place in `routes`. Only the depths
// that really change tell those who read them, so a layout runs once for all its pages.
const layouts: Layout[] = [];
const depths: Signal<number>[] = [];
function depthOf(at: number): Signal<number> {
  while (depths.length <= at) depths.push(signal(0));
  return depths[at]!;
}
function show(depth: number, what: number): void { if (depthOf(depth).get() !== what) depthOf(depth).set(what); }
function take(pathname: string, params: RouterParams): void {
  const route = routeAt(pathname), path = parts(pathname), names = parts(route.path);
  for (let i = 0; i < names.length; i++) {
    const name = names[i]!;
    if (isOpen(name)) setRouteParam(params, name.slice(1, name.length - 1), path[i]!);
  }
  let depth = 0;
  for (const layout of route.layouts) {
    if (layouts.indexOf(layout) < 0) layouts.push(layout);
    show(depth, layouts.indexOf(layout));
    depth += 1;
  }
  show(depth, -1 - routes.indexOf(route));
  tellPage(getRouterState().stack.length - 1, pathname);
}
function RouteSlot(props: { depth: number }): UINode {
  const what = depthOf(props.depth).get();
  if (what < 0) {
    const Page = routes[-1 - what]!.page;
    return <Page />;
  }
  const Around = layouts[what]!;
  return <Around><RouteSlot depth={props.depth + 1} /></Around>;
}
export function RoutedPage(): UINode { return <RouteSlot depth={0} />; }
// `redirect` is where "/" goes, or nothing.
export function setRoutes(all: Route[], redirect: string): void {
  routes = all;
  tellSlot(RouteSlot);
  registerNavigationCallback(take);
  if (redirect !== "") __ntui_set_root_redirect(redirect);
  const { stack } = getRouterState();
  replace(stack[stack.length - 1] ?? "/");
}
