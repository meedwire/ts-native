/**
 * Atribuicao composta com chamada no lado direito: o valor do lado esquerdo precisa sobreviver a chamada
 * (x86_64 o deixava em registrador caller-saved; KNOWN_ISSUES 335).
 */
import "native:string";
import { console } from "native:console";

function spin(n: number): number {
  let acc = 7;
  let i = 0;
  while (i < n) {
    acc = (acc * 13 + i) % 99991;
    i += 1;
  }
  return acc;
}
interface Cursor { pos: number; step: number }

function whileLoop(limit: number): number {
  let pos = 0;
  let sum = 0;
  while (pos < limit) {
    sum += pos;
    pos += 1 + (spin(pos % 6) % 2);
  }
  return sum;
}
function minusAssign(start: number): number {
  let n = start;
  let out = 0;
  while (n > 0) {
    out += n;
    n -= 1 + (spin(n % 4) % 2);
  }
  return out;
}
function onProperty(count: number): number {
  const cursor: Cursor = { pos: 0, step: 2 };
  let total = 0;
  while (cursor.pos < count) {
    total += cursor.pos;
    cursor.pos += cursor.step + (spin(cursor.pos % 3) % 2);
  }
  return total;
}
function direct(x: number): number {
  let a = x;
  a += spin(a % 5);
  a *= 1 + spin(3) % 2;
  return a;
}
function textAndOrder(): string {
  let s = "a";
  s += "-" + spin(3) % 7;
  let x = 10;
  const bump = (): number => { x = 100; return 1; };
  x += bump() + spin(2) % 3; // o lado esquerdo e lido antes do rhs: 10 + ...
  let t = 3;
  t *= 2 + (spin(t) % 5) * 3;
  return s + "|" + x + "|" + t;
}
console.log(whileLoop(200));
console.log(minusAssign(300));
console.log(onProperty(150));
console.log(direct(41));
console.log(textAndOrder());
