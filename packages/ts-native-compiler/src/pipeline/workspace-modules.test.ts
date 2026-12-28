import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import {
  collectWorkspacePackages,
  compilerWorkspacePackages,
  resolveCompilerModule,
} from "./workspace-modules.ts";
import { resolveDependencyPackageRoot } from "./external-features.ts";

/** Pacote neutro do workspace do compilador, sem nada de framework de UI. */
const PACOTE_NEUTRO = "@meedwire/ts-native-module-kit";

function resolutionHost(): ts.ModuleResolutionHost {
  return {
    fileExists: (path) => ts.sys.fileExists(path),
    readFile: (path) => ts.sys.readFile(path),
    directoryExists: (path) => ts.sys.directoryExists(path),
    getCurrentDirectory: () => ts.sys.getCurrentDirectory(),
    getDirectories: (path) => ts.sys.getDirectories(path),
    realpath: ts.sys.realpath,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
  };
}

test("projeto externo sem `workspaces` resolve por nome um pacote do workspace do compilador", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ntsc-workspace-modules-")));
  try {
    // Projeto externo cru: nenhum `workspaces`, nenhum `node_modules`. Antes do
    // fallback, este era exatamente o caso que obrigava o projeto a declarar
    // `workspaces` apontando para dentro do checkout do compilador.
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "projeto-externo", private: true }));
    const entry = join(dir, "entry.ts");
    writeFileSync(entry, `import "${PACOTE_NEUTRO}";\nexport const valor = 1;\n`);

    const mapa = collectWorkspacePackages(dir);
    expect(mapa.get(PACOTE_NEUTRO)).toBe(compilerWorkspacePackages().get(PACOTE_NEUTRO));
    expect(mapa.get(PACOTE_NEUTRO)).toBeString();

    const resolved = resolveCompilerModule({
      moduleName: PACOTE_NEUTRO,
      containingFile: entry,
      compilerOptions: {},
      resolutionHost: resolutionHost(),
      projectRoot: dir,
    });
    expect(resolved?.resolvedFileName).toStartWith(`${compilerWorkspacePackages().get(PACOTE_NEUTRO)}/`);

    // Mesmo mapa serve a descoberta de provedor por dependência: o projeto
    // declara o pacote e o caminho sai do workspace do compilador.
    expect(resolveDependencyPackageRoot(dir, mapa, PACOTE_NEUTRO)).toBe(
      compilerWorkspacePackages().get(PACOTE_NEUTRO) ?? null,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("entrada do projeto vence a do workspace do compilador quando os nomes colidem", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ntsc-workspace-modules-")));
  try {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "projeto-externo", private: true, workspaces: ["packages/*"] }),
    );
    const homonimo = join(dir, "packages", "homonimo");
    mkdirSync(homonimo, { recursive: true });
    writeFileSync(join(homonimo, "package.json"), JSON.stringify({ name: PACOTE_NEUTRO, main: "index.ts" }));
    writeFileSync(join(homonimo, "index.ts"), "export const doProjeto = true;\n");

    const mapa = collectWorkspacePackages(dir);
    expect(mapa.get(PACOTE_NEUTRO)).toBe(realpathSync(homonimo));
    expect(mapa.get(PACOTE_NEUTRO)).not.toBe(compilerWorkspacePackages().get(PACOTE_NEUTRO));

    const entry = join(dir, "entry.ts");
    writeFileSync(entry, `import "${PACOTE_NEUTRO}";\nexport const valor = 1;\n`);
    const resolved = resolveCompilerModule({
      moduleName: PACOTE_NEUTRO,
      containingFile: entry,
      compilerOptions: {},
      resolutionHost: resolutionHost(),
      projectRoot: dir,
    });
    expect(resolved?.resolvedFileName).toBe(join(homonimo, "index.ts"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("quando o projeto é o próprio compilador o mapa não muda", () => {
  const compilerRoot = compilerWorkspacePackages();
  const mapa = collectWorkspacePackages(
    // A raiz do checkout é o pai do pacote neutro duas vezes acima (`packages/<nome>`).
    join(compilerRoot.get(PACOTE_NEUTRO) ?? "", "..", ".."),
  );
  expect(mapa.size).toBe(compilerRoot.size);
  for (const [nome, raiz] of compilerRoot) {
    expect(mapa.get(nome)).toBe(raiz);
  }
});

test("a package of the workspace is known by where it really is, whatever link leads to it", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ntsc-workspace-links-")));
  try {
    mkdirSync(join(dir, "real/packages/one"), { recursive: true });
    mkdirSync(join(dir, "app"));
    writeFileSync(join(dir, "real/packages/one/package.json"), JSON.stringify({ name: "one" }));
    symlinkSync(join(dir, "real/packages/one"), join(dir, "real/packages/two"));
    symlinkSync(join(dir, "real"), join(dir, "link"));
    writeFileSync(join(dir, "app/package.json"), JSON.stringify({ name: "app", workspaces: ["../link/packages/*"] }));
    expect(collectWorkspacePackages(join(dir, "app")).get("one")).toBe(join(dir, "real/packages/one"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the stylesheet of an installed package is the file its `exports` says", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ntsc-workspace-modules-")));
  try {
    const installed = join(dir, "node_modules", "@loja", "pecas");
    mkdirSync(join(installed, "src"), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "projeto-externo", private: true }));
    writeFileSync(join(installed, "package.json"), JSON.stringify({ name: "@loja/pecas", exports: { "./style.css": "./src/style.css" } }));
    writeFileSync(join(installed, "src", "style.css"), ".peca { color: red }\n");
    const resolved = (moduleName: string): string | undefined =>
      resolveCompilerModule({ moduleName, containingFile: join(dir, "entry.ts"), compilerOptions: {}, resolutionHost: resolutionHost(), projectRoot: dir })?.resolvedFileName;

    expect(resolved("@loja/pecas/style.css")).toBe(join(installed, "src", "style.css"));
    expect(resolved("@loja/pecas/outra.css")).toBeUndefined();
    expect(resolved("@loja/outro/style.css")).toBeUndefined();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
