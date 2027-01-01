// Whose address a hook reads: that of the page, of a modal or of a tab, by where the component that calls it is.
import type { UINode } from "./nodes.ts";
import { atWork, mainRoute, registerRouteFinder, routeHost, Route } from "./router.ts";

export interface RouteScopeProps { route: Route; children: UINode }
/** What is inside is of ROUTE: it reads its address, and not that of the page. The tree only keeps the place of a component that reads a signal. */
export function RouteScope({ route, children }: RouteScopeProps): UINode { route.options.get(); return children; }
/** What runs in no scope is of the page, also when a modal is over it. */
export function findRoutes(): void {
  registerRouteFinder(() => {
    const host = routeHost();
    if (host === undefined || !host.isRunning()) return undefined;
    const scope = host.around(RouteScope)?.props;
    return scope !== undefined && "route" in scope && scope.route instanceof Route ? scope.route : atWork().under === undefined ? undefined : mainRoute;
  });
}
