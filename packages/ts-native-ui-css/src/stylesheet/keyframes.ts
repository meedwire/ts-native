import type { Declaration, KeyframesRule, KeyframeStop } from "../types";
import { lower, trim } from "../utils/string";
import { splitTopLevel } from "../utils/split";
import { copyRange, findBlockEnd, findBlockStart, skipSpace } from "./source";
import { parseRuleBody } from "./rules";
import { parseNumber } from "../values/parse-number";

// CSS Animations 1 §3: `@keyframes <name> { <keyframe-selector># { <declarations> } ... }`.
// Seletor de bloco: `from` (0), `to` (1) ou `<percentual>` em [0, 100]. Uma lista com algum seletor
// invalido descarta o bloco inteiro (como o navegador). `animation-*` dentro do bloco nao e animavel; so
// `animation-timing-function` e lido (easing do trecho que parte do bloco). Sao ignoradas as declaracoes
// `!important` dentro do bloco (CSS Animations 1 §3: valem como se nao existissem), como no Chrome.

function keyframeOffset(selector: string): number {
  const text = lower(trim(selector));
  if (text === "from") return 0;
  if (text === "to") return 1;
  if (text.length < 2 || text.charCodeAt(text.length - 1) !== 37) return -1;
  const value = parseNumber(text.slice(0, text.length - 1));
  if (value === null || value < 0 || value > 100) return -1;
  return value / 100;
}

function keyframeInsert(stops: KeyframeStop[], stop: KeyframeStop): void {
  let at = stops.length;
  while (at > 0) {
    const previous = stops[at - 1];
    if (previous !== undefined && previous.offset > stop.offset) at -= 1;
    else break;
  }
  stops.splice(at, 0, stop);
}

export function parseKeyframesRule(name: string, source: string, start: number, end: number): KeyframesRule | undefined {
  const cleanName = trim(name);
  if (cleanName.length === 0) return undefined;
  const stops: KeyframeStop[] = [];
  let i = skipSpace(source, start);
  while (i < end) {
    const blockStart = findBlockStart(source, i);
    if (blockStart < 0 || blockStart >= end) break;
    const blockEnd = findBlockEnd(source, blockStart);
    if (blockEnd < 0) break;
    const selectors = splitTopLevel(copyRange(source, i, blockStart), 44);
    const offsets: number[] = [];
    let valid = true;
    let s = 0;
    while (s < selectors.length) {
      const offset = keyframeOffset(selectors[s] ?? "");
      if (offset < 0) valid = false;
      else offsets.push(offset);
      s += 1;
    }
    if (valid && offsets.length > 0) {
      const body = parseRuleBody(copyRange(source, blockStart + 1, blockEnd));
      const kept: Declaration[] = [];
      let timing = "";
      let d = 0;
      while (d < body.declarations.length) {
        const declaration = body.declarations[d];
        d += 1;
        if (declaration === undefined || declaration.important) continue;
        if (declaration.property === "animation-timing-function") timing = trim(declaration.rawValue);
        else if (declaration.property.length > 10 && declaration.property.slice(0, 10) === "animation-") continue;
        else if (declaration.property === "animation" || declaration.property === "transition") continue;
        else kept.push(declaration);
      }
      let o = 0;
      while (o < offsets.length) {
        keyframeInsert(stops, { offset: offsets[o] ?? 0, declarations: kept, timing });
        o += 1;
      }
    }
    i = skipSpace(source, blockEnd + 1);
  }
  return { name: cleanName, stops };
}
