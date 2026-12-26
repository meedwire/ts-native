#!/usr/bin/env bun
/**
 * `bun run test:ui [-- <padrao>]` — ciclo de dia a dia da UI, SEM gerar codigo nativo (segundos, nao minutos):
 *   os tipos de cada app de examples/ e das fixtures, pelo verificador do compilador no modo Strong (scripts/dev/ui-types.ts) +
 *   regua de CSS (fixtures/screens/css-conformance) + toda fixture `run` da matriz em fixtures/checks/ts-native-ui/ + `bun test` dos pacotes de UI
 *   + ações ao acaso nas páginas de examples/ts-native-ui-example (mais delas com `LAB_RUNS`) e os roteiros de uso (`journeys.test.ts`) dos apps de examples/.
 * O motor roda direto no Bun (scripts/dev/bun-engine-preload.ts). Filtro por trecho do nome/id: `bun run test:ui -- flex_gap`
 * ("regua" escolhe so a regua, "tipos" so os tipos, "exemplos" todos os testes de examples/, que tambem rodam no `check:ui`; com outro filtro esses grupos nao rodam). Saida: uma linha por falha, placar e tempo no fim; codigo de saida != 0 se algo falhou.
 *
 * As telas dos exemplos contra o Chrome: `bun run scripts/ui-chrome.ts`. Verde aqui NAO substitui o programa compilado:
 * `bun run test:ui-native` (cenas escolhidas, antes de fechar a mudanca) e `bun run check:ui` (no fim do marco). O Bun e o nativo podem divergir (native:ffi, native:mem, etc.; ver scripts/dev/bun-engine-native-only.json).
 */
import { resolve } from "node:path";
import { loadUiFixtures, matchesFilter } from "./dev/bun-ui-harness.ts";

const ROOT = resolve(import.meta.dir, "..");
const PRELOAD = "./scripts/dev/bun-engine-preload.ts";
const filter = process.argv.slice(2).filter((a) => a !== "--").join(" ").trim();
const rulerOnly = filter === "regua" || filter === "ruler";
const typesOnly = filter === "tipos" || filter === "types";
const examplesOnly = filter === "exemplos" || filter === "examples";
const wantsRuler = filter.length === 0 || rulerOnly;
const wantsFixtures = !rulerOnly && !typesOnly && !examplesOnly;
// Um id completo escolhe apenas a fixture. Trechos continuam buscando também nos pacotes.
const matchingFixtures = wantsFixtures && filter.length > 0
  ? (await loadUiFixtures()).filter(f => matchesFilter(f.id, filter))
  : [];
const exactFixture = matchingFixtures.length === 1 && matchingFixtures[0]?.id === filter;

// The files of a group in 3 processes; with `-t` in one, whose "matched 0 tests" is read below. A `*.native.test.ts` compiles: it is of `check:ui`.
const BUN_TEST = ["bun", "test", "--timeout", "100000", "--preload", PRELOAD, "--path-ignore-patterns=**/*.native.test.ts"];
// Without `./` Bun takes a path as a filter, and also runs the copies of the repository in `out/` and `.cache/`.
const exact = (file: string): string => `./${file}`;
const AT_ONCE = ["--parallel=3", "--no-isolate"];
type Group = { name: string; argv: string[]; env: Record<string, string> };
const groups: Group[] = [];
const engineFiles = [
  ...(filter.length === 0 ? [
    "./packages/ts-native-ui/src",
  ] : []),
  ...(wantsRuler ? ["./packages/ts-native-ui-test/src/ruler.test.ts"] : []),
  ...(wantsFixtures ? ["./packages/ts-native-ui-test/src/fixtures.test.ts"] : []),
];
if (engineFiles.length > 0) {
  groups.push({ name: "motor-no-bun", argv: [...BUN_TEST, ...engineFiles], env: filter.length > 0 && !rulerOnly ? { NTUI_UI_FILTER: filter } : {} });
}
if (wantsFixtures && !exactFixture) {
  groups.push({
    name: "pacotes",
    argv: [...BUN_TEST, "./packages/ts-native-ui-css", "./packages/ts-native-ui-engine", "./packages/ts-native-ui-gpu", ...(filter.length > 0 ? ["-t", filter] : AT_ONCE)],
    env: {},
  });
}

// Bun runs a program without a look at its types: a tag, a prop or an import that the compiler refuses passes in all the groups above.
if (filter.length === 0 || typesOnly) {
  for (const unit of ["apps", "fixtures"]) groups.push({ name: `tipos-${unit}`, argv: ["bun", "scripts/dev/ui-types.ts", unit], env: {} });
}

// The tests of the apps: every day, what a person does at random in the pages of the example (whatever changed has to be what the page made from
// the start gives) and the walks through an app. A new `examples/<app>/tests/journeys.test.ts` enters by itself.
if (filter.length === 0 || examplesOnly) {
  const random = /\/(labs|pages)\.test\.ts$/, daily = /\/(labs|pages|journeys)\.test\.ts$/, byApp = new Map<string, string[]>(), randomFiles: string[] = [];
  for (const file of [...new Bun.Glob("examples/*/tests/**/*.test.{ts,tsx}").scanSync(ROOT)].sort()) {
    const app = file.split("/")[1] ?? "";
    if (random.test(file)) randomFiles.push(file);
    else if (examplesOnly || daily.test(file)) byApp.set(app, [...(byApp.get(app) ?? []), file]);
  }
  for (const [app, files] of byApp) groups.push({ name: app, argv: [...BUN_TEST, ...AT_ONCE, ...files.map(exact)], env: {} });
  // Each run of the random ones is a sequence of acts of its own: one process for each.
  const runs = Number(process.env.LAB_RUNS ?? 3), from = Number(process.env.LAB_FROM ?? 1);
  if (randomFiles.length > 0) for (let i = 0; i < 3 && i < runs; i++) {
    const first = from + Math.floor(runs * i / Math.min(3, runs)), next = from + Math.floor(runs * (i + 1) / Math.min(3, runs));
    groups.push({ name: `acaso-${i + 1}`, argv: [...BUN_TEST, ...randomFiles.map(exact)], env: { LAB_FROM: String(first), LAB_RUNS: String(next - first) } });
  }
}

type Outcome = { name: string; pass: number; fail: number; failures: string[]; raw: string; status: number };

async function runGroup(g: Group): Promise<Outcome> {
  const proc = Bun.spawn(g.argv, { cwd: ROOT, stdout: "pipe", stderr: "pipe", stdin: "ignore", env: { ...process.env, ...g.env, NO_COLOR: "1" } });
  const [out, err, status] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  const raw = `${out}\n${err}`;
  const lines = raw.split("\n");
  const failures: string[] = [];
  let lastError = "";
  let ruler = "";
  for (const line of lines) {
    if (line.startsWith("error:")) lastError = line.slice(6).trim();
    else if (line.startsWith("regua:")) ruler = line;
    const m = /^\(fail\) (.*?)(?: \[[\d.]+ms\])?$/.exec(line);
    if (m !== null) {
      failures.push(`FALHA ${m[1]}${lastError.length > 0 ? `  ->  ${lastError.slice(0, 220)}` : ""}`);
      lastError = "";
    }
  }
  const count = (word: string): number => {
    const m = new RegExp(`^\\s*(\\d+) ${word}$`, "m").exec(raw);
    return m === null ? 0 : Number(m[1]);
  };
  if (ruler.length > 0) failures.unshift(`INFO ${ruler}`);
  return { name: g.name, pass: count("pass"), fail: count("fail"), failures, raw, status };
}

const started = performance.now();
const outcomes = await Promise.all(groups.map(runGroup));
let anyFail = false;
for (const o of outcomes) {
  // Bun 1.4 retorna 1 quando -t não encontra testes. Só aceite esse diagnóstico
  // isolado se o mesmo filtro encontrou fixtures. Erros de carga continuam fatais.
  if (o.name === "pacotes" && matchingFixtures.length > 0 && o.status === 1 && o.fail === 0 && o.pass === 0 &&
      o.raw.split("\n").filter(line => line.startsWith("error:")).length === 1 &&
      /^error: regex .* matched 0 tests\. Searched /m.test(o.raw)) continue;
  for (const f of o.failures) console.log(f);
  // Saida nao reconhecida (erro de carga, crash do bun test): mostra o fim bruto, nunca engole.
  if (o.status !== 0 && !o.failures.some((f) => f.startsWith("FALHA"))) {
    console.log(`ERRO ${o.name}: saiu com ${o.status}\n${o.raw.split("\n").filter((l) => l.trim().length > 0).slice(-8).join("\n")}`);
  }
  if (o.status !== 0 || o.fail > 0) anyFail = true;
}
const total = outcomes.reduce((n, o) => n + o.pass, 0);
const fail = outcomes.reduce((n, o) => n + o.fail, 0);
const detail = outcomes.map((o) => `${o.name} ${o.pass}/${o.pass + o.fail}`).join(", ");
console.log(`test:ui ${anyFail ? "FALHOU" : "OK"}: ${total} passam, ${fail} falham (${detail}) em ${((performance.now() - started) / 1000).toFixed(1)}s${filter.length > 0 ? ` [filtro: ${filter}]` : ""}`);
process.exit(anyFail ? 1 : 0);
