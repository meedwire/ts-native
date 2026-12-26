#!/usr/bin/env bun
import { createHash } from "crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "fs";
import { dirname, extname, isAbsolute, resolve } from "path";
import { homedir } from "os";

type OutputFormat = "json" | "ts";

interface CliOptions {
  jniPath: string | null;
  outPath: string;
  format: OutputFormat;
}

interface JniSlotEntry {
  slot: number;
  name: string;
  kind: "reserved" | "function";
  declaration: string;
  returnType: string | null;
  parameters: string[];
}

interface JniInterfaceArtifact {
  name: "JNINativeInterface" | "JNIInvokeInterface";
  receiverType: "JNIEnv" | "JavaVM";
  slotCount: number;
  byName: Record<string, number>;
  slots: JniSlotEntry[];
}

interface JniBindingsArtifact {
  schemaVersion: 1;
  source: {
    headerPath: string;
    ndkVersion: string | null;
    headerSha256: string;
  };
  interfaces: {
    JNINativeInterface: JniInterfaceArtifact;
    JNIInvokeInterface: JniInterfaceArtifact;
  };
}

const ROOT = resolve(import.meta.dir, "../..");

function parseArgValue(name: string): string | null {
  const direct = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  if (direct) return direct.split("=").slice(1).join("=") || null;
  const index = process.argv.findIndex((arg) => arg === `--${name}`);
  if (index >= 0) return process.argv[index + 1] ?? null;
  return null;
}

function usageAndExit(): never {
  console.error(
    "Uso: bun run scripts/generate/generate-jni-bindings.ts [--jni-path <path/jni.h>] [--out <arquivo>] [--format json|ts]",
  );
  process.exit(1);
}

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function expandPath(input: string): string {
  if (input === "~") return homedir();
  if (input.startsWith("~/")) return resolve(homedir(), input.slice(2));
  return isAbsolute(input) ? input : resolve(ROOT, input);
}

function dedupe(items: string[]): string[] {
  return [...new Set(items.filter((item) => item.length > 0))];
}

function compareVersionDesc(a: string, b: string): number {
  const aParts = a.split(/[^0-9]+/).filter(Boolean).map((part) => Number(part));
  const bParts = b.split(/[^0-9]+/).filter(Boolean).map((part) => Number(part));
  const count = Math.max(aParts.length, bParts.length);

  for (let index = 0; index < count; index += 1) {
    const aValue = aParts[index] ?? 0;
    const bValue = bParts[index] ?? 0;
    if (aValue !== bValue) return bValue - aValue;
  }

  return a.localeCompare(b);
}

function listDirectories(path: string): string[] {
  if (!existsSync(path)) return [];
  return readdirSync(path)
    .map((entry) => resolve(path, entry))
    .filter((entry) => {
      try {
        return statSync(entry).isDirectory();
      } catch {
        return false;
      }
    });
}

function findHeaderInsideDirectory(basePath: string): string | null {
  const directHeader = resolve(basePath, "jni.h");
  if (existsSync(directHeader)) return directHeader;

  const includeHeader = resolve(basePath, "sysroot/usr/include/jni.h");
  if (existsSync(includeHeader)) return includeHeader;

  const prebuiltDir = resolve(basePath, "toolchains/llvm/prebuilt");
  for (const hostDir of listDirectories(prebuiltDir)) {
    const headerPath = resolve(hostDir, "sysroot/usr/include/jni.h");
    if (existsSync(headerPath)) return headerPath;
  }

  return null;
}

function resolveExplicitJniPath(input: string): string {
  const resolvedPath = expandPath(input);
  if (!existsSync(resolvedPath)) {
    throw new Error(`jni.h não encontrado em: ${resolvedPath}`);
  }

  if (statSync(resolvedPath).isFile()) {
    return resolvedPath;
  }

  const headerPath = findHeaderInsideDirectory(resolvedPath);
  if (headerPath == null) {
    throw new Error(`não foi possível localizar jni.h dentro de: ${resolvedPath}`);
  }
  return headerPath;
}

function collectSdkRoots(): string[] {
  return dedupe([
    process.env.ANDROID_HOME ?? "",
    process.env.ANDROID_SDK_ROOT ?? "",
    resolve(homedir(), "Library/Android/sdk"),
    resolve(homedir(), "Android/Sdk"),
    process.env.LOCALAPPDATA ? resolve(process.env.LOCALAPPDATA, "Android/Sdk") : "",
  ]);
}

function collectNdkRootsFromSdkRoot(sdkRoot: string): string[] {
  const ndkDir = resolve(sdkRoot, "ndk");
  const versionDirs = listDirectories(ndkDir).sort((left, right) =>
    compareVersionDesc(left.split("/").pop() ?? left, right.split("/").pop() ?? right),
  );
  return versionDirs;
}

function findLocalJniHeader(): string {
  const directRoots = dedupe([
    process.env.ANDROID_NDK_HOME ?? "",
    process.env.ANDROID_NDK_ROOT ?? "",
  ]);

  for (const root of directRoots) {
    const headerPath = findHeaderInsideDirectory(root);
    if (headerPath != null) return headerPath;
  }

  for (const sdkRoot of collectSdkRoots()) {
    for (const ndkRoot of collectNdkRootsFromSdkRoot(sdkRoot)) {
      const headerPath = findHeaderInsideDirectory(ndkRoot);
      if (headerPath != null) return headerPath;
    }
  }

  throw new Error(
    "NDK local não encontrado. Use --jni-path <path/jni.h> ou configure ANDROID_NDK_HOME/ANDROID_SDK_ROOT.",
  );
}

function inferFormat(outPath: string | null, formatArg: string | null): OutputFormat {
  if (formatArg === "json" || formatArg === "ts") return formatArg;
  if (outPath != null) {
    const extension = extname(outPath).toLowerCase();
    if (extension === ".ts") return "ts";
  }
  return "json";
}

function defaultOutputPath(format: OutputFormat): string {
  return resolve(
    ROOT,
    format === "ts"
      ? "scripts/generated/jni-bindings.generated.ts"
      : "scripts/generated/jni-bindings.generated.json",
  );
}

function parseOptions(): CliOptions {
  if (process.argv.includes("--help") || process.argv.includes("-h")) usageAndExit();

  const jniPath = parseArgValue("jni-path");
  const outArg = parseArgValue("out");
  const format = inferFormat(outArg, parseArgValue("format"));

  return {
    jniPath,
    outPath: expandPath(outArg ?? defaultOutputPath(format)),
    format,
  };
}

function stripComments(headerText: string): string {
  return headerText.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function extractStructBody(headerText: string, names: string[]): string {
  const pattern = new RegExp(
    `struct\\s+(?:${names.map((name) => escapeRegExp(name)).join("|")})\\s*\\{([\\s\\S]*?)\\};`,
    "m",
  );
  const match = headerText.match(pattern);
  if (match == null || match[1] == null) {
    throw new Error(`struct não encontrada: ${names.join(" | ")}`);
  }
  return match[1];
}

function collectDeclarations(structBody: string): string[] {
  const declarations: string[] = [];
  let buffer = "";

  for (const rawLine of structBody.split(/\r?\n/)) {
    const line = normalizeWhitespace(rawLine);
    if (line.length === 0 || line.startsWith("#")) continue;

    buffer = buffer.length === 0 ? line : `${buffer} ${line}`;
    if (!line.endsWith(";")) continue;

    const declaration = normalizeWhitespace(buffer.slice(0, -1));
    if (declaration.length > 0) declarations.push(declaration);
    buffer = "";
  }

  if (buffer.trim().length > 0) {
    throw new Error(`declaração incompleta ao final da struct: ${buffer}`);
  }

  return declarations;
}

function splitParameters(paramsText: string): string[] {
  const normalized = normalizeWhitespace(paramsText);
  if (normalized.length === 0 || normalized === "void") return [];
  return normalized.split(",").map((part) => normalizeWhitespace(part));
}

function parseSlotDeclaration(declaration: string, slot: number): JniSlotEntry {
  const functionMatch = declaration.match(/^(.*?)\(\s*\*\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*\((.*)\)$/);
  if (functionMatch != null) {
    const [, rawReturnType, name, rawParameters] = functionMatch;
    return {
      slot,
      name,
      kind: "function",
      declaration,
      returnType: normalizeWhitespace(rawReturnType),
      parameters: splitParameters(rawParameters),
    };
  }

  const fieldMatch = declaration.match(/^(.*?)\s+([A-Za-z_][A-Za-z0-9_]*)$/);
  if (fieldMatch != null) {
    const [, rawType, name] = fieldMatch;
    return {
      slot,
      name,
      kind: "reserved",
      declaration,
      returnType: normalizeWhitespace(rawType),
      parameters: [],
    };
  }

  throw new Error(`declaração JNI não reconhecida: ${declaration}`);
}

function buildInterfaceArtifact(
  name: "JNINativeInterface" | "JNIInvokeInterface",
  receiverType: "JNIEnv" | "JavaVM",
  declarations: string[],
): JniInterfaceArtifact {
  const slots = declarations.map((declaration, slot) => parseSlotDeclaration(declaration, slot));
  const byName: Record<string, number> = {};

  for (const slot of slots) {
    byName[slot.name] = slot.slot;
  }

  return {
    name,
    receiverType,
    slotCount: slots.length,
    byName,
    slots,
  };
}

function extractNdkVersion(headerPath: string): string | null {
  const match = headerPath.match(/[\\/]+ndk[\\/]+([^\\/]+)[\\/]+/);
  return match?.[1] ?? null;
}

function buildArtifact(headerPath: string): JniBindingsArtifact {
  const rawHeader = readFileSync(headerPath, "utf8");
  const headerText = stripComments(rawHeader);
  const nativeBody = extractStructBody(headerText, ["JNINativeInterface", "JNINativeInterface_"]);
  const invokeBody = extractStructBody(headerText, ["JNIInvokeInterface", "JNIInvokeInterface_"]);

  return {
    schemaVersion: 1,
    source: {
      headerPath,
      ndkVersion: extractNdkVersion(headerPath),
      headerSha256: createHash("sha256").update(rawHeader).digest("hex"),
    },
    interfaces: {
      JNINativeInterface: buildInterfaceArtifact(
        "JNINativeInterface",
        "JNIEnv",
        collectDeclarations(nativeBody),
      ),
      JNIInvokeInterface: buildInterfaceArtifact(
        "JNIInvokeInterface",
        "JavaVM",
        collectDeclarations(invokeBody),
      ),
    },
  };
}

function renderArtifact(artifact: JniBindingsArtifact, format: OutputFormat): string {
  const json = JSON.stringify(artifact, null, 2);
  if (format === "json") return `${json}\n`;

  return `export const JNI_BINDINGS_ARTIFACT = ${json} as const;\nexport type JniBindingsArtifact = typeof JNI_BINDINGS_ARTIFACT;\n`;
}

function main(): void {
  const options = parseOptions();
  const headerPath = options.jniPath ? resolveExplicitJniPath(options.jniPath) : findLocalJniHeader();
  const artifact = buildArtifact(headerPath);
  const rendered = renderArtifact(artifact, options.format);

  mkdirSync(dirname(options.outPath), { recursive: true });
  writeFileSync(options.outPath, rendered, "utf8");

  console.log(`[generate-jni-bindings] header: ${headerPath}`);
  console.log(`[generate-jni-bindings] output: ${options.outPath}`);
  console.log(
    `[generate-jni-bindings] slots: JNIEnv=${artifact.interfaces.JNINativeInterface.slotCount}, JavaVM=${artifact.interfaces.JNIInvokeInterface.slotCount}`,
  );
}

main();
