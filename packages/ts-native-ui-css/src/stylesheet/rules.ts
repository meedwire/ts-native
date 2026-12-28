import { gridValueHolds, isGridProperty } from "../values/parse-grid";
import type { Declaration, FontFaceRule, FontFaceSource, ParsedSelector, ParsedValue } from "../types";
import { lower, trim } from "../utils/string";
import { findTopLevelSeparator, splitTopLevel } from "../utils/split";
import { isCustomPropertyName, textUsesVar, VAR_PENDING_VALUE } from "../values/custom-properties";
import { startsWithMathFunction } from "../values/parse-math";
import { parseValue } from "../values/parse-value";
import { touchPans } from "../values/touch-action";
import { splitLogical } from "./logical-sides";
import { normalizePropertyName } from "../values/properties";
import { parseSelector } from "../selectors/parse-selector";
import { deriveBackgroundDeclarations } from "../values/parse-background";
import { deriveOutlineDeclarations } from "../values/parse-outline";
import { deriveMotionDeclarations } from "../values/parse-animation";
import { boxItemsFromValue, createDeclaration, deriveCascadeDeclarations, scalarRawValue, stripImportant } from "./declarations";
import { copyRange, findBlockEnd, findBlockStart, withoutComments } from "./source";

export interface ParsedDeclarationSet {
  declarations: Declaration[];
  authoredCount: number;
}

// `a, , b` e `a,` sao listas invalidas: entrada vazia entre/depois de virgula.
function selectorListHasEmptyEntry(raw: string): boolean {
  let rest = raw;
  while (true) {
    const comma = findTopLevelSeparator(rest, 44);
    const entry = trim(comma < 0 ? rest : rest.slice(0, comma));
    if (entry.length === 0) return true;
    if (comma < 0) return false;
    rest = rest.slice(comma + 1);
  }
}

// Os seletores de uma regra; vazio = a lista e invalida, e a regra inteira cai (CSS Syntax 3 / Selectors 4). O que e valido mas nunca
// casa (`::before`, `:visited`) fica na lista.
export function parseRuleSelectors(raw: string): ParsedSelector[] {
  const parsed: ParsedSelector[] = [];
  if (selectorListHasEmptyEntry(raw)) return parsed;
  for (const part of splitTopLevel(raw, 44)) {
    const selector = parseSelector(part);
    if (!selector.valid) return [];
    parsed.push(selector);
  }
  return parsed;
}

export function parseDeclarationText(
  declarationText: string,
): Declaration | undefined {
  let colonIndex = -1;
  let j = 0;
  while (j < declarationText.length) {
    if (declarationText.charCodeAt(j) === 58) {
      colonIndex = j;
      break;
    }
    j += 1;
  }
  if (colonIndex <= 0) return undefined;
  const property = normalizePropertyName(
    trim(copyRange(declarationText, 0, colonIndex)),
  );
  if (property.length === 0) return undefined;
  const importantInfo = stripImportant(
    copyRange(
      declarationText,
      colonIndex + 1,
      declarationText.length,
    ),
  );
  // Propriedade customizada: o valor e o texto CRU (so aparado); quem o interpreta e quem o
  // substitui em `var()` (values/custom-properties.ts + o motor).
  if (isCustomPropertyName(property)) {
    return {
      property,
      rawValue: importantInfo.value,
      value: { kind: "string", value: importantInfo.value },
      important: importantInfo.important,
    };
  }
  // `var()` so se resolve com o ambiente do elemento: a declaracao fica pendente e o motor
  // a parseia depois da substituicao (inclusive derivando os longhands de um atalho).
  if (textUsesVar(importantInfo.value)) {
    return {
      property,
      rawValue: importantInfo.value,
      value: { kind: "keyword", value: VAR_PENDING_VALUE },
      important: importantInfo.important,
    };
  }
  // Trilhas, areas e linhas de uma grade: quem as le e o motor, do texto. Aqui so se diz se valem.
  if (isGridProperty(property)) {
    if (!gridValueHolds(property, importantInfo.value)) return undefined;
    return { property, rawValue: importantInfo.value, value: { kind: "string", value: importantInfo.value }, important: importantInfo.important };
  }
  const value = parseValue(property, importantInfo.value);
  // CSS Values 4: funcao matematica invalida torna a declaracao INVALIDA — ela e descartada
  // e a anterior da cascata continua valendo (nao vira palavra-chave que vence e apaga).
  if (valueIsInvalid(property, value)) return undefined;
  return {
    property,
    rawValue: importantInfo.value,
    value,
    important: importantInfo.important,
  };
}

// CSS Positioned Layout 3: `inset` e o atalho de `top`/`right`/`bottom`/`left` (1 a 4 valores, na
// ordem e com a repeticao do `margin`). Expande NO LUGAR da declaracao, para que `top: 5px`
// escrito depois (ou antes) ganhe/perca pela ordem da fonte como em qualquer atalho.
function pushInsetLonghands(declarations: Declaration[], declaration: Declaration): void {
  const items = boxItemsFromValue(declaration.value);
  if (items === undefined) return;
  const top = items[0];
  const right = items[1];
  const bottom = items[2];
  const left = items[3];
  if (top === undefined || right === undefined || bottom === undefined || left === undefined) return;
  declarations.push(createDeclaration("top", scalarRawValue(top), top, declaration.important));
  declarations.push(createDeclaration("right", scalarRawValue(right), right, declaration.important));
  declarations.push(createDeclaration("bottom", scalarRawValue(bottom), bottom, declaration.important));
  declarations.push(createDeclaration("left", scalarRawValue(left), left, declaration.important));
}

function isDerivableDeclaration(declaration: Declaration): boolean {
  if (isCustomPropertyName(declaration.property)) return false;
  return !(declaration.value.kind === "keyword" && declaration.value.value === VAR_PENDING_VALUE);
}

// Texto de declaracoes ja substituido (`var()` resolvido) -> declaracoes finais, atalhos
// derivados inclusive. E o que o motor chama depois de resolver o ambiente de um elemento.
export function parseDeclarationBlock(text: string): Declaration[] {
  return parseDeclarationSet(text).declarations;
}
// O mesmo, com quantas delas foram escritas: as outras vem dos atalhos.
export function parseDeclarationSet(text: string): ParsedDeclarationSet {
  return parseRuleBody(withoutComments(text));
}

function valueIsInvalid(property: string, value: ParsedValue): boolean {
  if (property === "touch-action") {
    const items = value.kind === "list" ? value.items : [value], words: string[] = [];
    for (const item of items) words.push(item.kind === "keyword" || item.kind === "string" ? item.value : "?");
    return touchPans(words) < 0;
  }
  // `aspect-ratio` que nao e `auto` nem <ratio> (parse-value.ts) sai com a palavra `invalid`.
  if (property === "aspect-ratio" && value.kind === "keyword" && value.value === "invalid") return true;
  if (value.kind === "keyword") return startsWithMathFunction(value.value);
  if (value.kind === "list") {
    let i = 0;
    while (i < value.items.length) {
      const item = value.items[i];
      if (item !== undefined && item.kind === "keyword" && startsWithMathFunction(item.value)) return true;
      i += 1;
    }
  }
  return false;
}

function pushDeclarationText(declarations: Declaration[], text: string): void {
  const declaration = parseDeclarationText(text);
  if (declaration === undefined) return;
  if (declaration.property === "inset") pushInsetLonghands(declarations, declaration);
  else declarations.push(declaration);
}

export function parseRuleBody(
  rawBody: string,
): ParsedDeclarationSet {
  const parts = splitTopLevel(rawBody, 59);
  const declarations: Declaration[] = [];
  let i = 0;
  while (i < parts.length) {
    const sides = splitLogical(parts[i]!);
    if (sides === undefined) pushDeclarationText(declarations, parts[i]!);
    else for (const side of sides) pushDeclarationText(declarations, side);
    i += 1;
  }
  // Declaracoes pendentes de `var()` e customizadas nao entram na derivacao de atalhos: so
  // existem com valor depois da substituicao.
  const derivable: Declaration[] = [];
  let derivableIndex = 0;
  while (derivableIndex < declarations.length) {
    const candidate = declarations[derivableIndex];
    if (candidate !== undefined && isDerivableDeclaration(candidate)) derivable.push(candidate);
    derivableIndex += 1;
  }
  const authoredCount = declarations.length;
  const derived = deriveCascadeDeclarations(derivable);
  const derivedBackground = deriveBackgroundDeclarations(derivable);
  i = 0;
  while (i < derivedBackground.length) {
    const background = derivedBackground[i];
    if (background !== undefined) derived.push(background);
    i += 1;
  }
  const derivedOutline = deriveOutlineDeclarations(derivable);
  i = 0;
  while (i < derivedOutline.length) {
    const outline = derivedOutline[i];
    if (outline !== undefined) derived.push(outline);
    i += 1;
  }
  const derivedMotion = deriveMotionDeclarations(derivable);
  i = 0;
  while (i < derivedMotion.length) {
    const motion = derivedMotion[i];
    if (motion !== undefined) derived.push(motion);
    i += 1;
  }
  i = 0;
  while (i < derived.length) {
    declarations.push(derived[i]!);
    i += 1;
  }
  return { declarations, authoredCount };
}

export function parseFontFaceFamily(rawValue: string): string {
  const trimmed = trim(rawValue);
  if (
    trimmed.length >= 2 &&
    ((trimmed.charCodeAt(0) === 34 &&
      trimmed.charCodeAt(trimmed.length - 1) === 34) ||
      (trimmed.charCodeAt(0) === 39 &&
        trimmed.charCodeAt(trimmed.length - 1) === 39))
  ) {
    return copyRange(trimmed, 1, trimmed.length - 1);
  }
  return trimmed;
}

export function parseFontFaceSources(
  rawValue: string,
): FontFaceSource[] {
  const entries = splitTopLevel(rawValue, 44);
  const out: FontFaceSource[] = [];
  let i = 0;
  while (i < entries.length) {
    const entry = entries[i]!;
    const lowerEntry = lower(entry);
    const urlIndex = lowerEntry.indexOf("url(");
    if (urlIndex >= 0) {
      const open = entry.indexOf("(", urlIndex);
      const close = entry.indexOf(")", open + 1);
      if (open >= 0 && close > open) {
        let url = trim(copyRange(entry, open + 1, close));
        if (
          url.length >= 2 &&
          ((url.charCodeAt(0) === 34 &&
            url.charCodeAt(url.length - 1) === 34) ||
            (url.charCodeAt(0) === 39 && url.charCodeAt(url.length - 1) === 39))
        ) {
          url = copyRange(url, 1, url.length - 1);
        }
        let format: string | undefined = undefined;
        const formatIndex = lowerEntry.indexOf("format(", close);
        if (formatIndex >= 0) {
          const formatOpen = entry.indexOf("(", formatIndex);
          const formatClose = entry.indexOf(")", formatOpen + 1);
          if (formatOpen >= 0 && formatClose > formatOpen) {
            format = trim(
              copyRange(entry, formatOpen + 1, formatClose),
            );
            if (
              format.length >= 2 &&
              ((format.charCodeAt(0) === 34 &&
                format.charCodeAt(format.length - 1) === 34) ||
                (format.charCodeAt(0) === 39 &&
                  format.charCodeAt(format.length - 1) === 39))
            ) {
              format = copyRange(format, 1, format.length - 1);
            }
          }
        }
        if (url.length > 0) {
          if (format === undefined) out.push({ kind: "url", url });
          else out.push({ kind: "url", url, format });
        }
      }
    }
    i += 1;
  }
  return out;
}

export function parseFontFaceRule(
  rawBody: string,
  order: number,
): FontFaceRule | undefined {
  const declarations = parseRuleBody(rawBody).declarations;
  let family = "";
  let sources: FontFaceSource[] = [];
  let weight = 400;
  let style: "normal" | "italic" | "oblique" = "normal";
  let i = 0;
  while (i < declarations.length) {
    const declaration = declarations[i]!;
    if (declaration.property === "font-family") {
      family = parseFontFaceFamily(declaration.rawValue);
    } else if (declaration.property === "src") {
      sources = parseFontFaceSources(declaration.rawValue);
    } else if (declaration.property === "font-weight") {
      if (declaration.value.kind === "number") weight = declaration.value.value;
      else if (declaration.value.kind === "keyword") {
        if (declaration.value.value === "bold") weight = 700;
        else if (declaration.value.value === "normal") weight = 400;
      }
    } else if (
      declaration.property === "font-style" &&
      declaration.value.kind === "keyword"
    ) {
      if (
        declaration.value.value === "normal" ||
        declaration.value.value === "italic" ||
        declaration.value.value === "oblique"
      ) {
        style = declaration.value.value;
      }
    }
    i += 1;
  }
  if (family === "" || sources.length === 0) return undefined;
  return {
    kind: "font-face",
    family,
    sources,
    weight,
    style,
    order,
  };
}

export function extractFontFaces(source: string): FontFaceRule[] {
  const out: FontFaceRule[] = [];
  let order = 0;
  let i = 0;
  while (i < source.length) {
    const at = source.indexOf("@font-face", i);
    if (at < 0) break;
    const blockStart = findBlockStart(source, at);
    if (blockStart < 0) break;
    const blockEnd = findBlockEnd(source, blockStart);
    if (blockEnd < 0) break;
    const body = copyRange(source, blockStart + 1, blockEnd);
    const fontFace = parseFontFaceRule(body, order);
    if (fontFace !== undefined) {
      out.push(fontFace);
      order += 1;
    }
    i = blockEnd + 1;
  }
  return out;
}
