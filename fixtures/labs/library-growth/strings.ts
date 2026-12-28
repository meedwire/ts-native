import "native:string";
import { run, type Case } from "./measure.ts";
import { accented, commas, lines, words } from "./inputs.ts";

const sum = (list: string[]): number => {
  let total = 0;
  for (const one of list) total += one.length;
  return total;
};

const cases: Case[] = [
  { name: "loop.text-plus-part", start: 250, most: 64000, make: (n) => { const list = words(n); return () => { let text = ""; for (const part of list) text += part; return text.length; }; } },
  { name: "loop.template-accumulate", start: 250, most: 64000, make: (n) => { const list = words(n); return () => { let text = ""; for (const part of list) text = `${text}<${part}>`; return text.length; }; } },
  { name: "string.replace-once", start: 1000, most: 1024000, make: (n) => { const text = commas(n); return () => { let size = 0; for (let turn = 0; turn < 8; turn++) size += text.replace("item-1", "x").length; return size; }; } },
  { name: "string.replaceAll", start: 500, most: 128000, make: (n) => { const text = commas(n); return () => text.replaceAll(",", ";;").length; } },
  { name: "string.replaceAll-accented", start: 250, most: 64000, make: (n) => { const text = accented(n); return () => text.replaceAll(",", ";;").length; } },
  { name: "string.replaceAll-empty-search", start: 250, most: 64000, make: (n) => { const text = commas(n); return () => text.replaceAll("", "-").length; } },
  { name: "string.split", start: 500, most: 256000, make: (n) => { const text = commas(n); return () => text.split(",").length; } },
  { name: "string.split-accented", start: 250, most: 128000, make: (n) => { const text = accented(n); return () => text.split(",").length; } },
  { name: "string.split-every-char", start: 500, most: 256000, make: (n) => { const text = commas(n); return () => text.split("").length; } },
  { name: "string.split-every-char-accented", start: 250, most: 128000, make: (n) => { const text = accented(n); return () => text.split("").length; } },
  { name: "string.repeat", start: 16000, most: 16384000, make: (n) => () => "ab".repeat(n).length },
  { name: "string.padStart", start: 4000, most: 2048000, make: (n) => () => "7".padStart(n, "0").length },
  { name: "string.padStart-many", start: 1000, most: 256000, make: (n) => () => { let total = 0; for (let i = 0; i < n; i++) total += ("" + i).padStart(8, "0").length; return total; } },
  { name: "string.trim-wide", start: 4000, most: 2048000, make: (n) => { const text = " ".repeat(n) + "x" + " ".repeat(n); return () => text.trim().length + 1; } },
  { name: "string.toUpperCase", start: 500, most: 256000, make: (n) => { const text = commas(n); return () => text.toUpperCase().length; } },
  { name: "string.toLowerCase-accented", start: 250, most: 128000, make: (n) => { const text = accented(n); return () => text.toLowerCase().length; } },
  { name: "string.toUpperCase-accented", start: 250, most: 128000, make: (n) => { const text = accented(n); return () => text.toUpperCase().length; } },
  { name: "string.normalize-nfd", start: 250, most: 64000, make: (n) => { const text = accented(n); return () => text.normalize("NFD").length; } },
  { name: "string.indexOf-walk", start: 500, most: 128000, make: (n) => { const text = commas(n); return () => { let count = 0; let at = text.indexOf(","); while (at >= 0) { count++; at = text.indexOf(",", at + 1); } return count; }; } },
  { name: "string.indexOf-walk-accented", start: 250, most: 64000, make: (n) => { const text = accented(n); return () => { let count = 0; let at = text.indexOf(","); while (at >= 0) { count++; at = text.indexOf(",", at + 1); } return count; }; } },
  { name: "string.for-of", start: 1000, most: 256000, make: (n) => { const text = commas(n); return () => { let count = 0; for (const one of text) count += one.length; return count; }; } },
  { name: "string.for-of-accented", start: 250, most: 64000, make: (n) => { const text = accented(n); return () => { let count = 0; for (const one of text) count += one.length; return count; }; } },
  { name: "string.index-accented", start: 250, most: 64000, make: (n) => { const text = accented(n); return () => { let total = 0; for (let i = 0; i < text.length; i++) total += text.charCodeAt(i); return total; }; } },
  { name: "string.index-accented-backwards", start: 250, most: 64000, make: (n) => { const text = accented(n); return () => { let total = 0; for (let i = text.length - 1; i >= 0; i--) total += text.charCodeAt(i); return total; }; } },
  { name: "string.index-accented-jumping", start: 250, most: 32000, make: (n) => { const text = accented(n); return () => { let total = 0; const length = text.length; for (let i = 0; i < n; i++) total += text.charCodeAt(Math.floor(((i * 0.6180339) % 1) * length)); return total; }; } },
  { name: "string.slice-pieces-accented", start: 250, most: 64000, make: (n) => { const text = accented(n); return () => { let total = 0; for (let i = 0; i + 8 < text.length; i += 8) total += text.slice(i, i + 8).length; return total; }; } },
  { name: "string.lines-by-indexOf", start: 500, most: 128000, make: (n) => { const text = lines(n); return () => { let from = 0; let total = 0; let at = text.indexOf("\n"); while (at >= 0) { total += text.slice(from, at).length; from = at + 1; at = text.indexOf("\n", from); } return total; }; } },
  { name: "string.lines-by-consuming", start: 250, most: 32000, make: (n) => { const text = lines(n); return () => { let rest = text; let total = 0; let at = rest.indexOf("\n"); while (at >= 0) { total += at; rest = rest.slice(at + 1); at = rest.indexOf("\n"); } return total; }; } },
  { name: "string.lines-by-split", start: 500, most: 256000, make: (n) => { const text = lines(n); return () => sum(text.split("\n")); } },
  { name: "number.to-text-many", start: 1000, most: 256000, make: (n) => () => { let total = 0; for (let i = 0; i < n; i++) total += String(i * 1.25).length; return total; } },
  { name: "number.toFixed-many", start: 1000, most: 256000, make: (n) => () => { let total = 0; for (let i = 0; i < n; i++) total += (i * 1.257).toFixed(2).length; return total; } },
];
run(cases);
