// The pages of an app by address. A layout that two pages share stays as it is, with its state, when one takes the place of the other.
import { Map } from "native:map";
import "native:string";
import { __ntui_set_root_redirect, cardsIn, getRouterState, mainRoute, oneNode, openPath, registerNavigationCallback, registerRouteHost, screenAt, setRouteParam, signal, type CardsOf, type Panes, type Route as RouteState, type RouteLine, type RouterParams, type Signal, type UIComponentNode, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { PagePlace, mainPlace, tellPlaces } from "./page-scroll";
import { componentAround, isComposing } from "./tree";

export type Layout = (props: { children: UINode }) => UINode;
export interface Route {
  // "/orders/[id]"; empty for the page of an address that is no other's.
  path: string;
  // From the outside in.
  layouts: Layout[];
  // What the page is called in each of them: its file, or the folder that has the next one.
  names?: string[];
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
function fits(route: string[], path: string[]): boolean {
  if (route.length !== path.length) return false;
  for (let i = 0; i < route.length; i++) if (route[i] !== path[i] && !isOpen(route[i]!)) return false;
  return true;
}
// Of two that fit the same path: whether ROUTE is the one with the name written at the first part where they are not the same.
function isCloser(route: string[], other: string[]): boolean {
  for (let i = 0; i < route.length; i++) if (isOpen(route[i]!) !== isOpen(other[i]!)) return isOpen(other[i]!);
  return false;
}

let routes: Route[] = [];
// The parts of the path of each one.
let split: string[][] = [];
// The one that shows at an address. A part with that very name comes before an open one, from the left: `/orders/[id]/edit` before `/orders/[id]/[tab]`.
export function routeAt(pathname: string): Route {
  const path = parts(pathname);
  let found = -1;
  for (let i = 0; i < routes.length; i++) if (routes[i]!.path !== "" && fits(split[i]!, path) && (found < 0 || isCloser(split[i]!, split[found]!))) found = i;
  if (found >= 0) return routes[found]!;
  for (const route of routes) if (route.path === "") return route;
  return routes[0]!;
}
const layouts: Layout[] = [];
// What shows at each depth: a layout by its place in `layouts`, or the page of a route, as -1 - its place in `routes`. Only the depths
// that really change tell those who read them, so a layout runs once for all its pages.
class Line implements RouteLine {
  depths: Signal<number>[] = [];
  // The same, for who is not to run again because of it.
  shown: number[] = [];
  // Of a layout that keeps its screens: what is inside of it is in the line of each.
  panes: Panes | undefined = undefined;
  // The depth it is at, and the one where it stays while a page is over it: -1 for none.
  private panesAt = 0;
  readonly held: Signal<number> = signal(-1);
  // The last one it was told.
  private pathname = "/";
  private at = 0;
  private params: RouterParams = {};
  // The cards of each depth: what they showed last.
  private seen: CardsOf["seen"][] = [];
  readonly holder: RouteState;
  // From the layout inside of LAYOUT on. An address that is not in it has only its page.
  constructor(readonly layout: number, readonly route: RouteState, readonly place: PagePlace) { this.holder = route.holder ?? route; }
  seenAt(depth: number): CardsOf["seen"] {
    while (this.seen.length <= depth) this.seen.push({ key: "", at: 0, way: "still", name: "" });
    return this.seen[depth]!;
  }
  depthOf(at: number): Signal<number> {
    while (this.depths.length <= at) this.depths.push(signal(0));
    return this.depths[at]!;
  }
  put(depth: number, what: number): void {
    if (this.shown[depth] === what) return;
    while (this.shown.length <= depth) this.shown.push(0);
    this.shown[depth] = what;
    this.depthOf(depth).set(what);
  }
  show(pathname: string, at: number, params: RouterParams): void {
    const forth = at > this.at;
    this.pathname = pathname;
    this.at = at;
    this.params = params;
    const route = routeAt(pathname), around = this.layout < 0 ? -1 : route.layouts.indexOf(layouts[this.layout]!);
    const { panesAt } = this;
    let depth = 0, same = true;
    for (let i = this.layout >= 0 && around < 0 ? route.layouts.length : around + 1; i < route.layouts.length; i++) {
      const layout = route.layouts[i]!;
      if (layouts.indexOf(layout) < 0) layouts.push(layout);
      const which = layouts.indexOf(layout), panes = this.panes;
      if (depth < panesAt && this.shown[depth] !== which) same = false;
      this.put(depth, which);
      depth += 1;
      if (panes === undefined || panes.layout !== which) continue;
      this.panesAt = depth - 1;
      this.held.set(-1);
      const { route: own, line } = panes.goes(route.names?.[i] ?? "", pathname, params), { holder } = this;
      this.place.tell(at - (holder.at - panes.start()), "");
      line.show(pathname, holder.at - own.start, params);
      return;
    }
    // It stays only where it was: with another layout around it, it is not there any more.
    this.held.set(this.panes !== undefined && this.panes.leaves(forth && this.moves(panesAt, pathname)) && same && depth >= panesAt ? panesAt : -1);
    this.put(depth, -1 - routes.indexOf(route));
    this.place.tell(at, pathname);
  }
  private moves(depth: number, pathname: string): boolean {
    const own = depth > 0 ? cardsIn(this.shown[depth - 1] ?? -1) : undefined;
    return own !== undefined && own.cards.moves(own.stack, screenAt(own.stack, pathname));
  }
  panesOf(layout: number, make: (layout: number, holder: RouteState) => Panes): Panes {
    if (this.panes?.layout === layout) return this.panes;
    const panes = make(layout, this.holder);
    this.panes = panes;
    this.show(this.pathname, this.at, this.params);
    return panes;
  }
  outlet(): UINode { return <RouteSlot line={this} depth={0} />; }
}
const mainLine = new Line(-1, mainRoute, mainPlace);
function readParams(pathname: string, named: Map<string, string>): void {
  const path = parts(pathname), names = parts(routeAt(pathname).path);
  for (let i = 0; i < names.length; i++) {
    const name = names[i]!;
    if (isOpen(name)) setRouteParam(named, name.slice(1, name.length - 1), path[i]!);
  }
}
function take(pathname: string, params: RouterParams): void {
  mainLine.show(pathname, mainRoute.at, params);
}
// MOVES: its pages are cards. Said here so that it runs again when that changes.
interface SlotAt { line: Line; depth: number; moves?: boolean }
function RouteSlot({ line, depth }: SlotAt): UINode {
  const what = line.depthOf(depth).get();
  let shown: UINode;
  if (what < 0) {
    const Page = routes[-1 - what]!.page;
    shown = <Page />;
  } else shown = <LayoutSlot key={String(what)} line={line} depth={depth} layout={what} />;
  const held = line.held.get() === depth ? line.panes?.layout ?? what : what, under = held === what ? undefined : <LayoutSlot key={String(held)} line={line} depth={depth} layout={held} />;
  const own = depth > 0 ? cardsIn(line.shown[depth - 1] ?? -1) : undefined;
  if (own === undefined) return oneNode(under === undefined ? [shown] : [under, shown]);
  const covered = (): void => { if (line.held.get() === depth) line.panes?.hidden.set(true); };
  return own.cards.show({ stack: own.stack, route: line.route, held: under, heldKey: String(held), shown, shownKey: what < 0 ? "" : String(what), seen: line.seenAt(depth), covered });
}
// Its own component, so that the layout is the same one while a page is over it.
interface LayoutAt { line: Line; depth: number; layout: number }
function LayoutSlot({ line, depth, layout }: LayoutAt): UINode {
  line.held.get();
  const Around = layouts[layout]!;
  return <Around><RouteSlot line={line} depth={depth + 1} /></Around>;
}
// Where the layout that what is running is in shows: also when it runs again alone. Without one, that of the first.
function slotAround(): LayoutAt {
  const slot = componentAround(LayoutSlot)?.props;
  if (slot !== undefined && "line" in slot && slot.line instanceof Line && "depth" in slot && typeof slot.depth === "number" && "layout" in slot && typeof slot.layout === "number")
    return { line: slot.line, depth: slot.depth, layout: slot.layout };
  return { line: mainLine, depth: 0, layout: mainLine.shown[0] ?? 0 };
}
function layoutAround(): number { return slotAround().layout; }
function outletAround(): UINode { const { line, depth } = slotAround(); return <RouteSlot line={line} depth={depth + 1} moves={cardsIn(line.shown[depth] ?? -1) !== undefined} />; }
const placeOf = ({ component, props }: UIComponentNode): PagePlace | undefined => component === RouteSlot && "line" in props && props.line instanceof Line ? props.line.place : undefined;
function panesHere(make: (layout: number, holder: RouteState) => Panes): Panes { const { line, layout } = slotAround(); return line.panesOf(layout, make); }
function screensOf(layout: number): string[] {
  const names: string[] = [];
  for (const route of routes) { const name = route.names?.[route.layouts.indexOf(layouts[layout]!)]; if (name !== undefined && names.indexOf(name) < 0) names.push(name); }
  return names;
}
function screenOf(path: string, layout: number): string {
  const route = routeAt(path), at = route.layouts.indexOf(layouts[layout]!);
  return at < 0 ? "" : route.names?.[at] ?? "";
}
function addressOfScreen(layout: number, name: string): string {
  let found = "", length = 0;
  for (let i = 0; i < routes.length; i++) {
    const { layouts: around, names, path } = routes[i]!, own = split[i]!;
    if (names?.[around.indexOf(layouts[layout]!)] !== name || path === "" || own.some(isOpen) || found !== "" && own.length >= length) continue;
    found = path;
    length = own.length;
  }
  return found;
}
export function RoutedPage(): UINode { return mainLine.outlet(); }
// `redirect` is where "/" goes, or nothing.
export function setRoutes(all: Route[], redirect: string): void {
  routes = all;
  split = all.map((route) => parts(route.path));
  tellPlaces(placeOf);
  mainLine.panes = undefined;
  registerRouteHost({ around: componentAround, isRunning: isComposing, line: (layout, own) => new Line(layout, own, new PagePlace(-1)), isOuter: () => { const { line, depth } = slotAround(); return line === mainLine && depth === 0; }, panes: panesHere, screensOf, paramsOf: readParams, layout: layoutAround, isShown: (layout, path) => routeAt(path).layouts.indexOf(layouts[layout]!) >= 0, outlet: outletAround, screenOf, addressOf: addressOfScreen });
  registerNavigationCallback(take);
  if (redirect !== "") __ntui_set_root_redirect(redirect);
  const { stack } = getRouterState();
  openPath(stack[stack.length - 1] ?? "/", true);
}
