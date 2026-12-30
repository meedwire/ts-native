// Screens that stay as they are while another shows: those of `Tabs` and `Drawer`. Each has the address it was left at, and a route its pages read.
import { jsx } from "./jsx.ts";
import { oneNode, type UINode, type UIPropChildren } from "./nodes.ts";
import { RouteScope, findRoutes } from "./route-scope.ts";
import {
  Route, StackHeader, closedIn, enterRoute, goTo, pathOnly, routeHost, screensIn, tellRoute, tellScreens, type Pathname, type RouteLine, type RouterParams, type StackScreen, type StackScreenOptions, type StackScreens,
} from "./router.ts";
import { signal, type Signal } from "./signals.ts";

export class Pane {
  readonly route = new Route();
  readonly line: RouteLine;
  readonly shows: Signal<boolean> = signal(true);
  // Its addresses, while another one shows.
  left: Pathname[] = [];
  // Itself, and what it has, made once: the tree leaves them as they are when another one comes to show.
  view: UINode | undefined = undefined;
  inside: UINode | undefined = undefined;
  constructor(readonly name: string, holder: Route, layout: number) {
    this.route.holder = holder;
    this.line = routeHost()!.line(layout, this.route);
    this.route.line = this.line;
  }
}
export class Panes {
  // Those that showed already, and are still in the tree.
  readonly open: Signal<Pane[]> = signal([]);
  all: Pane[] = [];
  readonly active: Signal<string> = signal("");
  // The same, for who is not to run again because of it.
  now = "";
  // A page that is not of the layout is over it.
  readonly hidden: Signal<boolean> = signal(false);
  // Of a Drawer: its list is over the page.
  readonly listed: Signal<boolean> = signal(false);
  constructor(readonly layout: number, readonly holder: Route) {}

  private nameOf(address: Pathname): string { return routeHost()?.screenOf(pathOnly(address), this.layout) ?? ""; }
  // Where the addresses of the tab that shows start in the history, and where those of any of them do.
  private startOf(name: string): number {
    let at = this.holder.at;
    while (at > 0 && this.nameOf(this.holder.stack[at - 1]!) === name) at -= 1;
    return at;
  }
  start(): number {
    let at = this.holder.at;
    while (at > 0 && this.nameOf(this.holder.stack[at - 1]!) !== "") at -= 1;
    return at;
  }
  private paneOf(name: string): Pane | undefined { return this.all.find((one) => one.name === name); }

  route(name: string): Route | undefined { return this.paneOf(name)?.route; }

  /** The address that shows is now one of NAME. */
  goes(name: string, path: Pathname, params: RouterParams): Pane {
    let pane = this.paneOf(name);
    if (pane === undefined) {
      pane = new Pane(name, this.holder, this.layout);
      this.all.push(pane);
    }
    pane.route.start = this.startOf(name);
    tellRoute(pane.route, this.holder.stack[this.holder.at] ?? path, params);
    this.hidden.set(false);
    const open = this.open.get();
    if (open.indexOf(pane) < 0) this.open.set([...open, pane]);
    if (this.now !== name) {
      this.paneOf(this.now)?.shows.set(false);
      this.now = name;
      pane.shows.set(true);
      this.active.set(name);
    }
    return pane;
  }
  /** Lets go of those that a guard closed. */
  keep(screens: readonly StackScreen[]): void {
    const kept = this.all.filter((pane) => screens.some((one) => one.open && one.name === pane.name));
    if (kept.length === this.all.length) return;
    this.all = kept;
    this.open.set(this.open.get().filter((pane) => kept.indexOf(pane) >= 0));
  }
  /** The layout is not around the page any more. MOVING: it shows until what comes is all over it. Returns whether it is behind it, and stays as it is; if not, only the one that shows is made again. */
  leaves(moving: boolean): boolean {
    this.listed.set(false);
    if (!moving) this.hidden.set(true);
    if (this.now === "") return false;
    for (let at = this.holder.at - 1; at >= 0; at--) if (this.nameOf(this.holder.stack[at]!) !== "") return true;
    this.paneOf(this.now)?.shows.set(false);
    this.now = "";
    this.open.set([]);
    return false;
  }

  /** Goes to NAME, where it was left, with FIRST behind it. The one that shows goes back to its first page. */
  choose(name: string, first: string): void {
    const { holder } = this, start = this.startOf(this.now), mine = holder.stack.slice(start, holder.at + 1), before = holder.stack.slice(0, this.start());
    const now = this.paneOf(this.now), again = name === this.now;
    if (again && mine.length === 1) return;
    if (now !== undefined) now.left = again ? mine.slice(0, 1) : mine;
    const behind = name === first ? [] : this.leftAt(first), stack = [...before, ...behind, ...this.leftAt(name)];
    if (stack.length === before.length + behind.length) return;
    holder.stack = stack;
    holder.at = stack.length - 1;
    const from = enterRoute(holder);
    try { goTo(stack[holder.at]!); } finally { enterRoute(from); }
  }
  private leftAt(name: string): Pathname[] {
    const left = (this.paneOf(name)?.left ?? []).filter((address) => closedIn(pathOnly(address)) === undefined);
    if (left.length > 0) return left;
    const address = routeHost()?.addressOf(this.layout, name) ?? "";
    return address === "" ? [] : [address];
  }
}

export interface PanesOfLayout { panes: Panes; stack: StackScreens }
/** Those of the layout that is running, with its screens. Nothing when it has none to show. */
export function panesIn(children: UIPropChildren, base: StackScreenOptions): PanesOfLayout | undefined {
  const host = routeHost(), { screens } = screensIn(children);
  if (host === undefined) return undefined;
  const layout = host.layout(), panes = host.panes((of, holder) => new Panes(of, holder));
  findRoutes();
  // One that is only a file is there too.
  for (const name of host.screensOf(layout)) if (!screens.some((one) => one.name === name)) screens.push({ name, options: {}, open: true });
  const stack = tellScreens(layout, screens, base, true);
  if (stack === undefined) return undefined;
  panes.keep(screens);
  return { panes, stack };
}
/** Those that go in the bar or in the list. */
export function listedIn(stack: StackScreens): StackScreen[] {
  return stack.screens.filter((one) => one.open && one.options.href !== null && routeHost()?.addressOf(stack.layout, one.name) !== "");
}
/** The bar over them, with what the page of the one that shows says of itself. */
export function PanesHeader({ panes, stack }: PanesOfLayout): UINode { return jsx(StackHeader, { stack, route: panes.route(panes.active.get()) }); }
export function PanesShown({ panes }: { panes: Panes }): UINode {
  return oneNode(panes.open.get().map((pane) => pane.view ??= jsx(PaneShown, { pane }, pane.name)));
}
function PaneShown({ pane }: { pane: Pane }): UINode {
  return jsx("div", {
    className: "ntui-tab-page", style: { display: pane.shows.get() ? "block" : "none", flex: 1, minHeight: 0, overflow: "auto" },
    children: pane.inside ??= jsx(RouteScope, { route: pane.route, children: pane.line.outlet() }),
  });
}
