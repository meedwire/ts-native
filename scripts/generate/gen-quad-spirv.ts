// bun scripts/generate/gen-quad-spirv.ts: writes packages/ts-native-ui-gpu/src/generated/quad-spirv.ts and filter-spirv.ts, the two modules of
// `quad-shader.ts` as the Vulkan backend takes them. `quad-spirv.test.ts` fails when it is not what the shader says now.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { analyzeWgsl } from "../../packages/native-webgpu/src/wgsl/index.ts";
import { writeSpirv } from "../../packages/native-webgpu/src/wgsl/spirv.ts";
import type { EntryPointInfo } from "../../packages/native-webgpu/src/wgsl/reflect.ts";
import type { Type } from "../../packages/native-webgpu/src/wgsl/types.ts";
import { FILTER_WGSL, QUAD_WGSL } from "../../packages/ts-native-ui-gpu/src/quad-shader.ts";

export const QUAD_SPIRV_FILE = resolve(import.meta.dir, "../../packages/ts-native-ui-gpu/src/generated/quad-spirv.ts");
export const FILTER_SPIRV_FILE = resolve(import.meta.dir, "../../packages/ts-native-ui-gpu/src/generated/filter-spirv.ts");
// The backend reads the type of a texture and nothing of the type of a buffer.
function short(type: Type): Type { return type.kind === "struct" || type.kind === "array" ? { kind: "scalar", scalar: "f32" } : type; }

export function shortInfo(entry: EntryPointInfo): EntryPointInfo {
  return {
    ...entry,
    inputs: entry.inputs.map((io) => ({ ...io, type: short(io.type) })),
    outputs: entry.outputs.map((io) => ({ ...io, type: short(io.type) })),
    resources: entry.resources.map((resource) => ({ ...resource, type: short(resource.type) })),
  };
}

export const quadSpirvSource = (): string => spirvSource(QUAD_WGSL, "QUAD_STAGES");
export const filterSpirvSource = (): string => spirvSource(FILTER_WGSL, "FILTER_STAGES");
function spirvSource(code: string, name: string): string {
  const { checked } = analyzeWgsl(code);
  if (checked === null) throw new Error("a shader does not compile: " + name);
  const stages = checked.entryPoints.map((entry) => {
    const { entryPoint, words, diagnostics } = writeSpirv(checked, entry.name);
    if (entryPoint === null) throw new Error(JSON.stringify(diagnostics));
    return `  {\n    info: ${JSON.stringify(shortInfo(entryPoint))},\n    words: "${Buffer.from(new Uint32Array(words).buffer).toString("base64").replaceAll("=", "")}",\n  },`;
  });
  return `// Written by scripts/generate/gen-quad-spirv.ts.\nimport type { ReadyStage } from "@meedwire/native-webgpu/ready-shader";\n\nexport const ${name}: ReadyStage[] = [\n${stages.join("\n")}\n];\n`;
}
if (import.meta.main) {
  mkdirSync(dirname(QUAD_SPIRV_FILE), { recursive: true });
  writeFileSync(QUAD_SPIRV_FILE, quadSpirvSource());
  writeFileSync(FILTER_SPIRV_FILE, filterSpirvSource());
}
