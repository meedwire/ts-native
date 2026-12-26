// WebGPU enumerations to Direct3D 12 / DXGI values.
import type {
  GPUAddressMode,
  GPUBlendFactor,
  GPUBlendOperation,
  GPUCompareFunction,
  GPUPrimitiveTopology,
  GPUTextureFormat,
  GPUVertexFormat,
} from "../api.ts";
import {
  D3D12_BLEND_BLEND_FACTOR,
  D3D12_BLEND_DEST_ALPHA,
  D3D12_BLEND_DEST_COLOR,
  D3D12_BLEND_INV_BLEND_FACTOR,
  D3D12_BLEND_INV_DEST_ALPHA,
  D3D12_BLEND_INV_DEST_COLOR,
  D3D12_BLEND_INV_SRC_ALPHA,
  D3D12_BLEND_INV_SRC_COLOR,
  D3D12_BLEND_ONE,
  D3D12_BLEND_OP_ADD,
  D3D12_BLEND_OP_MAX,
  D3D12_BLEND_OP_MIN,
  D3D12_BLEND_OP_REV_SUBTRACT,
  D3D12_BLEND_OP_SUBTRACT,
  D3D12_BLEND_SRC_ALPHA,
  D3D12_BLEND_SRC_ALPHA_SAT,
  D3D12_BLEND_SRC_COLOR,
  D3D12_BLEND_ZERO,
  D3D12_PRIMITIVE_TOPOLOGY_TYPE_LINE,
  D3D12_PRIMITIVE_TOPOLOGY_TYPE_POINT,
  D3D12_PRIMITIVE_TOPOLOGY_TYPE_TRIANGLE,
  D3D12_TEXTURE_ADDRESS_CLAMP,
  D3D12_TEXTURE_ADDRESS_MIRROR,
  D3D12_TEXTURE_ADDRESS_WRAP,
  D3D_PRIMITIVE_TOPOLOGY_LINELIST,
  D3D_PRIMITIVE_TOPOLOGY_LINESTRIP,
  D3D_PRIMITIVE_TOPOLOGY_POINTLIST,
  D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST,
  D3D_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP,
} from "./layout.ts";

// DXGI_FORMAT of a WebGPU texture format; 0 (DXGI_FORMAT_UNKNOWN) when the backend has none (depth and stencil formats
// are refused: the render pass of this API has no depth attachment).
export function d3TextureFormat(format: GPUTextureFormat): number {
  switch (format) {
    case "r8unorm":
      return 61;
    case "rg8unorm":
      return 49;
    case "rgba8unorm":
      return 28;
    case "rgba8unorm-srgb":
      return 29;
    case "bgra8unorm":
      return 87;
    case "bgra8unorm-srgb":
      return 91;
    case "r8uint":
      return 62;
    case "r8sint":
      return 64;
    case "rgba8uint":
      return 30;
    case "rgba8sint":
      return 32;
    case "r16float":
      return 54;
    case "rg16float":
      return 34;
    case "rgba16float":
      return 10;
    case "r32float":
      return 41;
    case "rg32float":
      return 16;
    case "rgba32float":
      return 2;
    case "r32uint":
      return 42;
    case "r32sint":
      return 43;
    default:
      return 0;
  }
}

export function d3BytesPerTexel(format: GPUTextureFormat): number {
  switch (format) {
    case "r8unorm":
    case "r8uint":
    case "r8sint":
      return 1;
    case "rg8unorm":
    case "r16float":
      return 2;
    case "rgba8unorm":
    case "rgba8unorm-srgb":
    case "bgra8unorm":
    case "bgra8unorm-srgb":
    case "rgba8uint":
    case "rgba8sint":
    case "rg16float":
    case "r32float":
    case "r32uint":
    case "r32sint":
      return 4;
    case "rgba16float":
    case "rg32float":
      return 8;
    case "rgba32float":
      return 16;
    default:
      return 0;
  }
}

// DXGI_FORMAT of a vertex attribute format; 0 when none matches.
export function d3VertexFormat(format: GPUVertexFormat): number {
  switch (format) {
    case "uint8x2":
      return 50;
    case "uint8x4":
      return 30;
    case "sint8x2":
      return 52;
    case "sint8x4":
      return 32;
    case "unorm8x2":
      return 49;
    case "unorm8x4":
      return 28;
    case "snorm8x2":
      return 51;
    case "snorm8x4":
      return 31;
    case "uint16x2":
      return 36;
    case "uint16x4":
      return 12;
    case "sint16x2":
      return 38;
    case "sint16x4":
      return 14;
    case "unorm16x2":
      return 35;
    case "unorm16x4":
      return 11;
    case "snorm16x2":
      return 37;
    case "snorm16x4":
      return 13;
    case "float16x2":
      return 34;
    case "float16x4":
      return 10;
    case "float32":
      return 41;
    case "float32x2":
      return 16;
    case "float32x3":
      return 6;
    case "float32x4":
      return 2;
    case "uint32":
      return 42;
    case "uint32x2":
      return 17;
    case "uint32x3":
      return 7;
    case "uint32x4":
      return 3;
    case "sint32":
      return 43;
    case "sint32x2":
      return 18;
    case "sint32x3":
      return 8;
    case "sint32x4":
      return 4;
    case "unorm8x4-bgra":
      return 87;
    default:
      return 0;
  }
}

// Blend factor; the alpha slot cannot use the *_COLOR factors in Direct3D 12, and WebGPU defines them there as the
// alpha component, so they map to the *_ALPHA ones.
export function d3BlendFactor(factor: GPUBlendFactor, alphaSlot: boolean): number {
  switch (factor) {
    case "zero":
      return D3D12_BLEND_ZERO;
    case "one":
      return D3D12_BLEND_ONE;
    case "src":
      return alphaSlot ? D3D12_BLEND_SRC_ALPHA : D3D12_BLEND_SRC_COLOR;
    case "one-minus-src":
      return alphaSlot ? D3D12_BLEND_INV_SRC_ALPHA : D3D12_BLEND_INV_SRC_COLOR;
    case "src-alpha":
      return D3D12_BLEND_SRC_ALPHA;
    case "one-minus-src-alpha":
      return D3D12_BLEND_INV_SRC_ALPHA;
    case "dst":
      return alphaSlot ? D3D12_BLEND_DEST_ALPHA : D3D12_BLEND_DEST_COLOR;
    case "one-minus-dst":
      return alphaSlot ? D3D12_BLEND_INV_DEST_ALPHA : D3D12_BLEND_INV_DEST_COLOR;
    case "dst-alpha":
      return D3D12_BLEND_DEST_ALPHA;
    case "one-minus-dst-alpha":
      return D3D12_BLEND_INV_DEST_ALPHA;
    case "src-alpha-saturated":
      return D3D12_BLEND_SRC_ALPHA_SAT;
    case "constant":
      return D3D12_BLEND_BLEND_FACTOR;
    case "one-minus-constant":
      return D3D12_BLEND_INV_BLEND_FACTOR;
  }
}

export function d3BlendOperation(operation: GPUBlendOperation): number {
  switch (operation) {
    case "add":
      return D3D12_BLEND_OP_ADD;
    case "subtract":
      return D3D12_BLEND_OP_SUBTRACT;
    case "reverse-subtract":
      return D3D12_BLEND_OP_REV_SUBTRACT;
    case "min":
      return D3D12_BLEND_OP_MIN;
    case "max":
      return D3D12_BLEND_OP_MAX;
  }
}

export function d3CompareFunction(compare: GPUCompareFunction): number {
  switch (compare) {
    case "never":
      return 1;
    case "less":
      return 2;
    case "equal":
      return 3;
    case "less-equal":
      return 4;
    case "greater":
      return 5;
    case "not-equal":
      return 6;
    case "greater-equal":
      return 7;
    case "always":
      return 8;
  }
}

export function d3AddressMode(mode: GPUAddressMode): number {
  switch (mode) {
    case "clamp-to-edge":
      return D3D12_TEXTURE_ADDRESS_CLAMP;
    case "repeat":
      return D3D12_TEXTURE_ADDRESS_WRAP;
    case "mirror-repeat":
      return D3D12_TEXTURE_ADDRESS_MIRROR;
  }
}

// D3D12_PRIMITIVE_TOPOLOGY_TYPE for the pipeline state.
export function d3TopologyType(topology: GPUPrimitiveTopology): number {
  switch (topology) {
    case "point-list":
      return D3D12_PRIMITIVE_TOPOLOGY_TYPE_POINT;
    case "line-list":
    case "line-strip":
      return D3D12_PRIMITIVE_TOPOLOGY_TYPE_LINE;
    case "triangle-list":
    case "triangle-strip":
      return D3D12_PRIMITIVE_TOPOLOGY_TYPE_TRIANGLE;
  }
}

// D3D_PRIMITIVE_TOPOLOGY for the input assembler.
export function d3Topology(topology: GPUPrimitiveTopology): number {
  switch (topology) {
    case "point-list":
      return D3D_PRIMITIVE_TOPOLOGY_POINTLIST;
    case "line-list":
      return D3D_PRIMITIVE_TOPOLOGY_LINELIST;
    case "line-strip":
      return D3D_PRIMITIVE_TOPOLOGY_LINESTRIP;
    case "triangle-list":
      return D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST;
    case "triangle-strip":
      return D3D_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP;
  }
}
