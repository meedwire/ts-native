// The Direct3D 12 / DXGI struct sizes and field offsets in layout.ts against the real headers (mingw d3d12.h/dxgi1_4.h
// compiled for x86_64-windows-gnu with `_Static_assert`). Skipped without zig.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as L from "./layout.ts";

const checks: [string, string, number][] = [
  ["sizeof(D3D12_GRAPHICS_PIPELINE_STATE_DESC)", "D3D12_PSO_DESC_SIZE", L.D3D12_PSO_DESC_SIZE],
  ["sizeof(D3D12_RESOURCE_DESC)", "D3D12_RESOURCE_DESC_SIZE", L.D3D12_RESOURCE_DESC_SIZE],
  ["sizeof(D3D12_ROOT_PARAMETER)", "D3D12_ROOT_PARAMETER_SIZE", L.D3D12_ROOT_PARAMETER_SIZE],
  ["sizeof(D3D12_DESCRIPTOR_RANGE)", "D3D12_DESCRIPTOR_RANGE_SIZE", L.D3D12_DESCRIPTOR_RANGE_SIZE],
  ["sizeof(D3D12_SAMPLER_DESC)", "D3D12_SAMPLER_DESC_SIZE", L.D3D12_SAMPLER_DESC_SIZE],
  ["sizeof(D3D12_SHADER_RESOURCE_VIEW_DESC)", "D3D12_SRV_DESC_SIZE", L.D3D12_SRV_DESC_SIZE],
  ["sizeof(DXGI_SWAP_CHAIN_DESC1)", "DXGI_SWAP_CHAIN_DESC1_SIZE", L.DXGI_SWAP_CHAIN_DESC1_SIZE],
  ["offsetof(D3D12_GRAPHICS_PIPELINE_STATE_DESC, VS)", "D3D12_PSO_VS", L.D3D12_PSO_VS],
  ["offsetof(D3D12_GRAPHICS_PIPELINE_STATE_DESC, PS)", "D3D12_PSO_PS", L.D3D12_PSO_PS],
  ["offsetof(D3D12_GRAPHICS_PIPELINE_STATE_DESC, BlendState)", "D3D12_PSO_BLEND_ALPHA_TO_COVERAGE", L.D3D12_PSO_BLEND_ALPHA_TO_COVERAGE],
  ["offsetof(D3D12_GRAPHICS_PIPELINE_STATE_DESC, SampleMask)", "D3D12_PSO_SAMPLE_MASK", L.D3D12_PSO_SAMPLE_MASK],
  ["offsetof(D3D12_GRAPHICS_PIPELINE_STATE_DESC, RasterizerState)", "D3D12_PSO_RASTERIZER", L.D3D12_PSO_RASTERIZER],
  ["offsetof(D3D12_GRAPHICS_PIPELINE_STATE_DESC, DepthStencilState)", "D3D12_PSO_DEPTH_STENCIL", L.D3D12_PSO_DEPTH_STENCIL],
  ["offsetof(D3D12_GRAPHICS_PIPELINE_STATE_DESC, InputLayout)", "D3D12_PSO_INPUT_LAYOUT", L.D3D12_PSO_INPUT_LAYOUT],
  ["offsetof(D3D12_GRAPHICS_PIPELINE_STATE_DESC, PrimitiveTopologyType)", "D3D12_PSO_TOPOLOGY_TYPE", L.D3D12_PSO_TOPOLOGY_TYPE],
  ["offsetof(D3D12_GRAPHICS_PIPELINE_STATE_DESC, NumRenderTargets)", "D3D12_PSO_RENDER_TARGET_COUNT", L.D3D12_PSO_RENDER_TARGET_COUNT],
  ["offsetof(D3D12_GRAPHICS_PIPELINE_STATE_DESC, RTVFormats)", "D3D12_PSO_RTV_FORMATS", L.D3D12_PSO_RTV_FORMATS],
  ["offsetof(D3D12_GRAPHICS_PIPELINE_STATE_DESC, SampleDesc)", "D3D12_PSO_SAMPLE_COUNT", L.D3D12_PSO_SAMPLE_COUNT],
  ["offsetof(D3D12_RESOURCE_DESC, Width)", "D3D12_RESOURCE_DESC_WIDTH", L.D3D12_RESOURCE_DESC_WIDTH],
  ["offsetof(D3D12_RESOURCE_DESC, Format)", "D3D12_RESOURCE_DESC_FORMAT", L.D3D12_RESOURCE_DESC_FORMAT],
  ["offsetof(D3D12_RESOURCE_DESC, Flags)", "D3D12_RESOURCE_DESC_FLAGS", L.D3D12_RESOURCE_DESC_FLAGS],
];

test("layout.ts matches the real Direct3D 12 headers", () => {
  if (spawnSync("zig", ["version"], { encoding: "utf8" }).status !== 0) return;
  const dir = mkdtempSync(join(tmpdir(), "d3d12-layout-"));
  try {
    const lines = ['#define COBJMACROS', '#include <stddef.h>', '#include <d3d12.h>', '#include <dxgi1_4.h>'];
    for (const [expression, name, value] of checks) lines.push(`_Static_assert(${expression} == ${value}, "${name}");`);
    writeFileSync(join(dir, "layout.c"), lines.join("\n") + "\n");
    const run = spawnSync("zig", ["cc", "-target", "x86_64-windows-gnu", "-c", join(dir, "layout.c"), "-o", join(dir, "layout.o")], { encoding: "utf8" });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
