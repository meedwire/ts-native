import { Map } from "native:map";
import "native:string";
import { lowered } from "../utils/string";
import { physicalName } from "./logical";

// How the value of each property is read; one may be read in more than one way.
const LENGTH = 1, LIST = 2, COLOR = 4, KEYWORD = 8, NUMBER = 16;
const lengths = "top right bottom left inset width height min-width outline-width outline-offset min-height max-width max-height font-size " +
  "font-stretch font-width font-size-adjust letter-spacing word-spacing tab-size text-indent vertical-align " +
  "text-decoration-thickness text-underline-offset gap row-gap column-gap margin padding border border-width border-radius " +
  "border-image-slice border-image-width border-image-outset flex-basis overflow-clip-margin scroll-padding scroll-margin " +
  "border-spacing margin-top margin-right margin-bottom margin-left padding-top padding-right padding-bottom padding-left scroll-padding-top " +
  "scroll-padding-right scroll-padding-bottom scroll-padding-left scroll-margin-top scroll-margin-right scroll-margin-bottom " +
  "scroll-margin-left border-top-width border-right-width border-bottom-width border-left-width border-top border-right " +
  "border-bottom border-left border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius";
const lists = "border-spacing margin inset padding gap flex-flow border border-color border-width border-style border-radius border-image border-image-slice " +
  "border-image-width border-image-outset border-image-repeat font-family font font-style font-variant font-variant-ligatures " +
  "font-variant-numeric font-variant-east-asian font-variant-alternates font-size-adjust font-feature-settings " +
  "font-variation-settings font-synthesis overflow overscroll-behavior scrollbar-color scrollbar-gutter scroll-snap-type " +
  "scroll-snap-align scroll-padding scroll-margin overflow-clip-margin text-transform white-space text-wrap text-indent " +
  "text-decoration text-decoration-line text-underline-position text-shadow border-top border-right border-bottom border-left " +
  "border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius";
const colors = "color background-color border-color text-decoration-color accent-color outline-color caret-color -hint-color border-top-color " +
  "border-right-color border-bottom-color border-left-color";
const keywords = "display position box-sizing overflow overflow-x overflow-y scroll-behavior overscroll-behavior overscroll-behavior-x " +
  "overscroll-behavior-y scrollbar-width scrollbar-gutter scroll-snap-type scroll-snap-align scroll-snap-stop flex-direction " +
  "flex-wrap flex-flow justify-content align-items align-self align-content text-align text-align-last text-transform " +
  "white-space-collapse white-space-trim text-wrap-mode text-wrap-style overflow-wrap word-wrap word-break line-break hyphens " +
  "text-decoration-line text-decoration-style text-decoration-skip-ink text-underline-position direction unicode-bidi writing-mode " +
  "text-orientation font-style font-stretch font-width font-size-adjust font-kerning font-variant font-variant-ligatures " +
  "font-variant-caps font-variant-numeric font-variant-east-asian font-variant-position font-variant-alternates " +
  "font-synthesis-weight font-synthesis-style font-synthesis-small-caps font-synthesis-position font-feature-settings " +
  "font-variation-settings font-synthesis font-optical-sizing border-style outline-style border-image-source border-image-repeat " +
  "border-top-style border-right-style border-bottom-style border-left-style field-sizing border-collapse table-layout caption-side empty-cells";
const numbers = "opacity flex-grow flex-shrink order z-index -webkit-line-clamp line-height";
const readings = new Map<string, number>();
function note(names: string, kind: number): void {
  for (const name of names.split(" ")) readings.set(name, (readings.get(name) ?? 0) | kind);
}
function reads(property: string, kind: number): boolean {
  // Filled by the first question: an app whose stylesheet was read when it was compiled may never ask.
  if (readings.size === 0) {
    note(lengths, LENGTH);
    note(lists, LIST);
    note(colors, COLOR);
    note(keywords, KEYWORD);
    note(numbers, NUMBER);
  }
  return ((readings.get(property) ?? 0) & kind) !== 0;
}
export function isLengthProperty(property: string): boolean { return reads(property, LENGTH); }
export function isListProperty(property: string): boolean { return reads(property, LIST); }
export function isColorProperty(property: string): boolean { return reads(property, COLOR); }
export function isKeywordProperty(property: string): boolean { return reads(property, KEYWORD); }
export function isNumberProperty(property: string): boolean { return reads(property, NUMBER); }

export function normalizePropertyName(property: string): string {
  // Propriedade customizada (`--Nome`): o nome e case-sensitive e vale como escrito.
  if (property.length > 2 && property.charCodeAt(0) === 45 && property.charCodeAt(1) === 45) return property;
  const out = lowered(property, "-");
  // As formas antigas dos espacos de uma grade.
  if (out === "grid-gap") return "gap";
  if (out === "grid-row-gap") return "row-gap";
  if (out === "grid-column-gap") return "column-gap";
  if (out === "-webkit-filter" || out === "-webkit-backdrop-filter") return out.slice(8);
  return physicalName(out);
}
