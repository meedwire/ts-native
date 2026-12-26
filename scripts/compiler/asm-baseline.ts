/**
 * Congela e confere o `.s` de todo o corpus de fixtures, por arquitetura.
 *
 * Este é o gate de NÃO-MUDANÇA. Os gates comportamentais (matriz, smokes) provam que o
 * compilador continua correto; este prova algo diferente e mais forte para refactor:
 * que a emissão continua **byte a byte idêntica**. A fase 3 do porte armv7 reivindica
 * exatamente essa propriedade ("`.s` byte-idêntico nas 273 fixtures, em arm64 e
 * x86_64" — documentation/history/armv7-port.md) mas provou ad-hoc, e hoje
 * ninguém consegue reverificar. Sem isso, "o knob desligado não muda nada" é promessa,
 * não fato.
 *
 *   bun run scripts/compiler/asm-baseline.ts --write     # congela em scripts/compiler/asm-baseline.json
 *   bun run scripts/compiler/asm-baseline.ts --check     # compara; sai 1 se divergir
 *   bun run scripts/compiler/asm-baseline.ts --check --arch=arm64
 *
 * O `--check` imprime o caminho do `.s` divergente para diff textual direto.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const BASELINE_PATH = "scripts/compiler/asm-baseline.json";
const ARCHES = ["arm64", "x86_64"] as const;
type Arch = (typeof ARCHES)[number];

const argv = process.argv.slice(2);
const flag = (name: string): string | undefined =>
  argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
const mode: "write" | "check" = argv.includes("--write") ? "write" : "check";
const jobs = Number(flag("jobs") ?? "6");
const keep = argv.includes("--keep");
const archFilter = flag("arch") as Arch | undefined;
const selectedArches = archFilter ? [archFilter] : [...ARCHES];

// --- corpus ----------------------------------------------------------------
// Toda fixture do corpus, não só as que estão na feature-matrix: um refactor de
// emissão tem de ser inerte para TUDO que compila, inclusive o que a matriz marca
// como `unsupported` (essas ainda exercitam o front-end).
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

// optLevel por fixture: a matriz é a fonte da verdade, e emissão em O1/O2 é
// justamente onde um refactor tem mais chance de mudar algo sem querer.
function optLevelByFixture(): Map<string, string> {
  const map = new Map<string, string>();
  const matrix = JSON.parse(readFileSync("feature-matrix.json", "utf8")) as {
    features: Array<{ fixture?: string; optLevel?: string }>;
  };
  for (const entry of matrix.features) {
    if (entry.fixture && entry.optLevel) map.set(entry.fixture, entry.optLevel);
  }
  return map;
}

type Row = { fixture: string; arch: Arch; hash: string | null };

const work = scratchFolder("ntsc-asm-baseline");
const optLevels = optLevelByFixture();

async function hashOne(fixture: string, arch: Arch): Promise<Row> {
  const safe = `${arch}_${fixture.replace(/[^a-zA-Z0-9]/g, "_")}`;
  const base = join(work, safe);
  const args = [
    "run", "cli.ts", "compile", fixture,
    "-o", base,
    `--arch=${arch}`,
    "--no-link",
  ];
  const opt = optLevels.get(fixture);
  if (opt === "O1") args.push("-O1");
  if (opt === "O2") args.push("-O2");
  // Assíncrono: `spawnSync` parava o processo inteiro e `--jobs` não fazia nada.
  const status = await Bun.spawn(["bun", ...args], { stdout: "ignore", stderr: "ignore" }).exited;
  const asm = `${base}.s`;
  if (status !== 0 || !existsSync(asm)) {
    // Fixture que não compila (negativa, ou unsupported) entra como null: o valor
    // ainda é sinal — se passar a compilar, ou deixar de compilar, o gate acusa.
    return { fixture, arch, hash: null };
  }
  const hash = createHash("sha256").update(readFileSync(asm)).digest("hex");
  if (!keep) rmSync(asm, { force: true });
  return { fixture, arch, hash };
}

const fixtures = walk("fixtures/checks").sort();
const queue: Array<{ fixture: string; arch: Arch }> = [];
for (const arch of selectedArches) for (const fixture of fixtures) queue.push({ fixture, arch });

const rows: Row[] = [];
let done = 0;
await Promise.all(Array.from({ length: Math.max(1, jobs) }, async () => {
  for (;;) {
    const item = queue.shift();
    if (!item) return;
    rows.push(await hashOne(item.fixture, item.arch));
    if (++done % 50 === 0) process.stderr.write(`[asm-baseline] ${done}/${fixtures.length * selectedArches.length}\n`);
  }
}));

rows.sort((a, b) => (a.arch + a.fixture).localeCompare(b.arch + b.fixture));
const current: Record<string, string | null> = {};
for (const row of rows) current[`${row.arch}|${row.fixture}`] = row.hash;

if (!keep) rmSync(work, { recursive: true, force: true });

const compiled = rows.filter((r) => r.hash !== null).length;

if (mode === "write") {
  writeFileSync(
    BASELINE_PATH,
    JSON.stringify({ generatedAt: null, arches: selectedArches, hashes: current }, null, 2) + "\n",
  );
  console.log(`[asm-baseline] congelado: ${compiled}/${rows.length} compilam → ${BASELINE_PATH}`);
  process.exit(0);
}

if (!existsSync(BASELINE_PATH)) {
  console.error(`[asm-baseline] baseline ausente (${BASELINE_PATH}); rode com --write primeiro`);
  process.exit(2);
}
const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as {
  hashes: Record<string, string | null>;
};

const diffs: string[] = [];
for (const [key, hash] of Object.entries(current)) {
  const was = baseline.hashes[key];
  if (was === undefined) { diffs.push(`NOVA      ${key}`); continue; }
  if (was !== hash) {
    const kind = was === null ? "PASSOU A COMPILAR" : hash === null ? "DEIXOU DE COMPILAR" : "MUDOU";
    diffs.push(`${kind.padEnd(18)} ${key}`);
  }
}
for (const key of Object.keys(baseline.hashes)) {
  if (!(key in current) && (!archFilter || key.startsWith(`${archFilter}|`))) diffs.push(`SUMIU     ${key}`);
}

if (diffs.length === 0) {
  console.log(`[asm-baseline] IDÊNTICO — ${compiled}/${rows.length} fixtures, arches: ${selectedArches.join(", ")}`);
  process.exit(0);
}
console.error(`[asm-baseline] ${diffs.length} divergência(s):`);
for (const d of diffs.slice(0, 40)) console.error(`  ${d}`);
if (diffs.length > 40) console.error(`  ... e mais ${diffs.length - 40}`);
console.error(`\nPara ver o diff: recompile a fixture com --arch=<a> --no-link nos dois commits e compare o .s.`);
process.exit(1);
