// `presentation: "modal"`: the screen opens over the page, that stays as it is behind it, and has a history of its own.
import type { InlineStyle } from "./inline-style.ts";
import { jsx } from "./jsx.ts";
import { oneNode, type UINode } from "./nodes.ts";
import { opensApart, routeTo } from "./route-apart.ts";
import { RouteScope, findRoutes } from "./route-scope.ts";
import {
  StackHeader, atWork, back, closedIn, enterRoute, mainRoute, openPath, pathOnly, registerRouteOpener, type Pathname, type Route, type StackScreenOptions, type StackScreens,
} from "./router.ts";
import { signal, type Signal } from "./signals.ts";

interface Modal { id: number; route: Route; stack: StackScreens; options: StackScreenOptions }
const modals: Signal<Modal[]> = signal([]);
let modalsMade = 0;

const isModal = (options: StackScreenOptions | undefined): boolean => options?.presentation === "modal" || options?.presentation === "transparentModal";
export function openRoutesInModals(): void {
  registerRouteOpener({
    takes: (next, instead) => {
      const over = atWork(), apart = opensApart(pathOnly(next));
      // The page is not under a window of its own: there it opens as a page.
      if (over !== mainRoute && over.under === undefined) return false;
      if (!instead) {
        if (apart === undefined || !isModal(apart.options)) return false;
        openOver(over, next, apart.stack, apart.options);
        return true;
      }
      // Another modal goes in the place of this one, and a page over the one that was behind it.
      if (over.under === undefined || over.at > 0 || isModal(apart?.options)) return false;
      over.leave?.();
      openPath(next);
      return true;
    },
    leaveClosed: () => { for (const { route } of modals.get()) if (closedIn(pathOnly(route.stack[route.at] ?? "/")) !== undefined) closeModal(route); },
  });
  findRoutes();
}
function openOver(over: Route, next: Pathname, stack: StackScreens, options: StackScreenOptions): void {
  const route = routeTo(next, stack.layout);
  route.under = over;
  route.leave = (): void => closeModal(route);
  modalsMade += 1;
  modals.set([...modals.get(), { id: modalsMade, route, stack, options }]);
  enterRoute(route);
}
// Those over it go with it.
function closeModal(route: Route): void {
  const all = modals.get(), at = all.findIndex((one) => one.route === route);
  if (at < 0) return;
  modals.set(all.slice(0, at));
  enterRoute(route.under ?? mainRoute);
}

// The header stays, and the page scrolls under it.
function ModalPage({ modal }: { modal: Modal }): UINode {
  const { route, stack } = modal, page = jsx("div", { className: "ntui-stack-page", style: { flex: 1, minHeight: 0, overflow: "auto" }, children: route.line?.outlet() ?? "" });
  return jsx(RouteScope, { route, children: oneNode([jsx(StackHeader, { stack }), page]) });
}
const WHOLE = { display: "flex", flexDirection: "column", overflow: "hidden", width: "100%", height: "100%", maxWidth: "100%", maxHeight: "100%", margin: 0, padding: 0, borderWidth: 0 } satisfies InlineStyle;
const THROUGH = { ...WHOLE, backgroundColor: "transparent" };
function ModalsShown(): UINode {
  return oneNode(modals.get().map((modal) => {
    const { animation, presentation } = modal.options, moves = "ntui-moves-" + (animation === undefined || animation === "default" ? "slide_from_bottom" : animation);
    return jsx("dialog", {
      open: true, modal: true, style: presentation === "transparentModal" ? THROUGH : WHOLE, className: "ntui-stack-modal " + moves, leaveClassName: animation === "none" ? undefined : moves + "-out",
      onClose: (): void => back(), children: jsx(ModalPage, { modal }),
    }, String(modal.id));
  }));
}
// The page of the app with its modals over it.
export function PageAndModals(props: { page: UINode }): UINode { return oneNode([props.page, jsx(ModalsShown, {})]); }
