import type { ParsedValue } from "../types";
import { eqIgnoreCase, lower, trim } from "../utils/string";
import { num } from "./factories";
import { parseImageSourceValue } from "./parse-border";
import { parseColor } from "./parse-color";
import { parseFlexValue } from "./parse-flex";
import { parseLength } from "./parse-length";
import { parseList } from "./parse-list";
import { isMathFunctionText, parseMathNumber } from "./parse-math";
import { parseNumber } from "./parse-number";
import { isColorProperty, isKeywordProperty, isLengthProperty, isListProperty, isNumberProperty, normalizePropertyName } from "./properties";

export function parseValue(property: string, value: string): ParsedValue {
  const normalizedProperty = normalizePropertyName(property);
  const normalizedValue = trim(value);
  if (isMathFunctionText(normalizedValue) && !isLengthProperty(normalizedProperty)) {
    // Resultado NUMERO puro (opacity, flex-grow, z-index, line-height...). Resultado dimensao
    // segue pelos ramos de comprimento abaixo; o que nao fecha cai em keyword e a declaracao
    // e descartada por `declarationHasInvalidMath` (stylesheet/rules.ts).
    const mathNumber = parseMathNumber(normalizedValue);
    if (mathNumber !== null) return mathNumber;
  }
  if (normalizedProperty === "aspect-ratio") return parseAspectRatio(normalizedValue);
  if (normalizedProperty === "flex")
    return parseFlexValue(normalizedValue);
  if (normalizedProperty === "border-image-source") {
    const imageSource = parseImageSourceValue(normalizedValue);
    if (imageSource !== undefined) return imageSource;
  }
  if (isListProperty(normalizedProperty)) {
    const listValue = parseList(
      normalizedProperty,
      normalizedValue,
    );
    if (listValue !== null) return listValue;
  }
  if (normalizedProperty === "font-size-adjust") {
    const numeric = parseNumber(normalizedValue);
    if (numeric !== null) return num(numeric);
    const lengthValue = parseLength(normalizedValue);
    if (lengthValue !== null) return lengthValue;
    return { kind: "keyword", value: lower(normalizedValue) };
  }
  if (normalizedProperty === "tab-size") {
    const numeric = parseNumber(normalizedValue);
    if (numeric !== null) return num(numeric);
    const lengthValue = parseLength(normalizedValue);
    if (lengthValue !== null) return lengthValue;
    return { kind: "keyword", value: lower(normalizedValue) };
  }
  if (isColorProperty(normalizedProperty)) {
    const colorValue = parseColor(normalizedValue);
    if (colorValue !== null) return colorValue;
  }
  if (isLengthProperty(normalizedProperty)) {
    const lengthValue = parseLength(normalizedValue);
    if (lengthValue !== null) return lengthValue;
    if (eqIgnoreCase(normalizedValue, "auto"))
      return { kind: "keyword", value: "auto" };
    if (eqIgnoreCase(normalizedValue, "none"))
      return { kind: "keyword", value: "none" };
    if (eqIgnoreCase(normalizedValue, "normal"))
      return { kind: "keyword", value: "normal" };
  }
  if (normalizedProperty === "line-height") {
    const lineLength = parseLength(normalizedValue);
    if (lineLength !== null) return lineLength;
    const numeric = parseNumber(normalizedValue);
    if (numeric !== null) return num(numeric);
    return { kind: "keyword", value: lower(normalizedValue) };
  }
  if (normalizedProperty === "opacity") {
    if (normalizedValue.length > 1 && normalizedValue.charCodeAt(normalizedValue.length - 1) === 37) {
      const percentage = parseNumber(normalizedValue.slice(0, normalizedValue.length - 1));
      if (percentage !== null) return num(percentage / 100);
    }
    const opacity = parseNumber(normalizedValue);
    if (opacity !== null) return num(opacity);
  }
  if (isNumberProperty(normalizedProperty)) {
    const numeric = parseNumber(normalizedValue);
    if (numeric !== null) return num(numeric);
  }
  if (normalizedProperty === "font-weight") {
    const numeric = parseNumber(normalizedValue);
    if (numeric !== null) return num(numeric);
    return { kind: "keyword", value: lower(normalizedValue) };
  }
  if (isKeywordProperty(normalizedProperty)) {
    return { kind: "keyword", value: lower(normalizedValue) };
  }
  const fallbackNumeric = parseNumber(normalizedValue);
  if (fallbackNumeric !== null) return num(fallbackNumeric);
  if (normalizedValue.length === 0) return { kind: "keyword", value: "" };
  if (
    normalizedValue.length >= 2 &&
    ((normalizedValue.charCodeAt(0) === 34 &&
      normalizedValue.charCodeAt(normalizedValue.length - 1) === 34) ||
      (normalizedValue.charCodeAt(0) === 39 &&
        normalizedValue.charCodeAt(normalizedValue.length - 1) === 39))
  ) {
    let out = "";
    let i = 1;
    while (i < normalizedValue.length - 1) {
      out += normalizedValue.charAt(i);
      i += 1;
    }
    return { kind: "string", value: out };
  }
  return { kind: "keyword", value: lower(normalizedValue) };
}

// `aspect-ratio: auto | <ratio> | auto && <ratio>` (CSS Sizing 4 §5.1). <ratio> = <numero> [/ <numero>].
// O valor vira o numero largura/altura (`num`); `auto` (e a razao degenerada, 0 ou infinita)
// vira a palavra-chave `auto` = sem razao preferida. Texto invalido devolve `invalid`, que a
// declaracao descarta (stylesheet/rules.ts) — nunca vira uma razao silenciosamente.
function parseAspectRatio(text: string): ParsedValue {
  const lowered = lower(text);
  if (lowered === "auto") return { kind: "keyword", value: "auto" };
  let ratioText = lowered;
  if (lowered.length > 5 && lowered.charCodeAt(4) === 32 && lowered.slice(0, 4) === "auto") ratioText = trim(lowered.slice(4));
  else if (lowered.length > 5 && lowered.slice(lowered.length - 4) === "auto" && lowered.charCodeAt(lowered.length - 5) === 32) {
    ratioText = trim(lowered.slice(0, lowered.length - 4));
  }
  const slash = ratioText.indexOf("/");
  if (slash < 0) {
    const single = parseNumber(ratioText);
    if (single === null || single < 0) return { kind: "keyword", value: "invalid" };
    if (single === 0) return { kind: "keyword", value: "auto" };
    return num(single);
  }
  const widthPart = parseNumber(ratioText.slice(0, slash));
  const heightPart = parseNumber(ratioText.slice(slash + 1));
  if (widthPart === null || heightPart === null || widthPart < 0 || heightPart < 0) return { kind: "keyword", value: "invalid" };
  if (widthPart === 0 || heightPart === 0) return { kind: "keyword", value: "auto" };
  return num(widthPart / heightPart);
}
