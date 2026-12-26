/**
 * Fixtures `mode: "run"` da `feature-matrix.json` (fixtures/checks/ts-native-ui/) no Bun, sem compilar. Cada fixture roda ISOLADA
 * (um processo `bun --preload` por fixture, em paralelo: estado de modulo do motor nao vaza entre fixtures) e recebe as MESMAS
 * `stdoutIncludes/stdoutExcludes/exitCode` da matriz.
 *
 * `scripts/dev/bun-engine-native-only.json` lista as que divergem no Bun COM O MOTIVO verificado. Cada uma e testada ao contrario:
 * se uma passar a passar no Bun, o teste falha pedindo para tira-la da lista (a lista nao apodrece).
 *
 *   bun run test:ui -- <trecho-do-id>      (filtro por id; env NTUI_UI_FILTER)
 */
import { beforeAll, describe, expect, test } from "bun:test";
import {
  loadNativeOnly,
  loadUiFixtures,
  matchesFilter,
  runUiFixtures,
  type NativeOnlyEntry,
  type UiFixture,
  type UiFixtureResult,
} from "../../../scripts/dev/bun-ui-harness.ts";

const filter = process.env.NTUI_UI_FILTER;
const fixtures: UiFixture[] = (await loadUiFixtures()).filter((f) => matchesFilter(f.id, filter));
const nativeOnly: NativeOnlyEntry[] = await loadNativeOnly();
const nativeOnlyById = new Map<string, NativeOnlyEntry>(nativeOnly.map((e) => [e.id, e]));
const results = new Map<string, UiFixtureResult>();

beforeAll(async () => {
  for (const r of await runUiFixtures(fixtures)) results.set(r.id, r);
}, 120000);

test("a lista so-nativo so cita fixtures da matriz", async () => {
  const all = new Set((await loadUiFixtures()).map((f) => f.id));
  expect(nativeOnly.filter((e) => !all.has(e.id)).map((e) => e.id)).toEqual([]);
});

describe("fixtures da matriz no Bun", () => {
  for (const f of fixtures) {
    const known = nativeOnlyById.get(f.id);
    if (known === undefined) {
      test(f.id, () => {
        const r = results.get(f.id);
        if (r === undefined) throw new Error("sem resultado");
        if (r.ok) return;
        // Uma linha: o primeiro `error:` do stderr do fixture (a causa) + o que a matriz exigia e nao veio.
        const cause = r.stderr.split("\n").find((l) => l.startsWith("error:")) ?? "";
        throw new Error(`${r.failures.join("; ")} ${cause}`.slice(0, 400));
      });
    } else {
      test(`[so-nativo:${known.kind}] ${f.id}`, () => {
        const r = results.get(f.id);
        expect(r?.ok, `${f.id} passou no Bun: tire-a de scripts/dev/bun-engine-native-only.json (${known.motivo})`).toBe(false);
      });
    }
  }
});
