import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSvgAssetParts } from "./svg-asset-module";
import { ntuiSvgAssetDocument, ntuiSvgAssetRegister } from "@meedwire/ts-native-ui-engine/svg/svg-registry";

const MARKUP = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M2 2h20v20H2z" fill="currentColor"/></svg>';

test("provider embute so os .svg citados no fonte e que existem", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntui-svg-asset-"));
  mkdirSync(join(dir, "icons"));
  writeFileSync(join(dir, "icons", "box.svg"), MARKUP);
  writeFileSync(join(dir, "icons", "orfao.svg"), MARKUP);
  writeFileSync(join(dir, "app.tsx"), 'export const a = <img src="icons/box.svg" />;\nconst b = "icons/ausente.svg"; const c = "https://x/y.svg";');
  const parts = createSvgAssetParts(dir, join(dir, ".bridge", "bridge.ts"));
  expect(parts.registerCalls).toContain('"icons/box.svg"');
  expect(parts.registerCalls).not.toContain("orfao");
  expect(parts.registerCalls).not.toContain("ausente");
  expect(parts.registerCalls).not.toContain("https");
  expect(parts.importLines).toContain("svg-registry");
});

test("sem svg citado nao emite nada", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntui-svg-asset-"));
  writeFileSync(join(dir, "app.tsx"), "export const a = 1;");
  expect(createSvgAssetParts(dir, join(dir, "b.ts"))).toEqual({ importLines: "", registerCalls: "" });
});

test("o registro emitido resolve o documento do asset", () => {
  ntuiSvgAssetRegister("icons/box.svg", MARKUP);
  expect(ntuiSvgAssetDocument("icons/box.svg")).toBeGreaterThanOrEqual(0);
  expect(ntuiSvgAssetDocument("icons/nada.svg")).toBe(-1);
});
