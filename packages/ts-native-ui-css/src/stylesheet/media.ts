import type { MediaCondition, MediaEnvironment, MediaNode, MediaQuery } from "../types";
import { isDigit, isNameChar, isNameStart, isWhitespace } from "../utils/char";
import { lower } from "../utils/string";
import { parseNumber } from "../values/parse-number";

// Media Queries 4: lista de consultas, arvore booleana de recursos, sintaxe de
// intervalo (`width >= 600px`, `400px <= width < 700px`) e a forma classica
// (`min-width: 600px`). Recursos que o motor conhece: `width`, `height`,
// `orientation`, `prefers-color-scheme`, `prefers-reduced-motion`. Qualquer outro recurso (`hover`, `pointer`,
// `resolution`, `color`...) e DESCONHECIDO: nao vale, e `not` dele tambem nao. O motor
// nao inventa resposta para o que o host nao informa.
//
// Resultado de tres valores na avaliacao (0 falso, 1 verdadeiro, 2 desconhecido): uma
// consulta com desconhecido nao casa, mas `(a) or (desconhecido)` ainda vale por `a`.

const MEDIA_FALSE = 0;
const MEDIA_TRUE = 1;
const MEDIA_UNKNOWN = 2;

// Fonte inicial do navegador (16px) para `em`/`rem` em consulta de midia.
const MEDIA_EM_PX = 16;

function mediaNode(kind: "feature" | "and" | "or" | "not" | "unknown", children: MediaNode[], feature: string): MediaNode {
  return {
    kind,
    children,
    feature,
    hasMin: false,
    min: 0,
    minInclusive: true,
    hasMax: false,
    max: 0,
    maxInclusive: true,
    booleanContext: false,
    ident: "",
  };
}

function mediaUnknown(): MediaNode {
  return mediaNode("unknown", [], "");
}

interface MediaScan {
  ok: boolean;
  node: MediaNode;
  end: number;
}

interface MediaLength {
  ok: boolean;
  value: number;
  end: number;
}

function mediaSkipWs(text: string, start: number): number {
  let i = start;
  while (i < text.length && isWhitespace(text.charCodeAt(i))) i += 1;
  return i;
}

function mediaReadIdent(text: string, start: number): number {
  let i = start;
  while (i < text.length && isNameChar(text.charCodeAt(i))) i += 1;
  return i;
}

// Fecha o `(` em `open`: indice do `)` correspondente, ou -1.
function mediaCloseParen(text: string, open: number): number {
  let depth = 0;
  let i = open;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (code === 40) depth += 1;
    else if (code === 41) {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

// Numero com unidade opcional em text[start...]: `600px`, `40em`, `0`, `1.5rem`.
function mediaReadLength(text: string, start: number): MediaLength {
  let i = start;
  if (i < text.length && (text.charCodeAt(i) === 43 || text.charCodeAt(i) === 45)) i += 1;
  const digitsStart = i;
  while (i < text.length && (isDigit(text.charCodeAt(i)) || text.charCodeAt(i) === 46)) i += 1;
  if (i === digitsStart) return { ok: false, value: 0, end: start };
  const parsed = parseNumber(text.slice(start, i));
  if (parsed === null) return { ok: false, value: 0, end: start };
  const number: number = parsed;
  const unitStart = i;
  while (i < text.length && isNameStart(text.charCodeAt(i))) i += 1;
  const unit = lower(text.slice(unitStart, i));
  if (unit.length === 0) {
    // So o zero dispensa unidade.
    if (number === 0) return { ok: true, value: 0, end: i };
    return { ok: false, value: 0, end: start };
  }
  if (unit === "px") return { ok: true, value: number, end: i };
  if (unit === "em" || unit === "rem") return { ok: true, value: number * MEDIA_EM_PX, end: i };
  if (unit === "pt") return { ok: true, value: (number * 4) / 3, end: i };
  if (unit === "pc") return { ok: true, value: number * 16, end: i };
  if (unit === "in") return { ok: true, value: number * 96, end: i };
  if (unit === "cm") return { ok: true, value: (number * 96) / 2.54, end: i };
  if (unit === "mm") return { ok: true, value: (number * 96) / 25.4, end: i };
  if (unit === "q") return { ok: true, value: (number * 96) / 101.6, end: i };
  return { ok: false, value: 0, end: start };
}

function mediaIsLengthFeature(name: string): boolean {
  return name === "width" || name === "height";
}

function mediaIsKnownFeature(name: string): boolean {
  return mediaIsLengthFeature(name) || name === "orientation" || name === "prefers-color-scheme" || name === "prefers-reduced-motion";
}

// Operador de intervalo em text[start...]: devolve o comprimento (0 = nao e operador).
function mediaOperatorLength(text: string, start: number): number {
  const code = text.charCodeAt(start);
  if (code === 61) return 1;
  if (code === 60 || code === 62) {
    return start + 1 < text.length && text.charCodeAt(start + 1) === 61 ? 2 : 1;
  }
  return 0;
}

// Aplica `<valor> <op> <recurso>` ou `<recurso> <op> <valor>` ao no. `featureOnLeft`
// diz de que lado o recurso esta.
function mediaApplyRange(node: MediaNode, operator: string, value: number, featureOnLeft: boolean): void {
  // Normaliza para `recurso OP valor`.
  let op = operator;
  if (!featureOnLeft) {
    if (op === "<") op = ">";
    else if (op === "<=") op = ">=";
    else if (op === ">") op = "<";
    else if (op === ">=") op = "<=";
  }
  if (op === "=") {
    node.hasMin = true;
    node.min = value;
    node.minInclusive = true;
    node.hasMax = true;
    node.max = value;
    node.maxInclusive = true;
  } else if (op === ">" || op === ">=") {
    node.hasMin = true;
    node.min = value;
    node.minInclusive = op === ">=";
  } else {
    node.hasMax = true;
    node.max = value;
    node.maxInclusive = op === "<=";
  }
}

// Conteudo entre parenteses de UM recurso: `width >= 600px`, `min-width: 600px`,
// `orientation: portrait`, `400px <= width <= 700px`, `color`.
function mediaParseFeature(inner: string): MediaNode {
  let i = mediaSkipWs(inner, 0);
  const firstIsIdent = i < inner.length && isNameStart(inner.charCodeAt(i));
  if (firstIsIdent) {
    const nameEnd = mediaReadIdent(inner, i);
    const rawName = lower(inner.slice(i, nameEnd));
    i = mediaSkipWs(inner, nameEnd);
    // `(nome)`: contexto booleano.
    if (i >= inner.length) {
      if (!mediaIsKnownFeature(rawName)) return mediaUnknown();
      const node = mediaNode("feature", [], rawName);
      node.booleanContext = true;
      return node;
    }
    // `(nome: valor)`, com prefixo min-/max- opcional.
    if (inner.charCodeAt(i) === 58) {
      let name = rawName;
      let prefix = 0;
      if (name.length > 4 && name.slice(0, 4) === "min-") {
        prefix = 1;
        name = name.slice(4);
      } else if (name.length > 4 && name.slice(0, 4) === "max-") {
        prefix = 2;
        name = name.slice(4);
      }
      if (!mediaIsKnownFeature(name)) return mediaUnknown();
      i = mediaSkipWs(inner, i + 1);
      const node = mediaNode("feature", [], name);
      if (mediaIsLengthFeature(name)) {
        const length = mediaReadLength(inner, i);
        if (!length.ok || mediaSkipWs(inner, length.end) < inner.length) return mediaUnknown();
        if (prefix === 1) mediaApplyRange(node, ">=", length.value, true);
        else if (prefix === 2) mediaApplyRange(node, "<=", length.value, true);
        else mediaApplyRange(node, "=", length.value, true);
        return node;
      }
      // `min-orientation` e afins nao existem.
      if (prefix !== 0) return mediaUnknown();
      const valueEnd = mediaReadIdent(inner, i);
      if (valueEnd === i || mediaSkipWs(inner, valueEnd) < inner.length) return mediaUnknown();
      node.ident = lower(inner.slice(i, valueEnd));
      return node;
    }
    // `(width >= 600px)`: recurso a esquerda.
    if (!mediaIsLengthFeature(rawName)) return mediaUnknown();
    const node = mediaNode("feature", [], rawName);
    const opLength = mediaOperatorLength(inner, i);
    if (opLength === 0) return mediaUnknown();
    const operator = inner.slice(i, i + opLength);
    i = mediaSkipWs(inner, i + opLength);
    const length = mediaReadLength(inner, i);
    if (!length.ok || mediaSkipWs(inner, length.end) < inner.length) return mediaUnknown();
    mediaApplyRange(node, operator, length.value, true);
    return node;
  }
  // `(600px <= width)` ou `(400px <= width <= 700px)`: valor a esquerda.
  const left = mediaReadLength(inner, i);
  if (!left.ok) return mediaUnknown();
  i = mediaSkipWs(inner, left.end);
  const leftOpLength = mediaOperatorLength(inner, i);
  if (leftOpLength === 0) return mediaUnknown();
  const leftOp = inner.slice(i, i + leftOpLength);
  i = mediaSkipWs(inner, i + leftOpLength);
  const nameEnd = mediaReadIdent(inner, i);
  const name = lower(inner.slice(i, nameEnd));
  if (nameEnd === i || !mediaIsLengthFeature(name)) return mediaUnknown();
  const node = mediaNode("feature", [], name);
  mediaApplyRange(node, leftOp, left.value, false);
  i = mediaSkipWs(inner, nameEnd);
  if (i >= inner.length) return node;
  // Segundo operador: `<valor> OP nome OP <valor>`, os dois no mesmo sentido.
  const rightOpLength = mediaOperatorLength(inner, i);
  if (rightOpLength === 0) return mediaUnknown();
  const rightOp = inner.slice(i, i + rightOpLength);
  if (leftOp === "=" || rightOp === "=") return mediaUnknown();
  const leftAsc = leftOp === "<" || leftOp === "<=";
  const rightAsc = rightOp === "<" || rightOp === "<=";
  if (leftAsc !== rightAsc) return mediaUnknown();
  i = mediaSkipWs(inner, i + rightOpLength);
  const right = mediaReadLength(inner, i);
  if (!right.ok || mediaSkipWs(inner, right.end) < inner.length) return mediaUnknown();
  mediaApplyRange(node, rightOp, right.value, true);
  return node;
}

// `<media-in-parens>`: `( <condicao> )`, `( <recurso> )` ou "general-enclosed".
function mediaParseInParens(text: string, start: number): MediaScan {
  const open = mediaSkipWs(text, start);
  if (open >= text.length) return { ok: false, node: mediaUnknown(), end: open };
  if (text.charCodeAt(open) !== 40) {
    // `nome(...)`: general-enclosed (funcao desconhecida).
    const nameEnd = mediaReadIdent(text, open);
    if (nameEnd > open && nameEnd < text.length && text.charCodeAt(nameEnd) === 40) {
      const close = mediaCloseParen(text, nameEnd);
      if (close < 0) return { ok: false, node: mediaUnknown(), end: open };
      return { ok: true, node: mediaUnknown(), end: close + 1 };
    }
    return { ok: false, node: mediaUnknown(), end: open };
  }
  const close = mediaCloseParen(text, open);
  if (close < 0) return { ok: false, node: mediaUnknown(), end: open };
  const inner = text.slice(open + 1, close);
  const innerStart = mediaSkipWs(inner, 0);
  const startsNested =
    innerStart < inner.length &&
    (inner.charCodeAt(innerStart) === 40 ||
      (lower(inner.slice(innerStart, innerStart + 3)) === "not" &&
        mediaSkipWs(inner, innerStart + 3) < inner.length &&
        inner.charCodeAt(mediaSkipWs(inner, innerStart + 3)) === 40));
  if (startsNested) {
    const nested = mediaParseCondition(inner, 0, true);
    if (nested.ok && mediaSkipWs(inner, nested.end) >= inner.length) {
      return { ok: true, node: nested.node, end: close + 1 };
    }
    return { ok: true, node: mediaUnknown(), end: close + 1 };
  }
  return { ok: true, node: mediaParseFeature(inner), end: close + 1 };
}

// `<media-condition>`: `not <in-parens>` ou `<in-parens> [and <in-parens>]*` ou
// `<in-parens> [or <in-parens>]*` (nao se mistura `and` com `or` no mesmo nivel).
function mediaParseCondition(text: string, start: number, allowOr: boolean): MediaScan {
  let i = mediaSkipWs(text, start);
  const identEnd = mediaReadIdent(text, i);
  if (identEnd > i && lower(text.slice(i, identEnd)) === "not") {
    const inner = mediaParseInParens(text, identEnd);
    if (!inner.ok) return inner;
    const negation = mediaNode("not", [inner.node], "");
    return { ok: true, node: negation, end: inner.end };
  }
  const first = mediaParseInParens(text, i);
  if (!first.ok) return first;
  const children: MediaNode[] = [first.node];
  i = mediaSkipWs(text, first.end);
  let joiner = "";
  while (i < text.length) {
    const wordEnd = mediaReadIdent(text, i);
    const word = lower(text.slice(i, wordEnd));
    if (word !== "and" && word !== "or") break;
    if (word === "or" && !allowOr) return { ok: false, node: mediaUnknown(), end: i };
    if (joiner.length > 0 && joiner !== word) return { ok: false, node: mediaUnknown(), end: i };
    joiner = word;
    const next = mediaParseInParens(text, wordEnd);
    if (!next.ok) return next;
    children.push(next.node);
    i = mediaSkipWs(text, next.end);
  }
  if (joiner.length === 0) return { ok: true, node: first.node, end: first.end };
  return { ok: true, node: mediaNode(joiner === "and" ? "and" : "or", children, ""), end: i };
}

function mediaInvalidQuery(): MediaQuery {
  return { negated: false, mediaType: "invalid", root: undefined };
}

function mediaParseQuery(text: string): MediaQuery {
  let i = mediaSkipWs(text, 0);
  if (i >= text.length) return mediaInvalidQuery();
  let negated = false;
  if (text.charCodeAt(i) === 40) {
    const condition = mediaParseCondition(text, i, true);
    if (!condition.ok || mediaSkipWs(text, condition.end) < text.length) return mediaInvalidQuery();
    return { negated: false, mediaType: "all", root: condition.node };
  }
  const wordEnd = mediaReadIdent(text, i);
  if (wordEnd === i) return mediaInvalidQuery();
  let word = lower(text.slice(i, wordEnd));
  if (word === "not") {
    const afterNot = mediaSkipWs(text, wordEnd);
    if (afterNot < text.length && text.charCodeAt(afterNot) === 40) {
      // `not (condicao)`: negacao de condicao, sem tipo.
      const condition = mediaParseCondition(text, i, true);
      if (!condition.ok || mediaSkipWs(text, condition.end) < text.length) return mediaInvalidQuery();
      return { negated: false, mediaType: "all", root: condition.node };
    }
    negated = true;
    i = afterNot;
    const typeEnd = mediaReadIdent(text, i);
    if (typeEnd === i) return mediaInvalidQuery();
    word = lower(text.slice(i, typeEnd));
    i = typeEnd;
  } else if (word === "only") {
    i = mediaSkipWs(text, wordEnd);
    const typeEnd = mediaReadIdent(text, i);
    if (typeEnd === i) return mediaInvalidQuery();
    word = lower(text.slice(i, typeEnd));
    i = typeEnd;
  } else {
    i = wordEnd;
  }
  if (word === "and" || word === "or" || word === "not" || word === "only" || word === "layer") {
    return mediaInvalidQuery();
  }
  i = mediaSkipWs(text, i);
  if (i >= text.length) return { negated, mediaType: word, root: undefined };
  const andEnd = mediaReadIdent(text, i);
  if (lower(text.slice(i, andEnd)) !== "and") return mediaInvalidQuery();
  const condition = mediaParseCondition(text, andEnd, false);
  if (!condition.ok || mediaSkipWs(text, condition.end) < text.length) return mediaInvalidQuery();
  return { negated, mediaType: word, root: condition.node };
}

// Divide a lista em consultas por virgula de nivel zero.
function mediaSplitList(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (code === 40) depth += 1;
    else if (code === 41 && depth > 0) depth -= 1;
    else if (code === 44 && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
    i += 1;
  }
  out.push(text.slice(start));
  return out;
}

// Prelude de `@media` (`screen and (min-width: 600px), print`). Consulta malformada vira
// "not all" so ela; as outras da lista seguem valendo. Lista vazia = `all`.
export function parseMediaQueryList(prelude: string): MediaQuery[] {
  const entries = mediaSplitList(prelude);
  const queries: MediaQuery[] = [];
  let i = 0;
  while (i < entries.length) {
    const entry = entries[i] ?? "";
    i += 1;
    if (mediaSkipWs(entry, 0) >= entry.length) {
      if (entries.length === 1) queries.push({ negated: false, mediaType: "all", root: undefined });
      else queries.push(mediaInvalidQuery());
      continue;
    }
    queries.push(mediaParseQuery(entry));
  }
  return queries;
}

function mediaEvalFeature(node: MediaNode, env: MediaEnvironment): number {
  const feature = node.feature;
  if (feature === "width" || feature === "height") {
    const actual = feature === "width" ? env.width : env.height;
    if (node.booleanContext) return actual !== 0 ? MEDIA_TRUE : MEDIA_FALSE;
    if (node.hasMin) {
      if (node.minInclusive ? actual < node.min : actual <= node.min) return MEDIA_FALSE;
    }
    if (node.hasMax) {
      if (node.maxInclusive ? actual > node.max : actual >= node.max) return MEDIA_FALSE;
    }
    return MEDIA_TRUE;
  }
  if (feature === "orientation") {
    if (node.booleanContext) return MEDIA_TRUE;
    const portrait = env.height >= env.width;
    if (node.ident === "portrait") return portrait ? MEDIA_TRUE : MEDIA_FALSE;
    if (node.ident === "landscape") return portrait ? MEDIA_FALSE : MEDIA_TRUE;
    return MEDIA_FALSE;
  }
  if (feature === "prefers-color-scheme") {
    if (node.booleanContext) return MEDIA_TRUE;
    if (node.ident === "light" || node.ident === "dark") return node.ident === env.colorScheme ? MEDIA_TRUE : MEDIA_FALSE;
    return MEDIA_FALSE;
  }
  if (feature === "prefers-reduced-motion") {
    // Media Queries 5: sem valor (contexto booleano) vale quando o usuario pediu menos movimento.
    const reduce = env.reducedMotion === "reduce";
    if (node.booleanContext) return reduce ? MEDIA_TRUE : MEDIA_FALSE;
    if (node.ident === "reduce") return reduce ? MEDIA_TRUE : MEDIA_FALSE;
    if (node.ident === "no-preference") return reduce ? MEDIA_FALSE : MEDIA_TRUE;
    return MEDIA_FALSE;
  }
  return MEDIA_UNKNOWN;
}

function mediaEvalNode(node: MediaNode, env: MediaEnvironment): number {
  if (node.kind === "feature") return mediaEvalFeature(node, env);
  if (node.kind === "unknown") return MEDIA_UNKNOWN;
  if (node.kind === "not") {
    const child = node.children[0];
    if (child === undefined) return MEDIA_UNKNOWN;
    const value = mediaEvalNode(child, env);
    if (value === MEDIA_UNKNOWN) return MEDIA_UNKNOWN;
    return value === MEDIA_TRUE ? MEDIA_FALSE : MEDIA_TRUE;
  }
  const isAnd = node.kind === "and";
  let sawUnknown = false;
  let i = 0;
  while (i < node.children.length) {
    const child = node.children[i];
    i += 1;
    if (child === undefined) continue;
    const value = mediaEvalNode(child, env);
    if (value === MEDIA_UNKNOWN) sawUnknown = true;
    else if (isAnd && value === MEDIA_FALSE) return MEDIA_FALSE;
    else if (!isAnd && value === MEDIA_TRUE) return MEDIA_TRUE;
  }
  if (sawUnknown) return MEDIA_UNKNOWN;
  return isAnd ? MEDIA_TRUE : MEDIA_FALSE;
}

function mediaQueryHolds(query: MediaQuery, env: MediaEnvironment): boolean {
  if (query.mediaType === "invalid") return false;
  // O ambiente e uma tela: `all` e `screen` valem, `print` e os tipos mortos nao.
  const typeMatches = query.mediaType === "all" || query.mediaType === "screen";
  let result = typeMatches ? MEDIA_TRUE : MEDIA_FALSE;
  if (result === MEDIA_TRUE && query.root !== undefined) result = mediaEvalNode(query.root, env);
  if (result === MEDIA_UNKNOWN) return false;
  const holds = result === MEDIA_TRUE;
  return query.negated ? !holds : holds;
}

// Assinatura das condicoes ativas: um caractere por bloco `@media` ("1" vale, "0" nao).
// Um bloco vale quando o contido vale E alguma consulta da lista vale. Igual a assinatura
// anterior = nada a invalidar.
export function evaluateMediaSignature(conditions: MediaCondition[], env: MediaEnvironment): string {
  let signature = "";
  let i = 0;
  while (i < conditions.length) {
    const condition = conditions[i];
    let active = false;
    if (condition !== undefined) {
      const parentOk = condition.parent < 0 || signature.charCodeAt(condition.parent) === 49;
      if (parentOk) {
        let q = 0;
        while (q < condition.queries.length) {
          const query = condition.queries[q];
          q += 1;
          if (query !== undefined && mediaQueryHolds(query, env)) {
            active = true;
            break;
          }
        }
      }
    }
    signature += active ? "1" : "0";
    i += 1;
  }
  return signature;
}

export function mediaSignatureActive(signature: string, mediaId: number): boolean {
  if (mediaId < 0) return true;
  return signature.charCodeAt(mediaId) === 49;
}
