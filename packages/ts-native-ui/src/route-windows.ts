// `presentation: "window"`: the screen opens in a window of its own, where the system has more than one.
import type { Href } from "./app-routes.ts";
import { opensApart, routeTo } from "./route-apart.ts";
import {
  back, canGoBack, closedIn, dismissAll, dismissTo, enterRoute, pathOnly, preload, push, registerRouteOpener, replace, type Pathname, type Route,
  type Router, type StackScreenOptions,
} from "./router.ts";
import { OpenedWindow, startWindow } from "./windows.ts";

interface Opened { route: Route; window: OpenedWindow }
const opened: Opened[] = [];

export function openRoutesInWindows(): void {
  registerRouteOpener({
    // The window that already shows the address, or a new one.
    takes: (next, instead) => {
      if (instead) return false;
      const apart = opensApart(pathOnly(next));
      if (apart?.options.presentation !== "window") return false;
      for (let i = opened.length - 1; i >= 0; i--) if (!opened[i]!.window.isOpen) opened.splice(i, 1);
      const known = opened.find((one) => one.route.stack[one.route.at] === next);
      if (known !== undefined) known.window.focus(); else opened.push(openIn(next, apart.stack.layout, apart.options));
      return true;
    },
    leaveClosed: () => { for (const one of opened) if (closedIn(pathOnly(one.route.stack[one.route.at] ?? "/")) !== undefined) one.window.close(); },
  });
}
function openIn(next: Pathname, layout: number, options: StackScreenOptions): Opened {
  const route = routeTo(next, layout), window = new OpenedWindow(() => route.line?.outlet() ?? "", options);
  route.leave = (): void => window.close();
  route.moves = movesIn(route);
  let before: Route | undefined = undefined;
  window.around = (inside): void => {
    if (inside) before = enterRoute(route);
    else if (before !== undefined) enterRoute(before);
  };
  return { route, window: startWindow(window) };
}
// What is called after an `await` runs in no window: this one stays with the window that asked for it.
function movesIn(route: Route): Router {
  const here = <T>(what: () => T): T => { const before = enterRoute(route); try { return what(); } finally { enterRoute(before); } };
  const go = (to: Href): void => here(() => push(to));
  return {
    push: go, navigate: go, replace: (to) => here(() => replace(to)), back: () => here(back), canGoBack: () => here(canGoBack),
    dismissTo: (to) => here(() => dismissTo(to)), dismissAll: () => here(dismissAll), preload,
  };
}
