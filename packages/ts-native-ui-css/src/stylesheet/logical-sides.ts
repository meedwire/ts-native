import "native:string";
import { splitSpaceTopLevel } from "../utils/split";
import { trim } from "../utils/string";
import { textUsesVar } from "../values/custom-properties";
import { logicalSides } from "../values/logical";
import { stripImportant } from "./declarations";

// O valor pode depender do elemento (`var()`): entao a divisao espera por ele, com o nome do atalho.
export function splitLogical(declaration: string): string[] | undefined {
  if (declaration.indexOf("-inline") < 0 && declaration.indexOf("-block") < 0) return undefined;
  const colon = declaration.indexOf(":");
  if (colon <= 0) return undefined;
  const sides = logicalSides(trim(declaration.slice(0, colon)).toLowerCase()), text = declaration.slice(colon + 1);
  if (sides === undefined || textUsesVar(text)) return undefined;
  const info = stripImportant(text), end = info.important ? " !important" : "";
  if (sides[0] === "border-left" || sides[0] === "border-top") return [sides[0] + ":" + info.value + end, sides[1] + ":" + info.value + end];
  const values = splitSpaceTopLevel(info.value), first = values[0];
  if (first === undefined || values.length > 2) return [];
  return [sides[0] + ":" + first + end, sides[1] + ":" + (values[1] ?? first) + end];
}
