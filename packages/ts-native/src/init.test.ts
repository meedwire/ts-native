import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { initProject } from "./init.ts";
import { readManifest } from "./project.ts";

/** Pasta pai descartavel; `init` cria `<pai>/<nome>` dentro dela. */
function scratchParent(): string {
  return mkdtempSync(join(tmpdir(), "ts-native-init-"));
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

describe("initProject", () => {
  test("molde lib escreve o projeto inteiro sem instalar", () => {
    const root = initProject({
      name: "demo_lib",
      template: "lib",
      platforms: ["macos"],
      parentDir: scratchParent(),
      install: false,
    });

    for (const file of ["package.json", "ts-native.json", "src/main.ts", "src/native-env.d.ts", "tsconfig.json", ".gitignore", "README.md"]) {
      expect(existsSync(resolve(root, file))).toBe(true);
    }
    // `install: false` nao pode ter rodado nada.
    expect(existsSync(resolve(root, "node_modules"))).toBe(false);

    const main = readFileSync(resolve(root, "src/main.ts"), "utf8");
    expect(main).toContain('from "native:console"');
    expect(main).toContain("fibonacci");
    expect(readFileSync(resolve(root, "tsconfig.json"), "utf8")).toContain('"extends": "@meedwire/ts-native-types/tsconfig.json"');
  });

  test("package.json so chama o bin ts-native e acha o compilador por link:", () => {
    const root = initProject({ name: "demo_lib", template: "lib", platforms: ["macos"], parentDir: scratchParent(), install: false });
    const pkg = readJson(resolve(root, "package.json"));

    expect(pkg.name).toBe("demo_lib");
    expect(pkg.private).toBe(true);
    expect(pkg.type).toBe("module");
    // Nenhum script de toolchain: so o bin.
    expect(pkg.scripts).toEqual({ build: "ts-native build", start: "ts-native run" });

    const devDependencies = pkg.devDependencies as Record<string, string>;
    const spec = devDependencies["@meedwire/ts-native"] as string;
    expect(spec.startsWith("link:")).toBe(true);
    // O `link:` tem de apontar de verdade para o checkout que gerou o projeto.
    expect(resolve(root, spec.slice("link:".length))).toBe(resolve(import.meta.dir, ".."));
    expect(existsSync(resolve(root, spec.slice("link:".length), "package.json"))).toBe(true);
  });

  test("manifesto guarda molde, entry, plataformas e artefato", () => {
    const root = initProject({ name: "demo_lib", template: "lib", platforms: ["macos", "android"], parentDir: scratchParent(), install: false });
    const manifest = readManifest(root);

    expect(manifest).toEqual({ name: "demo_lib", template: "lib", entry: "src/main.ts", platforms: ["macos", "android"], artifact: "executable" });
  });

  test("recusa pasta existente e nao vazia, e nao mexe no que ja esta la", () => {
    const parentDir = scratchParent();
    const existing = resolve(parentDir, "demo_lib");
    mkdirSync(existing, { recursive: true });
    writeFileSync(resolve(existing, "meu-codigo.ts"), "// nao me apague\n", "utf8");

    expect(() => initProject({ name: "demo_lib", template: "lib", platforms: ["macos"], parentDir, install: false })).toThrow(/ja existe e nao esta vazia/);
    expect(existsSync(resolve(existing, "package.json"))).toBe(false);
    expect(readFileSync(resolve(existing, "meu-codigo.ts"), "utf8")).toBe("// nao me apague\n");
  });

  test("aceita pasta existente vazia", () => {
    const parentDir = scratchParent();
    mkdirSync(resolve(parentDir, "demo_lib"), { recursive: true });

    const root = initProject({ name: "demo_lib", template: "lib", platforms: ["macos"], parentDir, install: false });
    expect(existsSync(resolve(root, "ts-native.json"))).toBe(true);
  });

  test("molde app: so a tela, o estilo e uma linha de tsconfig", () => {
    const root = initProject({ name: "demo_app", template: "app", platforms: ["macos", "windows"], parentDir: scratchParent(), install: false });

    expect(readdirSync(root).sort()).toEqual([".gitignore", "README.md", "app.css", "package.json", "ts-native.json", "tsconfig.json", "ui.tsx"]);
    expect(readJson(resolve(root, "tsconfig.json"))).toEqual({ extends: "@meedwire/ts-native-ui/app.tsconfig.json", compilerOptions: { types: ["app", "@meedwire/native-app/globals"] } });
    expect(readFileSync(resolve(root, "ui.tsx"), "utf8")).not.toContain("jsx-runtime");
  });

  test("recusa plataforma sem host para o molde app, sem criar a pasta", () => {
    const parentDir = scratchParent();

    expect(() => initProject({ name: "demo_app", template: "app", platforms: ["linux"], parentDir, install: false })).toThrow(/nao suportada/);
    expect(existsSync(resolve(parentDir, "demo_app"))).toBe(false);
  });
});
