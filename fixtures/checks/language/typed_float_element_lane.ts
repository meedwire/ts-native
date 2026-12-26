import { console } from "native:console";

// Elementos de Float64Array/Float32Array e de number[] na lane de double (KNOWN_ISSUES §312): leitura
// como operando de conta/comparacao, escrita `a[i] = <conta>`, `+= -= *= /=`, `++`/`--`, laco de
// interpolacao e DataView.getFloat64/setFloat64. O resultado tem de ser o do Node nas bordas:
// indice fora do array (leitura `undefined` -> NaN em conta, escrita ignorada), indice negativo,
// fracionario, NaN, Infinity, -0, NaN/Infinity guardados, arredondamento de Float32, valor da
// atribuicao, ordem de avaliacao e igualdade com `undefined`.

function show(x: number | undefined): string {
  if (x === undefined) return "undef";
  if (x === 0) return 1 / x < 0 ? "-0" : "0";
  return "" + x;
}

const f64 = new Float64Array(8);
const f32 = new Float32Array(8);
const u8 = new Uint8Array(4);
const num: number[] = [0.5, 1.5, 2.25, -0.75];

function fill(): void {
  for (let i = 0; i < 8; i = i + 1) {
    f64[i] = i * 0.5 + 0.125;
    f32[i] = i * 0.1;
  }
}
fill();

// 1) escrita e leitura em registrador
{
  let line = "w";
  for (let i = 0; i < 8; i = i + 1) line += " " + show(f64[i]) + "/" + show(f32[i]);
  console.log(line);
}

// 2) indice fora do array, negativo, fracionario, NaN, Infinity, -0
{
  const k = 9;
  const neg = -1;
  const frac = 1.5;
  const nan = 0 / 0;
  const inf = 1 / 0;
  const negZero = -0;
  console.log("oob " + show(f64[k] + 1) + " " + show(f64[k] * 2) + " " + show(f64[neg] - 1) + " " + show(f64[frac] / 2) + " " + show(f64[nan] + 0.5) + " " + show(f64[inf] + 0.5) + " " + show(f64[negZero] + 0.5));
  console.log("oobcmp " + (f64[k] < 1) + " " + (f64[k] > 1) + " " + (f64[k] <= 1) + " " + (f64[k] >= 1) + " " + (f64[k] > 0.5 * 2) + " " + (f32[neg] < 0.25 + 1));
  console.log("oobeq " + (f64[k] === f64[k]) + " " + (f64[k] !== f64[k]) + " " + (f64[k] == f64[k]) + " " + (f64[k] != f64[k]) + " " + (f64[k] === undefined) + " " + (f64[1] === f64[1]) + " " + (f64[1] !== 0.625) + " " + (f64[k] === 0.5) + " " + (f64[k] !== 0.5));
  f64[k] = 123.5;
  f64[neg] = 77.25;
  f64[frac] = 88.75;
  f64[nan] = 99.5;
  f64[inf] = 11.5;
  f32[k] = 3.5;
  let line = "oobw";
  for (let i = 0; i < 8; i = i + 1) line += " " + show(f64[i]) + "/" + show(f32[i]);
  console.log(line);
}

// 3) o operando e avaliado mesmo quando a escrita e ignorada; indice avaliado uma vez
{
  let calls = 0;
  function operand(): number { calls = calls + 1; return calls * 0.25; }
  let idxCalls = 0;
  function nextIndex(): number { idxCalls = idxCalls + 1; return idxCalls + 2; }
  f64[100] = operand();
  f64[100] += operand();
  f64[nextIndex()] += 0.5;
  f64[nextIndex()] *= 2;
  f32[nextIndex()]++;
  console.log("eval " + calls + " " + idxCalls + " " + show(f64[3]) + " " + show(f64[4]) + " " + show(f32[5]));
}

// 4) += -= *= /= e ++ -- (valor usado e descartado), dentro e fora do array
{
  const a = new Float64Array(4);
  a[0] = 1.5;
  a[0] += 0.25;
  a[0] -= 0.5;
  a[0] *= 3;
  a[0] /= 4;
  const used = (a[1] += 2.5);
  const usedMul = (a[1] *= 1.5);
  const out = (a[9] += 1);
  const outMul = (a[9] *= 2);
  a[2]++;
  a[2]++;
  ++a[2];
  a[3]--;
  const post = a[3]--;
  const pre = --a[3];
  const postOut = a[9]++;
  const preOut = ++a[9];
  console.log("ops " + show(a[0]) + " " + show(used) + " " + show(usedMul) + " " + show(out) + " " + show(outMul) + " " + show(a[1]) + " " + show(a[2]) + " " + show(a[3]) + " " + show(post) + " " + show(pre) + " " + show(postOut) + " " + show(preOut));
  const b = new Float32Array(4);
  b[0] = 0.1;
  b[0] += 0.2;
  b[1] = 16777216;
  b[1] += 1;
  b[2] = 1e38;
  b[2] *= 10;
  b[3] = 3;
  b[3] /= 0;
  const bv = (b[0] += 0);
  console.log("ops32 " + show(b[0]) + " " + show(b[1]) + " " + show(b[2]) + " " + show(b[3]) + " " + show(bv));
}

// 5) o valor da atribuicao e o RHS sem conversao (Float32 arredonda so no armazenamento)
{
  const b = new Float32Array(2);
  const v = (b[0] = 0.1);
  const w = (f64[0] = 2.5);
  console.log("assign " + (v === 0.1) + " " + show(v) + " " + show(b[0]) + " " + show(w) + " " + (b[0] === 0.1));
}

// 6) ordem: o valor antigo e lido antes do operando; o operando que escreve no mesmo elemento
{
  const a = new Float64Array(2);
  function mutate(): number { a[0] = 100; return 1.5; }
  a[0] = 10.5;
  a[0] += mutate();
  a[1] = 4.5;
  a[1] = a[1] * 2 + a[0];
  console.log("order " + show(a[0]) + " " + show(a[1]));
}

// 7) valores especiais guardados e lidos
{
  const a = new Float64Array(6);
  a[0] = 0 / 0;
  a[1] = 1 / 0;
  a[2] = -1 / 0;
  a[3] = -0;
  a[4] = 5e-324;
  a[5] = 1.7976931348623157e308;
  console.log("special " + show(a[0]) + " " + show(a[1]) + " " + show(a[2]) + " " + show(a[3]) + " " + show(a[4]) + " " + show(a[5]) + " " + show(a[3] * 1) + " " + show(a[3] + 0) + " " + (a[0] === a[0]) + " " + (a[0] !== a[0]) + " " + show(a[5] * 10) + " " + show(a[4] / 2));
  a[0] = a[3] * 2;
  a[1] = a[2] + a[5];
  a[2] = a[4] * 0.5;
  console.log("special2 " + show(a[0]) + " " + show(a[1]) + " " + show(a[2]) + " " + (1 / a[0] < 0));
}

// 8) Math.* e comparacoes com elementos
{
  const a = new Float64Array(4);
  a[0] = -2.5;
  a[1] = 2.5;
  a[2] = 9;
  console.log("math " + show(Math.abs(a[0])) + " " + show(Math.sqrt(a[2])) + " " + show(Math.floor(a[0] * 1.5)) + " " + show(Math.max(a[0], a[1])) + " " + show(Math.min(a[3], 1.5)) + " " + show(Math.max(a[9] + 1, 0.5)) + " " + show(Math.round(a[0] + 0.25)) + " " + show(Math.abs(a[9] - 1)));
  console.log("cmp " + (a[0] < a[1]) + " " + (a[0] * 2 > a[1]) + " " + (a[2] >= 9) + " " + (a[2] > 9) + " " + (a[0] + 0.5 <= -2) + " " + (a[1] === 2.5) + " " + (a[1] !== 2.5));
}

// 9) laco de interpolacao
{
  const a = new Float64Array(8);
  const b = new Float64Array(8);
  const out = new Float64Array(16);
  for (let n = 0; n < 8; n = n + 1) {
    a[n] = n * 0.5;
    b[n] = 10 - n * 0.75;
  }
  for (let step = 0; step < 4; step = step + 1) {
    const t = step * 0.25;
    for (let n = 0; n < 4; n = n + 1) {
      out[step * 4 + n] = a[n] + (b[n] - a[n]) * t;
    }
  }
  let line = "lerp";
  for (let i = 0; i < 16; i = i + 1) line += " " + show(out[i]);
  console.log(line);
  const f = new Float32Array(8);
  for (let n = 0; n < 8; n = n + 1) f[n] = a[n] * 0.1 + b[n] * 0.2;
  let line32 = "lerp32";
  for (let i = 0; i < 8; i = i + 1) line32 += " " + show(f[i]);
  console.log(line32);
}

// 10) tipos fora da lane: uniao Float64Array | Float32Array, Uint8Array, valor lido para variavel
{
  const either: Float64Array | Float32Array = new Float32Array(2);
  either[0] = 0.1;
  either[1] = either[0] * 2 + 1;
  u8[0] = 300.7;
  u8[1] = u8[0] * 0.5;
  u8[2] = -1.5;
  const read = f64[1];
  const readOut = f64[20];
  console.log("generic " + show(either[0]) + " " + show(either[1]) + " " + show(u8[0]) + " " + show(u8[1]) + " " + show(u8[2]) + " " + show(read) + " " + show(readOut) + " " + (readOut === undefined));
}

// 11) number[]: leitura como operando (fora do array e undefined -> NaN), igualdade, interpolacao
{
  const k = 9;
  console.log("arr " + show(num[k] + 1) + " " + show(num[k] * 2) + " " + (num[k] < 1) + " " + (num[k] >= 1) + " " + (num[k] === num[k]) + " " + (num[k] !== num[k]) + " " + (num[k] === undefined) + " " + show(num[0] + num[1]) + " " + show(num[2] * 0.5 - num[3]) + " " + (num[1] > 1.25) + " " + show(Math.abs(num[3] * 2)) + " " + show(Math.max(num[k] * 2, 1)));
  const out: number[] = [0, 0, 0, 0];
  for (let step = 0; step < 4; step = step + 1) {
    const t = step * 0.25;
    out[step] = num[0] + (num[2] - num[0]) * t;
  }
  num[1] += 0.25;
  num[3] -= 0.5;
  console.log("arr2 " + show(out[0]) + " " + show(out[1]) + " " + show(out[2]) + " " + show(out[3]) + " " + show(num[1]) + " " + show(num[3]));
}

// 12) DataView.getFloat64/setFloat64/getFloat32/setFloat32: little e big endian, alinhado ou nao
{
  const buffer = new ArrayBuffer(40);
  const view = new DataView(buffer);
  view.setFloat64(0, 1.5, true);
  view.setFloat64(8, -2.25);
  view.setFloat64(17, 0.1, true);
  view.setFloat64(25, 0 / 0, true);
  view.setFloat32(33, 0.1, true);
  view.setFloat32(36, -3.5);
  const bytes = new Uint8Array(buffer);
  let line = "dv";
  for (let i = 0; i < 16; i = i + 1) line += " " + bytes[i];
  console.log(line);
  console.log("dvread " + show(view.getFloat64(0, true)) + " " + show(view.getFloat64(8)) + " " + show(view.getFloat64(8, true)) + " " + show(view.getFloat64(17, true)) + " " + show(view.getFloat64(25, true)) + " " + show(view.getFloat32(33, true)) + " " + show(view.getFloat32(36)) + " " + show(view.getFloat32(36, true)) + " " + show(view.getFloat64(0, true) * 2 + view.getFloat64(8)));
  view.setFloat64(0, -0, true);
  view.setFloat64(8, 1 / 0, true);
  console.log("dvspecial " + show(view.getFloat64(0, true)) + " " + show(view.getFloat64(8, true)) + " " + (view.getFloat64(0, true) === 0));
}
