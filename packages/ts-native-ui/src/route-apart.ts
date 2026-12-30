// What windows and modals share: an address that opens out of the page has a route of its own, with its own history.
import { Route, enterRoute, goTo, pathShown, routeHost, stacks, type Pathname, type StackScreenOptions, type StackScreens } from "./router.ts";

/** What goes inside of LAYOUT, for an address. */
export function routeTo(next: Pathname, layout: number): Route {
  const route = new Route(), from = enterRoute(route);
  route.line = routeHost()?.line(layout, route);
  route.stack[0] = next;
  try { goTo(next); } finally { enterRoute(from); }
  return route;
}
/** The Stack that shows and has the screen of an address, with what it says of it, if it does not open as a page. */
export function opensApart(path: Pathname): { stack: StackScreens; options: StackScreenOptions } | undefined {
  const host = routeHost(), now = pathShown();
  if (host === undefined) return undefined;
  for (const stack of stacks) {
    const name = host.isShown(stack.layout, now) ? host.screenOf(path, stack.layout) : "";
    if (name !== "") for (const screen of stack.screens) if (screen.name === name && screen.options.presentation !== undefined) return { stack, options: screen.options };
  }
  return undefined;
}
