import type { KeyframesRule, MediaCondition, StyleRule, Stylesheet } from "../types";
import { lower, trim } from "../utils/string";
import { splitTopLevel } from "../utils/split";
import { nestedSelector } from "../selectors/nested";
import { isNameChar } from "../utils/char";
import { copyRange, findBlockEnd, findBlockStart, skipSpace, withoutComments } from "./source";
import { extractFontFaces, parseRuleSelectors } from "./rules";
import { parseMediaQueryList } from "./media";
import { supportsConditionHolds } from "./supports";
import { parseKeyframesRule } from "./keyframes";

// Teto de aninhamento de `@media`/`@supports` (CSS Conditional 3 permite aninhar; o teto
// so protege contra entrada patologica).
const PARSE_MAX_AT_RULE_DEPTH = 8;

interface ParseState {
  source: string;
  rules: StyleRule[];
  mediaConditions: MediaCondition[];
  order: number;
  positionMask: number;
  stateMask: number;
  rightStateMask: number;
  attributeNames: string[];
  keyframes: KeyframesRule[];
  layers: Layer[];
}
// Uma camada de `@layer`, na ordem em que apareceu. PARENT: o indice da de fora, -1 = nenhuma.
interface Layer { name: string; parent: number }

function parseNoteAttributeName(state: ParseState, name: string): void {
  let i = 0;
  while (i < state.attributeNames.length) {
    if (state.attributeNames[i] === name) return;
    i += 1;
  }
  state.attributeNames.push(name);
}

// Fim do prelude de uma regra-at: o primeiro `;` ou `{` fora de parenteses e aspas.
// Devolve o indice do terminador, ou -1.
function parseFindAtPreludeEnd(source: string, start: number, end: number): number {
  let depthParen = 0;
  let quote = 0;
  let i = start;
  while (i < end) {
    const code = source.charCodeAt(i);
    if (quote !== 0) {
      if (code === 92) i += 2;
      else {
        if (code === quote) quote = 0;
        i += 1;
      }
      continue;
    }
    if (code === 34 || code === 39) quote = code;
    else if (code === 40) depthParen += 1;
    else if (code === 41 && depthParen > 0) depthParen -= 1;
    else if (depthParen === 0 && (code === 59 || code === 123)) return i;
    i += 1;
  }
  return -1;
}

// CSS Pseudo 4 §4.2: `::placeholder` nao tem caixa propria no motor. A cor dele vira `-hint-color` do campo, numa regra com o seletor do
// campo. So a cor: as outras propriedades do pseudo-elemento nao valem (KNOWN_ISSUES).
const HINT_PARTS = ["::placeholder", "::-webkit-input-placeholder"];

function parseAddHintRules(state: ParseState, selectorText: string, body: string, mediaId: number, layer: number): void {
  let color = "";
  for (const part of splitTopLevel(withoutComments(body), 59)) {
    const colon = part.indexOf(":");
    if (colon > 0 && lower(trim(part.slice(0, colon))) === "color") color = part.slice(colon);
  }
  if (color.length === 0 || parseRuleSelectors(selectorText).length === 0) return;
  for (const part of splitTopLevel(selectorText, 44)) {
    const selector = trim(part), end = HINT_PARTS.find((name) => lower(selector).endsWith(name));
    if (end === undefined) continue;
    const field = selector.slice(0, selector.length - end.length);
    parseAddStyleRule(state, field.length === 0 || field.endsWith(" ") ? field + "*" : field, "-hint-color" + color, mediaId, layer);
  }
}

function parseAddStyleRule(state: ParseState, selectorText: string, body: string, mediaId: number, layer: number): void {
  if (selectorText.indexOf("placeholder") > 0) parseAddHintRules(state, selectorText, body, mediaId, layer);
  const selectors = parseRuleSelectors(selectorText);
  if (selectors.length === 0 || skipSpace(body, 0) >= body.length) return;
  const rule: StyleRule = {
    kind: "style-rule",
    selectors,
    body,
    ready: undefined,
    at: 0,
    order: state.order,
    layer,
    mediaId,
  };
  state.rules.push(rule);
  state.order += 1;
  // What `content: attr(x)` reads is known to the element as what a selector reads.
  for (let at = body.indexOf("attr("); at >= 0; at = body.indexOf("attr(", at + 5)) parseNoteAttributeName(state, lower(trim(body.slice(at + 5, body.indexOf(")", at)))));
  let selectorIndex = 0;
  while (selectorIndex < selectors.length) {
    const parsedSelector = selectors[selectorIndex];
    selectorIndex += 1;
    if (parsedSelector === undefined) continue;
    state.positionMask |= parsedSelector.positionMask;
    state.stateMask |= parsedSelector.stateMask;
    state.rightStateMask |= parsedSelector.rightStateMask;
    let a = 0;
    while (a < parsedSelector.attributeNames.length) {
      parseNoteAttributeName(state, parsedSelector.attributeNames[a] ?? "");
      a += 1;
    }
  }
}

// Nome do at-rule em source[at + 1...], em minusculas.
function parseAtRuleName(source: string, at: number, end: number): string {
  let i = at + 1;
  while (i < end && isNameChar(source.charCodeAt(i))) i += 1;
  return lower(copyRange(source, at + 1, i));
}

// O indice de uma camada dentro de outra; o nome pode ter partes (`a.b`). Sem nome, e sempre outra.
function layerNamed(state: ParseState, path: string, inside: number): number {
  let at = inside;
  for (const part of path.split(".")) {
    const name = trim(part), parent = at;
    at = name.length === 0 ? -1 : state.layers.findIndex((layer) => layer.name === name && layer.parent === parent);
    if (at < 0) { state.layers.push({ name, parent }); at = state.layers.length - 1; }
  }
  return at;
}
// Cascade 5 §6.4.4: uma camada ganha das que vieram antes dela, e as regras direto nela ganham das que estao nas de dentro.
function rankLayers(state: ParseState): void {
  if (state.layers.length === 0) return;
  const order: number[] = [];
  addLayers(state, -1, order);
  for (const rule of state.rules) rule.layer = rule.layer < 0 ? 0 : order.indexOf(rule.layer) - order.length;
}
function addLayers(state: ParseState, inside: number, order: number[]): void {
  for (let i = 0; i < state.layers.length; i++) if (state.layers[i]!.parent === inside) { addLayers(state, i, order); order.push(i); }
}

// CSS Nesting 1: o corpo de uma regra em source[start, end). As declaracoes seguidas sao uma regra; cada bloco de dentro e outra, com o
// seletor de fora no lugar de `&`.
function parseStyleBlock(state: ParseState, selectorText: string, start: number, end: number, mediaId: number, layer: number, depth: number): void {
  const source = state.source, inner = source.indexOf("{", start);
  if (inner < 0 || inner >= end) {
    parseAddStyleRule(state, selectorText, copyRange(source, start, end), mediaId, layer);
    return;
  }
  let from = start, i = skipSpace(source, start);
  while (i < end) {
    const stop = parseFindAtPreludeEnd(source, i, end), custom = source.charCodeAt(i) === 45 && source.charCodeAt(i + 1) === 45;
    if (stop < 0) break;
    if (source.charCodeAt(stop) === 59) { i = skipSpace(source, stop + 1); continue; }
    const blockEnd = findBlockEnd(source, stop);
    // `--x: { ... }`: o bloco e o valor.
    if (custom) { i = skipSpace(source, blockEnd + 1); continue; }
    if (from < i) parseAddStyleRule(state, selectorText, copyRange(source, from, i), mediaId, layer);
    const at = source.charCodeAt(i) === 64, name = at ? parseAtRuleName(source, i, stop) : "", prelude = trim(copyRange(source, at ? i + name.length + 1 : i, stop));
    if (depth < PARSE_MAX_AT_RULE_DEPTH) {
      if (!at) {
        const nested = nestedSelector(selectorText, prelude);
        if (nested.length > 0) parseStyleBlock(state, nested, stop + 1, blockEnd, mediaId, layer, depth + 1);
      } else if (name === "media") {
        state.mediaConditions.push({ queries: parseMediaQueryList(prelude), parent: mediaId });
        parseStyleBlock(state, selectorText, stop + 1, blockEnd, state.mediaConditions.length - 1, layer, depth + 1);
      } else if (name === "supports") {
        if (supportsConditionHolds(prelude)) parseStyleBlock(state, selectorText, stop + 1, blockEnd, mediaId, layer, depth + 1);
      } else if (name === "layer") parseStyleBlock(state, selectorText, stop + 1, blockEnd, mediaId, layerNamed(state, prelude, layer), depth + 1);
    }
    i = skipSpace(source, blockEnd + 1);
    from = i;
  }
  if (from < end) parseAddStyleRule(state, selectorText, copyRange(source, from, end), mediaId, layer);
}

// Lista de regras em source[start, end): regras de estilo e regras-at. Regra-at
// desconhecida (ou cujo bloco nao e suportado) e DESCARTADA inteira sem afetar o resto.
function parseRuleList(state: ParseState, start: number, end: number, mediaId: number, layer: number, depth: number): void {
  const source = state.source;
  let i = skipSpace(source, start);
  while (i < end) {
    if (source.charCodeAt(i) === 64) {
      const preludeEnd = parseFindAtPreludeEnd(source, i, end);
      if (preludeEnd < 0) return;
      if (source.charCodeAt(preludeEnd) === 59) {
        // `@import ...;`, `@charset ...;`, `@namespace ...;`: sem bloco, ignorada. `@layer a, b;` so diz a ordem.
        if (parseAtRuleName(source, i, preludeEnd) === "layer") for (const one of splitTopLevel(copyRange(source, i + 6, preludeEnd), 44)) layerNamed(state, one, layer);
        i = skipSpace(source, preludeEnd + 1);
        continue;
      }
      const blockEnd = findBlockEnd(source, preludeEnd);
      if (blockEnd < 0) return;
      const name = parseAtRuleName(source, i, preludeEnd);
      const nameLength = name.length + 1;
      const prelude = trim(copyRange(source, i + nameLength, preludeEnd));
      if (depth < PARSE_MAX_AT_RULE_DEPTH) {
        if (name === "media") {
          const condition: MediaCondition = { queries: parseMediaQueryList(prelude), parent: mediaId };
          state.mediaConditions.push(condition);
          parseRuleList(state, preludeEnd + 1, blockEnd, state.mediaConditions.length - 1, layer, depth + 1);
        } else if (name === "supports") {
          if (supportsConditionHolds(prelude)) parseRuleList(state, preludeEnd + 1, blockEnd, mediaId, layer, depth + 1);
        } else if (name === "layer") {
          parseRuleList(state, preludeEnd + 1, blockEnd, mediaId, layerNamed(state, prelude, layer), depth + 1);
        } else if (name === "keyframes" || name === "-webkit-keyframes") {
          const keyframes = parseKeyframesRule(prelude, source, preludeEnd + 1, blockEnd);
          if (keyframes !== undefined) state.keyframes.push(keyframes);
        }
      }
      // `@font-face` e lido por `extractFontFaces`; `@keyframes` por `parseKeyframesRule`; `@container`, `@scope`,
      // `@page` e desconhecidas: descartadas.
      i = skipSpace(source, blockEnd + 1);
      continue;
    }
    const blockStart = findBlockStart(source, i);
    if (blockStart < 0 || blockStart >= end) return;
    const selectorText = trim(copyRange(source, i, blockStart));
    const blockEnd = findBlockEnd(source, blockStart);
    if (blockEnd < 0) return;
    if (selectorText.length > 0) {
      parseStyleBlock(state, selectorText, blockStart + 1, blockEnd, mediaId, layer, depth);
    }
    i = skipSpace(source, blockEnd + 1);
  }
}

export function parse(text: string): Stylesheet {
  const source = withoutComments(text);
  const fontFaces = extractFontFaces(source);
  const state: ParseState = {
    source,
    rules: [],
    mediaConditions: [],
    order: 0,
    positionMask: 0,
    stateMask: 0,
    rightStateMask: 0,
    attributeNames: [],
    keyframes: [],
    layers: [],
  };
  parseRuleList(state, 0, source.length, -1, -1, 0);
  rankLayers(state);
  const lowered = source.toLowerCase();
  return {
    moves: lowered.indexOf("transition") >= 0 || lowered.indexOf("animation") >= 0,
    rules: state.rules,
    fontFaces,
    keyframes: state.keyframes,
    positionMask: state.positionMask,
    stateMask: state.stateMask,
    rightStateMask: state.rightStateMask,
    attributeNames: state.attributeNames,
    mediaConditions: state.mediaConditions,
  };
}
