/**
 * save-elim x GC conservador: um objeto so referenciado por um local (registrador callee-saved ou slot) tem que
 * sobreviver a uma chamada que aloca muito; um ponteiro derivado (elemento de array, campo) nao pode ser o unico
 * dono. Variante SHARED (sonda `gc.test.ts`-style): compilar com `--artifact=shared` e NTSC_GC_STRESS=N, chamar `main` e depois
 * `ntsc_gc_save_elim_held_probe_result` (esperado 7: held=69820, derived=32786, ambos os caminhos executaram).
 */
import { abi, type i32 } from "native:ffi";
import "native:string";

interface Node { value: number; next: Node | null; label: string }

function churn(rounds: number): number {
  let sum = 0;
  for (let i = 0; i < rounds; i++) {
    const garbage: number[] = [i, i + 1, i + 2];
    const text = "g" + i + ":" + garbage.length;
    sum += text.length + (garbage[1] ?? 0);
  }
  return sum;
}
function build(len: number): Node | null {
  let head: Node | null = null;
  for (let i = 0; i < len; i++) head = { value: i, next: head, label: "n" + i };
  return head;
}
function walk(head: Node | null): number {
  let total = 0;
  let cur = head;
  while (cur !== null) {
    total += cur.value + cur.label.length;
    cur = cur.next;
  }
  return total;
}
function heldAcrossChurn(): number {
  const list = build(40);
  const label = "keep-" + (list === null ? "none" : list.label);
  const arr: Node[] = [{ value: 1, next: null, label: "a" }, { value: 2, next: null, label: "b" }];
  const before = walk(list);
  const noise = churn(300);
  const element = arr[1]; // a base `arr` morre aqui; `element` e o unico caminho para o objeto
  const noise2 = churn(200);
  return before + walk(list) + noise + noise2 + (element === undefined ? -1000 : element.value) + label.length;
}
function derivedOnly(): number {
  const items: Node[] = [{ value: 10, next: null, label: "x" }, { value: 20, next: null, label: "y" }];
  const second = items[1];
  const churned = churn(250);
  return (second === undefined ? -1000 : second.value + second.label.length) + churned;
}

let probeResult = 0;
if (heldAcrossChurn() === 69820) probeResult += 1;
if (derivedOnly() === 32786) probeResult += 2;
if (heldAcrossChurn() === 69820 && derivedOnly() === 32786) probeResult += 4;

@abi("value", "raw-return")
function ntsc_gc_save_elim_held_probe_result(): i32 {
  return probeResult;
}
