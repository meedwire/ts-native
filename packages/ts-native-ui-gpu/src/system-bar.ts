// How the bar of the system looks in an app with `<AppBar system>` (`ts-native-ui/app-bar`), on the systems with windows. What paints it is of
// each one (`system-bar.ts`). It is looked at when the page is drawn: a page that does not change asks for nothing.
import { mem } from "native:mem";
import { SYSTEM_CLASS, barOfApp } from "@meedwire/ts-native-ui/app-bar";
import { addressOf, type Place } from "@meedwire/ts-native-ui-engine/box-tree/tree";
import { S_FILL, styleOf } from "@meedwire/ts-native-ui-engine/box-tree/tables";
import type { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { isAtEnd, isNamed, paintedOver, type StrippedPage } from "./bar-strips.ts";
import type { QuadStrips } from "./quad-frame.ts";

/** COLOR: 0xrrggbb, -1 for the one of the system. LIGHT: what is written on it is dark. TITLE: undefined for the name of the app. */
export interface SystemBarLook { color: number; light: boolean; title: string | undefined }

/** What of the window (`QuadWindow`) this uses. */
export interface SystemBarPage extends StrippedPage {
  get light(): boolean;
  stale: boolean;
  strips: ((page: StrippedPage, screen: Screen, quads: number) => QuadStrips | undefined) | undefined;
}

/** PAINT is told of each look that is another. */
export function watchSystemBar(page: SystemBarPage, paint: (look: SystemBarLook) => void): void {
  const bar = barOfApp();
  // Those of the app, looked for only when one comes, goes or has another title. A frame reads a few numbers of each.
  let places: Place[] = [], asked = true;
  let shown: Place | undefined = undefined, fill = 0, around = page.around;
  let color = -1, title: string | undefined = undefined;
  bar.painted = (): void => { asked = true; page.stale = true; };
  page.strips = (_page, screen): undefined => {
    if (asked) places = screen.tree.sized.filter((place) => isNamed(place.element?.className, SYSTEM_CLASS));
    let top: Place | undefined = undefined;
    if (bar.mounted === 0) for (const place of places) if (isAtEnd(screen, place, false)) top = place;
    const filled = top === undefined ? 0 : mem.readI32(styleOf(addressOf(top.node)), S_FILL);
    if (!asked && top === shown && filled === fill && page.around === around) return undefined;
    asked = false;
    shown = top;
    fill = filled;
    around = page.around;
    const clear = filled >>> 24 === 0, said = top?.element?.props.title, wasColor = color, wasTitle = title;
    page.above = clear ? around : paintedOver(filled, around);
    const { r, g, b } = page.above;
    color = clear ? -1 : Math.round(r * 255) * 65536 + Math.round(g * 255) * 256 + Math.round(b * 255);
    title = typeof said === "string" ? said : undefined;
    if (color !== wasColor || title !== wasTitle) paint({ color, light: clear || page.light, title });
    return undefined;
  };
}
