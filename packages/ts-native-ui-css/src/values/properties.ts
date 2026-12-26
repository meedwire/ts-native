import { CSS_LOWER } from "../utils/string";
import { physicalName } from "./logical";

export function isMarginSideProperty(property: string): boolean {
  return (
    property === "margin-top" ||
    property === "margin-right" ||
    property === "margin-bottom" ||
    property === "margin-left"
  );
}

export function isPaddingSideProperty(property: string): boolean {
  return (
    property === "padding-top" ||
    property === "padding-right" ||
    property === "padding-bottom" ||
    property === "padding-left"
  );
}

export function isScrollPaddingSideProperty(property: string): boolean {
  return (
    property === "scroll-padding-top" ||
    property === "scroll-padding-right" ||
    property === "scroll-padding-bottom" ||
    property === "scroll-padding-left"
  );
}

export function isScrollMarginSideProperty(property: string): boolean {
  return (
    property === "scroll-margin-top" ||
    property === "scroll-margin-right" ||
    property === "scroll-margin-bottom" ||
    property === "scroll-margin-left"
  );
}

export function isBorderWidthSideProperty(property: string): boolean {
  return (
    property === "border-top-width" ||
    property === "border-right-width" ||
    property === "border-bottom-width" ||
    property === "border-left-width"
  );
}

export function isBorderColorSideProperty(property: string): boolean {
  return (
    property === "border-top-color" ||
    property === "border-right-color" ||
    property === "border-bottom-color" ||
    property === "border-left-color"
  );
}

export function isBorderStyleSideProperty(property: string): boolean {
  return (
    property === "border-top-style" ||
    property === "border-right-style" ||
    property === "border-bottom-style" ||
    property === "border-left-style"
  );
}

export function isBorderRadiusCornerProperty(
  property: string,
): boolean {
  return (
    property === "border-top-left-radius" ||
    property === "border-top-right-radius" ||
    property === "border-bottom-right-radius" ||
    property === "border-bottom-left-radius"
  );
}

export function isBorderSideShorthandProperty(
  property: string,
): boolean {
  return (
    property === "border-top" ||
    property === "border-right" ||
    property === "border-bottom" ||
    property === "border-left"
  );
}

export function isLengthProperty(property: string): boolean {
  return (
    // Box offsets (W3C position). Standalone "top"/"right"/"bottom"/"left" do
    // not collide with border-top/margin-left etc — those are matched by the
    // isBorderWidthSideProperty/isMarginSideProperty helpers below.
    property === "top" ||
    property === "right" ||
    property === "bottom" ||
    property === "left" ||
    property === "inset" ||
    property === "width" ||
    property === "height" ||
    property === "min-width" ||
    property === "outline-width" ||
    property === "outline-offset" ||
    property === "min-height" ||
    property === "max-width" ||
    property === "max-height" ||
    property === "font-size" ||
    property === "font-stretch" ||
    property === "font-width" ||
    property === "font-size-adjust" ||
    property === "letter-spacing" ||
    property === "word-spacing" ||
    property === "tab-size" ||
    property === "text-indent" ||
    property === "vertical-align" ||
    property === "text-decoration-thickness" ||
    property === "text-underline-offset" ||
    property === "gap" ||
    property === "row-gap" ||
    property === "column-gap" ||
    property === "margin" ||
    property === "padding" ||
    property === "border" ||
    property === "border-width" ||
    property === "border-radius" ||
    property === "border-image-slice" ||
    property === "border-image-width" ||
    property === "border-image-outset" ||
    property === "flex-basis" ||
    property === "overflow-clip-margin" ||
    property === "scroll-padding" ||
    property === "scroll-margin" ||
    isMarginSideProperty(property) ||
    isPaddingSideProperty(property) ||
    isScrollPaddingSideProperty(property) ||
    isScrollMarginSideProperty(property) ||
    isBorderWidthSideProperty(property) ||
    isBorderSideShorthandProperty(property) ||
    isBorderRadiusCornerProperty(property)
  );
}

export function isListProperty(property: string): boolean {
  return (
    property === "margin" ||
    property === "inset" ||
    property === "padding" ||
    property === "gap" ||
    property === "flex-flow" ||
    property === "border" ||
    property === "border-color" ||
    property === "border-width" ||
    property === "border-style" ||
    property === "border-radius" ||
    property === "border-image" ||
    property === "border-image-slice" ||
    property === "border-image-width" ||
    property === "border-image-outset" ||
    property === "border-image-repeat" ||
    property === "font-family" ||
    property === "font" ||
    property === "font-style" ||
    property === "font-variant" ||
    property === "font-variant-ligatures" ||
    property === "font-variant-numeric" ||
    property === "font-variant-east-asian" ||
    property === "font-variant-alternates" ||
    property === "font-size-adjust" ||
    property === "font-feature-settings" ||
    property === "font-variation-settings" ||
    property === "font-synthesis" ||
    property === "overflow" ||
    property === "overscroll-behavior" ||
    property === "scrollbar-color" ||
    property === "scrollbar-gutter" ||
    property === "scroll-snap-type" ||
    property === "scroll-snap-align" ||
    property === "scroll-padding" ||
    property === "scroll-margin" ||
    property === "overflow-clip-margin" ||
    property === "text-transform" ||
    property === "white-space" ||
    property === "text-wrap" ||
    property === "text-indent" ||
    property === "text-decoration" ||
    property === "text-decoration-line" ||
    property === "text-underline-position" ||
    property === "text-shadow" ||
    isBorderSideShorthandProperty(property) ||
    isBorderRadiusCornerProperty(property)
  );
}

export function isColorProperty(property: string): boolean {
  return (
    property === "color" ||
    property === "background-color" ||
    property === "border-color" ||
    property === "text-decoration-color" ||
    property === "accent-color" ||
    property === "outline-color" ||
    property === "caret-color" ||
    property === "-hint-color" ||
    isBorderColorSideProperty(property)
  );
}

export function isKeywordProperty(property: string): boolean {
  return (
    property === "display" ||
    property === "position" ||
    property === "box-sizing" ||
    property === "overflow" ||
    property === "overflow-x" ||
    property === "overflow-y" ||
    property === "scroll-behavior" ||
    property === "overscroll-behavior" ||
    property === "overscroll-behavior-x" ||
    property === "overscroll-behavior-y" ||
    property === "scrollbar-width" ||
    property === "scrollbar-gutter" ||
    property === "scroll-snap-type" ||
    property === "scroll-snap-align" ||
    property === "scroll-snap-stop" ||
    property === "flex-direction" ||
    property === "flex-wrap" ||
    property === "flex-flow" ||
    property === "justify-content" ||
    property === "align-items" ||
    property === "align-self" ||
    property === "align-content" ||
    property === "text-align" ||
    property === "text-align-last" ||
    property === "text-transform" ||
    property === "white-space-collapse" ||
    property === "white-space-trim" ||
    property === "text-wrap-mode" ||
    property === "text-wrap-style" ||
    property === "overflow-wrap" ||
    property === "word-wrap" ||
    property === "word-break" ||
    property === "line-break" ||
    property === "hyphens" ||
    property === "text-decoration-line" ||
    property === "text-decoration-style" ||
    property === "text-decoration-skip-ink" ||
    property === "text-underline-position" ||
    property === "direction" ||
    property === "unicode-bidi" ||
    property === "writing-mode" ||
    property === "text-orientation" ||
    property === "font-style" ||
    property === "font-stretch" ||
    property === "font-width" ||
    property === "font-size-adjust" ||
    property === "font-kerning" ||
    property === "font-variant" ||
    property === "font-variant-ligatures" ||
    property === "font-variant-caps" ||
    property === "font-variant-numeric" ||
    property === "font-variant-east-asian" ||
    property === "font-variant-position" ||
    property === "font-variant-alternates" ||
    property === "font-synthesis-weight" ||
    property === "font-synthesis-style" ||
    property === "font-synthesis-small-caps" ||
    property === "font-synthesis-position" ||
    property === "font-feature-settings" ||
    property === "font-variation-settings" ||
    property === "font-synthesis" ||
    property === "font-optical-sizing" ||
    property === "border-style" ||
    property === "outline-style" ||
    property === "border-image-source" ||
    property === "border-image-repeat" ||
    isBorderStyleSideProperty(property)
  );
}

export function isNumberProperty(property: string): boolean {
  return (
    property === "opacity" ||
    property === "flex-grow" ||
    property === "flex-shrink" ||
    property === "order" ||
    property === "z-index" ||
    property === "-webkit-line-clamp" ||
    property === "line-height"
  );
}

export function normalizePropertyName(property: string): string {
  // Propriedade customizada (`--Nome`): o nome e case-sensitive e vale como escrito.
  if (property.length > 2 && property.charCodeAt(0) === 45 && property.charCodeAt(1) === 45) return property;
  let out = "";
  let i = 0;
  while (i < property.length) {
    const code = property.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      if (i > 0) out += "-";
      out += CSS_LOWER.charAt(code - 65);
    } else {
      out += property.charAt(i);
    }
    i += 1;
  }
  // As formas antigas dos espacos de uma grade.
  if (out === "grid-gap") return "gap";
  if (out === "grid-row-gap") return "row-gap";
  if (out === "grid-column-gap") return "column-gap";
  if (out === "-webkit-filter" || out === "-webkit-backdrop-filter") return out.slice(8);
  return physicalName(out);
}
