import { abi, foreign, type i32, type usize } from "native:ffi";

// Chave acrescentada a objeto existente (expando) no build shared: o coletor tem que
// manter vivos os valores externos e as strings de chave do descritor do objeto.
// Sem isso o valor sai da memoria na primeira coleta e a leitura devolve lixo
// (KNOWN_ISSUES §316).
const gcCollect = foreign.lib("c").fn<() => usize>("ntsc_gc_collect");

type Cell = { n: number };
const names = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"] as const;

function fill(): Record<string, Cell> {
  const out: Record<string, Cell> = {};
  let i = 0;
  while (i < names.length) {
    const key = names[i]!;
    out[key] = { n: i * 3 + 1 };
    i += 1;
  }
  return out;
}

function churn(rounds: number): number {
  let sum = 0;
  let r = 0;
  while (r < rounds) {
    const garbage: Cell = { n: r * 7 };
    const more: Cell[] = [{ n: r }, { n: r + 1 }];
    sum += garbage.n + more.length;
    r += 1;
  }
  return sum;
}

const table = fill();
churn(4000);
const collected = gcCollect();
churn(4000);
gcCollect();
churn(4000);

let expectedSum = 0;
let actualSum = 0;
let present = 0;
let index = 0;
while (index < names.length) {
  const key = names[index]!;
  expectedSum += index * 3 + 1;
  const cell = table[key];
  if (cell !== undefined) {
    present += 1;
    actualSum += cell.n;
  }
  index += 1;
}
const keys = Object.keys(table);
let joined = "";
let k = 0;
while (k < keys.length) {
  joined += keys[k]!;
  k += 1;
}

let probeResult = 0;
if (collected > 0) probeResult += 1;
if (present === names.length) probeResult += 2;
if (actualSum === expectedSum) probeResult += 4;
if (joined === "abcdefghijkl") probeResult += 8;

@abi("value", "raw-return")
function ntsc_gc_shared_expando_survives_probe_result(): i32 {
  return probeResult;
}
