import type {
  PseudoState,
  SelectorCombinator,
  SelectorComponent,
  SelectorPart,
} from "../types";
import { isNameChar, isNameStart, isWhitespace } from "../utils/char";
import { listed, lower, trim } from "../utils/string";
import { splitTopLevel } from "../utils/split";
import {
  createAttributeComponent,
  createComponent,
  createGroupComponent,
  createPseudoComponent,
  createStructuralComponent,
  parseAttributeComponent,
} from "./parse-components";
import { stateBitOf } from "./state-bits";

// Parser de UM seletor complexo (sem virgula): N partes ligadas por descendente
// (espaco), `>`, `+` e `~`. Cada parte e um composto (`div.a.b#c:not(.x):nth-child(2n+1)`).
//
// Convencao de `SelectorPart.combinator`: o combinador que LIGA A PARTE ANTERIOR a esta
// (a primeira parte e "none"). O casamento anda da direita para a esquerda e consulta o
// combinador da parte em que esta.
//
// Tres resultados, como no navegador:
//   - VALIDO que casa: `parts` com componentes reais;
//   - VALIDO que nunca casa (pseudo-elemento fora `::before`, `::after` e `::backdrop`, `:visited`, `:has()`, pseudo-classe que o
//     motor ainda nao implementa): os componentes existem e nunca casam; numa lista
//     (`.a, .a::marker`) o resto da lista continua valendo;
//   - INVALIDO (sintaxe errada, pseudo desconhecida, combinador sobrando, An+B ruim):
//     `valid=false` e `parts` vazio. Quem monta a regra derruba a REGRA INTEIRA (a lista
//     toda), exceto dentro de `:is()`/`:where()`, cuja lista e tolerante.

export interface SelectorRuntimeParsed {
  text: string;
  specificity: number;
  positionMask: number;
  valid: boolean;
  stateMask: number;
  rightStateMask: number;
  attributeNames: string[];
  parts: SelectorPart[];
}

interface SelectorGroupScan {
  ok: boolean;
  group: SelectorPart[][];
  specificity: number;
}

interface SelectorCompoundScan {
  ok: boolean;
  end: number;
  components: SelectorComponent[];
  // `::before`, `::after` or `::backdrop`: a box in what the compound matches.
  made: string;
}

interface SelectorNthScan {
  ok: boolean;
  a: number;
  b: number;
}

function selScanFail(end: number): SelectorCompoundScan {
  return { ok: false, end, components: [], made: "" };
}

function selReadIdentEnd(text: string, start: number): number {
  let i = start;
  while (i < text.length && isNameChar(text.charCodeAt(i))) i += 1;
  return i;
}

// Posicao do `)` que fecha o `(` em `open`, ou -1.
function selCloseParen(text: string, open: number): number {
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

// Posicao do `]` que fecha o `[` em `open`, ou -1.
function selCloseBracket(text: string, open: number): number {
  let quote = 0;
  let i = open + 1;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (quote !== 0) {
      if (code === 92) i += 1;
      else if (code === quote) quote = 0;
    } else if (code === 34 || code === 39) {
      quote = code;
    } else if (code === 93) {
      return i;
    }
    i += 1;
  }
  return -1;
}

// Inteiro sem sinal em text[start, end); -1 se vazio ou nao numerico.
function selParseDigits(text: string, start: number, end: number): number {
  if (start >= end) return -1;
  let value = 0;
  let i = start;
  while (i < end) {
    const code = text.charCodeAt(i);
    if (code < 48 || code > 57) return -1;
    value = value * 10 + (code - 48);
    i += 1;
  }
  return value;
}

// Inteiro com sinal opcional em text[start, end).
function selParseSigned(text: string, start: number, end: number): SelectorNthScan {
  let sign = 1;
  let from = start;
  if (from < end && text.charCodeAt(from) === 45) {
    sign = -1;
    from += 1;
  } else if (from < end && text.charCodeAt(from) === 43) {
    from += 1;
  }
  const digits = selParseDigits(text, from, end);
  if (digits < 0) return { ok: false, a: 0, b: 0 };
  return { ok: true, a: 0, b: sign * digits };
}

function selCompactLower(raw: string): string {
  let out = "";
  let i = 0;
  while (i < raw.length) {
    if (!isWhitespace(raw.charCodeAt(i))) out += raw.charAt(i);
    i += 1;
  }
  return lower(out);
}

const nobody: SelectorGroupScan = { ok: true, group: [], specificity: 0 };
// Where the ` of S` of `:nth-child(An+B of S)` begins, or -1.
function nthOfAt(argument: string): number {
  for (let i = 1; i + 3 < argument.length; i++) if (isWhitespace(argument.charCodeAt(i)) && isWhitespace(argument.charCodeAt(i + 3)) && lower(argument.slice(i + 1, i + 3)) === "of") return i;
  return -1;
}

// An+B: `odd`, `even`, `5`, `n`, `-n`, `2n`, `2n+1`, `2n + 1`, `-n+3`, `n+7`.
function selParseNth(raw: string): SelectorNthScan {
  const text = selCompactLower(raw);
  if (text.length === 0) return { ok: false, a: 0, b: 0 };
  if (text === "odd") return { ok: true, a: 2, b: 1 };
  if (text === "even") return { ok: true, a: 2, b: 0 };
  let nIndex = -1;
  let i = 0;
  while (i < text.length) {
    if (text.charCodeAt(i) === 110) {
      nIndex = i;
      break;
    }
    i += 1;
  }
  if (nIndex < 0) return selParseSigned(text, 0, text.length);
  let a = 1;
  if (nIndex === 1 && text.charCodeAt(0) === 45) a = -1;
  else if (nIndex === 1 && text.charCodeAt(0) === 43) a = 1;
  else if (nIndex > 0) {
    const parsedA = selParseSigned(text, 0, nIndex);
    if (!parsedA.ok) return parsedA;
    a = parsedA.b;
  }
  if (nIndex === text.length - 1) return { ok: true, a, b: 0 };
  // Depois do `n` so vale `+inteiro` ou `-inteiro`: o sinal e obrigatorio.
  const signCode = text.charCodeAt(nIndex + 1);
  if (signCode !== 43 && signCode !== 45) return { ok: false, a: 0, b: 0 };
  const parsedB = selParseSigned(text, nIndex + 1, text.length);
  if (!parsedB.ok) return parsedB;
  return { ok: true, a, b: parsedB.b };
}

function selEndsAt(text: string, i: number): boolean {
  if (i >= text.length) return true;
  const code = text.charCodeAt(i);
  return isWhitespace(code) || code === 62 || code === 43 || code === 126 || code === 44;
}
// The one with a box of its own at a colon, "" = none. CSS 2 wrote them with a single colon.
function selMadeAt(text: string, i: number): string {
  const start = text.charCodeAt(i + 1) === 58 ? i + 2 : i + 1, name = "::" + lower(text.slice(start, selReadIdentEnd(text, start)));
  return name === "::before" || name === "::after" || name === "::backdrop" ? name : "";
}

function selScanCompound(text: string, start: number): SelectorCompoundScan {
  const components: SelectorComponent[] = [];
  let i = start;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    // Fim do composto: espaco, combinador ou virgula (a virgula so aparece aqui dentro
    // de `:not(...)`, que ja entrega a lista dividida).
    if (selEndsAt(text, i)) break;
    if (code === 42) {
      components.push(createComponent("universal", "*"));
      i += 1;
      continue;
    }
    if (code === 35 || code === 46) {
      const end = selReadIdentEnd(text, i + 1);
      if (end === i + 1) return selScanFail(i);
      // id e classe preservam a caixa: sao case-SENSITIVE em modo padrao.
      components.push(createComponent(code === 35 ? "id" : "class", text.slice(i + 1, end)));
      i = end;
      continue;
    }
    if (code === 91) {
      const close = selCloseBracket(text, i);
      if (close < 0) return selScanFail(i);
      const attribute = parseAttributeComponent(text.slice(i, close + 1));
      if (attribute === null) return selScanFail(i);
      components.push(attribute);
      i = close + 1;
      continue;
    }
    if (code === 58) {
      const made = selMadeAt(text, i);
      if (made.length > 0) {
        if (components.length === 0) components.push(createComponent("universal", "*"));
        const end = i + (text.charCodeAt(i + 1) === 58 ? 0 : -1) + made.length;
        // One with more after it (`::before:hover`) is valid and never matches.
        if (selEndsAt(text, end)) return { ok: true, end, components, made };
      }
      // Os outros nao tem caixa para casar. O seletor e VALIDO (a regra nao cai), so nunca casa.
      if (i + 1 < text.length && text.charCodeAt(i + 1) === 58) {
        const elementEnd = selReadIdentEnd(text, i + 2);
        if (elementEnd === i + 2) return selScanFail(i);
        const elementName = lower(text.slice(i + 2, elementEnd));
        if (!listed(pseudoElements, elementName)) return selScanFail(i);
        let after = elementEnd;
        if (after < text.length && text.charCodeAt(after) === 40) {
          const elementClose = selCloseParen(text, after);
          if (elementClose < 0) return selScanFail(i);
          after = elementClose + 1;
        }
        components.push(createPseudoComponent("::" + elementName));
        i = after;
        continue;
      }
      const nameEnd = selReadIdentEnd(text, i + 1);
      if (nameEnd === i + 1) return selScanFail(i);
      const name = lower(text.slice(i + 1, nameEnd));
      if (nameEnd < text.length && text.charCodeAt(nameEnd) === 40) {
        const close = selCloseParen(text, nameEnd);
        if (close < 0) return selScanFail(i);
        const argument = text.slice(nameEnd + 1, close);
        if (name === "nth-child" || name === "nth-last-child") {
          const of = nthOfAt(argument), nth = selParseNth(of < 0 ? argument : argument.slice(0, of)), among = of < 0 ? nobody : selParseGroup(argument.slice(of + 4), false);
          if (!nth.ok || !among.ok) return selScanFail(i);
          // Counting from the end takes what comes after, that is not known yet.
          if (of >= 0 && name !== "nth-child") components.push(createPseudoComponent(name + "-of"));
          else components.push(createStructuralComponent(name === "nth-child" ? "nth-child" : "nth-last-child", name, nth.a, nth.b, among.group, among.specificity));
        } else if (name === "nth-of-type") {
          const nth = selParseNth(argument);
          if (!nth.ok) return selScanFail(i);
          components.push(createStructuralComponent("nth-child", name, nth.a, nth.b, nobody.group, 0));
        } else if (name === "not" || name === "is" || name === "where" || name === "matches" || name === "-webkit-any") {
          const group = selParseGroup(argument, name !== "not");
          if (!group.ok) return selScanFail(i);
          const component = createGroupComponent(name, group.group, name === "where" ? 0 : group.specificity);
          if (name === "not") component.negated = true;
          components.push(component);
        } else if (name === "dir" && lower(trim(argument)) === "ltr") {
          // The engine writes only from left to right: every element is this, and no other is.
          const component = createGroupComponent(name, nobody.group, 10);
          component.negated = true;
          components.push(component);
        } else if (listed(functionalPseudos, name)) {
          // Valido, mas o motor nao implementa: nunca casa (e a lista do seletor segue).
          components.push(createPseudoComponent(name));
        } else {
          return selScanFail(i);
        }
        i = close + 1;
        continue;
      }
      if (!listed(pseudoClasses, name)) return selScanFail(i);
      // So um `<a>` com endereco tem `href`, e uma pseudo-classe vale o mesmo que um atributo.
      components.push(name === "link" || name === "any-link" ? createAttributeComponent("href", "exists", "", false) : name === "first-of-type" ? createStructuralComponent("nth-child", name, 0, 1, nobody.group, 0) : createPseudoComponent(name));
      i = nameEnd;
      continue;
    }
    if (isNameStart(code)) {
      // Seletor de tipo so abre o composto (`a.b`, nunca `.ba`).
      if (components.length > 0) return selScanFail(i);
      const end = selReadIdentEnd(text, i);
      components.push(createComponent("tag", lower(text.slice(i, end))));
      i = end;
      continue;
    }
    return selScanFail(i);
  }
  return { ok: true, end: i, components, made: "" };
}

// Pseudo-elementos que o navegador conhece. Valido, nunca casa.
const pseudoElements = " before after first-line first-letter placeholder selection marker backdrop file-selector-button cue part slotted target-text " +
  "spelling-error grammar-error highlight view-transition details-content -webkit-scrollbar -webkit-scrollbar-thumb " +
  "-webkit-scrollbar-track -webkit-scrollbar-button -webkit-scrollbar-corner -webkit-resizer -webkit-input-placeholder " +
  "-webkit-search-cancel-button -webkit-inner-spin-button -webkit-outer-spin-button ";

// Pseudo-classes SEM argumento: as que o motor liga a estado (`createPseudoComponent`) e
// as que o navegador conhece e o motor nao implementa (validas, nunca casam).
const pseudoClasses = " hover active focus focus-visible focus-within checked disabled enabled placeholder-shown first-child last-child only-child " +
  "visited link any-link local-link target target-within scope root empty defined first-of-type last-of-type only-of-type read-only " +
  "read-write required optional default indeterminate in-range out-of-range valid invalid user-valid user-invalid blank autofill " +
  "fullscreen modal popover-open open closed playing paused current past future host -webkit-autofill before after first-line " +
  "first-letter ";

const functionalPseudos = " has lang dir nth-last-of-type nth-col nth-last-col host host-context state current ";

// Lista de seletores complexos de `:is`/`:where` (tolerante: argumento invalido e
// descartado e o resto vale) e de `:not` (estrita: um invalido invalida o seletor).
function selParseGroup(argument: string, forgiving: boolean): SelectorGroupScan {
  const entries = splitTopLevel(argument, 44);
  const group: SelectorPart[][] = [];
  let specificity = 0;
  let i = 0;
  if (entries.length === 0) return { ok: forgiving, group, specificity };
  while (i < entries.length) {
    const entry = trim(entries[i] ?? "");
    i += 1;
    if (entry.length === 0) {
      if (forgiving) continue;
      return { ok: false, group, specificity };
    }
    const parsed = parseSelectorRuntime(entry);
    if (!parsed.valid) {
      if (forgiving) continue;
      return { ok: false, group, specificity };
    }
    group.push(parsed.parts);
    if (parsed.specificity > specificity) specificity = parsed.specificity;
  }
  return { ok: true, group, specificity };
}

function selComponentSpecificity(component: SelectorComponent): number {
  if (component.type === "id") return 100;
  if (component.type === "class" || component.type === "attribute" || component.type === "pseudo-class") return 10 + component.groupSpecificity;
  if (component.type === "tag") return 1;
  if (component.type === "group") return component.groupSpecificity;
  return 0;
}

function selComponentPositionBits(component: SelectorComponent): number {
  if (component.type === "group") {
    let bits = 0;
    let a = 0;
    while (a < component.group.length) {
      const parts = component.group[a] ?? [];
      let p = 0;
      while (p < parts.length) {
        const part = parts[p];
        let c = 0;
        while (part !== undefined && c < part.components.length) {
          const inner = part.components[c];
          if (inner !== undefined) bits |= selComponentPositionBits(inner);
          c += 1;
        }
        p += 1;
      }
      a += 1;
    }
    return bits;
  }
  if (component.type !== "pseudo-class") return 0;
  const state = component.pseudoState;
  if (state === "first-child") return 1;
  if (state === "last-child") return 2;
  if (state === "only-child") return 3;
  if (state === "nth-child") return 4;
  if (state === "nth-last-child") return 8;
  if (state === "root") return 16;
  if (state === "empty") return 32;
  return 0;
}

// Acumulador de estado e de atributos consultados por um seletor.
interface SelectorUsage {
  stateMask: number;
  rightStateMask: number;
  attributeNames: string[];
}

function selNoteAttribute(usage: SelectorUsage, name: string): void {
  let i = 0;
  while (i < usage.attributeNames.length) {
    if (usage.attributeNames[i] === name) return;
    i += 1;
  }
  usage.attributeNames.push(name);
}

// `right`: o componente esta no composto mais a direita (estado do proprio elemento).
function selNoteComponentUsage(component: SelectorComponent, right: boolean, usage: SelectorUsage): void {
  if (component.type === "pseudo-class") {
    const bit = stateBitOf(component.pseudoState);
    usage.stateMask |= bit;
    if (right) usage.rightStateMask |= bit;
    if (component.group.length === 0) return;
  }
  if (component.type === "attribute") {
    selNoteAttribute(usage, component.value);
    return;
  }
  if (component.type !== "group" && component.group.length === 0) return;
  let a = 0;
  while (a < component.group.length) {
    const parts = component.group[a] ?? [];
    let p = 0;
    while (p < parts.length) {
      const part = parts[p];
      // Dentro do grupo a ultima parte e o proprio elemento; as anteriores sao contexto.
      const partRight = right && p === parts.length - 1;
      let c = 0;
      while (part !== undefined && c < part.components.length) {
        const inner = part.components[c];
        if (inner !== undefined) selNoteComponentUsage(inner, partRight, usage);
        c += 1;
      }
      p += 1;
    }
    a += 1;
  }
}

function selParseFailure(text: string): SelectorRuntimeParsed {
  return { text, specificity: 0, positionMask: 0, valid: false, stateMask: 0, rightStateMask: 0, attributeNames: [], parts: [] };
}

export function parseSelectorRuntime(selector: string): SelectorRuntimeParsed {
  const text = trim(selector);
  const parts: SelectorPart[] = [];
  let explicit: SelectorCombinator = "none";
  let specificity = 0;
  let positionMask = 0;
  const usage: SelectorUsage = { stateMask: 0, rightStateMask: 0, attributeNames: [] };
  let i = 0;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (isWhitespace(code)) {
      i += 1;
      continue;
    }
    if (code === 62 || code === 43 || code === 126) {
      // Combinador sem parte antes, ou dois seguidos.
      if (parts.length === 0 || explicit !== "none") return selParseFailure(text);
      explicit = code === 62 ? "child" : code === 43 ? "adjacent" : "general";
      i += 1;
      continue;
    }
    const scan = selScanCompound(text, i);
    if (!scan.ok || scan.components.length === 0) return selParseFailure(text);
    let combinator: SelectorCombinator = "none";
    if (parts.length > 0) combinator = explicit === "none" ? "descendant" : explicit;
    parts.push({ components: scan.components, combinator });
    // A box that an element makes is as a child with that name: only rules that name it reach it.
    if (scan.made.length > 0) { parts.push({ components: [createComponent("tag", scan.made)], combinator: "child" }); specificity += 1; }
    explicit = "none";
    let c = 0;
    while (c < scan.components.length) {
      const component = scan.components[c];
      if (component !== undefined) {
        specificity += selComponentSpecificity(component);
        positionMask |= selComponentPositionBits(component);
      }
      c += 1;
    }
    i = scan.end;
  }
  // Combinador pendurado no fim (`a >`) ou texto vazio.
  if (explicit !== "none" || parts.length === 0) return selParseFailure(text);
  // Uso de estado/atributo: so a ULTIMA parte e o proprio elemento.
  let partIndex = 0;
  while (partIndex < parts.length) {
    const part = parts[partIndex];
    const right = partIndex === parts.length - 1;
    let componentIndex = 0;
    while (part !== undefined && componentIndex < part.components.length) {
      const component = part.components[componentIndex];
      if (component !== undefined) selNoteComponentUsage(component, right, usage);
      componentIndex += 1;
    }
    partIndex += 1;
  }
  return {
    text,
    specificity,
    positionMask,
    valid: true,
    stateMask: usage.stateMask,
    rightStateMask: usage.rightStateMask,
    attributeNames: usage.attributeNames,
    parts,
  };
}
