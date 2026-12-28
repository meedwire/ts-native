import { console } from "native:console";

// Todas as atribuicoes compostas em local, variavel de modulo, variavel capturada, campo de classe e de
// objeto, elemento de number[] e de array tipado (KNOWN_ISSUES §561). O resultado tem de ser o do Node,
// e o receptor e a chave sao avaliados uma vez.

function arithmetic(n: number): string {
  let a = n; a %= 7;
  let b = n; b **= 2;
  let c = n; c <<= 3;
  let d = -n; d >>= 1;
  let e = -n; e >>>= 28;
  let f = n; f &= 13;
  let g = n; g |= 64;
  let h = n; h ^= 255;
  return [a, b, c, d, e, f, g, h].join(" ");
}
console.log("local", arithmetic(100), "|", arithmetic(-9), "|", arithmetic(2.5));

function logical(n: number, m: number | undefined): string {
  let a = n; a &&= 3;
  let b = n; b ||= 4;
  let c = m; c ??= 5;
  return [a, b, c].join(" ");
}
console.log("logic", logical(0, undefined), "|", logical(2, 0));

let top = 100;
top %= 30; top **= 2;
console.log("module", top);

function captured(): number {
  let n = 1000;
  const run = (): void => { n %= 300; n **= 2; };
  run();
  return n;
}
console.log("captured", captured());

class Box { value = 100; other: number | undefined = undefined; }
function fields(b: Box): string {
  b.value %= 30; const x = b.value;
  b.value **= 2; const y = b.value;
  b.value <<= 1; b.value >>= 2; b.value >>>= 1; b.value &= 29; b.value |= 2; b.value ^= 5;
  b.other ??= 4; b.other &&= 6; b.other ||= 9;
  return [x, y, b.value, b.other].join(" ");
}
console.log("field", fields(new Box()));
const plain = { count: 17 };
plain.count %= 5; plain.count **= 3;
console.log("object", plain.count);

function elements(a: number[]): string {
  let at = 0;
  a[at++]! %= 7; a[at++]! **= 2; a[at++]! <<= 2; a[at++]! >>= 1; a[at++]! >>>= 1; a[at++]! &= 6; a[at++]! |= 9; a[at++]! ^= 3;
  a[at++] ||= 11; a[at++] &&= 12; a[at++] ??= 13;
  return at + " " + a.join(",");
}
console.log("array", elements([100, 9, 5, -9, -1, 7, 4, 10, 0, 1, 2]));

function typed(a: Int32Array): string {
  let at = 0;
  a[at++]! %= 7; a[at++]! **= 2; a[at++]! <<= 2; a[at++]! >>= 1; a[at++]! >>>= 1; a[at++]! &= 6; a[at++]! |= 9; a[at++]! ^= 3;
  a[at++] ||= 11; a[at++] &&= 12; a[at++] ??= 13;
  return at + " " + a.join(",");
}
console.log("typed", typed(new Int32Array([100, 9, 5, -9, -1, 7, 4, 10, 0, 1, 2])));

function floats(a: Float64Array): string {
  let at = 0;
  a[at++]! %= 7; a[at++]! **= 2; a[at++]! <<= 2; a[at++] ||= 11; a[at++] &&= 12; a[at++] ??= 13;
  console.log("floats-past", (a[9]! **= 2), (a[9] ||= 3), (a[9] ??= 4), (a[9] &&= 5));
  return at + " " + a.join(",");
}
console.log("float64", floats(new Float64Array([100.5, 9.5, 5.5, 0, 1.5, 2.5])));

function bytes(a: Uint8Array): string {
  console.log("values", (a[0]! **= 3), a[0], (a[1]! %= 4), a[1], (a[2] ||= 300), a[2], (a[3] &&= 513), a[3]);
  return a.join(",");
}
console.log("uint8", bytes(new Uint8Array([10, 11, 0, 1])));

class Cell { writes = 0; stored: number | undefined; get v(): number | undefined { return this.stored; } set v(x: number | undefined) { this.writes++; this.stored = x; } }
const cell = new Cell();
cell.v ??= 1; cell.v ||= 2; cell.v &&= 3;
console.log("accessor", cell.v, cell.writes, (cell.v ||= 8), (cell.v &&= 9), cell.writes);
