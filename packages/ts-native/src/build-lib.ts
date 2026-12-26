/**
 * Build do molde `lib`: uma entry TypeScript vira binario nativo, uma vez por
 * plataforma, em `<projeto>/dist/<plataforma>/`.
 *
 * A unica complicacao real e QUEM linka, e isso muda por alvo:
 * - macOS e iOS (a partir do macOS): o proprio `cli.ts` linka (clang / xcrun);
 * - Android e Windows: o compilador so emite `.s` + `.link.json`, e quem linka
 *   e o `ts-native-module-kit` (clang do NDK, `zig cc`). A receita de link NAO e
 *   reescrita aqui de proposito: bibliotecas e fontes de runtime saem do
 *   manifesto que o compilador escreveu, nunca cabeadas;
 * - Linux a partir do macOS: cross-link com `zig cc`; sem zig para no `.s`.
 *
 * O kit resolve o compilador por `TS_NATIVE_COMPILER`; e o import dele e
 * relativo (e nao por nome) porque o checkout do compilador nao tem link de
 * workspace para `ts-native-module-kit` em `node_modules` — e o `ts-native` roda a
 * partir do checkout, sem depender de um `bun install` feito la dentro.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { androidNdkBin, createModuleKit, type LinkManifest } from "@meedwire/ts-native-module-kit";
import {
  hostPlatform,
  toCompilerPlatform,
  type BuildOptions,
  type BuildOutput,
  type Platform,
  type ProjectContext,
} from "./project.ts";

type ModuleKit = ReturnType<typeof createModuleKit>;

/** O que cada builder devolve; `platform` e `notes` sao montados por `buildLib`. */
interface Built {
  artifact: string;
  kind: BuildOutput["kind"];
}

export function buildLib(ctx: ProjectContext, platform: Platform, options: BuildOptions): BuildOutput {
  const notes: string[] = [];
  const kit = moduleKit(ctx);
  const shared = wantsShared(ctx, platform, notes);
  const built =
    platform === "macos"
      ? buildApple(kit, ctx, "macos", shared, options)
      : platform === "ios"
        ? buildApple(kit, ctx, "ios", true, options)
        : platform === "android"
          ? buildAndroid(kit, ctx, options, notes)
          : platform === "windows"
            ? buildWindows(kit, ctx, shared, options, notes)
            : buildLinux(kit, ctx, shared, options, notes);
  if (platform === hostPlatform() && built.kind === "executable") notes.push("executavel pronto para rodar");
  return { platform, artifact: built.artifact, kind: built.kind, notes };
}

/** Constroi para o host e executa, repassando o codigo de saida do binario. */
export function runLib(ctx: ProjectContext, options: BuildOptions): void {
  const platform = hostPlatform();
  const output = buildLib(ctx, platform, options);
  console.log(`[ts-native] ${output.platform}: ${output.kind} -> ${output.artifact}`);
  for (const note of output.notes) console.log(`[ts-native]   ${note}`);
  if (output.kind !== "executable") {
    throw new Error(
      `run: ${ctx.manifest.name} foi construido como ${output.kind}; para executar, use "artifact": "executable" no ts-native.json`,
    );
  }
  const result = spawnSync(output.artifact, [], { stdio: "inherit" });
  if (result.error) throw new Error(`run: nao consegui executar ${output.artifact}: ${result.error.message}`);
  const status = result.status ?? 1;
  // `index.ts` termina com `process.exit(0)` depois daqui; para o codigo de
  // saida do binario sobreviver a isso, a saida com falha acontece aqui mesmo.
  process.exitCode = status;
  if (status !== 0) process.exit(status);
}

function moduleKit(ctx: ProjectContext): ModuleKit {
  return createModuleKit(ctx.root);
}

/** `artifact` do manifesto, com as imposicoes de cada alvo. */
function wantsShared(ctx: ProjectContext, platform: Platform, notes: string[]): boolean {
  const requested = ctx.manifest.artifact ?? "executable";
  if (platform === "android" || platform === "ios") {
    if (requested === "executable") {
      notes.push(`${platform} so aceita biblioteca compartilhada; "artifact": "executable" do manifesto nao vale aqui`);
    }
    return true;
  }
  return requested === "shared";
}

/**
 * macOS e iOS: o `cli.ts` linka sozinho (no iOS via `xcrun`, so a partir do
 * macOS). Nada a fazer alem de nomear o artefato.
 */
function buildApple(
  kit: ModuleKit,
  ctx: ProjectContext,
  platform: "macos" | "ios",
  shared: boolean,
  options: BuildOptions,
): Built {
  if (process.platform !== "darwin") {
    throw new Error(`${platform} so da para construir a partir do macOS (o link usa o clang/xcrun da Apple)`);
  }
  if (platform === "ios" && !toolWorks("xcrun", ["--sdk", "iphoneos", "--show-sdk-path"])) {
    throw new Error(
      'SDK iphoneos indisponivel. Instale o Xcode (nao so as Command Line Tools) e rode "sudo xcode-select -s /Applications/Xcode.app"',
    );
  }
  const name = ctx.manifest.name;
  const out = shared ? `dist/${platform}/lib${name}.dylib` : `dist/${platform}/${name}`;
  kit.compile({
    entry: ctx.manifest.entry,
    out,
    platform: toCompilerPlatform(platform),
    artifact: shared ? "shared" : "executable",
    optimize: options.optLevel,
    // iOS so existe em arm64 no compilador; no macOS, a arch do host.
    ...(platform === "ios" ? { arch: "arm64" as const } : {}),
  });
  return { artifact: resolve(ctx.root, out), kind: shared ? "shared" : "executable" };
}

/** Android: `.so` arm64 linkado pelo clang do NDK, via kit. */
function buildAndroid(kit: ModuleKit, ctx: ProjectContext, options: BuildOptions, notes: string[]): Built {
  assertAndroidNdk();
  const name = ctx.manifest.name;
  const out = `dist/android/arm64-v8a/lib${name}.so`;
  kit.linkAndroidLibrary({
    entry: ctx.manifest.entry,
    out,
    soname: name,
    assemblyOut: `dist/android/arm64-v8a/${name}.s`,
    optimize: options.optLevel,
  });
  notes.push("android: instale ao lado do `.so` do app em jniLibs/arm64-v8a (ou carregue com System.loadLibrary)");
  return { artifact: resolve(ctx.root, out), kind: "shared" };
}

/** Windows: `.exe` ou `.dll` x86_64 linkados pelo `zig cc`, via kit. */
function buildWindows(
  kit: ModuleKit,
  ctx: ProjectContext,
  shared: boolean,
  options: BuildOptions,
  notes: string[],
): Built {
  const name = ctx.manifest.name;
  const directory = "dist/windows";
  const binary = resolve(ctx.root, directory, `${name}.${shared ? "dll" : "exe"}`);
  if (!toolWorks(zigCommand(), ["version"])) {
    // Sem zig nao ha link nenhum: entrega o `.s` + o manifesto e o comando exato.
    const built = kit.compile({
      entry: ctx.manifest.entry,
      out: `${directory}/${name}.s`,
      platform: "windows",
      arch: "x86_64",
      format: "coff",
      artifact: "shared",
      link: false,
      optimize: options.optLevel,
    });
    notes.push(`windows: zig ausente, so assembly. Instale com "brew install zig" e linke com: ${
      linkArgs(zigCommand(), "x86_64-windows-gnu", shared, built.assembly, built.manifest, binary, []).join(" ")
    }`);
    return { artifact: built.assembly, kind: "assembly" };
  }
  const output = kit.linkWindowsLibrary({
    entry: ctx.manifest.entry,
    name,
    shared,
    outputDirectory: directory,
    optimize: options.optLevel,
  });
  return { artifact: output, kind: shared ? "shared" : "executable" };
}

/**
 * Linux. No host Linux o `cli.ts` linka sozinho; fora dele o link e cross com
 * `zig cc`.
 *
 * O cross NAO copia o `-nostdlib`/`-nostartfiles` do `cli.ts` — e deliberado, e
 * esta medido: o `.s` de Linux chama `malloc`, `strlen` e `snprintf` (precisa de
 * libc) e declara a entry como `start`, que e o nome do Mach-O; em ELF o linker
 * procura `_start` e, sem a CRT, sai um ELF com e_entry = 0 — um arquivo que o
 * `file` aceita e o kernel nao executa. Linkando com a CRT normal, o `_start` da
 * glibc chama o `main` que o proprio `.s` define, que devolve 0 no fim. O mesmo
 * vale para o caminho nativo do `cli.ts` num host Linux: ver relatorio.
 */
function buildLinux(
  kit: ModuleKit,
  ctx: ProjectContext,
  shared: boolean,
  options: BuildOptions,
  notes: string[],
): Built {
  const name = ctx.manifest.name;
  const out = shared ? `dist/linux/lib${name}.so` : `dist/linux/${name}`;
  const kind = shared ? "shared" : "executable";
  if (process.platform === "linux") {
    kit.compile({
      entry: ctx.manifest.entry,
      out,
      platform: "linux",
      artifact: shared ? "shared" : "executable",
      optimize: options.optLevel,
    });
    return { artifact: resolve(ctx.root, out), kind };
  }

  const arch = process.arch === "arm64" ? "arm64" : "x86_64";
  const target = `${arch === "arm64" ? "aarch64" : "x86_64"}-linux-gnu`;
  const built = kit.compile({
    entry: ctx.manifest.entry,
    out: `dist/linux/${name}.s`,
    platform: "linux",
    arch,
    format: "elf",
    artifact: shared ? "shared" : "executable",
    link: false,
    optimize: options.optLevel,
  });
  const binary = resolve(ctx.root, out);
  // Mesma regra do `cli.ts`: fora do darwin, runtime C ou kernel de timers pedem
  // pthread explicito.
  const needsPthread =
    (built.manifest?.nativeRuntimeSources.length ?? 0) > 0 || built.manifest?.linkPthread === true;
  const args = linkArgs(zigCommand(), target, shared, built.assembly, built.manifest, binary, needsPthread ? ["-pthread"] : []);

  if (!toolWorks(zigCommand(), ["version"])) {
    notes.push(`linux: so assembly a partir do ${process.platform}; instale o zig ("brew install zig") ou linke num host Linux com: ${args.join(" ")}`);
    return { artifact: built.assembly, kind: "assembly" };
  }
  const link = kit.run(args);
  if (link.exitCode !== 0 || !isElf(binary)) {
    notes.push(`linux: o cross-link com zig nao fechou (${linkFailureSummary(link.log)}); so assembly. Linke num host Linux com: ${args.join(" ")}`);
    return { artifact: built.assembly, kind: "assembly" };
  }
  notes.push(`linux: ELF ${target} cross-linkado com zig; nao executa aqui, copie para um host Linux`);
  return { artifact: binary, kind };
}

/**
 * A invocacao do `zig cc`, em UM lugar so: e ela que roda e e ela, junta por
 * espacos, que vai na nota. Sem isso a nota conta uma historia e o build faz
 * outra no dia em que alguem mexer numa das duas.
 */
function linkArgs(
  cc: string,
  target: string,
  shared: boolean,
  assembly: string,
  manifest: LinkManifest | undefined,
  output: string,
  extra: string[],
): string[] {
  return [
    cc,
    "cc",
    "-target",
    target,
    ...(shared ? ["-shared"] : []),
    "-O2",
    assembly,
    ...(manifest?.nativeRuntimeSources ?? []),
    ...(manifest?.linkRequirements ?? []),
    ...extra,
    "-o",
    output,
  ];
}

function zigCommand(): string {
  return process.env.ZIG ?? "zig";
}

/**
 * O que o linker reclamou, em uma linha. As linhas seguintes do `lld` sao
 * contexto (">>> defined in ...") e enterram o motivo se forem as escolhidas.
 */
function linkFailureSummary(log: string): string {
  const lines = log
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const errors = lines.filter((line) => /error/i.test(line));
  return (errors.length > 0 ? errors : lines).slice(0, 2).join(" | ");
}

/** `true` so quando a ferramenta existe E responde; nunca lanca. */
function toolWorks(command: string, args: string[]): boolean {
  const probe = spawnSync(command, args, { stdio: "ignore" });
  return !probe.error && probe.status === 0;
}

function isElf(path: string): boolean {
  const probe = spawnSync("file", ["-b", path], { encoding: "utf8" });
  return !probe.error && typeof probe.stdout === "string" && probe.stdout.includes("ELF");
}

/** Erro util em vez do ENOENT cru de `readdirSync` la dentro do kit. */
function assertAndroidNdk(): void {
  let bin: string;
  try {
    bin = androidNdkBin();
  } catch {
    throw new Error(
      "NDK nao encontrado. Instale pelo Android Studio (SDK Manager > SDK Tools > NDK) ou aponte ANDROID_NDK_HOME / ANDROID_HOME",
    );
  }
  const clang = join(bin, `aarch64-linux-android24-clang${process.platform === "win32" ? ".cmd" : ""}`);
  if (!existsSync(clang)) {
    throw new Error(`o clang do NDK nao esta em ${clang}. Reinstale o NDK ou aponte ANDROID_NDK_HOME para a versao certa`);
  }
}
