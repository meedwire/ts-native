/**
 * O molde `lib` montado a mao num diretorio temporario, compilado e EXECUTADO.
 * A garantia que importa e a ultima: o binario imprime o que o `src/main.ts`
 * mandou imprimir — nao basta o arquivo existir.
 *
 * So o host entra aqui. Android, iOS, Windows e Linux dependem de NDK, Xcode e
 * zig instalados; isso se verifica no `ts-native build --platform ...`, nao num
 * teste que precisa passar em qualquer maquina.
 */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildLib, runLib } from "./build-lib.ts";
import { hostPlatform, readManifest, writeManifest, type ProjectContext } from "./project.ts";

// Só para um processo que não termina: um limite curto mede a carga da máquina.
setDefaultTimeout(180_000);

/** 42 e CALCULADO no binario: se sair na saida, quem contou foi o codigo compilado. */
const PREFIX = "ola do build-lib.test";
const MARKER = `${PREFIX} 42`;
const roots: string[] = [];

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** Projeto `lib` minimo no tmp: manifesto + entry. `init` nao entra no caminho. */
function makeProject(name: string, artifact: "executable" | "shared"): ProjectContext {
  const root = mkdtempSync(join(tmpdir(), "ts-native-lib-"));
  roots.push(root);
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(
    join(root, "src/main.ts"),
    `import { console } from "native:console";\n\nconsole.log("${PREFIX} " + (6 * 7));\n`,
    "utf8",
  );
  writeManifest(root, { name, template: "lib", entry: "src/main.ts", platforms: [hostPlatform()], artifact });
  return { root, manifest: readManifest(root) };
}

test("host: executavel e impresso pelo proprio binario", () => {
  const ctx = makeProject("demo_exec", "executable");
  const output = buildLib(ctx, hostPlatform(), { optLevel: "O0" });

  expect(output.platform).toBe(hostPlatform());
  expect(output.kind).toBe("executable");
  expect(output.artifact).toBe(resolve(ctx.root, `dist/${hostPlatform()}/demo_exec`));
  expect(existsSync(output.artifact)).toBe(true);
  expect(output.notes).toContain("executavel pronto para rodar");

  const run = spawnSync(output.artifact, [], { encoding: "utf8" });
  expect(run.status).toBe(0);
  expect(run.stdout).toContain(MARKER);
});

test('host: "artifact": "shared" produz biblioteca, nao executavel', () => {
  const ctx = makeProject("demo_shared", "shared");
  const output = buildLib(ctx, hostPlatform(), { optLevel: "O0" });

  expect(output.kind).toBe("shared");
  // `lib<nome>.<ext>` e a forma que dlopen/loadLibrary esperam.
  expect(output.artifact).toContain("libdemo_shared.");
  expect(existsSync(output.artifact)).toBe(true);
  expect(output.notes).not.toContain("executavel pronto para rodar");
});

test("run: constroi e executa sem estragar o codigo de saida", () => {
  const ctx = makeProject("demo_run", "executable");
  const previous = process.exitCode;
  runLib(ctx, { optLevel: "O0" });
  expect(process.exitCode ?? 0).toBe(0);
  process.exitCode = previous;
});
