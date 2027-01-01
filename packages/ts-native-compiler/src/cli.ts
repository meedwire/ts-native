#!/usr/bin/env bun
/**
 * ntsc compile entry.ts -o out
 * Compiles TypeScript to native binary via Assembly.
 */

import { compileToAssembly, type CompileOptions } from "./index.ts";
import { joinJars } from "./features/android/index.ts";
import { buildKotlin, buildSwift } from "./features/exports/index.ts";
import { OLDEST_MACOS } from "./features/apple/index.ts";
import { androidLinker, isInside, liveTarget, macLinker, serveLive, type PatchLinker } from "./live/serve.ts";
import { digestOf } from "./reuse/record.ts";
import { endBuildTrace } from "./reuse/trace-state.ts";
import { LiveSession } from "./live/session.ts";
import { typesOfSystem } from "./types.ts";
import { registerExportedSymbolPrefix, type AsmObjectFormat, type AsmPlatform } from "@meedwire/ts-native-asm";
import { resolve, dirname, join, basename, extname } from "path";
import { writeFileSync, mkdirSync, readFileSync } from "fs";
import { spawnSync } from "child_process";
import { availableParallelism, loadavg } from "os";
import { partitionAssembly } from "@meedwire/ts-native-asm/parallel-assemble";
import { assembleParts, assemblyJobs } from "./pipeline/assemble.ts";
import { runWhole } from "./pipeline/run-whole.ts";
import { clearBeforePrints, errorTerminal, Meter, ProgressView, progressMessage, writeNow } from "./progress.ts";
import { KeptTimes } from "./progress-times.ts";

const args = process.argv.slice(2);
// `ntsc types <pasta ou arquivo...> -o <arquivo.d.ts>`: os módulos do sistema que o projeto importa, para o editor.
if (args[0] === "types") {
  const at = args.indexOf("-o"), out = args[at + 1], places = args.slice(1, at);
  if (at < 2 || out === undefined) { console.error("Usage: ntsc types <folder or file>... -o <file.d.ts>"); process.exit(1); }
  const text = typesOfSystem(places);
  if (text === undefined) console.log("No module of the system is imported here");
  else { writeFileSync(out, text); console.log(`Types: ${out} (${Math.round(text.length / 1024)} KB)`); }
  process.exit(0);
}
// `ntsc link <arquivo.s> -o <saida> [mesmas flags]`: só a etapa final (montar + ligar) a partir de um .s
// gerado antes (por exemplo num worker remoto com --no-link); lê requisitos de `<base>.link.json`.
const linkOnly = args[0] === "link";
const compileIdx = linkOnly ? 0 : args.indexOf("compile");
const entryPath = args[compileIdx + 1];
if (compileIdx < 0 || !entryPath) {
  console.error("Usage: ntsc compile <entry.ts> | ntsc link <file.s> [-o output] [-O0|-O1|-O2|--opt-level=O0|O1|O2] [--artifact=executable|shared] [--platform=darwin|linux|android|ios|ios-simulator|windows] [--format=macho|elf|coff] [--ios-deployment-target=15.1] [--export-prefix=name_] [--variant=name[,name]] [--module=Name] [--keep-symbols] [--keep-dead] [--link-flag=<flag of the linker>] [--no-link] [--live=<folder of the project>]");
  process.exit(1);
}

const entry = resolve(process.cwd(), entryPath);
const outIdx = args.indexOf("-o");
const explicitOutput = outIdx >= 0 ? args[outIdx + 1] : undefined;
const hasExplicitOutput = typeof explicitOutput === "string" && explicitOutput !== "" && !explicitOutput.startsWith("-");

const output = hasExplicitOutput
  ? resolve(process.cwd(), explicitOutput)
  : join(dirname(entry), "dist", basename(entry, extname(entry)) || "main");

function parseOptLevel(argv: string[]): "O0" | "O1" | "O2" {
  const levelFlag = argv.find((a) => /^-O[0-2]$/.test(a));
  const inlineFlag = argv.find((a) => a.startsWith("--opt-level="));
  if (levelFlag) return levelFlag.slice(1) as "O0" | "O1" | "O2";
  if (!inlineFlag) return "O0";
  const value = inlineFlag.split("=")[1];
  if (value === "O0" || value === "O1" || value === "O2") return value;
  console.error(`Invalid --opt-level value: ${String(value)} (expected O0|O1|O2)`);
  process.exit(1);
}

function parseArtifactMode(argv: string[]): "executable" | "shared" {
  const inlineFlag = argv.find((a) => a.startsWith("--artifact="));
  if (!inlineFlag) return "executable";
  const value = inlineFlag.split("=")[1];
  if (value === "executable" || value === "shared") return value;
  console.error(`Invalid --artifact value: ${String(value)} (expected executable|shared)`);
  process.exit(1);
}

function detectHostPlatform(): AsmPlatform {
  if (process.platform === "darwin") return "darwin";
  if (process.platform === "linux") return "linux";
  if (process.platform === "win32") return "windows";
  console.error(`Unsupported host platform: ${process.platform}`);
  process.exit(1);
}

function defaultFormatForPlatform(platform: AsmPlatform): AsmObjectFormat {
  if (platform === "windows") return "coff";
  return platform === "darwin" || platform === "ios" || platform === "ios-simulator" ? "macho" : "elf";
}

function parsePlatformValue(value: string | undefined): AsmPlatform | null {
  if (value === "darwin" || value === "linux" || value === "android" || value === "ios" || value === "ios-simulator" || value === "windows") return value;
  return null;
}

function parseSelfHostComponents(argv: string[]): Set<string> {
  const fromEnv = (process.env.NTSC_SELF_HOST ?? "")
    .split(",")
    .map((s) => s.trim());
  const fromArgs: string[] = [];
  for (const arg of argv) {
    if (arg?.startsWith("--self-host=")) {
      fromArgs.push(...(arg.split("=")[1] ?? "").split(",").map((s) => s.trim()));
    }
  }
  return new Set([...fromEnv, ...fromArgs].filter((s) => s.length > 0));
}

function parsePlatform(argv: string[]): AsmPlatform {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg?.startsWith("--platform=")) {
      const value = arg.split("=")[1];
      const parsed = parsePlatformValue(value);
      if (parsed !== null) return parsed;
      console.error(`Invalid --platform value: ${String(value)} (expected darwin|linux|android|ios|ios-simulator|windows)`);
      process.exit(1);
    }
    if (arg === "--platform") {
      const value = argv[index + 1];
      const parsed = parsePlatformValue(value);
      if (parsed !== null) return parsed;
      console.error(`Invalid --platform value: ${String(value)} (expected darwin|linux|android|ios|ios-simulator|windows)`);
      process.exit(1);
    }
  }
  return detectHostPlatform();
}

function parseFormat(argv: string[], platform: AsmPlatform): AsmObjectFormat {
  const inlineFlag = argv.find((a) => a.startsWith("--format="));
  if (!inlineFlag) return defaultFormatForPlatform(platform);
  const value = inlineFlag.split("=")[1];
  if (value === "macho" || value === "elf" || value === "coff") return value;
  console.error(`Invalid --format value: ${String(value)} (expected macho|elf|coff)`);
  process.exit(1);
}

// Arch: nativa do host por default; --arch=armv7 é opt-in (porte P2/armeabi-v7a,
// documentation/history/armv7-port.md).
function parseArch(argv: string[]): "x86_64" | "arm64" | "armv7" {
  const inlineFlag = argv.find((a) => a.startsWith("--arch="));
  if (!inlineFlag) return process.arch === "arm64" ? "arm64" : "x86_64";
  const value = inlineFlag.split("=")[1];
  if (value === "x86_64" || value === "arm64" || value === "armv7") return value;
  console.error(`Invalid --arch value: ${String(value)} (expected x86_64|arm64|armv7)`);
  process.exit(1);
}
const arch = parseArch(args);
const hostPlatform = detectHostPlatform();
const optLevel = parseOptLevel(args);
const artifactMode = parseArtifactMode(args);
const platform = parsePlatform(args);
const format = parseFormat(args, platform);
const noLink = args.includes("--no-link");
const isIos = platform === "ios" || platform === "ios-simulator";
const iosDeploymentFlag = args.find((arg) => arg.startsWith("--ios-deployment-target="));
const iosDeploymentTarget = iosDeploymentFlag?.slice("--ios-deployment-target=".length) ?? "15.1";
// A program of iOS is the library of `compile --no-link`, whose `main` a `link --artifact=executable` makes the entry.
if (isIos && (arch !== "arm64" || artifactMode !== "shared" && !linkOnly || !/^\d+\.\d+(?:\.\d+)?$/.test(iosDeploymentTarget))) {
  console.error("iOS requires --arch=arm64 --artifact=shared and --ios-deployment-target=major.minor[.patch]");
  process.exit(1);
}

if (platform === "android" && artifactMode !== "shared") {
  console.error("Android target currently supports only --artifact=shared");
  process.exit(1);
}

if ((platform === "darwin" || isIos) && format !== "macho") {
  console.error(`${platform} target requires --format=macho`);
  process.exit(1);
}

if ((platform === "linux" || platform === "android") && format !== "elf") {
  console.error(`${platform} target requires --format=elf`);
  process.exit(1);
}

if (platform === "windows" && (arch !== "x86_64" || format !== "coff" || (artifactMode !== "shared" && !noLink))) {
  console.error("Windows requires --arch=x86_64 --format=coff, and --artifact=shared or --no-link");
  process.exit(1);
}
for (const arg of args) {
  if (!arg.startsWith("--export-prefix=")) continue;
  const prefix = arg.slice("--export-prefix=".length);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(prefix)) {
    console.error("Invalid --export-prefix: expected a nonempty C symbol prefix");
    process.exit(1);
  }
  registerExportedSymbolPrefix(prefix);
}
const variants: string[] = [];
for (const arg of args) {
  if (arg.startsWith("--variant=")) variants.push(...arg.slice("--variant=".length).split(",").map((name) => name.trim()).filter((name) => name.length > 0));
}
const moduleName = args.find((arg) => arg.startsWith("--module="))?.slice("--module=".length);
if (moduleName !== undefined && (linkOnly || noLink && platform !== "android")) {
  console.error("--module of Swift is made by the link: compile and link the library in one step");
  process.exit(1);
}
const selfHostComponents = parseSelfHostComponents(args);
const selfHostTimers = selfHostComponents.has("timers");
const selfHostGc = selfHostComponents.has("gc");
const selfHostText = selfHostComponents.has("text");
const selfHostRenderer = selfHostComponents.has("renderer");
type LinkInputs = Pick<ReturnType<typeof compileToAssembly>, "diagnostics" | "success" | "assembly" | "linkRequirements" | "nativeRuntimeSources" | "linkPthread" | "importLibraries">;
function readLinkOnlyInputs(asmFile: string): LinkInputs {
  const manifest = JSON.parse(readFileSync(`${asmFile.replace(/\.s$/, "")}.link.json`, "utf8"));
  return {
    diagnostics: [],
    success: true,
    assembly: readFileSync(asmFile, "utf8"),
    linkRequirements: manifest.linkRequirements ?? [],
    nativeRuntimeSources: manifest.nativeRuntimeSources ?? [],
    linkPthread: manifest.linkPthread === true,
    importLibraries: manifest.importLibraries,
  };
}
// `--keep-dead` / `NTSC_KEEP_DEAD=1`: nada sai por falta de uso, nem do programa nem do binário (build identico ao anterior).
const keepsDead = args.includes("--keep-dead") || process.env.NTSC_KEEP_DEAD === "1";
// How far it is (progress.ts): in a line of the terminal; with `NTSC_PROGRESS=lines`, in a line for each step, where there is no terminal; and
// with `--live`, to who started this process. Otherwise nobody is told, and nothing of it runs.
const isLive = args.some((arg) => arg.startsWith("--live=")), view = new ProgressView(errorTerminal, "ntsc", process.env.NTSC_PROGRESS === "lines");
const times = isLive || view.active ? new KeptTimes([entry, platform, arch, optLevel, artifactMode, linkOnly, noLink, keepsDead, moduleName, variants, isLive, process.env.NTSC_LIVE_HAS !== undefined]) : undefined;
const meter = times === undefined ? undefined : new Meter((state) => isLive ? writeNow(1, progressMessage(state)) : view.show(state, performance.now()), times.read());
if (!isLive) clearBeforePrints(view);
function finished(): void {
  if (meter === undefined) return;
  times?.write(meter.end());
  if (!isLive) view.end(performance.now());
}
const compileOptions: CompileOptions = {
  progress: meter,
  keepDead: keepsDead,
  entry,
  output,
  arch,
  optLevel,
  artifactMode,
  platform,
  iosDeploymentTarget: isIos ? iosDeploymentTarget : undefined,
  format,
  variants,
  module: moduleName,
  selfHostRuntime: { timers: selfHostTimers, gc: selfHostGc, text: selfHostText, renderer: selfHostRenderer },
};
// `--live=<pasta>`: o programa sai com portas nas funções dos arquivos da pasta, e o processo fica para compilar só o que mudar neles (live/serve.ts).
// NTSC_LIVE_CHANNEL é o que o programa precisa saber para achar quem lhe traz as mudanças; vai por variável porque a linha de comando é pública.
const liveFolder = args.find((arg) => arg.startsWith("--live="))?.slice("--live=".length), target = liveFolder === undefined ? undefined : liveTarget(platform, arch);
if (liveFolder !== undefined && (target === undefined || linkOnly)) {
  console.error(`--live does not work for ${platform} ${arch} yet`);
  process.exit(1);
}
const live = liveFolder === undefined || target === undefined ? undefined
  : new LiveSession({ compile: { ...compileOptions, liveChannel: process.env.NTSC_LIVE_CHANNEL ?? "" }, isOpen: isInside(resolve(process.cwd(), liveFolder)), target });
const result: LinkInputs & Partial<Pick<ReturnType<typeof compileToAssembly>, "reactModules" | "javaClasses" | "androidPermissions" | "androidServices" | "infoPlist" | "exports">> = linkOnly ? readLinkOnlyInputs(entry) : live !== undefined ? live.start() : compileToAssembly(compileOptions);
async function stayLive(session: LiveSession, linker: PatchLinker): Promise<void> {
  if (!session.opened) { console.error("Nothing in the folder of --live is in the program"); process.exit(1); }
  // What a change reads is not of the program that was made.
  endBuildTrace();
  await serveLive(session, binPath, linker, { assembly: digest, linked: !isLinked });
}
for (const diagnostic of result.diagnostics) {
  if (diagnostic.severity === "warning") {
    console.warn(diagnostic.formatted);
  } else {
    console.error(diagnostic.formatted);
  }
}
if (!result.success) {
  console.error("Compilation failed");
  process.exit(1);
}

// result.ir is now one program (all statements run in sequence)
const asm = result.assembly;

// Who opened the program that a compilation of before made says which one it is: if it is this one, it is there already.
const digest = live === undefined ? "" : digestOf(asm), isLinked = live !== undefined && process.env.NTSC_LIVE_HAS === digest;
const asmPath = linkOnly ? entry : output.endsWith(".s") ? output : `${output}.s`;
const binPath = output.endsWith(".s") ? output.replace(/\.s$/, "") : output;

if (!linkOnly) {
  mkdirSync(dirname(asmPath), { recursive: true });
  writeFileSync(asmPath, asm, "utf8");
  if (platform === "android") {
    // As classes dos `.kt` que o programa importa. O arquivo sai sempre, vazio se não houver nenhuma: quem monta o app conta com ele.
    const jars = [...result.javaClasses ?? []], into = resolve(`${binPath}.classes.jar`);
    if (moduleName !== undefined && result.exports !== undefined) jars.push(buildKotlin({ module: moduleName, exports: result.exports.shown, library: basename(binPath).replace(/^lib|\.so$/g, "") }));
    if (jars.length > 1) joinJars(jars, into);
    else writeFileSync(into, jars[0] === undefined ? Buffer.from([0x50, 0x4b, 5, 6, ...new Array<number>(18).fill(0)]) : readFileSync(jars[0]));
  }
}

// A Linux program made on another system: zig has the libc (musl) and the linker. The file is static, and runs in any distribution, Alpine too.
// Without zig, or with `--no-link`, the assembly and the manifest come out, for who links.
const linuxCross = platform === "linux" && hostPlatform !== "linux" && artifactMode === "executable" && (arch === "arm64" || arch === "x86_64")
  && !noLink && spawnSync(process.env.ZIG ?? "zig", ["version"], { stdio: "ignore" }).status === 0;
const shouldLink = platform !== "windows" && (linuxCross || (isIos && hostPlatform === "darwin") || (platform === hostPlatform && format === defaultFormatForPlatform(hostPlatform)));
if (linkOnly && (noLink || !shouldLink)) {
  // 3 = nada a ligar neste host (o chamador mantém o .s e o .link.json).
  console.error("ntsc link: este alvo não é ligado neste host (use `compile --no-link` e o link do projeto)");
  process.exit(3);
}
if (noLink || !shouldLink) {
  // Quando NAO somos nos que linkamos — Android (quem linka e o CMakeLists do
  // app), Windows, cross-compile — o requisito tem que sair em forma legivel por
  // quem linka. Sem isto o projeto precisa adivinhar (ou copiar de outro projeto)
  // as bibliotecas e as fontes de runtime que o compilador ja conhece.
  const manifestPath = `${asmPath.replace(/\.s$/, "")}.link.json`;
  writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        assembly: asmPath,
        linkRequirements: result.linkRequirements ?? [],
        nativeRuntimeSources: result.nativeRuntimeSources ?? [],
        linkPthread: result.linkPthread === true,
        ...(result.importLibraries && Object.keys(result.importLibraries).length > 0
          ? { importLibraries: result.importLibraries }
          : {}),
        ...(result.androidPermissions ? { androidPermissions: result.androidPermissions } : {}),
        ...(result.androidServices ? { androidServices: result.androidServices } : {}),
        ...(result.infoPlist ? { infoPlist: result.infoPlist } : {}),
        ...(result.reactModules && result.reactModules.length > 0
          ? { reactModules: result.reactModules }
          : {}),
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  console.log(`Built assembly: ${asmPath}`);
  finished();
  // What goes to a program of the simulator is memory, and the system that it says it is of is not looked at.
  if (live !== undefined) await stayLive(live, isIos ? macLinker(arch, OLDEST_MACOS) : androidLinker());
  process.exit(0);
}

if (live !== undefined && isLinked) {
  finished();
  await stayLive(live, macLinker(arch, OLDEST_MACOS));
  process.exit(0);
}

// Driver do clang: iOS passa pelo xcrun com SDK e target; a montagem e o link usam o mesmo.
const driver: string[] = linuxCross ? [process.env.ZIG ?? "zig", "cc", "-target", `${arch === "arm64" ? "aarch64" : arch}-linux-musl`] : ["clang"];
if (isIos) {
  const sdk = platform === "ios" ? "iphoneos" : "iphonesimulator";
  const sdkPath = spawnSync("xcrun", ["--sdk", sdk, "--show-sdk-path"], { encoding: "utf8" });
  if (sdkPath.status !== 0 || !sdkPath.stdout.trim()) {
    console.error(`Apple SDK ${sdk} unavailable: ${sdkPath.stderr}`);
    process.exit(1);
  }
  driver.splice(0, 1, "xcrun", "--sdk", sdk, "clang", "-target", `arm64-apple-ios${iosDeploymentTarget}${platform === "ios-simulator" ? "-simulator" : ""}`, "-isysroot", sdkPath.stdout.trim());
} else if (platform === "darwin") {
  // Sem isto o clang monta para o processador deste Mac, seja qual for o `--arch`.
  driver.push("-arch", arch);
  // The object that Swift makes for the module says the oldest system that it opens in, and the library says the same.
  if (moduleName !== undefined) driver.push(`-mmacosx-version-min=${OLDEST_MACOS}`);
}
// O .s grande monta em paralelo, em partes (packages/ts-native-asm/src/parallel-assemble.ts);
// sem partes, ou se algo falhar, o clang monta o .s inteiro como sempre.
const nativeRuntimeSources = result.nativeRuntimeSources ?? [];
// Executável sem fonte C linkada: função sem referência a partir da entrada fica de fora.
// Biblioteca (`--artifact=shared`): o host procura por nome (`dlsym`) so o que NAO e funcao interna do programa.
// Funcao interna e a mangled `__ntsc_fn_*` (a de topo que nao e `abi.c`/JNI/exportada); toda outra `.globl`
// (`ntui_*`, `ntsc_*`, `Java_*`, `abi.c`, `main`, dados) e raiz, e o que nenhuma raiz nem dado alcanca sai do binario.
const keepDead = live !== undefined || keepsDead;
function sharedRootSymbols(assembly: string): string[] {
  const roots: string[] = [];
  const globl = /^[ \t]*\.globl[ \t]+(\S+)/gm;
  for (let match = globl.exec(assembly); match !== null; match = globl.exec(assembly)) {
    const symbol = match[1]!;
    if (!symbol.startsWith("__ntsc_fn_")) roots.push(symbol);
  }
  return roots;
}
// What the window of a program of iOS looks for by name, in its own program: only one with timers has it.
const hostSymbols = isIos && artifactMode === "executable" ? ["_ntsc_timer_wait_ready_host"].filter((symbol) => asm.includes(`.globl ${symbol}\n`)) : [];
// A change that comes while a program of iOS runs finds by name what it uses of it.
const entrySymbols = isIos && keepDead ? undefined : artifactMode === "executable" && nativeRuntimeSources.length === 0
  ? (format === "macho" ? ["_start", "_main", ...hostSymbols] : ["_start", "main"])
  : artifactMode === "shared" && !keepDead && nativeRuntimeSources.length === 0
    ? sharedRootSymbols(asm)
    : undefined;
// The compiler of Swift needs the same system as the library, and the object that it makes goes in it. It works while the parts are assembled.
const swift = moduleName === undefined || result.exports === undefined ? undefined : buildSwift({
  module: moduleName, exports: result.exports.shown, hasTimers: result.exports.hasTimers, folder: dirname(resolve(binPath)), library: basename(binPath),
  sdk: platform === "darwin" ? "macosx" : platform === "ios" ? "iphoneos" : "iphonesimulator",
  target: platform === "darwin" ? `${arch}-apple-macosx${OLDEST_MACOS}` : `arm64-apple-ios${iosDeploymentTarget}${platform === "ios-simulator" ? "-simulator" : ""}`,
});
meter?.step("assemble");
const assembledObjects = assembleInParallel(asm, asmPath, driver, format, entrySymbols);
const linkInputs = assembledObjects ?? [asmPath];
// Executavel Linux montado num host Linux: liga com a CRT e a libc padrao. O `.s` define `main` e
// chama `malloc`/`memcpy`/`pthread_*`; sem a CRT ninguem define `_start` (e_entry = 0) e sem a libc o
// link falha. O link cruzado (host != alvo) é o do zig, que traz a CRT e o musl; ver KNOWN_ISSUES §63.
const linuxHostLink = artifactMode !== "shared" && platform === "linux" && process.platform === "linux";
const clangArgs =
  artifactMode === "shared"
    ? ["-shared", "-o", binPath, ...linkInputs]
    : linuxHostLink
      ? ["-o", binPath, ...linkInputs]
    : linuxCross
      ? ["-static", "-o", binPath, ...linkInputs]
      : nativeRuntimeSources.length > 0 && platform === "linux"
        ? ["-nostartfiles", "-o", binPath, ...linkInputs]
        : ["-nostdlib", "-o", binPath, ...linkInputs];
// Optimize the native runtime C sources (allocator/GC) linked into the artifact.
// The generated `.s` is already lowered, so -O2 here only affects the C runtime,
// which previously linked at -O0 (allocator/GC ran unoptimized inside the dylib).
// As flags entram antes do `-o`: nos ramos antigos esse indice e sempre 1, entao o comando do Darwin
// nao muda.
const outputFlagIndex = clangArgs.indexOf("-o");
clangArgs.splice(outputFlagIndex, 0, "-O2");
if (artifactMode !== "shared" && platform !== "linux" && process.platform === "darwin") clangArgs.splice(outputFlagIndex, 0, "-lSystem");
// The GC C runtime (ntsc_gc_runtime.c) is gone: every image weaves the
// self-hosted TS GC kernel, which defines all ntsc_gc_* / ntsc_memory_snapshot_*
// symbols in the generated .s. Nothing to link here.
clangArgs.push(...nativeRuntimeSources);
// The self-hosted TS timer kernel calls libpthread even though it links no C
// source; darwin resolves pthread via -lSystem, other platforms need -pthread.
// `result.linkPthread` is set whenever the timer kernel is woven — self-hosting
// is now the unconditional default, so this no longer depends on the CLI flag.
if (
  (nativeRuntimeSources.length > 0 ||
    selfHostTimers ||
    selfHostGc ||
    result.linkPthread === true) &&
  platform !== "darwin" && !isIos && !linuxCross
) {
  clangArgs.push("-pthread");
}

// Requisitos de link declarados no proprio TS via `native:link`
// (`framework("Security")`, `library("objc")`, `linkFlag("-Wl,...")`). Sem isto
// um modulo que precisa de um framework tem que passar `--no-link` e refazer a
// mao a invocacao que este arquivo ja monta, so para acrescentar um argumento.
const linkRequirements = [...result.linkRequirements ?? []];
if (swift !== undefined) linkRequirements.push(...swift.link);
// `--link-flag=<flag>`: what only who builds knows, such as a file that goes in a section of the program.
linkRequirements.push(...args.filter((arg) => arg.startsWith("--link-flag=")).map((arg) => arg.slice("--link-flag=".length)));
if (linkRequirements.length > 0) clangArgs.push(...linkRequirements);
// Mach-O: os simbolos locais (rotulos de bloco, funcoes internas, `.private_extern` promovido
// entre partes) nao servem a ninguem no artefato final: `dlsym` so enxerga os exportados. `-x`
// os tira da tabela (era ~97% dos ~330 mil simbolos e quase metade do dylib de uma tela de UI).
// `--keep-symbols` / `NTSC_KEEP_SYMBOLS=1` preserva os nomes para `sample`, `atos` e profilers.
// No Linux cruzado o `-s` tira também os símbolos do musl; o ELF ligado no próprio Linux e o PE ficam como estavam.
const keepSymbols = args.includes("--keep-symbols") || process.env.NTSC_KEEP_SYMBOLS === "1";
if (format === "macho" && !keepSymbols) clangArgs.push("-Wl,-x");
// Um executável do Mac não é procurado por nome por ninguém: sem exportar, o `-x` tira também as funções `.globl` (5% do arquivo). Com `--live` o código novo liga nelas.
if (platform === "darwin" && artifactMode === "executable" && live === undefined && !keepSymbols) clangArgs.push("-Wl,-exported_symbol,_main");
if (isIos && keepDead && artifactMode === "executable") clangArgs.push("-Wl,-export_dynamic");
if (linuxCross && !keepSymbols) clangArgs.push("-s");

meter?.step("link");
const wrongInSwift = await swift?.made;
if (wrongInSwift !== undefined) {
  console.error(wrongInSwift);
  process.exit(1);
}
if (runWhole(driver[0]!, [...driver.slice(1), ...clangArgs]) !== 0) {
  console.error("Link failed");
  process.exit(1);
}

console.log(`Built: ${binPath}`);
finished();
if (live !== undefined) {
  await stayLive(live, macLinker(arch, OLDEST_MACOS));
}


/**
 * Monta o .s em partes, em paralelo (packages/ts-native-asm/src/parallel-assemble.ts), e reaproveita o .o da parte
 * que não mudou (pipeline/assemble.ts). Devolve o que o link recebe no lugar do .s: os .o das partes, ou um .s só sem
 * as funções que nada alcança (executável pequeno). Devolve null para o clang montar o .s inteiro como sempre: formato
 * sem suporte, nada a ganhar, `NTSC_ASM_JOBS=1` (caminho original, sem divisão nem remoção) ou falha em alguma parte
 * (aí o texto dela fica no disco para inspeção).
 */
function assembleInParallel(asm: string, asmPath: string, driver: string[], format: AsmObjectFormat, keepFrom?: string[]): readonly string[] | null {
  if (format !== "macho" && format !== "elf") return null;
  // Quantos processos: NTSC_ASM_JOBS, ou `assemblyJobs`. O número de partes não depende disso, só do tamanho do
  // programa e em potências de dois: a mesma função cai na mesma parte em toda compilação.
  const fixedJobs = process.env.NTSC_ASM_JOBS ? Number(process.env.NTSC_ASM_JOBS) : undefined;
  if (fixedJobs !== undefined && !(fixedJobs >= 2)) return null;
  const jobs = fixedJobs ?? assemblyJobs(availableParallelism(), loadavg()[0] ?? 0);
  // Abaixo de ~2 MB de .s, só a remoção do que nada alcança (executável): o link monta um .s menor.
  const partCount = 2 ** Math.max(0, Math.ceil(Math.log2(asm.length / 2_000_000)));
  if (partCount === 1 && !keepFrom) return null;
  const partition = partitionAssembly(asm, { format, parts: partCount, keepFrom });
  if (!partition) return null;
  if (partition.dropped.functions > 0) console.log(`[ntsc] codigo morto fora do binario: ${partition.dropped.functions} funcoes, ${(partition.dropped.bytes / 1e6).toFixed(1)} MB de assembly`);
  const base = asmPath.replace(/\.s$/, "");
  if (partition.parts.length === 1) {
    const reduced = `${base}.reachable.s`;
    writeFileSync(reduced, partition.parts[0]!, "utf8");
    return [reduced];
  }
  const assembled = assembleParts(partition.parts, driver, jobs, (index) => `${base}.part${index}.s`);
  if (assembled === null) console.warn(`[ntsc] montagem em paralelo falhou (partes em ${base}.part*.s); montando o .s inteiro`);
  return assembled?.objects ?? null;
}
