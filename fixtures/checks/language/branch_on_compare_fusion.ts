// Teste de verdade (truthiness) e comparacao usados SO para desviar: `if`, `while`, `&&`, `||`, `?:`, `!`.
// No arm64 o desvio sobre o resultado de um `cmp` vira `b.cond` direto (sem materializar o booleano com `cset`);
// o resultado tem que ser o do ECMAScript: NaN/Infinity/-0/"" e objetos na verdade, NaN em comparacao de
// ponto flutuante, inteiros negativos e sem sinal (>>> 0) nas fronteiras. Comparado com o Node.
import { console } from "native:console";
import "native:string";

function truthy(value: number | string | boolean | null | undefined | object): string {
  if (value) return "T";
  return "F";
}

function viaWhile(value: number): string {
  let n = 0;
  while (value) {
    n++;
    if (n > 2) break;
    value = 0;
  }
  return String(n);
}

function viaTernary(value: number | string | null | undefined): string {
  return value ? "yes" : "no";
}

function viaAnd(a: number | null, b: number | null): string {
  const r = a && b;
  return r === null ? "null" : String(r);
}

function viaOr(a: number | null, b: number): string {
  return String(a || b);
}

function viaNot(value: number | string | null): string {
  return !value ? "n" : "y";
}

const nan = 0 / 0;
const values: number[] = [0, 1, -1, nan, inf(), neg(), 0.5, -0.5, 2147483647, -2147483648, 4294967295, 1e300];
function inf2(): number { return 1 / 0; }
function negInf(): number { return -1 / 0; }
function minusInf(): number { return negInf(); }
function inf(): number { return inf2(); }
function neg(): number { return minusInf(); }

console.log(values.map((v) => truthy(v)).join(""));
console.log(truthy(""), truthy("a"), truthy(null), truthy(undefined), truthy(true), truthy(false), truthy({}), truthy([]));
console.log(viaWhile(0), viaWhile(5), viaWhile(nan));
console.log(viaTernary(0), viaTernary(7), viaTernary(""), viaTernary("x"), viaTernary(null), viaTernary(undefined), viaTernary(nan));
console.log(viaAnd(1, 2), viaAnd(0, 2), viaAnd(null, 3), viaAnd(4, null), viaOr(0, 9), viaOr(null, 8), viaOr(3, 9), viaOr(nan, 5));
console.log(viaNot(0), viaNot(1), viaNot(""), viaNot("z"), viaNot(null), viaNot(nan));

// comparacoes que so alimentam o desvio, com NaN, infinitos e fracionarios
function cmps(a: number, b: number): string {
  let out = "";
  if (a < b) out += "<";
  if (a <= b) out += "l";
  if (a > b) out += ">";
  if (a >= b) out += "g";
  if (a === b) out += "=";
  if (a !== b) out += "!";
  while (a < b) { out += "w"; break; }
  out += a < b && b > 0 ? "A" : "a";
  out += a > b || b < 0 ? "O" : "o";
  return out;
}
const probes = [0, -0, 1, -1, nan, inf(), neg(), 0.1, 0.2, 2147483647, -2147483648, 1.5];
const lines: string[] = [];
for (const a of probes) {
  let line = "";
  for (const b of probes) line += cmps(a, b) + ",";
  lines.push(line);
}
console.log(lines.join("\n"));

// inteiros com sinal e sem sinal: fronteiras
function ints(a: number, b: number): string {
  const ua = a >>> 0;
  const ub = b >>> 0;
  const ia = a | 0;
  const ib = b | 0;
  let out = "";
  if (ia < ib) out += "s<";
  if (ia > ib) out += "s>";
  if (ua < ub) out += "u<";
  if (ua > ub) out += "u>";
  if (ua === ub) out += "u=";
  return out === "" ? "-" : out;
}
const edge = [0, 1, -1, 2147483647, -2147483648, 2147483648, 4294967295, 4294967296, 65535, -65536];
const edgeLines: string[] = [];
for (const a of edge) {
  let line = "";
  for (const b of edge) line += ints(a, b) + ",";
  edgeLines.push(line);
}
console.log(edgeLines.join("\n"));
