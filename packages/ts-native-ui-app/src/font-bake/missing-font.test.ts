import { expect, test } from "bun:test";
import { createAppFontParts } from "../app-font-module";

// `@font-face` com arquivo inexistente: como no Chrome a face nao carrega (nao e erro de compilacao); nada e registrado.
test("arquivo de fonte ausente: sem erro, sem face registrada, com aviso", () => {
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (message: string): void => { warnings.push(String(message)); };
  try {
    const parts = createAppFontParts(
      [{ family: "Roboto", assetPath: "fonts/NaoExiste.ttf", weight: 400, style: "normal" }],
      "/tmp/app/ui.tsx.__ntui_bridge.ts",
      ["/tmp/app"],
    );
    expect(parts.registerCalls).toBe("");
    expect(parts.declarations).toBe("");
  } finally {
    console.warn = original;
  }
  expect(warnings.length).toBe(1);
  expect(warnings[0]).toContain("fonts/NaoExiste.ttf");
});
