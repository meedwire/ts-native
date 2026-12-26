import { console } from "native:console";
import { parseValue, normalizePropertyName } from "@meedwire/ts-native-ui-css";

const width = parseValue("width", "240px");
const color = parseValue("background-color", "#202020");
const margin = parseValue("margin", "8px 12px");
const marginLeft = parseValue("margin-left", "24px");
const paddingTop = parseValue("padding-top", "6px");
const gap = parseValue("gap", "8px 12px");
const rowGap = parseValue("row-gap", "6px");
const borderLeftWidth = parseValue("border-left-width", "2px");
const borderLeftColor = parseValue("border-left-color", "#ff0000");
const flex = parseValue("flex", "2 0 120px");
const overflow = parseValue("overflow", "hidden auto");
const overflowX = parseValue("overflow-x", "clip");
const overflowClipMargin = parseValue("overflow-clip-margin", "content-box 8px");
const scrollBehavior = parseValue("scroll-behavior", "smooth");
const overscrollBehavior = parseValue("overscroll-behavior", "contain none");
const scrollbarColor = parseValue("scrollbar-color", "#102030 #f0f0f0");
const scrollbarWidth = parseValue("scrollbar-width", "thin");
const scrollSnapType = parseValue("scroll-snap-type", "x mandatory");
const scrollSnapAlign = parseValue("scroll-snap-align", "start center");
const scrollPadding = parseValue("scroll-padding", "1px 2px 3px 4px");
const scrollMargin = parseValue("scroll-margin", "5px 6px");
const normalized = normalizePropertyName("backgroundColor");
if (
  normalized.length === 0 ||
  width.kind.length === 0 ||
  color.kind.length === 0 ||
  margin.kind.length === 0 ||
  marginLeft.kind !== "length" ||
  paddingTop.kind !== "length" ||
  gap.kind !== "list" ||
  rowGap.kind !== "length" ||
  borderLeftWidth.kind !== "length" ||
  borderLeftColor.kind !== "color" ||
  flex.kind !== "list" ||
  overflow.kind !== "list" ||
  overflowX.kind !== "keyword" ||
  overflowClipMargin.kind !== "list" ||
  scrollBehavior.kind !== "keyword" ||
  overscrollBehavior.kind !== "list" ||
  scrollbarColor.kind !== "list" ||
  scrollbarWidth.kind !== "keyword" ||
  scrollSnapType.kind !== "list" ||
  scrollSnapAlign.kind !== "list" ||
  scrollPadding.kind !== "list" ||
  scrollMargin.kind !== "list"
) {
  throw new Error("unexpected empty parse result");
}
console.log("TS_NATIVE_UI_CSS_PARSE_VALUE_BASIC_DONE");
