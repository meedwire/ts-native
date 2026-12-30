// `animation` in a screen of a Stack: each of its pages is a card, with its header, that moves over the one before and away from it.
import { jsx } from "./jsx.ts";
import type { UINode } from "./nodes.ts";
import { StackHeader, registerRouteCards, screenAt, type CardsOf, type StackAnimation, type StackScreenOptions, type StackScreens } from "./router.ts";

export function openRoutesInCards(): void { registerRouteCards({ moves: movesIn, show: (own) => jsx(Cards, own) }); }
function optionsIn(stack: StackScreens, name: string): StackScreenOptions { return { ...stack.base, ...stack.screens.find((one) => one.name === name)?.options }; }
function movesIn(stack: StackScreens, name: string): boolean { return moveOf(optionsIn(stack, name).animation) !== "none"; }
function moveOf(animation: StackAnimation | undefined): string { return animation === "default" ? "slide_from_right" : animation ?? "none"; }

function Cards({ stack, route, held, heldKey, shown, shownKey, seen, covered }: CardsOf): UINode {
  const path = route.path.get(), name = screenAt(stack, path), at = (route.holder ?? route).at - route.start, key = shownKey === "" ? `${at}:${path.split("?")[0] ?? ""}` : shownKey;
  if (key !== seen.key) {
    seen.way = seen.key === "" || at === seen.at || at > seen.at && !movesIn(stack, name) ? "still" : at > seen.at ? "forth" : "back";
    seen.key = key;
    if (shownKey !== "") seen.name = name;
  }
  seen.at = at;
  const card = (own: string, inside: UINode, ofKey: string): UINode => {
    const options = optionsIn(stack, own);
    return jsx("div", {
      className: "ntui-card ntui-card-" + moveOf(options.animation), leaveClassName: "ntui-card-out", onAnimationEnd: ofKey === key ? (event) => { if (event.animationName.startsWith("ntui-")) covered(); } : undefined,
      style: { display: "flex", flexDirection: "column", position: "absolute", top: 0, left: 0, right: 0, bottom: 0, ...options.contentStyle }, children: [
        jsx(StackHeader, { stack, name: own }), jsx("div", { className: "ntui-stack-page", style: { flex: 1, minHeight: 0, overflow: "auto" }, children: inside }),
      ],
    }, ofKey);
  };
  return jsx("div", { className: `ntui-cards ntui-${seen.way}${held === undefined ? "" : " ntui-holds"}`, style: { position: "relative", height: "100%", overflow: "hidden" }, children: [held === undefined ? "" : card(seen.name, held, heldKey), card(name, shown, key)] });
}
