import { console } from "native:console";
import { Buffer } from "native:buffer";

// Elementos dos arrays tipados inteiros pelo caminho direto (KNOWN_ISSUES §560): conversao de cada tipo na
// escrita (modulo 2^n, clamp com arredondamento para o par, NaN e Infinity viram 0), leitura com o sinal da
// largura, fora do array (le undefined, nao grava), indice que nao e inteiro ou e negativo, vistas sobre o
// mesmo ArrayBuffer, `Buffer` na mesma funcao que `Uint8Array`, ordem de avaliacao e valor da expressao.
// O resultado tem de ser o do Node.

function show(x: number | undefined): string {
  if (x === undefined) return "u";
  if (x === 0) return 1 / x < 0 ? "-0" : "0";
  return "" + x;
}

const inputs: number[] = [0, 1, 127, 128, 255, 256, 300, -1, -129, 32768, 65535, 65537, 2147483648, 4294967295, 4294967297, -4294967297,
  0.5, 1.5, 2.5, -0.5, 254.5, 254.6, -2.7, 3.9, 1e21, 9007199254740993, NaN, Infinity, -Infinity, -0];

function i8(a: Int8Array, v: number): number | undefined { a[0] = v; return a[0]; }
function u8(a: Uint8Array, v: number): number | undefined { a[0] = v; return a[0]; }
function u8c(a: Uint8ClampedArray, v: number): number | undefined { a[0] = v; return a[0]; }
function i16(a: Int16Array, v: number): number | undefined { a[0] = v; return a[0]; }
function u16(a: Uint16Array, v: number): number | undefined { a[0] = v; return a[0]; }
function i32(a: Int32Array, v: number): number | undefined { a[0] = v; return a[0]; }
function u32(a: Uint32Array, v: number): number | undefined { a[0] = v; return a[0]; }

const ai8 = new Int8Array(2), au8 = new Uint8Array(2), ac = new Uint8ClampedArray(2), ai16 = new Int16Array(2),
  au16 = new Uint16Array(2), ai32 = new Int32Array(2), au32 = new Uint32Array(2);
for (const v of inputs) {
  console.log("conv", show(v), show(i8(ai8, v)), show(u8(au8, v)), show(u8c(ac, v)), show(i16(ai16, v)), show(u16(au16, v)), show(i32(ai32, v)), show(u32(au32, v)));
}
console.log("neighbours", ai8[1], au8[1], ac[1], ai16[1], au16[1], ai32[1], au32[1]);

// inteiros calculados (o valor chega taggeado, sem passar por number[])
function ints(a: Int8Array, b: Uint8ClampedArray, c: Uint16Array, d: Int32Array): void {
  for (let i = 0; i < a.length; i++) {
    a[i] = i * 100 - 300;
    b[i] = i * 100 - 300;
    c[i] = i * 30000 - 100000;
    d[i] = i * 1000000000 - 3000000000;
  }
}
const k8 = new Int8Array(7), kc = new Uint8ClampedArray(7), k16 = new Uint16Array(7), k32 = new Int32Array(7);
ints(k8, kc, k16, k32);
console.log("ints", k8.join(" "), "|", kc.join(" "), "|", k16.join(" "), "|", k32.join(" "));

// fora do array e indices que nao sao indices
function probe(a: Int16Array, at: number): string {
  const before = show(a[at]);
  a[at] = 77;
  return before + ">" + show(a[at]);
}
const edge = new Int16Array(4);
for (const at of [0, 3, 4, 5, -1, -100, 1.5, NaN, Infinity, -0, 1e18, 4294967296]) console.log("edge", show(at), probe(edge, at), edge.join(","), edge.length);

// vistas sobre o mesmo ArrayBuffer e subarray com byteOffset
const buffer = new ArrayBuffer(16);
const bytes = new Uint8Array(buffer), words = new Int32Array(buffer, 4, 2), halves = new Uint16Array(buffer, 2, 3);
function put(a: Int32Array, at: number, v: number): void { a[at] = v; }
put(words, 0, -2); put(words, 1, 0x01020304); put(words, 2, 9);
console.log("views", bytes.join(","), halves[0], halves[1], halves[2], halves[3] === undefined);
const sub = bytes.subarray(5, 9);
function bump(a: Uint8Array): number { for (let i = 0; i < a.length; i++) a[i] = (a[i] ?? 0) + 1; return a[0] ?? 0; }
console.log("sub", bump(sub), bytes.join(","), sub.byteOffset, sub[4] === undefined);

// Buffer e Uint8Array pela mesma funcao, nas duas ordens
function total(a: Uint8Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) { a[i] = (a[i] ?? 0) + i; s = (s + (a[i] ?? 0)) | 0; }
  return s;
}
function total2(a: Uint8Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) { a[i] = (a[i] ?? 0) + i; s = (s + (a[i] ?? 0)) | 0; }
  return s;
}
const plain = new Uint8Array([250, 251, 252, 253, 254, 255]);
const node = Buffer.from([250, 251, 252, 253, 254, 255]);
console.log("shape", total(plain), total(node), total(plain), total(node), total(node.subarray(2)));
console.log("shape2", total2(node), total2(plain), total2(node), plain.join(","), node.join(","));
function own(a: Buffer, at: number): number { a[at] = 511; return a[at] ?? -1; }
console.log("buffer", own(node, 0), own(node, 6));

// classe do programa que estende um inteiro
class Frame extends Int16Array {
  tag = 3;
  put(at: number, v: number): void { this[at] = v; }
}
const frame = new Frame(3);
frame.put(1, 40000);
console.log("frame", frame[1], frame[3] === undefined, frame.tag, frame.length);

// valor da expressao, compostos e ++/--
const c = new Uint8Array(3), s = new Int8Array(3), w = new Uint32Array(3), q = new Uint8ClampedArray(3);
console.log("expr", (c[0] = 300), c[0], (c[0] += 250), c[0], (c[5] = 9), c[5] === undefined);
c[1] = 255;
console.log("inc", c[1]++, c[1], c[1]--, c[1], ++c[1]!, c[1], --c[1]!, c[1]);
console.log("incoob", c[9]!++, ++c[9]!, c[9]! += 1, c[-1]!--, c.join(","));
s[0] = 127;
console.log("s", ++s[0]!, s[0], s[0]--, s[0], (s[0] -= 1000), s[0], (s[0] *= 3), s[0], (s[0] /= 7), s[0]);
w[0] = 1;
console.log("w", (w[0] -= 2), w[0], (w[0] %= 1000), w[0], (w[0] <<= 28), w[0], (w[0] >>>= 3), w[0], (w[0] >>= 2), w[0], (w[0] |= -1), w[0], (w[0] &= 12345), w[0], (w[0] ^= 7), w[0], (w[0] **= 3), w[0]);
q[0] = 200;
console.log("q", (q[0] += 100.6), q[0], (q[0] -= 252.5), q[0], (q[0] += 0.5), q[0]);
w[1] = 0;
console.log("logical", (w[1] ||= 5), (w[1] &&= 8), (w[1] ??= 99), (w[2] ||= 0), w.join(","));
let calls = 0;
function next(): number { calls++; return 2; }
console.log("once", (w[2] ||= next()), (w[2] ||= next()), (w[next()] += next()), calls, w[2]);
let cursor = 0;
w[cursor++] += 10;
w[cursor++] ??= 1000;
console.log("cursor", cursor, w.join(","));

// ordem: o valor muda o array, o indice ou o proprio elemento
let target = new Uint8Array([1, 2, 3, 4]);
const first = target;
function swap(): number { target = new Uint8Array(1); return 7; }
target[2] = swap();
console.log("order", first.join(","), target.join(","), target.length);
target = first;
target[0] += swap();
console.log("order2", first.join(","), target.join(","));
const self = new Int32Array([5, 6]);
function poke(): number { self[0] = 100; return 1; }
self[0] += poke();
console.log("order3", self[0]);
let j = 0;
self[j] = ++j;
console.log("order4", self.join(","), j);

// valor vindo de number[]/any-free: undefined fora do array gravado num inteiro vira 0
const src: number[] = [4.7];
const dst = new Uint8Array([9, 9]);
dst[0] = src[0]!;
dst[1] = src[3]!;
console.log("missing", dst.join(","));

// deslocamento de indice em soma (x86_64: KNOWN_ISSUES §326)
function shift(a: Uint16Array, x: number, y: number): void { for (let i = 0; i + 1 < a.length; i++) a[i + 1] = x + y + (a[i] ?? 0); }
const sh = new Uint16Array(5);
shift(sh, 30000, 10000);
console.log("shift", sh.join(","));

// O objeto e avaliado uma vez mesmo quando o acesso cai no caminho geral (indice ou valor fracionario).
let made = 0;
const held = new Uint8Array([7, 8, 9]);
function make(): Uint8Array { made++; return held; }
function onceEach(d: number, i: number, x: number): string {
  const read = make()[d];
  make()[i] = x;
  const written = make()[i];
  make()[d] = 1;
  return [read, written, held[i], made].join(" ");
}
console.log("once", onceEach(0.5, 1, 200.7));
