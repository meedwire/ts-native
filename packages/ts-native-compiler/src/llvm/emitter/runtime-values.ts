/**
 * Pure value-formatting helpers used by console/runtime output.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import type { IRArrayLiteral, IRNode, IRObjectLiteral } from "../../ir/nodes.ts";

export type FormatSegment =
  | { kind: "lit"; value: string }
  | { kind: "s" }
  | { kind: "d" }
  | { kind: "i" }
  | { kind: "f" };

export function byteLen(s: string): number {
  return new TextEncoder().encode(s).length;
}

export function parseFormatString(fmt: string): FormatSegment[] {
  const segments: FormatSegment[] = [];
  const re = /%(s|d|i|f)|([^%]+)|%./g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(fmt))) {
    if (m[1]) segments.push({ kind: m[1] as "s" | "d" | "i" | "f" });
    else if (m[2]) segments.push({ kind: "lit", value: m[2] });
  }
  return segments;
}

export function irValueToStr(n: IRNode): string {
  switch (n.kind) {
    case "Literal":
      return String(Math.trunc(n.value));
    case "StringLiteral":
      return `"${n.value}"`;
    case "BooleanLiteral":
      return String(n.value);
    case "NullLiteral":
      return "null";
    case "UndefinedLiteral":
      return "undefined";
    default:
      return "...";
  }
}

export function formatObjectLiteral(obj: IRObjectLiteral): string {
  const parts = obj.properties.map((p) => `  ${p.key}: ${irValueToStr(p.value)}`);
  return `Object {\n${parts.join("\n")}\n}\n`;
}

export function formatTable(arr: IRArrayLiteral): string {
  const rows = arr.elements.filter(
    (e): e is IRObjectLiteral => e.kind === "ObjectLiteral",
  );
  if (rows.length === 0) return "";
  const allKeys = new Set<string>();
  for (const row of rows) {
    for (const p of row.properties) allKeys.add(p.key);
  }
  const keys = Array.from(allKeys);
  const colWidths = keys.map((k) => Math.max(k.length, 4));
  for (const row of rows) {
    keys.forEach((k, i) => {
      const prop = row.properties.find((p) => p.key === k);
      const v = prop ? irValueToStr(prop.value) : "";
      colWidths[i] = Math.max(colWidths[i]!, v.length);
    });
  }
  const top =
    "┌" +
    colWidths.map((w) => "─".repeat(w + 2)).join("┬") +
    "┐";
  const sep =
    "├" +
    colWidths.map((w) => "─".repeat(w + 2)).join("┼") +
    "┤";
  const bot =
    "└" +
    colWidths.map((w) => "─".repeat(w + 2)).join("┴") +
    "┘";
  const header =
    "│ " +
    keys
      .map((k, i) => k.padEnd(colWidths[i]!))
      .join(" │ ") +
    " │";
  const lines = rows.map((row) => {
    const cells = keys.map((k, i) => {
      const prop = row.properties.find((p) => p.key === k);
      const v = prop ? irValueToStr(prop.value) : "";
      return v.padEnd(colWidths[i]!);
    });
    return "│ " + cells.join(" │ ") + " │";
  });
  return [top, header, sep, ...lines, bot].join("\n");
}
