import { console } from "native:console";

// Locais `number` fracionarios em slot cru (f64-abi.ts, NTSC_F64_LOCALS): leitura como folha da lane, uso em
// contexto Value boxa (e entao o local NAO vira cru), nomes repetidos em blocos irmaos, laco com acumulador.

function show(x: number): string {
  if (x === 0) return 1 / x < 0 ? "-0" : "0";
  return "" + x;
}

function accumulate(n: number): number {
  let s = 0.5;
  for (let i = 0; i < n; i++) {
    s += i * 0.25;
    s = s * 1.01;
  }
  return s;
}

function siblings(a: number, b: number): number {
  let out = 0;
  if (a > b) {
    const t = a * 0.5;
    out = t + 1;
  } else {
    const t = b / 4;
    out = t - 1;
  }
  for (let i = 0; i < 2; i++) {
    const t = a * b * 0.125;
    out = out + t;
  }
  return out;
}

function chain(a: number): number {
  const half = a * 0.5;
  const quarter = half * 0.5;
  const sum = half + quarter;
  return sum * sum - half;
}

// Uso em Value (string, argumento nao FP, campo): o local fica Value e o resultado tem de ser o mesmo.
interface Box { w: number }
function valueUse(a: number): string {
  const w = a * 0.75;
  const box: Box = { w: w };
  return show(w) + ":" + show(box.w) + ":" + w;
}

function mixed(a: number): number {
  let w = a * 0.5;
  const s = "" + w;
  w = w + (s === "" ? 0 : 1);
  return w;
}

function negZero(a: number): string {
  let z = a * 0.5;
  z = z * -1;
  return show(z) + show(z * 0.5);
}

function compound(a: number): number {
  let x = a / 3;
  x -= 0.1;
  x *= 3;
  x /= 7;
  x += a;
  return x;
}

function shadowParam(a: number): number {
  let r = a * 0.5;
  {
    const a2 = r * 0.5;
    r = r + a2;
  }
  return r;
}

function whileLoop(limit: number): number {
  let x = 0.1;
  let steps = 0;
  while (x < limit) {
    x = x * 1.5;
    steps = steps + 1;
  }
  return x + steps;
}

function intLoopStaysInt(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) total = total + i;
  return total + 0.5;
}

function main(): void {
  console.log("acc", show(accumulate(5)), show(accumulate(0)), show(accumulate(100)));
  console.log("sib", show(siblings(3, 2)), show(siblings(2, 3)), show(siblings(0.5, 0.25)));
  console.log("chain", show(chain(4)), show(chain(0.1)), show(chain(-0)), show(chain(NaN)));
  console.log("value", valueUse(3), valueUse(0.5), valueUse(1e21));
  console.log("mixed", show(mixed(3)), show(mixed(0.5)));
  console.log("negzero", negZero(0), negZero(-0), negZero(2));
  console.log("compound", show(compound(7)), show(compound(0.1)), show(compound(Infinity)));
  console.log("shadow", show(shadowParam(8)), show(shadowParam(0.3)));
  console.log("while", show(whileLoop(10)), show(whileLoop(0.05)));
  console.log("int", show(intLoopStaysInt(10)), show(intLoopStaysInt(0)));
}

main();
