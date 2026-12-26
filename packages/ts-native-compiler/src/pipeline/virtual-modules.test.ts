import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { collectMissingVirtualModuleProviderErrors } from "./virtual-modules.ts";

/** Programa minimo: so os arquivos escritos, sem lib nem resolucao de modulo. */
function programOf(entry: string, files: string[]): ts.Program {
  return ts.createProgram([entry, ...files], {
    noLib: true,
    noResolve: true,
    jsx: ts.JsxEmit.Preserve,
    types: [],
  });
}

test("trava de provedor ausente: dispara por import de CSS e por JSX de pacote, nao por factory propria", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-virtual-modules-"));
  try {
    const packageJsonPath = join(dir, "package.json");
    writeFileSync(packageJsonPath, JSON.stringify({ name: "probe", private: true }));
    writeFileSync(join(dir, "app.css"), ".root { color: #fff; }");
    writeFileSync(join(dir, "jsx-runtime.ts"), "export const jsx = 1;\nexport const Fragment = 2;\n");

    const cssEntry = join(dir, "css.tsx");
    writeFileSync(cssEntry, 'import "./app.css";\nexport const value = 1;\n');
    const packageJsxEntry = join(dir, "package-jsx.tsx");
    writeFileSync(
      packageJsxEntry,
      'import { Fragment, jsx } from "alguma-ui/jsx-runtime";\nexport default function App() {\n  return <div />;\n}\n',
    );
    const ownFactoryEntry = join(dir, "own-factory.tsx");
    writeFileSync(
      ownFactoryEntry,
      'import { Fragment, jsx } from "./jsx-runtime.ts";\nexport default function App() {\n  return <div />;\n}\n',
    );
    const plainEntry = join(dir, "plain.ts");
    writeFileSync(plainEntry, "export const value = 1;\n");

    const collect = (
      entryPath: string,
      overrides: { providers?: string[]; env?: Record<string, string | undefined> } = {},
    ): string[] =>
      collectMissingVirtualModuleProviderErrors({
        entryPath,
        providers: overrides.providers ?? [],
        packageJsonPath,
        program: programOf(entryPath, []),
        env: overrides.env ?? {},
      });

    // Import de CSS sem provedor: erro que nomeia o package.json consultado.
    const cssErrors = collect(cssEntry);
    expect(cssErrors.length).toBe(1);
    expect(cssErrors[0]).toContain("nenhum provedor de modulos virtuais foi descoberto");
    expect(cssErrors[0]).toContain(packageJsonPath);
    expect(cssErrors[0]).toContain("nativeCompiler.virtualModuleProvider");
    expect(cssErrors[0]).toContain("NTSC_ALLOW_NO_PROVIDER=1");
    // A mensagem e generica: nao nomeia framework de UI nenhum.
    expect(cssErrors[0]).toContain("por exemplo o pacote de UI que voce usa");

    // JSX com runtime vindo de um pacote: mesmo buraco.
    expect(collect(packageJsxEntry).length).toBe(1);

    // JSX com factory propria (runtime relativo) nao precisa de provedor.
    expect(collect(ownFactoryEntry)).toEqual([]);
    // Entrada sem JSX e sem CSS tambem nao.
    expect(collect(plainEntry)).toEqual([]);

    // Provedor descoberto desliga a trava.
    expect(collect(cssEntry, { providers: ["algum-provedor"] })).toEqual([]);
    // Valvula de escape desliga a trava; "0"/vazio nao contam como ligada.
    expect(collect(cssEntry, { env: { NTSC_ALLOW_NO_PROVIDER: "1" } })).toEqual([]);
    expect(collect(cssEntry, { env: { NTSC_ALLOW_NO_PROVIDER: "0" } }).length).toBe(1);
    expect(collect(cssEntry, { env: { NTSC_ALLOW_NO_PROVIDER: "" } }).length).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
