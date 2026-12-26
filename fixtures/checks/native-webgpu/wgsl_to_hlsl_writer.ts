// The WGSL -> HLSL (Shader Model 5.1, Direct3D 12) writer of packages/native-webgpu, compiled by ntsc and run:
// stage wrapper with semantics, resource registers by group/binding, uniform struct layout (padding), matrix
// product order and the refusal of what HLSL cannot express. The D3DCompile verdict on the PC is in
// documentation/reference/WEBGPU_BACKEND.md.
import { console } from "native:console";
import "native:string";
import { analyzeWgsl } from "../../../packages/native-webgpu/src/wgsl/index.ts";
import { writeHlsl } from "../../../packages/native-webgpu/src/wgsl/hlsl.ts";

const SOURCE =
  "struct U { a: f32, b: vec2f, m: mat3x3f };\n" +
  "@group(1) @binding(2) var<uniform> u: U;\n" +
  "@group(0) @binding(0) var tex: texture_2d<f32>;\n" +
  "@group(0) @binding(1) var smp: sampler;\n" +
  "struct VsOut { @builtin(position) position: vec4f, @location(0) uv: vec2f };\n" +
  "@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) pos: vec2f) -> VsOut {\n" +
  "  var o: VsOut;\n" +
  "  o.position = vec4f(pos * u.a, f32(vi), 1.0);\n" +
  "  o.uv = u.b;\n" +
  "  return o;\n" +
  "}\n" +
  "@fragment fn fs(in: VsOut) -> @location(0) vec4f {\n" +
  "  if (in.uv.x < 0.0) { discard; }\n" +
  "  return textureSample(tex, smp, in.uv) * vec4f(u.m * vec3f(in.uv, 1.0), 1.0);\n" +
  "}\n";

function has(code: string, text: string): string {
  return code.indexOf(text) >= 0 ? "yes" : "no";
}

const analysis = analyzeWgsl(SOURCE);
const checked = analysis.checked;
if (checked === null || !analysis.ok) {
  console.log("HLSL_FIXTURE_REJECTED");
} else {
  const vs = writeHlsl(checked, "vs");
  const fs = writeHlsl(checked, "fs");
  console.log("HLSL_PROFILES " + vs.profile + " " + fs.profile);
  console.log("HLSL_VS_SEMANTICS " + has(vs.code, "SV_VertexID") + " " + has(vs.code, "TEXCOORD0") + " " + has(vs.code, "SV_Position"));
  console.log("HLSL_UNIFORM_REGISTER " + has(vs.code, "ConstantBuffer<U> u : register(b2, space1);"));
  console.log("HLSL_UNIFORM_PADDING " + has(vs.code, "float a;") + " " + has(vs.code, "float ntwg_pad0;") + " " + has(vs.code, "float2 b;") + " " + has(vs.code, "row_major float3x3 m;"));
  console.log("HLSL_TEXTURE_REGISTERS " + has(fs.code, "Texture2D<float4> tex : register(t0, space0);") + " " + has(fs.code, "SamplerState smp : register(s1, space0);"));
  console.log("HLSL_SAMPLE " + has(fs.code, "tex.Sample(smp, ") + " " + has(vs.code, "Sample("));
  console.log("HLSL_MATRIX_MUL " + has(fs.code, "mul(float3(in_.uv, 1.0), u.m)"));
  console.log("HLSL_DISCARD " + has(fs.code, "clip(-1.0);"));
  console.log("HLSL_TARGET " + has(fs.code, "SV_Target0"));
  const bad = analyzeWgsl("var<private> n: i32 = 0;\nfn bump() -> bool { n += 1; return n > 0; }\n@fragment fn fs(@location(0) x: f32) -> @location(0) vec4f { var r = 0.0; if (x > 1.0 && bump()) { r = 1.0; } return vec4f(r); }\n");
  const badChecked = bad.checked;
  if (badChecked !== null) {
    const refused = writeHlsl(badChecked, "fs");
    console.log("HLSL_REFUSES_SHORT_CIRCUIT " + (refused.ok ? "no" : "yes"));
  }
  console.log("HLSL_FIXTURE_DONE");
}
