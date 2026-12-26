#!/usr/bin/env bun
/**
 * asm-fn-diff: compara dois `.s` do compilador FUNCAO A FUNCAO (prova 3 de A.7 do plano de divisao do index.ts).
 *
 *   bun run scripts/dev/asm-fn-diff.ts <antes.s> <depois.s> [--explain=<regex>]... [--show=<n>] [--only=<regex>] [--json=<arquivo>]
 *
 * - separa por simbolo de codigo na secao de texto (rotulos nao locais; `.L*` e dados ficam de fora);
 * - normaliza o que o compilador numera por ordem de emissao: rotulos locais `.L*` (renumerados pela primeira
 *   aparicao dentro da funcao, entao a estrutura de desvios continua comparada), rotulos de dados estaticos
 *   (trocados pelo hash do CONTEUDO, entao uma string diferente aparece), sufixos `_var_<nome>_<N>`,
 *   `__ntsc_fnval_<N>_` e comentarios;
 * - numa movimentacao pura de codigo todo corpo e identico (so a ordem das funcoes muda). Com setters gerados so os
 *   sitios de chamada mudam: uma diferenca e EXPLICADA quando o corpo novo ou o antigo cita um simbolo que casa
 *   com `--explain` (padrao: os setters `__ntui_web_set_*` / `__ntui_web_assign_*`).
 * Saida: contagens, funcoes so de um lado, diferentes (explicadas ou nao), e codigo de saida 1 se houver diferenca
 * NAO explicada, funcao que sumiu ou funcao nova que nao seja setter.
 */
import { readFileSync, writeFileSync } from "node:fs";

interface FnBody {
  readonly name: string;
  readonly lines: string[];
  readonly hash: string;
}

const DEFAULT_EXPLAIN = "__ntsc_fn___ntui_web_(set|assign)_|__ntsc_fn___ntui_web_(number_(ge|lt|sub_raw|add_raw|div_raw|mul_raw|normalize_int)|plain_get_property)$|__ntsc_fn_parseCssValue$";

function hashText(text: string): string {
  return Bun.hash(text).toString(16);
}

/** Texto de dados de cada rotulo `.L*` (strings e objetos estaticos), com referencias a outros rotulos resolvidas. */
function dataLabelHashes(lines: readonly string[]): Map<string, string> {
  const content = new Map<string, string[]>();
  let current: string | undefined;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith(".p2align") || line.startsWith(".align") || line.startsWith(".balign")) continue;
    const label = /^(\.L[\w.$]*):$/.exec(line);
    if (label !== null) {
      current = label[1];
      if (current !== undefined && !content.has(current)) content.set(current, []);
      continue;
    }
    if (current !== undefined && /^\.(asciz|ascii|quad|long|word|byte|space|zero|double|float|short)\b/.test(line)) content.get(current)?.push(line);
    else if (current !== undefined && !line.startsWith(".")) current = undefined;
    else if (current !== undefined && /^\.(text|section|data|globl|global)\b/.test(line)) current = undefined;
  }
  const memo = new Map<string, string>();
  const resolve = (label: string, depth: number): string => {
    const cached = memo.get(label);
    if (cached !== undefined) return cached;
    if (depth > 6) return "deep";
    const body = content.get(label);
    if (body === undefined) return "extern";
    const text = body.map((l) => l.replace(/\.L[\w.$]*/g, (m) => `<${resolve(m, depth + 1)}>`)).join("\n");
    const h = hashText(text);
    memo.set(label, h);
    return h;
  };
  const out = new Map<string, string>();
  for (const label of content.keys()) out.set(label, resolve(label, 0));
  return out;
}

function normalizeLine(line: string, dataHash: ReadonlyMap<string, string>, locals: Map<string, string>): string {
  let text = line;
  const hash = text.indexOf("//");
  if (hash >= 0) text = text.slice(0, hash);
  const semi = text.indexOf("#  ");
  if (semi >= 0 && text.trimStart().startsWith("#")) text = "";
  text = text.trim().replace(/\s+/g, " ");
  if (text.length === 0) return "";
  text = text.replace(/\.L[\w.$]*/g, (label) => {
    const data = dataHash.get(label);
    if (data !== undefined) return `<D:${data}>`;
    let id = locals.get(label);
    if (id === undefined) {
      id = `.L#${locals.size}`;
      locals.set(label, id);
    }
    return id;
  });
  text = text.replace(/\b_var_([\w$]*?)_\d+\b/g, "_var_$1_#");
  text = text.replace(/\b__ntsc_fnval_\d+_/g, "__ntsc_fnval_#_");
  return text;
}

function splitFunctions(path: string): Map<string, FnBody> {
  const lines = readFileSync(path, "utf8").split("\n");
  const dataHash = dataLabelHashes(lines);
  const fns = new Map<string, FnBody>();
  let inText = true;
  let name: string | undefined;
  let body: string[] = [];
  let locals = new Map<string, string>();
  const flush = (): void => {
    if (name === undefined) return;
    const prev = fns.get(name);
    const key = prev === undefined ? name : `${name}#dup${fns.size}`;
    fns.set(key, { name: key, lines: body, hash: hashText(body.join("\n")) });
    name = undefined;
    body = [];
    locals = new Map();
  };
  for (const raw of lines) {
    const t = raw.trim();
    if (/^\.(section)\b/.test(t) && !/__TEXT|\.text/.test(t)) {
      flush();
      inText = false;
      continue;
    }
    if (/^\.(data|bss)\b/.test(t)) {
      flush();
      inText = false;
      continue;
    }
    if (/^(\.text|\.section\s+(__TEXT|\.text))/.test(t)) {
      flush();
      inText = true;
      continue;
    }
    if (!inText) continue;
    const label = /^([A-Za-z_][\w$.]*):$/.exec(t);
    if (label !== null && !(label[1] ?? "").startsWith(".L")) {
      flush();
      name = label[1];
      continue;
    }
    if (name === undefined) continue;
    if (/^\.(globl|global|p2align|align|balign|type|size|weak|hidden)\b/.test(t)) continue;
    const n = normalizeLine(raw, dataHash, locals);
    if (n.length > 0) body.push(n);
  }
  flush();
  return fns;
}

interface Difference {
  readonly name: string;
  readonly before: number;
  readonly after: number;
  readonly firstAt: number;
  readonly beforeLine: string;
  readonly afterLine: string;
  readonly explained: boolean;
  readonly why: string;
  /** Mesmas linhas em outra ordem (movimentacao de codigo de topo, tipico de `_main`). */
  readonly reorderOnly: boolean;
  /** Linhas so de um lado, por contagem (multiconjunto): amostra do que mudou. */
  readonly multisetDelta: string[];
}

function multisetDelta(a: readonly string[], b: readonly string[]): string[] {
  const count = new Map<string, number>();
  for (const l of a) count.set(l, (count.get(l) ?? 0) + 1);
  for (const l of b) count.set(l, (count.get(l) ?? 0) - 1);
  return [...count].filter(([, n]) => n !== 0).map(([l, n]) => `${n > 0 ? "-" : "+"}${Math.abs(n)} ${l}`);
}

function main(): void {
  const argv = process.argv.slice(2);
  const files = argv.filter((a) => !a.startsWith("--"));
  const [beforePath, afterPath] = files;
  if (beforePath === undefined || afterPath === undefined) {
    console.error("uso: asm-fn-diff.ts <antes.s> <depois.s> [--explain=<regex>]... [--show=<n>] [--only=<regex>] [--json=<arquivo>]");
    process.exit(2);
  }
  const explains = argv.filter((a) => a.startsWith("--explain=")).map((a) => new RegExp(a.slice(10)));
  if (explains.length === 0) explains.push(new RegExp(DEFAULT_EXPLAIN));
  const showArg = argv.find((a) => a.startsWith("--show="));
  const show = showArg === undefined ? 25 : Number(showArg.slice(7));
  const onlyArg = argv.find((a) => a.startsWith("--only="));
  const only = onlyArg === undefined ? undefined : new RegExp(onlyArg.slice(7));
  const jsonArg = argv.find((a) => a.startsWith("--json="));
  const deltaArg = argv.find((a) => a.startsWith("--delta="));
  const deltaShow = deltaArg === undefined ? 6 : Number(deltaArg.slice(8));

  const before = splitFunctions(beforePath);
  const after = splitFunctions(afterPath);
  const keep = (n: string): boolean => only === undefined || only.test(n);
  if (argv.includes("--subsequence")) {
    // Prova do pos-passe de remocao (`post/save-elim`): o corpo novo e SUBSEQUENCIA do antigo (so tira instrucoes).
    let identical = 0;
    let shrunk = 0;
    let removed = 0;
    const violations: string[] = [];
    for (const [name, a] of before) {
      const b = after.get(name);
      if (b === undefined || !keep(name)) {
        if (b === undefined && keep(name)) violations.push(`${name}: sumiu`);
        continue;
      }
      if (a.hash === b.hash) {
        identical++;
        continue;
      }
      let at = 0;
      for (const line of a.lines) if (at < b.lines.length && line === b.lines[at]) at++;
      if (at === b.lines.length) {
        shrunk++;
        removed += a.lines.length - b.lines.length;
      } else violations.push(`${name}: nao e subsequencia (casou ${at}/${b.lines.length})`);
    }
    console.log(`subsequencia: ${identical} identicas, ${shrunk} menores (${removed} instrucoes a menos), ${violations.length} violacoes`);
    for (const v of violations.slice(0, 20)) console.log(`  ${v}`);
    process.exit(violations.length === 0 ? 0 : 1);
  }
  const onlyBefore = [...before.keys()].filter((n) => !after.has(n) && keep(n));
  const onlyAfter = [...after.keys()].filter((n) => !before.has(n) && keep(n));
  const diffs: Difference[] = [];
  let same = 0;
  for (const [name, a] of before) {
    const b = after.get(name);
    if (b === undefined || !keep(name)) continue;
    if (a.hash === b.hash) {
      same++;
      continue;
    }
    let i = 0;
    while (i < a.lines.length && i < b.lines.length && a.lines[i] === b.lines[i]) i++;
    const symbolsOf = (lines: readonly string[]): string[] => lines.flatMap((l) => l.split(/[\s,]+/)).filter((w) => explains.some((re) => re.test(w)));
    const mentioned = [...new Set([...symbolsOf(a.lines), ...symbolsOf(b.lines)])];
    const delta = multisetDelta(a.lines, b.lines);
    diffs.push({
      reorderOnly: delta.length === 0,
      multisetDelta: delta.slice(0, 60),
      name,
      before: a.lines.length,
      after: b.lines.length,
      firstAt: i,
      beforeLine: a.lines[i] ?? "<fim>",
      afterLine: b.lines[i] ?? "<fim>",
      explained: mentioned.length > 0 || delta.length === 0,
      why: delta.length === 0 && mentioned.length === 0 ? "so reordenada" : mentioned.slice(0, 2).join(","),
    });
  }
  const newExplained = onlyAfter.filter((n) => explains.some((re) => re.test(n)));
  const newUnexplained = onlyAfter.filter((n) => !newExplained.includes(n));
  const unexplained = diffs.filter((d) => !d.explained);

  console.log(`asm-fn-diff: ${beforePath} (${before.size} funcoes) x ${afterPath} (${after.size} funcoes)`);
  console.log(`  identicas: ${same}`);
  console.log(`  diferentes: ${diffs.length} (explicadas por ${explains.map((r) => r.source).join(" | ")}: ${diffs.length - unexplained.length}; NAO explicadas: ${unexplained.length})`);
  console.log(`  so no antes: ${onlyBefore.length}; so no depois: ${onlyAfter.length} (setters novos: ${newExplained.length}; outras: ${newUnexplained.length})`);
  for (const n of onlyBefore.slice(0, show)) console.log(`  SUMIU ${n}`);
  for (const n of newUnexplained.slice(0, show)) console.log(`  NOVA ${n}`);
  for (const d of unexplained.slice(0, show)) {
    console.log(`  DIFERE ${d.name}: ${d.before} -> ${d.after} linhas; 1a diferenca na linha ${d.firstAt}: "${d.beforeLine}" vs "${d.afterLine}"`);
    for (const l of d.multisetDelta.slice(0, deltaShow)) console.log(`      ${l}`);
  }
  if (unexplained.length > show) console.log(`  ... +${unexplained.length - show} (use --show=<n>)`);
  for (const d of diffs.filter((x) => x.explained).slice(0, Math.min(show, 8))) console.log(`  explicada ${d.name}: ${d.before} -> ${d.after} (cita ${d.why})`);
  if (jsonArg !== undefined) {
    writeFileSync(jsonArg.slice(7), JSON.stringify({ same, diffs, onlyBefore, onlyAfter }, null, 1));
  }
  const bad = unexplained.length + onlyBefore.length + newUnexplained.length;
  console.log(bad === 0 ? "asm-fn-diff: OK (nenhuma diferenca fora do explicado)" : `asm-fn-diff: ${bad} diferenca(s) NAO explicada(s)`);
  process.exit(bad === 0 ? 0 : 1);
}

main();
