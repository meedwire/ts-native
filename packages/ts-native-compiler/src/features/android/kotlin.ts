/**
 * The `.kt` files that a program imports. The compiler of Kotlin makes their classes, in a `.jar` that goes in the app, and they
 * are read like the ones of Android.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, join } from "node:path";
import { keep, kept, removeScratch, scratchFolder } from "../../pipeline/cache-root.ts";
import { ACCESS } from "./class-file.ts";
import { EXTENDED_PACKAGE } from "./extends.ts";
import { androidJar, readJar, type JavaLibrary } from "./sdk.ts";

export interface KotlinCode { library: JavaLibrary; jar: string; /** The classes that each file declares. */ classes: Map<string, string[]> }

export const KOTLIN_MAIN = "org.jetbrains.kotlin.cli.jvm.K2JVMCompiler";
/** What the compiler of Kotlin that Gradle keeps needs beside it. */
const PARTS = ["kotlin-compiler-embeddable", "kotlin-stdlib", "kotlin-script-runtime", "kotlin-reflect", "kotlin-daemon-embeddable", "annotations", "kotlinx-coroutines-core-jvm", "trove4j"];

/** The jars of the compiler: the ones that the build of the app gives, or the ones that Gradle already has here. */
export function kotlinCompiler(): string[] {
  const given = process.env.NATIVE_KOTLIN_COMPILER;
  if (given !== undefined && given !== "") return given.split(delimiter);
  const kept = join(process.env.GRADLE_USER_HOME ?? join(homedir(), ".gradle"), "caches/modules-2/files-2.1");
  const versions = (group: string, name: string): string[] => existsSync(join(kept, group, name)) ? readdirSync(join(kept, group, name)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })) : [];
  const jarOf = (group: string, name: string, version: string): string[] => {
    const at = join(kept, group, name, version), file = `${name}-${version}.jar`;
    return existsSync(at) ? readdirSync(at).map((one) => join(at, one, file)).filter(existsSync).slice(0, 1) : [];
  };
  const kotlin = "org.jetbrains.kotlin", version = versions(kotlin, "kotlin-compiler-embeddable").find((one) => jarOf(kotlin, "kotlin-compiler-embeddable", one).length > 0);
  if (version === undefined) throw new Error("android: there is no compiler of Kotlin here; build an app of Android once, or say where its jars are in NATIVE_KOTLIN_COMPILER");
  return PARTS.flatMap((name) => {
    const group = name === "annotations" ? "org.jetbrains" : name.startsWith("kotlinx") ? "org.jetbrains.kotlinx" : name === "trove4j" ? "org.jetbrains.intellij.deps" : kotlin;
    // Not all of them have the version of the compiler: it asks for an old `kotlin-reflect`.
    return [version, ...versions(group, name)].flatMap((one) => jarOf(group, name, one)).slice(0, 1);
  });
}

/** `android` is the jar of the SDK, whose classes the files use. */
export function readKotlin(files: readonly string[], android: string): KotlinCode {
  const jars = kotlinCompiler(), java = process.env.JAVA_HOME === undefined ? "" : join(process.env.JAVA_HOME, "bin/");
  const hash = createHash("sha256").update([android, ...jars.map((jar) => basename(jar))].join("\n"));
  for (const file of files) hash.update(`\n${file}\n`).update(readFileSync(file));
  const jar = kept("kotlin", `${hash.digest("hex").slice(0, 16)}.jar`);
  if (!existsSync(jar)) {
    const place = scratchFolder("kotlin"), mine = join(place, "code.jar");
    try {
      const library = jars.filter((one) => /^kotlin-stdlib-[\d.]+\.jar$/.test(basename(one)));
      run(`${java}java`, ["-cp", jars.join(delimiter), KOTLIN_MAIN, "-no-stdlib", "-no-reflect", "-nowarn", "-jvm-target", "17", "-classpath", [android, ...library].join(delimiter), "-d", mine, ...files], "the Kotlin does not compile");
      // The app is shrunk when it is built, and nothing in Java says that these are used.
      const rules = classesOf(readJar(mine), files), folder = join(place, "META-INF/proguard");
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "ts-native.pro"), [...rules.values()].flat().map((name) => name.startsWith(`${EXTENDED_PACKAGE.replaceAll(".", "/")}/`) ? extendedRule(name.replaceAll("/", ".")) : `-keep class ${name.replaceAll("/", ".")} { public *; }\n-keepclasseswithmembernames class ${name.replaceAll("/", ".")} { native <methods>; }\n`).join(""));
      run(`${java}jar`, ["--update", "--file", mine, "-C", place, "META-INF/proguard/ts-native.pro"], "the jar of the Kotlin cannot be written");
      keep(mine, jar);
    } finally { removeScratch(place); }
  }
  const library = readJar(jar);
  return { library, jar, classes: classesOf(library, files) };
}

/** The manifest is what keeps a class below another (`extends.ts`): an app whose manifest does not have it goes without it and its interface. */
function extendedRule(name: string): string {
  const [, own] = /^(.*)Calls$/.exec(name) ?? [];
  return own === undefined ? `-keepclassmembers class ${name} { public *; }\n` : `-if class ${own}OfProgram\n-keep class ${name} { public *; }\n`;
}

/** The `.jar` of a file of Kotlin that the compiler itself wrote. */
export function compileKotlin(name: string, text: string): string {
  const folder = kept("kotlin", `${createHash("sha256").update(text).digest("hex").slice(0, 16)}-code`), file = join(folder, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, text);
  return readKotlin([file], androidJar()).jar;
}

/** One `.jar` with what is in all of them. The rules of each go in it. */
export function joinJars(jars: readonly string[], into: string): void {
  const place = scratchFolder("jars"), tool = join(process.env.JAVA_HOME === undefined ? "" : join(process.env.JAVA_HOME, "bin"), "jar");
  try {
    const rules = join(place, "META-INF/proguard/ts-native.pro");
    let all = "";
    for (const jar of jars) {
      run(tool, ["xf", jar], "a jar cannot be read", place);
      all += readFileSync(rules, "utf8");
    }
    writeFileSync(rules, all);
    run(tool, ["cf", into, "-C", place, "."], "a jar cannot be written");
  } finally { removeScratch(place); }
}

function run(command: string, args: string[], failure: string, cwd?: string): void {
  const done = spawnSync(command, args, { encoding: "utf8", cwd });
  if (done.status !== 0) throw new Error(`android: ${failure}\n${done.error?.message ?? (done.stderr || done.stdout)}`.trimEnd());
}

function classesOf(library: JavaLibrary, files: readonly string[]): Map<string, string[]> {
  const all = [...library.names].flatMap((name) => library.read(name) ?? []);
  return new Map(files.map((file) => {
    const place = /^\s*package\s+([\w.]+)/m.exec(readFileSync(file, "utf8"))?.[1]?.replaceAll(".", "/") ?? "";
    return [file, all.filter((one) => one.source === basename(file) && one.name.slice(0, Math.max(0, one.name.lastIndexOf("/"))) === place && (one.access & ACCESS.public) !== 0).map((one) => one.name)];
  }));
}
