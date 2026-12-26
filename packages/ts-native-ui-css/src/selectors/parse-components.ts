import type { PseudoState, SelectorComponent, SelectorComponentType, SelectorPart } from "../types";
import { isNameChar, isNameStart, isWhitespace } from "../utils/char";
import { lower } from "../utils/string";

// Grupo vazio compartilhado: componente que nao e `:is`/`:where`/`:not` aponta para ele.
// Nunca e mutado.
const SEL_EMPTY_GROUP: SelectorPart[][] = [];

// Atributos HTML cujo VALOR o seletor compara sem distinguir caixa (HTML Living
// Standard, "Case-sensitivity of selectors"). Fora desta lista o valor e case-sensitive.
const SEL_CASE_INSENSITIVE_VALUE_ATTRIBUTES: string[] = [
  "accept", "accept-charset", "align", "alink", "axis", "bgcolor", "charset", "checked",
  "clear", "codetype", "color", "compact", "declare", "defer", "dir", "direction",
  "disabled", "enctype", "face", "frame", "hreflang", "http-equiv", "lang", "language",
  "link", "media", "method", "multiple", "nohref", "noresize", "noshade", "nowrap",
  "object", "readonly", "rel", "rev", "rules", "scope", "scrolling", "selected", "shape",
  "target", "text", "type", "valign", "valuetype", "vlink",
];

function selAttributeValueIsCaseInsensitive(name: string): boolean {
  let i = 0;
  while (i < SEL_CASE_INSENSITIVE_VALUE_ATTRIBUTES.length) {
    if (SEL_CASE_INSENSITIVE_VALUE_ATTRIBUTES[i] === name) return true;
    i += 1;
  }
  return false;
}

function selIsIdentStart(body: string, index: number): boolean {
  const code = body.charCodeAt(index);
  if (code === 45) {
    // `-` so abre um identificador se seguido de nome-inicio ou outro `-`.
    if (index + 1 >= body.length) return false;
    const next = body.charCodeAt(index + 1);
    return next === 45 || isNameStart(next);
  }
  return isNameStart(code);
}

// `[nome]`, `[nome op valor]`, `[nome op valor i|s]` (Selectors 4). Sintaxe invalida
// (operador desconhecido, valor sem aspas que nao e identificador, lixo no fim) devolve
// `null`, e o seletor inteiro e INVALIDO.
export function parseAttributeComponent(raw: string): SelectorComponent | null {
  if (raw.length < 3 || raw.charCodeAt(0) !== 91 || raw.charCodeAt(raw.length - 1) !== 93) return null;
  const body = raw.slice(1, raw.length - 1);
  let i = 0;
  while (i < body.length && isWhitespace(body.charCodeAt(i))) i += 1;
  const nameStart = i;
  if (i >= body.length || !selIsIdentStart(body, i)) return null;
  while (i < body.length && isNameChar(body.charCodeAt(i))) i += 1;
  const name = lower(body.slice(nameStart, i));
  while (i < body.length && isWhitespace(body.charCodeAt(i))) i += 1;
  if (i >= body.length) return createAttributeComponent(name, "exists", "", false);

  let operator = "";
  const first = body.charCodeAt(i);
  if (first === 61) {
    operator = "=";
    i += 1;
  } else if (
    (first === 126 || first === 124 || first === 94 || first === 36 || first === 42) &&
    i + 1 < body.length &&
    body.charCodeAt(i + 1) === 61
  ) {
    operator = body.charAt(i) + "=";
    i += 2;
  } else {
    return null;
  }
  while (i < body.length && isWhitespace(body.charCodeAt(i))) i += 1;
  if (i >= body.length) return null;

  let value = "";
  const quote = body.charCodeAt(i);
  if (quote === 34 || quote === 39) {
    i += 1;
    let closed = false;
    while (i < body.length) {
      const code = body.charCodeAt(i);
      if (code === 92 && i + 1 < body.length) {
        value += body.charAt(i + 1);
        i += 2;
        continue;
      }
      if (code === quote) {
        closed = true;
        i += 1;
        break;
      }
      value += body.charAt(i);
      i += 1;
    }
    if (!closed) return null;
  } else {
    if (!selIsIdentStart(body, i)) return null;
    const valueStart = i;
    while (i < body.length && isNameChar(body.charCodeAt(i))) i += 1;
    value = body.slice(valueStart, i);
  }

  while (i < body.length && isWhitespace(body.charCodeAt(i))) i += 1;
  let flag = 0;
  if (i < body.length) {
    const code = body.charCodeAt(i);
    if (code === 105 || code === 73) flag = 1;
    else if (code === 115 || code === 83) flag = 2;
    else return null;
    i += 1;
    while (i < body.length && isWhitespace(body.charCodeAt(i))) i += 1;
    if (i < body.length) return null;
  }
  const ignoreCase = flag === 1 || (flag !== 2 && selAttributeValueIsCaseInsensitive(name));
  return createAttributeComponent(name, operator, ignoreCase ? lower(value) : value, ignoreCase);
}

// UMA fabrica so: o objeto tem forma fixa (todos os campos, sempre) e e criado em
// um unico lugar, para nao haver literais com formas diferentes espalhados.
function buildComponent(
  type: SelectorComponentType,
  value: string,
  pseudoState: PseudoState,
  attributeOperator: string,
  attributeValue: string,
  nthA: number,
  nthB: number,
  attributeIgnoreCase: boolean,
  group: SelectorPart[][],
  groupSpecificity: number,
): SelectorComponent {
  return {
    type,
    value,
    pseudoState,
    attributeOperator,
    attributeValue,
    negated: false,
    nthA,
    nthB,
    attributeIgnoreCase,
    group,
    groupSpecificity,
  };
}

function createAttributeComponent(
  name: string,
  operator: string,
  attributeValue: string,
  ignoreCase: boolean,
): SelectorComponent {
  return buildComponent("attribute", name, "none", operator, attributeValue, 0, 0, ignoreCase, SEL_EMPTY_GROUP, 0);
}

export function createComponent(
  type: SelectorComponentType,
  value: string,
): SelectorComponent {
  return buildComponent(type, value, "none", "", "", 0, 0, false, SEL_EMPTY_GROUP, 0);
}

export function createStructuralComponent(
  kind: PseudoState,
  nthA: number,
  nthB: number,
): SelectorComponent {
  return buildComponent("pseudo-class", kind, kind, "", "", nthA, nthB, false, SEL_EMPTY_GROUP, 0);
}

// `:is(...)`, `:where(...)` e `:not(...)`: `value` e o nome; `negated` o chamador liga.
export function createGroupComponent(
  name: string,
  group: SelectorPart[][],
  groupSpecificity: number,
): SelectorComponent {
  return buildComponent("group", name, "none", "", "", 0, 0, false, group, groupSpecificity);
}

export function createPseudoComponent(value: string): SelectorComponent {
  let pseudoState: PseudoState = "none";
  const lowerValue = lower(value);
  if (lowerValue === "active") pseudoState = "active";
  else if (lowerValue === "hover") pseudoState = "hover";
  else if (lowerValue === "focus") pseudoState = "focus";
  else if (lowerValue === "focus-visible") pseudoState = "focus-visible";
  else if (lowerValue === "focus-within") pseudoState = "focus-within";
  else if (lowerValue === "visited") pseudoState = "visited";
  else if (lowerValue === "checked") pseudoState = "checked";
  else if (lowerValue === "disabled") pseudoState = "disabled";
  else if (lowerValue === "enabled") pseudoState = "enabled";
  else if (lowerValue === "placeholder-shown") pseudoState = "placeholder-shown";
  else if (lowerValue === "root") pseudoState = "root";
  else if (lowerValue === "empty") pseudoState = "empty";
  else if (lowerValue === "first-child") pseudoState = "first-child";
  else if (lowerValue === "last-child") pseudoState = "last-child";
  else if (lowerValue === "only-child") pseudoState = "only-child";
  return buildComponent("pseudo-class", lowerValue, pseudoState, "", "", 0, 0, false, SEL_EMPTY_GROUP, 0);
}
