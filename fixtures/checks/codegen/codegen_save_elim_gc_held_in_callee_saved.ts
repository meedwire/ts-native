/**
 * save-elim x GC conservador: um objeto so referenciado por um local (registrador callee-saved ou slot) tem que
 * sobreviver a uma chamada que aloca muito; um ponteiro derivado (elemento de array, campo) nao pode ser o unico
 * dono. Rodado com NTSC_GC_STRESS (coleta a cada N alocacoes) nos builds shared; aqui compara com o Node.
 */
import "native:string";
import { console } from "native:console";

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

console.log("held=" + heldAcrossChurn());
console.log("derived=" + derivedOnly());
console.log("CODEGEN_SAVE_ELIM_GC_HELD_IN_CALLEE_SAVED_DONE");
