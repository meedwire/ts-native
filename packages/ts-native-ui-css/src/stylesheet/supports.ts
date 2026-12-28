import { isNameChar, isWhitespace } from "../utils/char";
import { lower, trim } from "../utils/string";
import { isGridProperty } from "../values/parse-grid";
import { logicalSides } from "../values/logical";
import { parseSelector } from "../selectors/parse-selector";
import {
  isColorProperty,
  isKeywordProperty,
  isLengthProperty,
  isListProperty,
  isNumberProperty,
  normalizePropertyName,
} from "../values/properties";

// CSS Conditional 3, `@supports`: avaliado UMA vez, no parse, contra o que o motor
// realmente reconhece — as tabelas de propriedade de `values/properties.ts` e o parser
// de seletor. `(prop: valor)` vale se a propriedade e conhecida e ha valor; nao valida o
// valor contra a gramatica da propriedade (o parser de valor aceita tudo e cai em
// palavra-chave). `selector(...)` vale se o seletor e sintaticamente valido. Funcao
// desconhecida ("general-enclosed") nao vale.

interface SupportsScan {
  ok: boolean;
  value: boolean;
  end: number;
}

function supportsSkipWs(text: string, start: number): number {
  let i = start;
  while (i < text.length && isWhitespace(text.charCodeAt(i))) i += 1;
  return i;
}

function supportsReadIdent(text: string, start: number): number {
  let i = start;
  while (i < text.length && isNameChar(text.charCodeAt(i))) i += 1;
  return i;
}

function supportsCloseParen(text: string, open: number): number {
  let depth = 0;
  let quote = 0;
  let i = open;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (quote !== 0) {
      if (code === 92) i += 1;
      else if (code === quote) quote = 0;
    } else if (code === 34 || code === 39) {
      quote = code;
    } else if (code === 40) {
      depth += 1;
    } else if (code === 41) {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

// O que o motor le e nao esta nas tabelas de `values/properties.ts`.
const otherKnown = [
  "all", "transform", "transform-origin", "translate", "rotate", "scale", "transition", "transition-property", "transition-duration", "transition-timing-function", "transition-delay",
  "animation", "animation-name", "animation-duration", "animation-timing-function", "animation-delay", "animation-iteration-count", "animation-direction", "animation-fill-mode",
  "animation-play-state", "aspect-ratio", "object-fit", "object-position", "pointer-events", "touch-action", "visibility", "outline", "place-items", "place-content", "place-self", "appearance", "font-weight",
  "filter", "backdrop-filter",
];
function supportsIsKnownProperty(property: string): boolean {
  return (
    isLengthProperty(property) ||
    isListProperty(property) ||
    isColorProperty(property) ||
    isKeywordProperty(property) ||
    isNumberProperty(property) ||
    property === "background" ||
    property === "background-image" ||
    property === "box-shadow" ||
    property === "flex" ||
    property === "flex-flow" ||
    isGridProperty(property) ||
    logicalSides(property) !== undefined ||
    otherKnown.indexOf(property) >= 0
  );
}

function supportsDeclarationHolds(inner: string): boolean {
  const colon = inner.indexOf(":");
  if (colon <= 0) return false;
  const property = normalizePropertyName(lower(trim(inner.slice(0, colon))));
  const value = trim(inner.slice(colon + 1));
  if (property.length === 0 || value.length === 0) return false;
  return supportsIsKnownProperty(property);
}

function supportsParseInParens(text: string, start: number): SupportsScan {
  const open = supportsSkipWs(text, start);
  const nameEnd = supportsReadIdent(text, open);
  if (nameEnd > open && nameEnd < text.length && text.charCodeAt(nameEnd) === 40) {
    const close = supportsCloseParen(text, nameEnd);
    if (close < 0) return { ok: false, value: false, end: open };
    const name = lower(text.slice(open, nameEnd));
    if (name === "selector") {
      const selector = parseSelector(text.slice(nameEnd + 1, close));
      return { ok: true, value: selector.valid, end: close + 1 };
    }
    // Funcao desconhecida: general-enclosed, nao vale.
    return { ok: true, value: false, end: close + 1 };
  }
  if (open >= text.length || text.charCodeAt(open) !== 40) return { ok: false, value: false, end: open };
  const close = supportsCloseParen(text, open);
  if (close < 0) return { ok: false, value: false, end: open };
  const inner = text.slice(open + 1, close);
  const innerStart = supportsSkipWs(inner, 0);
  const innerNameEnd = supportsReadIdent(inner, innerStart);
  const startsCondition =
    innerStart < inner.length &&
    (inner.charCodeAt(innerStart) === 40 ||
      (lower(inner.slice(innerStart, innerNameEnd)) === "not" && supportsSkipWs(inner, innerNameEnd) > innerNameEnd));
  if (startsCondition) {
    const nested = supportsParseCondition(inner, 0);
    if (nested.ok && supportsSkipWs(inner, nested.end) >= inner.length) {
      return { ok: true, value: nested.value, end: close + 1 };
    }
    return { ok: true, value: false, end: close + 1 };
  }
  return { ok: true, value: supportsDeclarationHolds(inner), end: close + 1 };
}

function supportsParseCondition(text: string, start: number): SupportsScan {
  let i = supportsSkipWs(text, start);
  const identEnd = supportsReadIdent(text, i);
  if (identEnd > i && lower(text.slice(i, identEnd)) === "not") {
    const inner = supportsParseInParens(text, identEnd);
    if (!inner.ok) return inner;
    return { ok: true, value: !inner.value, end: inner.end };
  }
  const first = supportsParseInParens(text, i);
  if (!first.ok) return first;
  let value = first.value;
  i = supportsSkipWs(text, first.end);
  let joiner = "";
  while (i < text.length) {
    const wordEnd = supportsReadIdent(text, i);
    const word = lower(text.slice(i, wordEnd));
    if (word !== "and" && word !== "or") break;
    if (joiner.length > 0 && joiner !== word) return { ok: false, value: false, end: i };
    joiner = word;
    const next = supportsParseInParens(text, wordEnd);
    if (!next.ok) return next;
    value = word === "and" ? value && next.value : value || next.value;
    i = supportsSkipWs(text, next.end);
  }
  return { ok: true, value, end: i };
}

// Prelude de `@supports`. Sintaxe invalida: nao vale (o bloco e descartado).
export function supportsConditionHolds(prelude: string): boolean {
  const scan = supportsParseCondition(prelude, 0);
  if (!scan.ok) return false;
  return supportsSkipWs(prelude, scan.end) >= prelude.length && scan.value;
}
