import type { ParsedLengthValue } from "../types";
import { isAlpha } from "../utils/char";
import { CSS_LOWER, eqIgnoreCase, trim } from "../utils/string";
import { len } from "./factories";
import { isMathFunctionText, parseMathLength } from "./parse-math";
import { parseNumber } from "./parse-number";
import { viewportUnit } from "./viewport-unit";

export function parseLength(raw: string): ParsedLengthValue | null {
  const value = trim(raw);
  if (value.length === 0) return null;
  if (eqIgnoreCase(value, "0")) return len(0, "px");
  if (isMathFunctionText(value)) return parseMathLength(value);
  let unitStart = value.length;
  while (unitStart > 0) {
    const code = value.charCodeAt(unitStart - 1);
    if (isAlpha(code) || code === 37) unitStart -= 1;
    else break;
  }
  if (unitStart === value.length) return null;
  let unit = "";
  let i = unitStart;
  while (i < value.length) {
    const code = value.charCodeAt(i);
    if (code >= 65 && code <= 90) unit += CSS_LOWER.charAt(code - 65);
    else unit += value.charAt(i);
    i += 1;
  }
  unit = viewportUnit(unit);
  if (
    unit !== "px" &&
    unit !== "%" &&
    unit !== "em" &&
    unit !== "rem" &&
    unit !== "vh" &&
    unit !== "vw" &&
    unit !== "vmin" &&
    unit !== "vmax" &&
    unit !== "ch" &&
    unit !== "lh" &&
    unit !== "ex" &&
    absoluteUnitToPx(unit) === 0
  ) {
    return null;
  }
  let numericText = "";
  i = 0;
  while (i < unitStart) {
    numericText += value.charAt(i);
    i += 1;
  }
  const numeric = parseNumber(numericText);
  if (numeric === null) return null;
  const pxPerUnit = absoluteUnitToPx(unit);
  if (pxPerUnit !== 0) return len(numeric * pxPerUnit, "px");
  return len(numeric, unit);
}

// Unidades absolutas de CSS Values 4 §6.2 que viram px no parse (0 = nao e absoluta).
function absoluteUnitToPx(unit: string): number {
  if (unit === "in") return 96;
  if (unit === "pt") return 96 / 72;
  if (unit === "cm") return 96 / 2.54;
  if (unit === "mm") return 96 / 25.4;
  if (unit === "q") return 96 / 101.6;
  if (unit === "pc") return 16;
  return 0;
}
