#!/usr/bin/env bun
/**
 * Runs a fixture inside of a Java machine of Android, without an app: compiles it as a library, which `app_process`
 * loads, and calls its `Java_Run_result`. Passes when that answers 0.
 *
 *   bun scripts/android/run-on-art.ts <fixture.ts> --serial=<device> [-O0]
 *
 * With `--module=<com.example.Name> --main=<file.kt>` it is the other way: the `main` of that file, of the package `check`,
 * calls what the fixture exports, and says how many of its checks failed.
 */
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import { androidJar, KOTLIN_MAIN, kotlinCompiler } from "../../packages/ts-native-compiler/src/features/android/index.ts";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const fixture = process.argv[2];
const option = (name: string): string | undefined => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const serial = option("serial"), module = option("module"), main = option("main");
if (fixture === undefined || serial === undefined) throw new Error("usage: run-on-art.ts <fixture.ts> --serial=<device>");
const level = process.argv.find((value) => /^-O[012]$/.test(value)) ?? "-O2";
const sdk = process.env.ANDROID_HOME ?? join(homedir(), "Library/Android/sdk");
const tools = readdirSync(join(sdk, "build-tools")).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
const d8 = tools.map((version) => join(sdk, "build-tools", version, "d8")).find(existsSync);
if (d8 === undefined) throw new Error("install Android SDK build-tools");

const ndk = readdirSync(join(sdk, "ndk")).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0] ?? "";
const host = process.platform === "darwin" ? "darwin-x86_64" : process.platform === "win32" ? "windows-x86_64" : "linux-x86_64";
const clang = join(sdk, "ndk", ndk, "toolchains/llvm/prebuilt", host, "bin/clang");

function run(command: string[]): string {
  const result = Bun.spawnSync(command, { cwd: resolve(import.meta.dir, "../.."), stdout: "pipe", stderr: "pipe" });
  const log = result.stdout.toString() + result.stderr.toString();
  if (result.exitCode !== 0) throw new Error(`${command.slice(0, 6).join(" ")} (${result.exitCode})\n${log.slice(-6000)}`);
  return log;
}
const device = (...args: string[]): string => run([join(sdk, "platform-tools/adb"), "-s", serial, ...args]);

function kotlinLibrary(): string {
  const found = [...new Bun.Glob("caches/modules-2/files-2.1/org.jetbrains.kotlin/kotlin-stdlib/*/*/kotlin-stdlib-*.jar").scanSync(process.env.GRADLE_USER_HOME ?? join(homedir(), ".gradle"))]
    .filter((path) => /kotlin-stdlib-[\d.]+\.jar$/.test(path)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
  if (found === undefined) throw new Error("build an app of Android once: Gradle brings the library of Kotlin");
  return join(process.env.GRADLE_USER_HOME ?? join(homedir(), ".gradle"), found);
}

const abi = device("shell", "getprop", "ro.product.cpu.abi").trim();
const arch = abi === "x86_64" ? "x86_64" : "arm64";
const here = scratchFolder("run-on-art"), there = `/data/local/tmp/run-on-art-${process.pid}`;
let passed = false;
try {
  const library = join(here, `lib${basename(fixture, ".ts")}.so`);
  run(["bun", "cli.ts", "compile", fixture, "-o", library, level, "--artifact=shared", "--platform=android", "--format=elf", `--arch=${arch}`, ...module === undefined ? [] : [`--module=${module}`]]);
  const { linkRequirements: linked }: { linkRequirements: string[] } = JSON.parse(readFileSync(`${library}.link.json`, "utf8"));
  // An app turns the tags of heap pointers off in its manifest (KNOWN_ISSUES §71); here there is no manifest.
  const untag = join(here, "untag.c");
  writeFileSync(untag, arch === "arm64" ? "#include <malloc.h>\n__attribute__((constructor)) static void untag(void) { mallopt(M_BIONIC_SET_HEAP_TAGGING_LEVEL, M_HEAP_TAGGING_LEVEL_NONE); }\n" : "\n");
  run([clang, `--target=${arch === "x86_64" ? "x86_64" : "aarch64"}-linux-android30`, "-shared", untag, `${library}.s`, "-o", library, "-lm", "-ldl", "-llog", ...linked]);
  writeFileSync(join(here, "Run.java"), `public final class Run {
  static native int result();
  // An app is given the fonts of the system when it starts; here nobody gives them, and what draws text ends the process. The list that the system
  // reads is not for a shell in Android 16, and \`fonts.xml\` is. Before Android 12 there is nothing to do.
  static void fonts() throws Exception {
    Class<?> fonts = Class.forName("android.graphics.fonts.SystemFonts"), list = Class.forName("android.text.FontConfig");
    Object all = fonts.getMethod("getSystemFontConfigForTesting", String.class, java.util.Map.class, long.class, int.class).invoke(null, "/system/etc/fonts.xml", null, 0L, 0);
    Object families = fonts.getMethod("buildSystemFallback", list).invoke(null, all);
    Object faces = fonts.getMethod("buildSystemTypefaces", list, java.util.Map.class).invoke(null, all, families);
    Class.forName("android.graphics.Typeface").getMethod("setSystemFontMap", java.util.Map.class).invoke(null, faces);
  }
  public static void main(String[] args) throws Exception {
    try { fonts(); } catch (ClassNotFoundException | NoSuchMethodException older) { }
    System.load(args[0]);
    int result = result();
    System.out.println("RUN_ON_ART " + result);
    System.exit(result == 0 ? 0 : 1);
  }
}
`);
  run(["javac", "--release", "8", "-Xlint:-options", "-d", here, join(here, "Run.java")]);
  // The Kotlin that the fixture imports, and the library that every class of Kotlin calls.
  const classes = `${library}.classes.jar`, hasKotlin = statSync(classes).size > 22;
  const caller = join(here, "caller.jar");
  if (main !== undefined) {
    const jars = kotlinCompiler(), java = join(process.env.JAVA_HOME === undefined ? "" : join(process.env.JAVA_HOME, "bin"), "java");
    run([java, "-cp", jars.join(delimiter), KOTLIN_MAIN, "-no-stdlib", "-no-reflect", "-jvm-target", "17", "-classpath", [androidJar(), kotlinLibrary(), classes].join(delimiter), "-d", caller, resolve(main)]);
  }
  run([d8, "--min-api", "26", "--output", join(here, "dex.jar"), join(here, "Run.class"), ...hasKotlin ? [classes, kotlinLibrary()] : [], ...main === undefined ? [] : [caller]]);
  device("shell", "mkdir", "-p", there);
  device("push", library, join(here, "dex.jar"), `${there}/`);
  const log = device("shell", `CLASSPATH=${there}/dex.jar app_process -Djava.library.path=${there} /data/local/tmp ${main === undefined ? "Run" : `check.${basename(main, ".kt")}Kt`} ${there}/${basename(library)}`);
  console.log(log.trim());
  passed = log.includes("RUN_ON_ART 0");
} finally {
  try { device("shell", "rm", "-rf", there); } catch { /* The failure above says more. */ }
  rmSync(here, { recursive: true, force: true });
}
process.exit(passed ? 0 : 1);
