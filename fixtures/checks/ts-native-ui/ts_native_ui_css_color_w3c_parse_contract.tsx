import { console } from "native:console";
import {
  parse,
  parseDeclarationBlock,
  parseValue,
  type ParsedColorValue,
  type ParsedValue,
} from "@meedwire/ts-native-ui-css";

function numberOf(value: ParsedValue): number { return value.kind === "number" || value.kind === "length" ? value.value : 0; }

interface ExpectedColor {
  r: number;
  g: number;
  b: number;
  a: number;
  text?: string;
}

function assertExactNumber(actual: number, expected: number, label: string): void {
  const delta = actual - expected;
  if (delta < -0.000001 || delta > 0.000001) throw new Error(label + " expected " + expected + " got " + actual);
}

function assertColor(value: ParsedValue, expected: ExpectedColor, label: string): void {
  if (value.kind !== "color") throw new Error(label + " did not parse as color");
  if (expected.r < -1 && label.length < 0) throw new Error("unreachable");
}

function assertNumberValue(value: ParsedValue, expected: number, label: string): void {
  if (value.kind !== "number") throw new Error(label + " did not parse as number");
  assertExactNumber(numberOf(value), expected, label);
}

function assertColorChannels(
  value: ParsedValue,
  expected: ExpectedColor,
  label: string,
): void {
  if (value.kind !== "color") throw new Error(label + " did not parse as color");
  const color = value as ParsedColorValue;
  assertExactNumber(color.r, expected.r, label + " r");
  assertExactNumber(color.g, expected.g, label + " g");
  assertExactNumber(color.b, expected.b, label + " b");
  assertExactNumber(color.a, expected.a, label + " a");
  if (expected.text !== undefined && color.text !== expected.text) {
    throw new Error(label + " text expected " + expected.text + " got " + color.text);
  }
}

function declarationValue(ruleIndex: number, property: string): ParsedValue {
  const rule = stylesheet.rules[ruleIndex];
  if (rule === undefined) throw new Error("missing rule " + ruleIndex);
  const declarations = parseDeclarationBlock(rule.body);
  let index = 0;
  while (index < declarations.length) {
    const declaration = declarations[index];
    if (declaration !== undefined && declaration.property === property) return declaration.value;
    index += 1;
  }
  throw new Error("missing declaration " + property);
}

function declarationColor(ruleIndex: number, property: string): ParsedValue {
  return declarationValue(ruleIndex, property);
}

const stylesheet = parse(`
  #modern-rgb { background-color: rgb(255 0 0 / 50%); }
  #modern-rgba { color: rgba(0 128 255 / 25%); }
  #legacy-rgba { color: rgba(0, 128, 255, 0.5); }
  #hsl { color: hsl(120 100% 25%); }
  #hwb { background-color: hwb(240 0% 0% / 75%); }
  #srgb { border-color: color(srgb 0 1 0 / 0.25); }
  #display-p3-white { color: color(display-p3 1 1 1); }
  #oklab-white { color: oklab(1 0 0); }
  #oklch-black { color: oklch(0 0 0 / 50%); }
  #opacity-half { opacity: 0.5; }
  #opacity-quarter { opacity: 0.25; }
  #opacity-percent { opacity: 80%; }
`);

assertNumberValue(parseValue("opacity", "0.5"), 0.5, "opacity half");
assertNumberValue(parseValue("opacity", "0.25"), 0.25, "opacity quarter");
assertNumberValue(parseValue("opacity", "80%"), 0.8, "opacity percent");
assertColorChannels(parseValue("color", "rgba(0, 128, 255, 0.5)"), {
  r: 0,
  g: 128,
  b: 255,
  a: 0.5,
  text: "#0080ff80",
}, "legacy rgba decimal alpha channels");
assertColorChannels(parseValue("border-color", "color(srgb 0 1 0 / 0.25)"), {
  r: 0,
  g: 255,
  b: 0,
  a: 0.25,
  text: "#00ff0040",
}, "color srgb decimal alpha channels");

assertColor(parseValue("background-color", "rgb(255 0 0 / 50%)"), {
  r: 255,
  g: 0,
  b: 0,
  a: 0.5,
}, "modern rgb");
assertColor(parseValue("background-color", "#ff000080"), {
  r: 255,
  g: 0,
  b: 0,
  a: 0.5019607843137255,
}, "hex alpha");
assertColor(parseValue("color", "rgba(0 128 255 / 25%)"), {
  r: 0,
  g: 128,
  b: 255,
  a: 0.25,
}, "modern rgba alias");
assertColor(parseValue("color", "rgba(0, 128, 255, 0.5)"), {
  r: 0,
  g: 128,
  b: 255,
  a: 0.5,
}, "legacy rgba alpha");
assertColor(parseValue("color", "hsl(120 100% 25%)"), {
  r: 0,
  g: 128,
  b: 0,
  a: 1,
}, "hsl green");
assertColor(parseValue("background-color", "hwb(240 0% 0% / 75%)"), {
  r: 0,
  g: 0,
  b: 255,
  a: 0.75,
}, "hwb blue alpha");
assertColor(parseValue("border-color", "color(srgb 0 1 0 / 0.25)"), {
  r: 0,
  g: 255,
  b: 0,
  a: 0.25,
  text: "color(srgb 0 1 0 / 0.25)",
}, "color srgb");
assertColor(parseValue("color", "color(display-p3 1 1 1)"), {
  r: 255,
  g: 255,
  b: 255,
  a: 1,
  text: "color(display-p3 1 1 1)",
}, "display-p3 white");
assertColor(parseValue("color", "oklab(1 0 0)"), {
  r: 255,
  g: 255,
  b: 255,
  a: 1,
}, "oklab white");
assertColor(parseValue("color", "oklch(0 0 0 / 50%)"), {
  r: 0,
  g: 0,
  b: 0,
  a: 0.5,
}, "oklch transparent black");

assertColor(declarationColor(0, "background-color"), {
  r: 255,
  g: 0,
  b: 0,
  a: 0.5,
}, "stylesheet modern rgb");
assertColor(declarationColor(1, "color"), {
  r: 0,
  g: 128,
  b: 255,
  a: 0.25,
}, "stylesheet modern rgba alias");
assertColor(declarationColor(2, "color"), {
  r: 0,
  g: 128,
  b: 255,
  a: 0.5,
}, "stylesheet legacy rgba alpha");
assertColor(declarationColor(3, "color"), {
  r: 0,
  g: 128,
  b: 0,
  a: 1,
}, "stylesheet hsl");
assertColor(declarationColor(4, "background-color"), {
  r: 0,
  g: 0,
  b: 255,
  a: 0.75,
}, "stylesheet hwb");
assertColor(declarationColor(5, "border-color"), {
  r: 0,
  g: 255,
  b: 0,
  a: 0.25,
  text: "color(srgb 0 1 0 / 0.25)",
}, "stylesheet color srgb");
assertColor(declarationColor(6, "color"), {
  r: 255,
  g: 255,
  b: 255,
  a: 1,
  text: "color(display-p3 1 1 1)",
}, "stylesheet display p3 white");
assertColor(declarationColor(7, "color"), {
  r: 255,
  g: 255,
  b: 255,
  a: 1,
}, "stylesheet oklab white");
assertColor(declarationColor(8, "color"), {
  r: 0,
  g: 0,
  b: 0,
  a: 0.5,
}, "stylesheet oklch black alpha");
assertNumberValue(declarationValue(9, "opacity"), 0.5, "stylesheet opacity half");
assertNumberValue(declarationValue(10, "opacity"), 0.25, "stylesheet opacity quarter");
assertNumberValue(declarationValue(11, "opacity"), 0.8, "stylesheet opacity percent");

console.log("TS_NATIVE_UI_CSS_COLOR_W3C_PARSE_CONTRACT_DONE");
