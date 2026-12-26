import type { ParsedSelector, SelectorComponent, SelectorNode, SelectorPart } from "../types";
import { isWhitespace } from "../utils/char";
import { stateBitOf } from "./state-bits";

// Casamento de seletor sobre as `parts` ja parseadas (`runtime.ts`). E o UNICO casador:
// o motor web e o pacote de teste de cena chamam estas funcoes. Nada aqui reparseia
// texto nem aloca string por comparacao — roda por no a cada reconstrucao de cena.
//
// Semantica de caixa (W3C, modo padrao): tipo e nome de atributo sao case-insensitive
// (o valor guardado no componente ja vem em minusculas); id e classe sao case-SENSITIVE.

// Teto de saltos por combinador de cadeia (ancestrais ou irmaos anteriores): protege
// contra arvore patologica sem custar nada em arvore real.
const SELECTOR_MATCH_MAX_HOPS = 4096;

function lowerCode(code: number): number {
  return code >= 65 && code <= 90 ? code + 32 : code;
}

function textEqualsIgnoreCase(source: string, expectedLower: string): boolean {
  if (source.length !== expectedLower.length) return false;
  let i = 0;
  while (i < expectedLower.length) {
    if (lowerCode(source.charCodeAt(i)) !== expectedLower.charCodeAt(i)) return false;
    i += 1;
  }
  return true;
}

function textEqualsExact(source: string, expected: string): boolean {
  if (source.length !== expected.length) return false;
  let i = 0;
  while (i < expected.length) {
    if (source.charCodeAt(i) !== expected.charCodeAt(i)) return false;
    i += 1;
  }
  return true;
}

function textRangeEqualsExact(source: string, start: number, end: number, expected: string): boolean {
  if (end - start !== expected.length) return false;
  let i = 0;
  while (i < expected.length) {
    if (source.charCodeAt(start + i) !== expected.charCodeAt(i)) return false;
    i += 1;
  }
  return true;
}

export function selectorNodeHasClass(node: SelectorNode, className: string): boolean {
  const source = node.className;
  if (source.length === 0 || className.length === 0) return false;
  let start = 0;
  while (start < source.length) {
    while (start < source.length && isWhitespace(source.charCodeAt(start))) start += 1;
    if (start >= source.length) break;
    let end = start;
    while (end < source.length && !isWhitespace(source.charCodeAt(end))) end += 1;
    if (textRangeEqualsExact(source, start, end, className)) return true;
    start = end + 1;
  }
  return false;
}

// Comparacao de trecho de `source` com `expected` a partir de `offset`. Com
// `ignoreCase`, `expected` ja vem em minusculas (o parser as grava assim).
function textRegionEquals(source: string, offset: number, expected: string, ignoreCase: boolean): boolean {
  if (offset < 0 || offset + expected.length > source.length) return false;
  let i = 0;
  while (i < expected.length) {
    const code = source.charCodeAt(offset + i);
    if ((ignoreCase ? lowerCode(code) : code) !== expected.charCodeAt(i)) return false;
    i += 1;
  }
  return true;
}

function attributeTextContains(source: string, expected: string, ignoreCase: boolean): boolean {
  const last = source.length - expected.length;
  let offset = 0;
  while (offset <= last) {
    if (textRegionEquals(source, offset, expected, ignoreCase)) return true;
    offset += 1;
  }
  return false;
}

// `[a~=v]`: `v` e uma das palavras separadas por espaco de `source`.
function attributeTextHasWord(source: string, expected: string, ignoreCase: boolean): boolean {
  if (expected.length === 0) return false;
  let i = 0;
  while (i < expected.length) {
    if (isWhitespace(expected.charCodeAt(i))) return false;
    i += 1;
  }
  let start = 0;
  while (start < source.length) {
    while (start < source.length && isWhitespace(source.charCodeAt(start))) start += 1;
    if (start >= source.length) break;
    let end = start;
    while (end < source.length && !isWhitespace(source.charCodeAt(end))) end += 1;
    if (end - start === expected.length && textRegionEquals(source, start, expected, ignoreCase)) return true;
    start = end + 1;
  }
  return false;
}

function attributeValueMatches(component: SelectorComponent, actual: string): boolean {
  const operator = component.attributeOperator;
  const expected = component.attributeValue;
  const ignoreCase = component.attributeIgnoreCase;
  if (operator === "=") {
    return actual.length === expected.length && textRegionEquals(actual, 0, expected, ignoreCase);
  }
  if (operator === "~=") return attributeTextHasWord(actual, expected, ignoreCase);
  if (operator === "|=") {
    if (actual.length === expected.length) return textRegionEquals(actual, 0, expected, ignoreCase);
    return (
      actual.length > expected.length &&
      actual.charCodeAt(expected.length) === 45 &&
      textRegionEquals(actual, 0, expected, ignoreCase)
    );
  }
  // `^=`, `$=`, `*=` com valor vazio nao casam nada (Selectors 4).
  if (expected.length === 0) return false;
  if (operator === "^=") return textRegionEquals(actual, 0, expected, ignoreCase);
  if (operator === "$=") return textRegionEquals(actual, actual.length - expected.length, expected, ignoreCase);
  if (operator === "*=") return attributeTextContains(actual, expected, ignoreCase);
  return false;
}

function hasAttribute(node: SelectorNode, component: SelectorComponent): boolean {
  const attrs = node.attributes;
  if (attrs === undefined) return false;
  const name = component.value;
  const exists = component.attributeOperator === "exists";
  let i = 0;
  while (i < attrs.length) {
    const attr = attrs[i];
    i += 1;
    if (attr === undefined) continue;
    if (textEqualsIgnoreCase(attr.name, name)) {
      if (exists) return true;
      return attributeValueMatches(component, attr.value);
    }
  }
  return false;
}

function hasState(node: SelectorNode, state: string): boolean {
  const bit = stateBitOf(state);
  if (bit !== 0 && node.stateBits !== undefined) return (node.stateBits & bit) !== 0;
  const states = node.states;
  if (states === undefined) return false;
  let i = 0;
  while (i < states.length) {
    const candidate = states[i];
    i += 1;
    if (candidate !== undefined && textEqualsIgnoreCase(candidate, state)) return true;
  }
  return false;
}

// Posicao do elemento entre os irmaos ELEMENTO, base 0.
export function selectorNodeSiblingIndex(node: SelectorNode): number {
  const known = node.siblingIndex;
  if (known !== undefined) return known;
  let count = 0;
  let sibling = node.previousSibling;
  while (sibling !== undefined && count < SELECTOR_MATCH_MAX_HOPS) {
    count += 1;
    sibling = sibling.previousSibling;
  }
  return count;
}

// Quantos irmaos elemento o no tem (ele incluido), ou -1 se o chamador nao informou.
// A raiz nao tem pai: e filha unica.
function siblingCountOf(node: SelectorNode): number {
  const parent = node.parent;
  if (parent === undefined) return 1;
  const count = parent.childCount;
  return count === undefined ? -1 : count;
}

// `a*n + b` casa a posicao `position` (base 1) para algum n >= 0.
function matchesNth(a: number, b: number, position: number): boolean {
  if (a === 0) return position === b;
  const diff = position - b;
  if (a > 0) return diff >= 0 && diff % a === 0;
  return diff <= 0 && diff % a === 0;
}

// The position, from 1, among the siblings that are alike: of the same type, or that match S in `:nth-child(An+B of S)`. 0 = it does not match S.
function rankAmong(component: SelectorComponent, node: SelectorNode): number {
  const among = component.group.length > 0;
  if (among && !matchesGroup(component.group, node)) return 0;
  let rank = 1;
  for (let other = node.previousSibling; other !== undefined; other = other.previousSibling) {
    // The rows of a list that are not in view: only how many there are is known, and they count as alike.
    if (other.tagName.length === 0) return rank + (other.siblingIndex ?? 0) + 1;
    if (among ? matchesGroup(component.group, other) : textEqualsIgnoreCase(other.tagName, node.tagName)) rank += 1;
    if (component.nthA === 0 && rank > component.nthB) break;
  }
  return rank;
}

function matchesStructural(component: SelectorComponent, node: SelectorNode): boolean {
  const kind = component.pseudoState;
  if (kind === "first-child") return node.previousSibling === undefined;
  const total = siblingCountOf(node);
  if (kind === "last-child") return total >= 0 && selectorNodeSiblingIndex(node) + 1 === total;
  if (kind === "only-child") return total === 1 && node.previousSibling === undefined;
  if (kind === "nth-child" && (component.group.length > 0 || component.value !== kind)) {
    const rank = rankAmong(component, node);
    return rank > 0 && matchesNth(component.nthA, component.nthB, rank);
  }
  if (kind === "nth-child") {
    return matchesNth(component.nthA, component.nthB, selectorNodeSiblingIndex(node) + 1);
  }
  if (kind === "nth-last-child") {
    return total >= 0 && matchesNth(component.nthA, component.nthB, total - selectorNodeSiblingIndex(node));
  }
  return false;
}

function isStructuralKind(kind: string): boolean {
  return (
    kind === "first-child" ||
    kind === "last-child" ||
    kind === "only-child" ||
    kind === "nth-child" ||
    kind === "nth-last-child"
  );
}

function matchesComponentRaw(component: SelectorComponent, node: SelectorNode): boolean {
  const type = component.type;
  if (type === "universal") return true;
  if (type === "class") return selectorNodeHasClass(node, component.value);
  if (type === "id") return textEqualsExact(node.id, component.value);
  if (type === "tag") return textEqualsIgnoreCase(node.tagName, component.value);
  if (type === "pseudo-class") {
    if (component.pseudoState === "root") return node.parent === undefined;
    if (component.pseudoState === "empty") return node.empty === true;
    if (isStructuralKind(component.pseudoState)) return matchesStructural(component, node);
    return hasState(node, component.value);
  }
  if (type === "attribute") return hasAttribute(node, component);
  return type === "group" && matchesGroup(component.group, node);
}

// `:is`/`:where`/`:not`: alguma alternativa (seletor complexo) casa ESTE no.
function matchesGroup(group: SelectorPart[][], node: SelectorNode): boolean {
  for (const parts of group) if (matchesSelectorParts(parts, node)) return true;
  return false;
}

function matchesComponents(components: SelectorComponent[], node: SelectorNode): boolean {
  if (components.length === 0) return false;
  let i = 0;
  while (i < components.length) {
    const component = components[i];
    i += 1;
    if (component === undefined) return false;
    // `:not(x)`: o componente casa quando o simples NAO casa.
    if (matchesComponentRaw(component, node) === component.negated) return false;
  }
  return true;
}

function matchesChain(parts: SelectorPart[], index: number, node: SelectorNode): boolean {
  const part = parts[index];
  if (part === undefined) return false;
  if (!matchesComponents(part.components, node)) return false;
  if (index === 0) return true;
  const combinator = part.combinator;
  if (combinator === "child") {
    const parent = node.parent;
    return parent !== undefined && matchesChain(parts, index - 1, parent);
  }
  if (combinator === "adjacent") {
    const sibling = node.previousSibling;
    return sibling !== undefined && matchesChain(parts, index - 1, sibling);
  }
  if (combinator === "general") {
    let sibling = node.previousSibling;
    let hops = 0;
    while (sibling !== undefined && hops < SELECTOR_MATCH_MAX_HOPS) {
      if (matchesChain(parts, index - 1, sibling)) return true;
      sibling = sibling.previousSibling;
      hops += 1;
    }
    return false;
  }
  if (combinator === "descendant") {
    let ancestor = node.parent;
    let hops = 0;
    while (ancestor !== undefined && hops < SELECTOR_MATCH_MAX_HOPS) {
      if (matchesChain(parts, index - 1, ancestor)) return true;
      ancestor = ancestor.parent;
      hops += 1;
    }
    return false;
  }
  return false;
}

export function matchesSelectorParts(parts: SelectorPart[], node: SelectorNode): boolean {
  if (parts.length === 0) return false;
  return matchesChain(parts, parts.length - 1, node);
}

export function matchesSelector(selector: ParsedSelector, node: SelectorNode): boolean {
  if (selector.simpleSupported) {
    if (selector.simpleTagName.length > 0 && !textEqualsIgnoreCase(node.tagName, selector.simpleTagName)) {
      return false;
    }
    if (selector.simpleId.length > 0 && !textEqualsExact(node.id, selector.simpleId)) return false;
    if (selector.simpleClassName.length > 0 && !selectorNodeHasClass(node, selector.simpleClassName)) {
      return false;
    }
    return true;
  }
  return matchesSelectorParts(selector.parts, node);
}
