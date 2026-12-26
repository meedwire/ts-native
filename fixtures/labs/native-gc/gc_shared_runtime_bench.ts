import { abi, type i32 } from "native:ffi";
import { Map } from "native:map";

// Microbench do runtime (alocador/GC/acesso a indice e propriedade) no build shared.
// O harness C (dlopen + proc_pid_rusage) chama cada `bench_*` e mede instrucoes e ns/op.
// Cada probe devolve um checksum cru: o valor tem de ser IGUAL antes e depois de qualquer
// mudanca do runtime (semantica intacta). Sem fracionarios: numero fracionario aloca caixa.

type Node = { value: number; next: Node | null; label: string };
type Pair = { a: number; b: number };

const keep: Node[] = [];
const nums: number[] = [];
const pairs: Pair[] = [];
const table = new Map<number, number>();

@abi("value", "raw-return")
function bench_build(n: i32): i32 {
  keep.length = 0;
  nums.length = 0;
  pairs.length = 0;
  let i = 0;
  while (i < n) {
    keep.push({ value: i, next: i > 0 ? keep[i - 1] : null, label: "n" + i });
    nums.push(i);
    pairs.push({ a: i, b: i + 1 });
    table.set(i, i * 2);
    i += 1;
  }
  return keep.length;
}

@abi("value", "raw-return")
function bench_array_read(iters: i32): i32 {
  const len = nums.length;
  let sum = 0;
  let i = 0;
  let j = 0;
  while (i < iters) {
    sum += nums[j];
    j += 1;
    if (j === len) j = 0;
    i += 1;
  }
  return sum % 1000003;
}

@abi("value", "raw-return")
function bench_array_write(iters: i32): i32 {
  const len = nums.length;
  let i = 0;
  let j = 0;
  while (i < iters) {
    nums[j] = i;
    j += 1;
    if (j === len) j = 0;
    i += 1;
  }
  return nums[len - 1] % 1000003;
}

@abi("value", "raw-return")
function bench_field_read(iters: i32): i32 {
  const len = pairs.length;
  let sum = 0;
  let i = 0;
  let j = 0;
  while (i < iters) {
    const p = pairs[j];
    sum += p.a + p.b;
    j += 1;
    if (j === len) j = 0;
    i += 1;
  }
  return sum % 1000003;
}

@abi("value", "raw-return")
function bench_field_write(iters: i32): i32 {
  const len = pairs.length;
  let i = 0;
  let j = 0;
  while (i < iters) {
    const p = pairs[j];
    p.a = i;
    p.b = p.a + 1;
    j += 1;
    if (j === len) j = 0;
    i += 1;
  }
  return pairs[len - 1].b % 1000003;
}

@abi("value", "raw-return")
function bench_map(iters: i32): i32 {
  const len = nums.length;
  let sum = 0;
  let i = 0;
  let j = 0;
  while (i < iters) {
    sum += table.get(j) ?? 0;
    table.set(j, i);
    j += 1;
    if (j === len) j = 0;
    i += 1;
  }
  return sum % 1000003;
}

@abi("value", "raw-return")
function bench_churn(n: i32): i32 {
  let live = 0;
  let i = 0;
  while (i < n) {
    const o: Pair = { a: i, b: i };
    const arr: number[] = [];
    arr.push(o.a);
    live += arr.length;
    i += 1;
  }
  return live;
}
