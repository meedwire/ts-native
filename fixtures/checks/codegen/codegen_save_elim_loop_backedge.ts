/**
 * save-elim: aresta de volta de laco. Um valor definido antes do laco e lido no inicio de cada giro, depois de uma
 * chamada no fim do giro anterior, esta vivo atraves da chamada mesmo sem nenhuma leitura "depois" no texto linear.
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
interface Cursor { pos: number; step: number; name: string }

function whileLoop(limit: number): number {
  const step = spin(4) % 5 + 1;
  let pos = 0;
  let sum = 0;
  while (pos < limit) {
    sum += pos * step; // le `step` e `pos` no inicio do giro
    pos = pos + step + (spin(pos % 6) % 2); // `pos += ...` com chamada no RHS trava no x86_64 (KNOWN_ISSUES 335)
  }
  return sum + step;
}
function doWhile(limit: number): number {
  let n = limit;
  let out = 0;
  const base = spin(5);
  do {
    out += base + n;
    n = n - (1 + spin(n % 4) % 2);
  } while (n > 0);
  return out;
}
function nested(rows: number, cols: number): number {
  let total = 0;
  const scale = spin(3);
  for (let r = 0; r < rows; r++) {
    const rowBase = r * scale;
    for (let c = 0; c < cols; c++) {
      if ((r + c) % 3 === 0) continue;
      total += rowBase + c + spin((r * cols + c) % 5);
    }
  }
  return total;
}
function objectCursor(count: number): string {
  const cursor: Cursor = { pos: 0, step: 2, name: "cur" };
  let log = "";
  while (cursor.pos < count) {
    log += cursor.name + cursor.pos + ",";
    cursor.pos = cursor.pos + cursor.step + spin(cursor.pos % 3) % 2;
  }
  return log;
}
function earlyExit(items: number[]): number {
  let best = -1;
  const threshold = spin(6) % 10;
  for (const item of items) {
    const v = item + spin(item % 4);
    if (v > threshold && v > best) best = v;
    if (best > 300) break;
  }
  return best;
}

console.log("while=" + whileLoop(200));
console.log("do=" + doWhile(60));
console.log("nested=" + nested(9, 11));
console.log("cursor=" + objectCursor(30));
console.log("early=" + earlyExit([5, 90, 17, 250, 3, 400, 12]));
console.log("CODEGEN_SAVE_ELIM_LOOP_BACKEDGE_DONE");
