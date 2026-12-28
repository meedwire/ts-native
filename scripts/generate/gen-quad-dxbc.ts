// NTSC_WINDOWS_SSH=win NTSC_WINDOWS_DIR='C:\...' bun scripts/generate/gen-quad-dxbc.ts: writes packages/ts-native-ui-gpu/src/generated/quad-dxbc.ts
// and filter-dxbc.ts, the two modules of `quad-shader.ts` as Direct3D 12 takes them. Only Windows has the compiler, so it runs there
// (`packages/ts-native-ui-gpu/tools/quad-dxbc.ts`). `quad-dxbc.test.ts` fails when the shader says something else than what was compiled.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { analyzeWgsl } from "../../packages/native-webgpu/src/wgsl/index.ts";
import { writeHlsl } from "../../packages/native-webgpu/src/wgsl/hlsl.ts";
import { FILTER_WGSL, QUAD_WGSL } from "../../packages/ts-native-ui-gpu/src/quad-shader.ts";
import { shortInfo } from "./gen-quad-spirv.ts";

const ROOT = resolve(import.meta.dir, "../.."), OUT = "out/quad-dxbc";
export const DXBC_MODULES = [
  { module: "quad", code: QUAD_WGSL, name: "QUAD_STAGES", file: resolve(ROOT, "packages/ts-native-ui-gpu/src/generated/quad-dxbc.ts") },
  { module: "filter", code: FILTER_WGSL, name: "FILTER_STAGES", file: resolve(ROOT, "packages/ts-native-ui-gpu/src/generated/filter-dxbc.ts") },
];
// WORDS: the DXBC of each entry, in base64. Above each is what it was compiled from.
export function dxbcSource(code: string, name: string, words: Map<string, string>): string {
  const { checked } = analyzeWgsl(code);
  if (checked === null) throw new Error("a shader does not compile: " + name);
  const stages = checked.entryPoints.map((entry) => {
    const { entryPoint, code: hlsl, profile, diagnostics } = writeHlsl(checked, entry.name);
    if (entryPoint === null) throw new Error(JSON.stringify(diagnostics));
    return `  // ${profile} ${createHash("sha256").update(hlsl).digest("hex")}\n  {\n    info: ${JSON.stringify(shortInfo(entryPoint))},\n    words: "${words.get(entry.name) ?? ""}",\n  },`;
  });
  return `// Written by scripts/generate/gen-quad-dxbc.ts.\nimport type { ReadyStage } from "@meedwire/native-webgpu/ready-shader";\n\nexport const ${name}: ReadyStage[] = [\n${stages.join("\n")}\n];\n`;
}
// The DXBC that a written file has.
export function dxbcWords(file: string): Map<string, string> {
  return new Map([...readFileSync(file, "utf8").matchAll(/info: \{"name":"(\w+)".*\n    words: "([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
}

if (import.meta.main) {
  const host = process.env.NTSC_WINDOWS_SSH, there = process.env.NTSC_WINDOWS_DIR;
  if (host === undefined || there === undefined) throw new Error("NTSC_WINDOWS_SSH and NTSC_WINDOWS_DIR say which Windows compiles");
  const { createToolchain } = await import("../../packages/ts-native-module-kit/src/toolchain.ts"), { linkWindowsLibrary } = await import("../../packages/ts-native-module-kit/src/windows.ts");
  mkdirSync(resolve(ROOT, OUT), { recursive: true });
  const exe = linkWindowsLibrary(createToolchain(ROOT), { entry: "packages/ts-native-ui-gpu/tools/quad-dxbc.ts", name: "quad-dxbc", shared: false, outputDirectory: OUT, optimize: "O2" });
  const sent = spawnSync("scp", ["-q", exe, `${host}:${there.replaceAll("\\", "/")}/`], { encoding: "utf8" });
  if (sent.status !== 0) throw new Error(sent.stderr);
  const said = spawnSync("ssh", ["-o", "BatchMode=yes", host, `${there}\\quad-dxbc.exe`], { encoding: "utf8", maxBuffer: 1 << 26 }).stdout;
  if (!said.includes("DONE")) throw new Error(`it did not finish: ${said.slice(-500)}`);
  for (const { module, code, name, file } of DXBC_MODULES) {
    const words = new Map<string, string>(), { checked } = analyzeWgsl(code);
    for (const [, entry, part] of said.matchAll(new RegExp(`^PART ${module} (\\w+) (\\S+)\\s*$`, "gm"))) words.set(entry!, (words.get(entry!) ?? "") + part!);
    // What was compiled there is what is written here.
    for (const [, entry, length] of said.matchAll(new RegExp(`^STAGE ${module} (\\w+) (\\d+)\\s*$`, "gm"))) {
      if (writeHlsl(checked!, entry!).code.length !== Number(length)) throw new Error(`the translator compiled for Windows writes ${entry} differently`);
    }
    if (words.size !== checked!.entryPoints.length) throw new Error(`${words.size} stages of ${module}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, dxbcSource(code, name, words));
  }
}
