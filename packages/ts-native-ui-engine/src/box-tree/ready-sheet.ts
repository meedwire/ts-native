// The stylesheet of an app as the compiler left it (`ts-native-ui-app/src/write-sheet.ts`): read whole when the app was compiled, so that opening
// it costs neither the CSS parser nor the rules no element matches. Whatever changes here changes there.
import "native:string";
import type {
  Declaration, FontFaceRule, FontFaceSource, KeyframesRule, KeyframeStop, MediaCondition, MediaNode, MediaQuery, ParsedScalarValue, ParsedSelector, ParsedValue, PseudoState, ReadyCells,
  SelectorCombinator, SelectorComponent, SelectorComponentType, SelectorPart, StyleRule, Stylesheet,
} from "@meedwire/ts-native-ui-css";
import { internMathProgram } from "@meedwire/ts-native-ui-css";
import type { CascadeEntry } from "./cascade";

export const COMBINATORS: SelectorCombinator[] = ["none", "descendant", "child", "adjacent", "general"];
export const COMPONENTS: SelectorComponentType[] = ["universal", "tag", "id", "class", "pseudo-class", "attribute", "group"];
// The first ones have only a name.
export const C_NAMED = 4;
export const STATES: PseudoState[] = [
  "none", "active", "hover", "focus", "visited", "checked", "disabled", "enabled", "focus-visible", "focus-within", "placeholder-shown", "root", "empty",
  "first-child", "last-child", "only-child", "nth-child", "nth-last-child", "open",
];
// The ids of what is not a longhand go down to -3 (`all`).
export const LOWEST_ID = 3;
// What leaves a longhand as if nobody had said it, and what takes it from the parent. There is one of each, so they are known by what they are.
export const UNSET: ParsedScalarValue = { kind: "keyword", value: "unset" }, INHERITED: ParsedScalarValue = { kind: "keyword", value: "inherit" };
export const V_KEYWORD = 0, V_LENGTH = 1, V_COLOR = 2, V_NUMBER = 3, V_STRING = 4, V_LIST = 5, V_CALC = 6;
export const MEDIA_KINDS: MediaNode["kind"][] = ["feature", "and", "or", "not", "unknown"];
export const FACE_STYLES: FontFaceRule["style"][] = ["normal", "italic", "oblique"];

// CELLS: whole numbers from zero up, in digits of five bits from the lowest one; a character is 48 + digit, + 32 if there are more.
class CellReader {
  from: ReadyCells;
  at: number;
  constructor(from: ReadyCells, at: number) { this.from = from; this.at = at; }
  next(): number {
    let out = 0, unit = 1;
    while (true) {
      const digit = this.from.text.charCodeAt(this.at) - 48;
      this.at += 1;
      if (digit < 32) return out + digit * unit;
      out += (digit - 32) * unit;
      unit *= 32;
    }
  }
  flag(): boolean { return this.next() === 1; }
  word(): string { return this.from.words[this.next()]!; }
  // Even: half of it. Odd: the place of the number in the table, for fractions and what is below zero.
  number(): number { const n = this.next(); return n % 2 === 0 ? n / 2 : this.from.numbers[(n - 1) / 2]!; }
  words(): string[] { const out: string[] = []; for (let i = this.next(); i > 0; i--) out.push(this.word()); return out; }
}

function readScalar(r: CellReader, kind: number): ParsedScalarValue {
  if (kind === V_LENGTH) return { kind: "length", value: r.number(), unit: r.word(), numberValue: r.number(), unitText: r.word() };
  if (kind === V_CALC) {
    const text = r.word(), code: number[] = [];
    for (let i = r.next(); i > 0; i--) code.push(r.number());
    const value = internMathProgram(text, code);
    return { kind: "length", value, unit: "calc", numberValue: value, unitText: "calc" };
  }
  if (kind === V_COLOR) return { kind: "color", r: r.number(), g: r.number(), b: r.number(), a: r.number(), text: r.word() };
  if (kind === V_NUMBER) return { kind: "number", value: r.number(), numberValue: r.number() };
  if (kind === V_STRING) return { kind: "string", value: r.word() };
  const word = r.word();
  return word === "unset" ? UNSET : word === "inherit" ? INHERITED : { kind: "keyword", value: word };
}
function readValue(r: CellReader): ParsedValue {
  const kind = r.next();
  if (kind !== V_LIST) return readScalar(r, kind);
  const items: ParsedScalarValue[] = [];
  for (let i = r.next(); i > 0; i--) items.push(readScalar(r, r.next()));
  return { kind: "list", items };
}
// What the rule whose declarations are at AT says.
export function readEntries(from: ReadyCells, at: number): CascadeEntry[] {
  const r = new CellReader(from, at), out: CascadeEntry[] = [];
  for (let i = r.next(); i > 0; i--) {
    const head = r.next(), important = head % 2 === 1, id = (head - (important ? 1 : 0)) / 2 - LOWEST_ID, value = readValue(r);
    if (id < 0) out.push({ id, value, name: r.word(), raw: r.word(), important }); else out.push({ id, value, name: "", raw: "", important });
  }
  return out;
}

function readParts(r: CellReader): SelectorPart[] {
  const out: SelectorPart[] = [];
  for (let i = r.next(); i > 0; i--) {
    const combinator = COMBINATORS[r.next()]!, components: SelectorComponent[] = [];
    for (let c = r.next(); c > 0; c--) components.push(readComponent(r));
    out.push({ components, combinator });
  }
  return out;
}
function readComponent(r: CellReader): SelectorComponent {
  const kind = r.next(), type = COMPONENTS[kind]!, value = r.word();
  if (kind < C_NAMED) return { type, value, pseudoState: "none", attributeOperator: "", attributeValue: "", negated: false, nthA: 0, nthB: 0, attributeIgnoreCase: false, group: [], groupSpecificity: 0 };
  const pseudoState = STATES[r.next()]!, attributeOperator = r.word(), attributeValue = r.word(), negated = r.flag(), nthA = r.number(), nthB = r.number(), attributeIgnoreCase = r.flag();
  const group: SelectorPart[][] = [];
  for (let i = r.next(); i > 0; i--) group.push(readParts(r));
  return { type, value, pseudoState, attributeOperator, attributeValue, negated, nthA, nthB, attributeIgnoreCase, group, groupSpecificity: r.number() };
}
function readSelector(r: CellReader): ParsedSelector {
  return {
    text: r.word(), specificity: r.number(), parts: readParts(r), simpleTagName: r.word(), simpleId: r.word(), simpleClassName: r.word(), simpleUniversal: r.flag(), simpleSupported: r.flag(),
    positionMask: r.number(), valid: true, stateMask: r.number(), rightStateMask: r.number(), attributeNames: r.words(),
  };
}
function readMedia(r: CellReader): MediaNode {
  const kind = MEDIA_KINDS[r.next()]!, children: MediaNode[] = [];
  for (let i = r.next(); i > 0; i--) children.push(readMedia(r));
  return {
    kind, children, feature: r.word(), hasMin: r.flag(), min: r.number(), minInclusive: r.flag(), hasMax: r.flag(), max: r.number(), maxInclusive: r.flag(), booleanContext: r.flag(), ident: r.word(),
  };
}
function readDeclaration(r: CellReader): Declaration { return { property: r.word(), rawValue: r.word(), value: readValue(r), important: r.flag() }; }

// SHEET: everything but the declarations of the rules, which `readEntries` takes from RULES one rule at a time.
export function readSheet(sheet: string, rulesText: string, words: string[], numbers: number[]): Stylesheet {
  const r = new CellReader({ text: sheet, words, numbers }, 0), ready: ReadyCells = { text: rulesText, words, numbers };
  const moves = r.flag(), positionMask = r.number(), stateMask = r.number(), rightStateMask = r.number(), attributeNames = r.words();
  const mediaConditions: MediaCondition[] = [], keyframes: KeyframesRule[] = [], fontFaces: FontFaceRule[] = [], rules: StyleRule[] = [];
  for (let i = r.next(); i > 0; i--) {
    const parent = r.next() - 1, queries: MediaQuery[] = [];
    for (let q = r.next(); q > 0; q--) queries.push({ negated: r.flag(), mediaType: r.word(), root: r.flag() ? readMedia(r) : undefined });
    mediaConditions.push({ queries, parent });
  }
  for (let i = r.next(); i > 0; i--) {
    const name = r.word(), stops: KeyframeStop[] = [];
    for (let s = r.next(); s > 0; s--) {
      const offset = r.number(), timing = r.word(), declarations: Declaration[] = [];
      for (let d = r.next(); d > 0; d--) declarations.push(readDeclaration(r));
      stops.push({ offset, declarations, timing });
    }
    keyframes.push({ name, stops });
  }
  for (let i = r.next(); i > 0; i--) {
    const family = r.word(), weight = r.number(), style = FACE_STYLES[r.next()]!, order = r.next(), sources: FontFaceSource[] = [];
    for (let s = r.next(); s > 0; s--) {
      const url = r.word(), format = r.word();
      sources.push(format === "" ? { kind: "url", url } : { kind: "url", url, format });
    }
    fontFaces.push({ kind: "font-face", family, sources, weight, style, order });
  }
  for (let count = r.next(), order = 0; order < count; order++) {
    const layer = 0 - r.next(), mediaId = r.next() - 1, at = r.next(), selectors: ParsedSelector[] = [];
    for (let s = r.next(); s > 0; s--) selectors.push(readSelector(r));
    rules.push({ kind: "style-rule", selectors, body: "", ready, at, order, layer, mediaId });
  }
  return { moves, rules, fontFaces, keyframes, positionMask, stateMask, rightStateMask, attributeNames, mediaConditions };
}
