import { console } from "native:console";
import { parse, parseDeclarationBlock, parseValue, type ParsedScalarValue, type ParsedValue } from "@meedwire/ts-native-ui-css";

const stylesheet = parse(`
  div, .card { width: 240px; background-color: #202020; }
  #title { color: white; font-size: 32px; }
  .panel {
    margin: 4px;
    margin-left: 12px !important;
    padding-top: 8px;
    border-left: 2px solid #ff0000;
    border-top-style: dashed;
    border-right: 4px dotted blue;
    border-radius: 10px 20px / 30px 40px;
    border-top-left-radius: 6px 8px;
    border-image: url("frame.png") 30 fill / 4px 8px / 2px round stretch;
    border-image-width: 12px;
    row-gap: 6px;
    column-gap: 10px;
    flex: 2 0 120px;
    overflow: hidden auto;
    overflow-y: clip;
    overscroll-behavior: contain none;
    overscroll-behavior-y: auto;
    scroll-padding: 1px 2px;
    scroll-padding-left: 4px;
    scroll-margin: 5px 6px 7px;
    scroll-margin-right: 8px;
    scroll-snap-type: x mandatory;
    scroll-snap-align: start center;
    scroll-snap-stop: always;
    scroll-behavior: smooth;
    scrollbar-color: #102030 #f0f0f0;
    scrollbar-width: thin;
    scrollbar-gutter: stable both-edges;
    overflow-clip-margin: content-box 8px;
  }
`);

function findDeclaration(ruleIndex: number, property: string) {
  const rule = stylesheet.rules[ruleIndex];
  if (rule === undefined) throw new Error("missing rule");
  const declarations = parseDeclarationBlock(rule.body);
  let found = undefined;
  let i = 0;
  while (i < declarations.length) {
    const declaration = declarations[i];
    if (declaration !== undefined && declaration.property === property) found = declaration;
    i += 1;
  }
  if (found !== undefined) return found;
  throw new Error("missing declaration " + property);
}

function listItem(value: ParsedValue, index: number): ParsedScalarValue {
  if (value.kind !== "list") throw new Error("expected list");
  let found = undefined;
  let i = 0;
  while (i < value.items.length) {
    const item = value.items[i];
    if (i === index && item !== undefined) found = item;
    i += 1;
  }
  if (found !== undefined) return found;
  throw new Error("missing list item");
}

if (stylesheet.rules.length !== 3) throw new Error("expected rule count");
const firstRule = stylesheet.rules[0];
const secondRule = stylesheet.rules[1];
if (firstRule === undefined || secondRule === undefined) throw new Error("missing rules");
if (firstRule.selectors.length !== 2) throw new Error("expected selector list");
if (parseDeclarationBlock(firstRule.body).length !== 2) throw new Error("expected declarations");
const secondRuleSelector = secondRule.selectors[0];
if (secondRuleSelector === undefined || secondRuleSelector.specificity !== 100) throw new Error("bad specificity");
const panelMargin = findDeclaration(2, "margin");
const panelGap = findDeclaration(2, "gap");
const panelBorderWidth = findDeclaration(2, "border-width");
const panelBorderColor = findDeclaration(2, "border-color");
const panelBorderStyle = findDeclaration(2, "border-style");
const panelBorderRadius = findDeclaration(2, "border-radius");
const panelBorderImageSource = findDeclaration(2, "border-image-source");
const panelBorderImageSlice = findDeclaration(2, "border-image-slice");
const panelBorderImageWidth = findDeclaration(2, "border-image-width");
const panelBorderImageOutset = findDeclaration(2, "border-image-outset");
const panelBorderImageRepeat = findDeclaration(2, "border-image-repeat");
const panelFlexGrow = findDeclaration(2, "flex-grow");
const panelFlexBasis = findDeclaration(2, "flex-basis");
const panelOverflowX = findDeclaration(2, "overflow-x");
const panelOverflowY = findDeclaration(2, "overflow-y");
const panelOverscrollX = findDeclaration(2, "overscroll-behavior-x");
const panelOverscrollY = findDeclaration(2, "overscroll-behavior-y");
const panelScrollPadding = findDeclaration(2, "scroll-padding");
const panelScrollPaddingLeft = findDeclaration(2, "scroll-padding-left");
const panelScrollMargin = findDeclaration(2, "scroll-margin");
const panelScrollMarginRight = findDeclaration(2, "scroll-margin-right");
const panelScrollSnapType = findDeclaration(2, "scroll-snap-type");
const panelScrollSnapAlign = findDeclaration(2, "scroll-snap-align");
const panelScrollbarColor = findDeclaration(2, "scrollbar-color");
const panelScrollbarGutter = findDeclaration(2, "scrollbar-gutter");
const panelOverflowClipMargin = findDeclaration(2, "overflow-clip-margin");
if (panelMargin.value.kind !== "list" || !panelMargin.important) throw new Error("bad margin cascade");
if (panelGap.value.kind !== "list") throw new Error("bad gap cascade");
if (panelBorderWidth.value.kind !== "list") throw new Error("bad border width cascade");
if (panelBorderColor.value.kind !== "color") throw new Error("bad border color cascade");
if (panelBorderStyle.value.kind !== "list") throw new Error("bad border style cascade");
const topBorderStyle = listItem(panelBorderStyle.value, 0);
const rightBorderStyle = listItem(panelBorderStyle.value, 1);
if (topBorderStyle.kind !== "keyword" || topBorderStyle.value !== "dashed") throw new Error("bad top border style");
if (rightBorderStyle.kind !== "keyword" || rightBorderStyle.value !== "dotted") throw new Error("bad right border style");
if (panelBorderRadius.value.kind !== "list" || panelBorderRadius.value.items.length !== 9) {
  throw new Error("bad elliptical border radius cascade");
}
const radiusHorizontal = listItem(panelBorderRadius.value, 0);
const radiusSlash = listItem(panelBorderRadius.value, 4);
const radiusVertical = listItem(panelBorderRadius.value, 5);
if (radiusHorizontal.kind !== "length" || radiusHorizontal.value !== 6) throw new Error("bad radius horizontal");
if (radiusSlash.kind !== "keyword" || radiusSlash.value !== "/") throw new Error("bad radius slash");
if (radiusVertical.kind !== "length" || radiusVertical.value !== 8) throw new Error("bad radius vertical");
if (panelBorderImageSource.value.kind !== "string" || panelBorderImageSource.value.value !== "frame.png") {
  throw new Error("bad border image source");
}
if (panelBorderImageSlice.value.kind !== "list" || panelBorderImageSlice.value.items.length !== 2) {
  throw new Error("bad border image slice");
}
if (panelBorderImageWidth.value.kind !== "length" || panelBorderImageWidth.value.value !== 12) {
  throw new Error("bad border image width");
}
if (panelBorderImageOutset.value.kind !== "length" || panelBorderImageOutset.value.value !== 2) {
  throw new Error("bad border image outset");
}
if (panelBorderImageRepeat.value.kind !== "list" || panelBorderImageRepeat.value.items.length !== 2) {
  throw new Error("bad border image repeat");
}
const borderShorthand = parseValue("border", "1px solid red");
const ellipticalRadius = parseValue("border-radius", "4px/8px");
const imageSource = parseValue("border-image-source", "url('frame.png')");
if (borderShorthand.kind !== "list") throw new Error("bad border shorthand parse");
if (ellipticalRadius.kind !== "list" || ellipticalRadius.items.length !== 3) throw new Error("bad elliptical parse");
if (imageSource.kind !== "string" || imageSource.value !== "frame.png") throw new Error("bad image source parse");
if (panelFlexGrow.value.kind !== "number" || panelFlexGrow.value.value !== 2) throw new Error("bad flex grow");
if (panelFlexBasis.value.kind !== "length" || panelFlexBasis.value.value !== 120) throw new Error("bad flex basis");
if (panelOverflowX.value.kind !== "keyword" || panelOverflowX.value.value !== "hidden") throw new Error("bad overflow x cascade");
if (panelOverflowY.value.kind !== "keyword" || panelOverflowY.value.value !== "clip") throw new Error("bad overflow y cascade");
if (panelOverscrollX.value.kind !== "keyword" || panelOverscrollX.value.value !== "contain") throw new Error("bad overscroll x cascade");
if (panelOverscrollY.value.kind !== "keyword" || panelOverscrollY.value.value !== "auto") throw new Error("bad overscroll y cascade");
if (panelScrollPadding.value.kind !== "list" || panelScrollPadding.value.items.length !== 4) throw new Error("bad scroll padding cascade");
if (panelScrollPaddingLeft.value.kind !== "length" || panelScrollPaddingLeft.value.value !== 4) throw new Error("bad scroll padding left");
if (panelScrollMargin.value.kind !== "list" || panelScrollMargin.value.items.length !== 4) throw new Error("bad scroll margin cascade");
if (panelScrollMarginRight.value.kind !== "length" || panelScrollMarginRight.value.value !== 8) throw new Error("bad scroll margin right");
if (panelScrollSnapType.value.kind !== "list" || panelScrollSnapType.value.items.length !== 2) throw new Error("bad scroll snap type");
if (panelScrollSnapAlign.value.kind !== "list" || panelScrollSnapAlign.value.items.length !== 2) throw new Error("bad scroll snap align");
if (panelScrollbarColor.value.kind !== "list" || panelScrollbarColor.value.items.length !== 2) throw new Error("bad scrollbar color");
if (panelScrollbarGutter.value.kind !== "list" || panelScrollbarGutter.value.items.length !== 2) throw new Error("bad scrollbar gutter");
if (panelOverflowClipMargin.value.kind !== "list" || panelOverflowClipMargin.value.items.length !== 2) throw new Error("bad overflow clip margin");
console.log("TS_NATIVE_UI_CSS_PARSE_BASIC_DONE");
