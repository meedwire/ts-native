#!/usr/bin/env bun
/**
 * asm-traffic: mede o trafego de pilha de um `.s` arm64 e estima o ganho do passe save-elim com CFG real por funcao.
 *
 *   bun run scripts/dev/asm-traffic.ts <arquivo.s> [funcao...] [--audit] [--top=<n>] [--plan]
 *
 * Categorias (instrucoes): push/pop de x9..x15 (`str|ldr xR,[sp,#-16]!|[sp],#16`), outros push/pop (montagem de
 * argumentos), slots `[x29,#-N]`, prologo/epilogo (stp/ldp de pilha + `mov x29,sp` / `mov sp,x29`), triplas cmp/cset/cbnz.
 * "Ganho estimado" = 2 x pares removiveis segundo a MESMA analise do passe (`packages/ts-native-asm/src/post`).
 *
 * `--audit`: auditoria de ABI dos helpers asm. Por funcao do texto: x9..x15 lidos antes de escritos desde a entrada
 * (argumento implicito), callee-saved x19..x28 escritos sem salvar (violacao do AAPCS64) e, por chamador, registradores
 * x9..x15 lidos logo apos `bl` sem restore (valor devolvido em registrador temporario).
 * `--plan`: compara com a tabela do plano (`.cache/coord/regalloc-plano.md`, dylib antigo de 3.947.963 instr.).
 */
import { readFileSync } from "node:fs";
import { gpBit } from "../../packages/ts-native-asm/src/post/arm64-parse";
import { buildFunction, computeLiveness, splitTextFunctions } from "../../packages/ts-native-asm/src/post/cfg-liveness";
import { analyzeSaveElim } from "../../packages/ts-native-asm/src/post/save-elim";

const args = process.argv.slice(2);
const flags = new Map<string, string>();
const positional: string[] = [];
for (const a of args) {
  if (a.startsWith("--")) {
    const eq = a.indexOf("=");
    flags.set(eq < 0 ? a.slice(2) : a.slice(2, eq), eq < 0 ? "1" : a.slice(eq + 1));
  } else positional.push(a);
}
const file = positional[0];
if (file === undefined) {
  console.error("uso: asm-traffic.ts <arquivo.s> [funcao...] [--audit] [--top=<n>] [--plan]");
  process.exit(2);
}
const only = positional.slice(1);

const text = readFileSync(file, "utf8").split("\n");
const functions = splitTextFunctions(text).filter((fn) => only.length === 0 || only.some((name) => fn.name.includes(name)));

const RE_PUSH_TMP = /^str x(9|1[0-5]), \[sp, #-16\]!$/;
const RE_POP_TMP = /^ldr x(9|1[0-5]), \[sp\], #16$/;
const RE_PUSH_OTHER = /^(str|stp) x\d+(, x\d+)?, \[sp, #-16\]!$/;
const RE_POP_OTHER = /^(ldr|ldp) x\d+(, x\d+)?, \[sp\], #16$/;
const RE_SLOT = /^(ldur|stur|ldr|str) x\d+, \[x29, #-\d+\]$/;

interface Counts {
  instructions: number;
  pushTmp: number;
  popTmp: number;
  pushOther: number;
  popOther: number;
  pushPair: number;
  popPair: number;
  slots: number;
  frameSetup: number;
  triples: number;
  calls: number;
}
function emptyCounts(): Counts {
  return { instructions: 0, pushTmp: 0, popTmp: 0, pushOther: 0, popOther: 0, pushPair: 0, popPair: 0, slots: 0, frameSetup: 0, triples: 0, calls: 0 };
}

function countLines(lines: readonly string[], c: Counts): void {
  let prev1 = "";
  let prev2 = "";
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith(".") || line.endsWith(":") || line.startsWith("@")) continue;
    c.instructions += 1;
    const op = line.slice(0, line.indexOf(" ") < 0 ? line.length : line.indexOf(" "));
    if (RE_PUSH_TMP.test(line)) c.pushTmp += 1;
    else if (RE_POP_TMP.test(line)) c.popTmp += 1;
    else if (RE_PUSH_OTHER.test(line)) {
      if (op === "stp") c.pushPair += 1;
      else c.pushOther += 1;
    } else if (RE_POP_OTHER.test(line)) {
      if (op === "ldp") c.popPair += 1;
      else c.popOther += 1;
    } else if (RE_SLOT.test(line)) c.slots += 1;
    else if (line === "mov x29, sp" || line === "mov sp, x29") c.frameSetup += 1;
    else if (op === "bl" || op === "blr") c.calls += 1;
    if (op === "cbnz" && prev1.startsWith("cset ") && prev2.startsWith("cmp ")) c.triples += 1;
    prev2 = prev1;
    prev1 = line;
  }
}

const total = emptyCounts();
let analyzed = 0;
let rejected = 0;
let pairs = 0;
let candidates = 0;
const rejectReasons = new Map<string, number>();
const blockedReasons = new Map<string, number>();
interface PerFn { name: string; instructions: number; pairs: number; pushTmp: number }
const perFn: PerFn[] = [];
const started = performance.now();
for (const fn of functions) {
  const c = emptyCounts();
  countLines(fn.lines, c);
  for (const key of Object.keys(c)) {
    if (key === "instructions" || key === "pushTmp" || key === "popTmp" || key === "pushOther" || key === "popOther" ||
      key === "pushPair" || key === "popPair" || key === "slots" || key === "frameSetup" || key === "triples" || key === "calls") {
      total[key] += c[key];
    }
  }
  const result = analyzeSaveElim(fn.lines);
  analyzed += 1;
  if (!result.ok) {
    rejected += 1;
    rejectReasons.set(result.reason, (rejectReasons.get(result.reason) ?? 0) + 1);
    perFn.push({ name: fn.name, instructions: c.instructions, pairs: 0, pushTmp: c.pushTmp });
    continue;
  }
  pairs += result.removable.length;
  candidates += result.candidates;
  for (const [why, n] of result.blocked) blockedReasons.set(why, (blockedReasons.get(why) ?? 0) + n);
  perFn.push({ name: fn.name, instructions: c.instructions, pairs: result.removable.length, pushTmp: c.pushTmp });
}
const millis = performance.now() - started;

const pct = (n: number, d: number): string => `${((100 * n) / d).toFixed(1)}%`;
const fmt = (n: number): string => n.toLocaleString("pt-BR");
console.log(`arquivo: ${file}`);
console.log(`funcoes: ${fmt(functions.length)} (analisadas ${fmt(analyzed)}, rejeitadas pelo parser/CFG ${fmt(rejected)}); ${(millis / 1000).toFixed(1)} s`);
console.log(`instrucoes: ${fmt(total.instructions)}   chamadas (bl/blr): ${fmt(total.calls)}`);
const rows: [string, number][] = [
  ["push x9-x15 (str ..,[sp,#-16]!)", total.pushTmp],
  ["pop  x9-x15 (ldr ..,[sp],#16)", total.popTmp],
  ["outros push (str, argumentos)", total.pushOther],
  ["outros pop  (ldr, argumentos)", total.popOther],
  ["slots [x29,#-N]", total.slots],
  ["prologo/epilogo stp+ldp de pilha", total.pushPair + total.popPair],
  ["mov x29,sp / mov sp,x29", total.frameSetup],
  ["triplas cmp/cset/cbnz", total.triples],
];
for (const [label, n] of rows) console.log(`  ${label.padEnd(40)} ${fmt(n).padStart(10)}  ${pct(n, total.instructions).padStart(6)}`);
console.log(`save-elim: pares candidatos ${fmt(candidates)}, removiveis ${fmt(pairs)} (${pct(pairs, total.pushTmp)} dos pushes x9-x15)`);
console.log(`  ganho estimado: ${fmt(2 * pairs)} instrucoes (${pct(2 * pairs, total.instructions)}), ~${((2 * pairs * 4) / 1e6).toFixed(2)} MB`);
console.log(`  push+pop x9-x15 restante: ${fmt(total.pushTmp + total.popTmp - 2 * pairs)} (${pct(total.pushTmp + total.popTmp - 2 * pairs, total.pushTmp + total.popTmp)} do baseline)`);
const top = [...blockedReasons].sort((a, b) => b[1] - a[1]);
if (top.length > 0) console.log(`  pares que ficaram: ${top.map(([why, n]) => `${why}=${fmt(n)}`).join(", ")}`);
const rej = [...rejectReasons].sort((a, b) => b[1] - a[1]).slice(0, 8);
if (rej.length > 0) console.log(`  funcoes rejeitadas: ${rej.map(([why, n]) => `${why}=${fmt(n)}`).join(", ")}`);

if (flags.has("plan")) {
  const plan: [string, number, number][] = [
    ["instrucoes", total.instructions, 3_947_963],
    ["push x9-x15", total.pushTmp, 383_843],
    ["pop x9-x15", total.popTmp, 333_240],
    ["outros push/pop", total.pushOther + total.popOther + 0, 159_690],
    ["slots x29", total.slots, 121_592],
    ["prologo/epilogo", total.pushPair + total.popPair, 54_000],
  ];
  console.log("tabela do plano (dylib antigo) x medido:");
  for (const [label, measured, expected] of plan) {
    const delta = ((measured - expected) / expected) * 100;
    console.log(`  ${label.padEnd(18)} plano ${fmt(expected).padStart(10)}  medido ${fmt(measured).padStart(10)}  ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%`);
  }
}

const topN = Number(flags.get("top") ?? (only.length > 0 ? "20" : "0"));
if (topN > 0) {
  console.log(`funcoes (${topN} maiores por pares removiveis):`);
  for (const f of [...perFn].sort((a, b) => b.pairs - a.pairs).slice(0, topN)) {
    console.log(`  ${f.name}: ${fmt(f.instructions)} instr., ${fmt(f.pushTmp)} pushes x9-x15, ${fmt(f.pairs)} pares removiveis`);
  }
}

if (flags.has("audit")) {
  // 1) leituras de x9..x15 desde a entrada; 2) escrita de callee-saved sem salvar; 3) leitura apos bl sem restore.
  const tmpMask = [9, 10, 11, 12, 13, 14, 15].reduce((m, r) => m | gpBit(r), 0);
  const calleeMask = Array.from({ length: 10 }, (_, i) => gpBit(19 + i)).reduce((m, b) => m | b, 0);
  const implicitArgs: string[] = [];
  const calleeViolations: string[] = [];
  const returnsInTemp = new Map<string, number>();
  let audited = 0;
  for (const fn of functions) {
    const built = buildFunction(fn.lines);
    if (!built.ok) continue;
    audited += 1;
    // os pushes de pares removiveis nao sao leituras reais (salvam lixo): fora da vivacidade da auditoria
    // (um push guardando lixo de registrador nao inicializado nao e leitura do chamador)
    const skip = new Set<number>();
    built.graph.items.forEach((item, index) => {
      if (item.insn !== null && item.insn.stack.kind === "push" && item.insn.stack.single !== null) skip.add(index);
    });
    const live = computeLiveness(built.graph, false, skip);
    const entryLive = (live.liveIn[0] ?? 0) & tmpMask;
    if (entryLive !== 0) implicitArgs.push(`${fn.name} le x${[9, 10, 11, 12, 13, 14, 15].filter((r) => (entryLive & gpBit(r)) !== 0).join(",x")} sem escrever`);
    let written = 0;
    let saved = 0;
    for (const item of built.graph.items) {
      const insn = item.insn;
      if (insn === null) continue;
      if (insn.flow !== "call") written |= insn.defs & calleeMask;
      if (insn.stack.kind === "push") {
        for (const name of insn.stack.regs) {
          const m = /^x(\d+)$/.exec(name);
          if (m !== null) saved |= gpBit(Number(m[1]));
        }
      }
    }
    const bad = written & ~saved;
    if (bad !== 0) calleeViolations.push(`${fn.name} escreve x${Array.from({ length: 10 }, (_, i) => 19 + i).filter((r) => (bad & gpBit(r)) !== 0).join(",x")} sem salvar`);
    for (let i = 0; i < built.graph.items.length; i += 1) {
      const insn = built.graph.items[i]?.insn ?? null;
      if (insn === null || insn.flow !== "call" || insn.callee === null) continue;
      // `liveOut` do bl inclui o que e lido ANTES de qualquer escrita seguinte; um restore (pop) escreve antes de ler.
      const after = (live.liveOut[i] ?? 0) & tmpMask;
      if (after !== 0) returnsInTemp.set(insn.callee, (returnsInTemp.get(insn.callee) ?? 0) | after);
    }
  }
  console.log(`auditoria de ABI (${fmt(audited)} funcoes modeladas):`);
  console.log(`  leem x9-x15 como argumento implicito: ${implicitArgs.length}`);
  for (const line of implicitArgs.slice(0, 40)) console.log(`    ${line}`);
  console.log(`  escrevem x19-x28 sem salvar: ${calleeViolations.length}`);
  for (const line of calleeViolations.slice(0, 40)) console.log(`    ${line}`);
  console.log(`  chamados cujo chamador le x9-x15 logo apos o bl (sem restore): ${returnsInTemp.size}`);
  for (const [callee, mask] of [...returnsInTemp].slice(0, 40)) {
    console.log(`    ${callee} (x${[9, 10, 11, 12, 13, 14, 15].filter((r) => (mask & gpBit(r)) !== 0).join(",x")})`);
  }
}
