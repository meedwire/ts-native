import { console } from "native:console";
import {
  parse,
  parseDeclarationBlock,
  parseValue,
  type Declaration,
  type ParsedColorValue,
  type ParsedListValue,
  type ParsedValue,
  type StyleRule,
} from "@meedwire/ts-native-ui-css";

function numberOf(value: ParsedValue): number { return value.kind === "number" || value.kind === "length" ? value.value : 0; }
function unitOf(value: ParsedValue): string { return value.kind === "length" ? value.unit : ""; }
function keywordOf(value: ParsedValue): string { return value.kind === "keyword" ? value.value : ""; }

function failTextContract(message: string): never {
  console.log("[text-css-contract] " + message);
  throw new Error(message);
}

function assertKind(value: ParsedValue | undefined, expected: string, label: string): void {
  if (value === undefined) failTextContract(label + " value is undefined");
  const actual = value.kind;
  if (actual !== expected) failTextContract(label + " kind expected " + expected + " got " + actual);
}

function assertKeyword(value: ParsedValue | undefined, expected: string, label: string): void {
  assertKind(value, "keyword", label);
  if (value === undefined) failTextContract(label + " value is undefined");
  const actual = keywordOf(value);
  if (actual !== expected) failTextContract(label + " keyword expected " + expected + " got " + actual);
}

function assertLength(value: ParsedValue | undefined, expected: number, unit: string, label: string): void {
  assertKind(value, "length", label);
  if (value === undefined) failTextContract(label + " value is undefined");
  if (numberOf(value) !== expected) {
    failTextContract(label + " length expected " + expected + " got " + numberOf(value));
  }
  if (unitOf(value) !== unit) {
    failTextContract(label + " unit expected " + unit + " got " + unitOf(value));
  }
}

function assertColor(value: ParsedValue | undefined, r: number, g: number, b: number, a: number, text: string, label: string): void {
  assertKind(value, "color", label);
  if (value === undefined) failTextContract(label + " value is undefined");
  const color = value as ParsedColorValue;
  if (color.r !== r) failTextContract(label + " red expected " + r + " got " + color.r);
  if (color.g !== g) failTextContract(label + " green expected " + g + " got " + color.g);
  if (color.b !== b) failTextContract(label + " blue expected " + b + " got " + color.b);
  if (color.a !== a) failTextContract(label + " alpha expected " + a + " got " + color.a);
  if (color.text !== text) {
    failTextContract(label + " text expected " + text + " got " + color.text);
  }
}

function listItems(value: ParsedValue, expectedCount: number, label: string): ParsedValue[] {
  assertKind(value, "list", label);
  const items = (value as ParsedListValue).items;
  if (items.length !== expectedCount) {
    failTextContract(label + " list count expected " + expectedCount + " got " + items.length);
  }
  return items;
}

function declaration(rule: StyleRule, property: string): Declaration {
  const declarations = parseDeclarationBlock(rule.body);
  let index = 0;
  while (index < declarations.length) {
    const current = declarations[index];
    if (current !== undefined && current.property === property) return current;
    index += 1;
  }
  failTextContract("missing declaration " + property);
}

function declarationValue(rule: StyleRule, property: string): ParsedValue {
  return declaration(rule, property).value;
}

console.log("[text-css-contract] scalar values");
assertKeyword(parseValue("text-transform", "uppercase"), "uppercase", "text-transform uppercase");
assertKeyword(parseValue("white-space", "pre-wrap"), "pre-wrap", "white-space pre-wrap");
assertLength(parseValue("letter-spacing", "2px"), 2, "px", "letter-spacing length");
assertKeyword(parseValue("letter-spacing", "normal"), "normal", "letter-spacing normal");
assertLength(parseValue("word-spacing", "4px"), 4, "px", "word-spacing length");
assertLength(parseValue("text-indent", "12px"), 12, "px", "text-indent length");
assertKeyword(parseValue("text-align", "end"), "end", "text-align end");
assertKeyword(parseValue("direction", "rtl"), "rtl", "direction rtl");
assertKeyword(parseValue("writing-mode", "vertical-rl"), "vertical-rl", "writing-mode vertical-rl");
assertKeyword(parseValue("text-decoration-style", "wavy"), "wavy", "text-decoration-style wavy");
assertLength(parseValue("text-decoration-thickness", "2px"), 2, "px", "text-decoration-thickness length");
assertColor(parseValue("text-decoration-color", "#102030"), 16, 32, 48, 1, "#102030", "text-decoration-color");

console.log("[text-css-contract] decoration line");
const decorationLine = listItems(parseValue("text-decoration-line", "underline overline"), 2, "text-decoration-line list");
assertKeyword(decorationLine[0] as ParsedValue, "underline", "text-decoration-line first");
assertKeyword(decorationLine[1] as ParsedValue, "overline", "text-decoration-line second");

console.log("[text-css-contract] decoration shorthand");
const decoration = listItems(parseValue("text-decoration", "underline wavy #102030 2px"), 4, "text-decoration shorthand");
assertKeyword(decoration[0] as ParsedValue, "underline", "text-decoration shorthand line");
assertKeyword(decoration[1] as ParsedValue, "wavy", "text-decoration shorthand style");
assertColor(decoration[2] as ParsedValue, 16, 32, 48, 1, "#102030", "text-decoration shorthand color");
assertLength(decoration[3] as ParsedValue, 2, "px", "text-decoration shorthand thickness");

console.log("[text-css-contract] shadow");
const shadow = listItems(parseValue("text-shadow", "1px 2px 3px #203040"), 4, "text-shadow");
assertLength(shadow[0] as ParsedValue, 1, "px", "text-shadow offset x");
assertLength(shadow[1] as ParsedValue, 2, "px", "text-shadow offset y");
assertLength(shadow[2] as ParsedValue, 3, "px", "text-shadow blur");
assertColor(shadow[3] as ParsedValue, 32, 48, 64, 1, "#203040", "text-shadow color");

const stylesheet = parse(`
  #base {
    text-transform: none;
    white-space: normal;
    letter-spacing: normal;
    word-spacing: normal;
    text-align: start;
    text-indent: 0px;
    direction: ltr;
    writing-mode: horizontal-tb;
  }

  .article .title {
    text-transform: uppercase;
    white-space: pre-wrap;
    letter-spacing: 2px;
    word-spacing: 4px;
    text-align: end;
    text-indent: 12px;
    text-decoration-line: underline overline;
    text-decoration-style: wavy;
    text-decoration-color: #102030;
    text-decoration-thickness: 2px;
    text-shadow: 1px 2px 3px #203040;
    direction: rtl;
    writing-mode: vertical-rl;
  }

  .article .title {
    text-transform: capitalize !important;
    letter-spacing: normal;
  }
`);

if (stylesheet.rules.length !== 3) failTextContract("stylesheet rule count expected 3 got " + stylesheet.rules.length);
const baseRule = stylesheet.rules[0];
const titleRule = stylesheet.rules[1];
const cascadeRule = stylesheet.rules[2];
if (baseRule === undefined || titleRule === undefined || cascadeRule === undefined) {
  failTextContract("missing text stylesheet base/title/cascade rules");
}
if (baseRule.order !== 0 || titleRule.order !== 1 || cascadeRule.order !== 2) {
  failTextContract("text stylesheet order expected 0/1/2");
}

console.log("[text-css-contract] base rule");
assertKeyword(declarationValue(baseRule, "text-transform"), "none", "base text-transform");
assertKeyword(declarationValue(baseRule, "white-space"), "normal", "base white-space");
assertKeyword(declarationValue(baseRule, "letter-spacing"), "normal", "base letter-spacing");
assertKeyword(declarationValue(baseRule, "word-spacing"), "normal", "base word-spacing");
assertKeyword(declarationValue(baseRule, "text-align"), "start", "base text-align");
assertLength(declarationValue(baseRule, "text-indent"), 0, "px", "base text-indent");
assertKeyword(declarationValue(baseRule, "direction"), "ltr", "base direction");
assertKeyword(declarationValue(baseRule, "writing-mode"), "horizontal-tb", "base writing-mode");

console.log("[text-css-contract] title rule");
assertKeyword(declarationValue(titleRule, "text-transform"), "uppercase", "title text-transform");
assertKeyword(declarationValue(titleRule, "white-space"), "pre-wrap", "title white-space");
assertLength(declarationValue(titleRule, "letter-spacing"), 2, "px", "title letter-spacing");
assertLength(declarationValue(titleRule, "word-spacing"), 4, "px", "title word-spacing");
assertKeyword(declarationValue(titleRule, "text-align"), "end", "title text-align");
assertLength(declarationValue(titleRule, "text-indent"), 12, "px", "title text-indent");
assertColor(declarationValue(titleRule, "text-decoration-color"), 16, 32, 48, 1, "#102030", "title decoration color");
assertLength(declarationValue(titleRule, "text-decoration-thickness"), 2, "px", "title decoration thickness");

console.log("[text-css-contract] title decoration");
const titleDecorationLine = listItems(declarationValue(titleRule, "text-decoration-line"), 2, "title decoration line");
assertKeyword(titleDecorationLine[0] as ParsedValue, "underline", "title decoration underline");
assertKeyword(titleDecorationLine[1] as ParsedValue, "overline", "title decoration overline");

console.log("[text-css-contract] title shadow");
const titleShadow = listItems(declarationValue(titleRule, "text-shadow"), 4, "title text-shadow");
assertLength(titleShadow[0] as ParsedValue, 1, "px", "title shadow x");
assertLength(titleShadow[1] as ParsedValue, 2, "px", "title shadow y");
assertLength(titleShadow[2] as ParsedValue, 3, "px", "title shadow blur");
assertColor(titleShadow[3] as ParsedValue, 32, 48, 64, 1, "#203040", "title shadow color");

console.log("[text-css-contract] cascade rule");
const cascadeTransform = declaration(cascadeRule, "text-transform");
if (!cascadeTransform.important) failTextContract("cascade text-transform important flag missing");
if (cascadeTransform.rawValue !== "capitalize") {
  failTextContract("cascade text-transform raw expected capitalize got " + cascadeTransform.rawValue);
}
assertKeyword(cascadeTransform.value, "capitalize", "cascade text-transform");
assertKeyword(declarationValue(cascadeRule, "letter-spacing"), "normal", "cascade letter-spacing");

console.log("TS_NATIVE_UI_CSS_TEXT_W3C_PARSE_CONTRACT_DONE");
