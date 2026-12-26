/**
 * Harness do ciclo rapido de UI no Bun (`bun run test:ui`): roda fixtures `mode: "run"` da matriz SEM compilar, um processo Bun por
 * fixture (estado de modulo do motor nao vaza entre fixtures) e aplica as MESMAS assertivas da `feature-matrix.json`.
 * Verde aqui NAO substitui o gate nativo (`check:ui`).
 */
import { cpus } from "node:os";
import { resolve } from "node:path";

export const UI_ROOT = resolve(import.meta.dir, "../..");
export const UI_PRELOAD = resolve(import.meta.dir, "bun-engine-preload.ts");
const FIXTURE_DIR = "fixtures/checks/ts-native-ui/";

export type UiFixture = {
  id: string;
  fixture: string;
  includes: string[];
  excludes: string[];
};
export type UiFixtureResult = { id: string; ok: boolean; failures: string[]; stdout: string; stderr: string; exitCode: number; ms: number };
export type NativeOnlyEntry = { id: string; kind: "semantica" | "bug-real" | "fora-do-bun"; motivo: string };

type MatrixAssertions = { exitCode?: number; stdoutIncludes?: string[]; stdout_contains?: string; stdoutExcludes?: string[] };
type MatrixEntry = { id: string; status: string; mode: string; fixture?: string; assertions?: MatrixAssertions };

export async function loadUiFixtures(): Promise<UiFixture[]> {
  const matrix: { features: MatrixEntry[] } = await Bun.file(resolve(UI_ROOT, "feature-matrix.json")).json();
  const out: UiFixture[] = [];
  for (const e of matrix.features) {
    if (e.mode !== "run" || e.status === "unsupported" || e.fixture === undefined || !e.fixture.startsWith(FIXTURE_DIR)) continue;
    const a = e.assertions ?? {};
    const includes = [...(a.stdoutIncludes ?? []), ...(a.stdout_contains === undefined ? [] : [a.stdout_contains])];
    out.push({ id: e.id, fixture: e.fixture, includes, excludes: a.stdoutExcludes ?? [] });
  }
  return out;
}

export async function loadNativeOnly(): Promise<NativeOnlyEntry[]> {
  const raw: { entries: NativeOnlyEntry[] } = await Bun.file(resolve(UI_ROOT, "scripts/dev/bun-engine-native-only.json")).json();
  return raw.entries;
}

export async function runUiFixture(f: UiFixture, timeoutMs = 60000): Promise<UiFixtureResult> {
  const t0 = performance.now();
  const proc = Bun.spawn(["bun", "--preload", UI_PRELOAD, resolve(UI_ROOT, f.fixture)], {
    cwd: UI_ROOT,
    stdout: "pipe",
    stderr: "pipe",
    stdin: "ignore",
    timeout: timeoutMs,
    env: { ...process.env, NO_COLOR: "1" },
  });
  const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  const failures: string[] = [];
  if (exitCode !== 0) failures.push(`exitCode=${exitCode}`);
  for (const needle of f.includes) if (!stdout.includes(needle)) failures.push(`falta no stdout: ${needle.slice(0, 100)}`);
  for (const needle of f.excludes) if (stdout.includes(needle)) failures.push(`stdout nao devia conter: ${needle.slice(0, 100)}`);
  return { id: f.id, ok: failures.length === 0, failures, stdout, stderr, exitCode, ms: performance.now() - t0 };
}

// Pool de processos: `jobs` em paralelo (padrao = nucleos), resultados na ordem de entrada.
export async function runUiFixtures(list: UiFixture[], jobs = Math.max(2, cpus().length)): Promise<UiFixtureResult[]> {
  const results: UiFixtureResult[] = new Array(list.length);
  let next = 0;
  async function worker(): Promise<void> {
    for (let i = next++; i < list.length; i = next++) results[i] = await runUiFixture(list[i]!);
  }
  await Promise.all(Array.from({ length: Math.min(jobs, list.length) }, worker));
  return results;
}

export function matchesFilter(id: string, filter: string | undefined): boolean {
  return filter === undefined || filter.length === 0 || id.includes(filter);
}
