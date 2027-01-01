// The `StyleSheet` of React Native. A style is an object of `style`, checked where it is written: there is no table of them, and what is not used costs nothing.
import type { InlineStyle } from "@meedwire/ts-native-ui";

// What `style` takes: a style, a list of them (the last one of a property counts), or nothing (`on && styles.on`).
export type StyleProp = InlineStyle | false | null | undefined | StyleList;
export interface StyleList extends ReadonlyArray<StyleProp> {}
type NamedStyles<T> = { [K in keyof T]: InlineStyle };

function isList(style: InlineStyle | StyleList): style is StyleList { return Array.isArray(style); }
function create<T extends NamedStyles<T>>(styles: T): T { return styles; }
// Of any type, so the copy has the fields that are written and not the hundred that a style may have.
function over<T extends object>(under: T, own: T): T { return { ...under, ...own }; }
function flatten(style: StyleProp): InlineStyle {
  if (style === undefined || style === null || style === false) return {};
  if (!isList(style)) return style;
  let whole: InlineStyle = {}, any = false;
  for (const one of style) {
    const own = styleOfProp(one);
    if (own === undefined) continue;
    whole = any ? over(whole, own) : own;
    any = true;
  }
  return whole;
}
function composeStyles(first: StyleProp, second: StyleProp): StyleProp { return !first ? second : !second ? first : [first, second]; }
// The number of `lineHeight` is of pixels in React Native; in the `style` of an element it is of times the letters.
function inPixels(style: InlineStyle): InlineStyle {
  const line = style.lineHeight, hover = style[":hover"], active = style[":active"];
  let own = typeof line === "number" ? over(style, { lineHeight: line + "px" }) : style;
  if (hover !== undefined && typeof hover.lineHeight === "number") own = over(own, { ":hover": inPixels(hover) });
  if (active !== undefined && typeof active.lineHeight === "number") own = over(own, { ":active": inPixels(active) });
  return own;
}
// The style that an element gets: what is one already goes as it is.
export function styleOfProp(style: StyleProp): InlineStyle | undefined { return style === undefined || style === null || style === false ? undefined : inPixels(isList(style) ? flatten(style) : style); }

const absoluteFill: InlineStyle = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 };
export const StyleSheet = { create, flatten, compose: composeStyles, absoluteFill, absoluteFillObject: absoluteFill, hairlineWidth: 1 };
