/**
 * Regua de CSS (`fixtures/screens/css-conformance`) no Bun, sem compilar: o MESMO fixture que o `check:ui` compila para o nativo
 * (`ts_native_ui_css_conformance_scoreboard.tsx`) roda aqui em processo e falha em `CSS_REGRESSION`. Imprime o placar.
 *
 *   bun test --preload ./scripts/dev/bun-engine-preload.ts packages/ts-native-ui-test/src/ruler.test.ts
 *   (ou `bun run test:ui -- regua`)
 *
 * Verde aqui nao substitui o gate nativo (`check:ui` > css-ruler), que compara a saida linha a linha com esta.
 */
import { expect, test } from "bun:test";
import { resolve } from "node:path";

const FIXTURE = resolve(import.meta.dir, "../../../fixtures/checks/ts-native-ui/ts_native_ui_css_conformance_scoreboard.tsx");

async function captureStdout(run: () => Promise<unknown>): Promise<string[]> {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]): void => {
    lines.push(args.map((a) => String(a)).join(" "));
  };
  try {
    await run();
  } finally {
    console.log = original;
  }
  return lines;
}

test("regua de CSS: nenhum CSS_REGRESSION e o placar fecha", async () => {
  const started = performance.now();
  const lines = await captureStdout(() => import(FIXTURE));
  const ms = performance.now() - started;
  const regressions = lines.filter((l) => l.includes("CSS_REGRESSION"));
  const summary = lines.filter((l) => l.startsWith("CSS_CONFORMANCE"));
  console.log(`regua: ${summary[summary.length - 1] ?? "sem placar"} em ${ms.toFixed(0)} ms (${lines.filter((l) => l.startsWith("CSS_CASE")).length} casos)`);
  expect(regressions).toEqual([]);
  expect(summary.length).toBeGreaterThan(0);
  expect(lines).toContain("TS_NATIVE_UI_CSS_CONFORMANCE_SCOREBOARD_DONE");
});
