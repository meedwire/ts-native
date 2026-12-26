// WebGPU enums -> Metal enum values. The numbers are MTL* enum raw values.

export function pixelFormat(format: string): number {
  switch (format) {
    case "r8unorm": return 10;
    case "r8uint": return 13;
    case "r8sint": return 14;
    case "r16float": return 25;
    case "rg8unorm": return 30;
    case "r32uint": return 53;
    case "r32sint": return 54;
    case "r32float": return 55;
    case "rg16float": return 65;
    case "rgba8unorm": return 70;
    case "rgba8unorm-srgb": return 71;
    case "rgba8uint": return 73;
    case "rgba8sint": return 74;
    case "bgra8unorm": return 80;
    case "bgra8unorm-srgb": return 81;
    case "rg32float": return 105;
    case "rgba16float": return 115;
    case "rgba32float": return 125;
    case "depth16unorm": return 250;
    case "depth32float": return 252;
    case "stencil8": return 253;
    case "depth32float-stencil8": return 260;
    default: return 0;
  }
}

// Bytes per texel for the color formats above (0 when unknown or compressed).
export function bytesPerTexel(format: string): number {
  switch (format) {
    case "r8unorm":
    case "r8uint":
    case "r8sint":
    case "stencil8": return 1;
    case "r16float":
    case "rg8unorm":
    case "depth16unorm": return 2;
    case "r32uint":
    case "r32sint":
    case "r32float":
    case "rg16float":
    case "rgba8unorm":
    case "rgba8unorm-srgb":
    case "rgba8uint":
    case "rgba8sint":
    case "bgra8unorm":
    case "bgra8unorm-srgb":
    case "depth32float": return 4;
    case "rg32float":
    case "rgba16float": return 8;
    case "rgba32float": return 16;
    default: return 0;
  }
}

export function isDepthFormat(format: string): boolean {
  return format === "depth16unorm" || format === "depth32float" || format === "depth32float-stencil8";
}

export function vertexFormat(format: string): number {
  switch (format) {
    case "uint8x2": return 1;
    case "uint8x4": return 3;
    case "sint8x2": return 4;
    case "sint8x4": return 6;
    case "unorm8x2": return 7;
    case "unorm8x4": return 9;
    case "snorm8x2": return 10;
    case "snorm8x4": return 12;
    case "uint16x2": return 13;
    case "uint16x4": return 15;
    case "sint16x2": return 16;
    case "sint16x4": return 18;
    case "unorm16x2": return 19;
    case "unorm16x4": return 21;
    case "snorm16x2": return 22;
    case "snorm16x4": return 24;
    case "float16x2": return 25;
    case "float16x4": return 27;
    case "float32": return 28;
    case "float32x2": return 29;
    case "float32x3": return 30;
    case "float32x4": return 31;
    case "sint32": return 32;
    case "sint32x2": return 33;
    case "sint32x3": return 34;
    case "sint32x4": return 35;
    case "uint32": return 36;
    case "uint32x2": return 37;
    case "uint32x3": return 38;
    case "uint32x4": return 39;
    case "unorm8x4-bgra": return 42;
    default: return 0;
  }
}

export function blendFactor(f: string): number {
  switch (f) {
    case "zero": return 0;
    case "one": return 1;
    case "src": return 2;
    case "one-minus-src": return 3;
    case "src-alpha": return 4;
    case "one-minus-src-alpha": return 5;
    case "dst": return 6;
    case "one-minus-dst": return 7;
    case "dst-alpha": return 8;
    case "one-minus-dst-alpha": return 9;
    case "src-alpha-saturated": return 10;
    case "constant": return 11;
    case "one-minus-constant": return 12;
    default: return 1;
  }
}

export function blendOperation(op: string): number {
  switch (op) {
    case "subtract": return 1;
    case "reverse-subtract": return 2;
    case "min": return 3;
    case "max": return 4;
    default: return 0;
  }
}

// GPUColorWrite bits (R=1, G=2, B=4, A=8) -> MTLColorWriteMask (A=1, B=2, G=4, R=8).
export function colorWriteMask(mask: number): number {
  let out = 0;
  if ((mask & 1) !== 0) out = out | 8;
  if ((mask & 2) !== 0) out = out | 4;
  if ((mask & 4) !== 0) out = out | 2;
  if ((mask & 8) !== 0) out = out | 1;
  return out;
}

export function primitiveType(topology: string): number {
  switch (topology) {
    case "point-list": return 0;
    case "line-list": return 1;
    case "line-strip": return 2;
    case "triangle-strip": return 4;
    default: return 3;
  }
}

export function textureType(dimension: string, layers: number, sampleCount: number): number {
  if (dimension === "1d") return 0;
  if (dimension === "3d") return 7;
  if (sampleCount > 1) return 4;
  return layers > 1 ? 3 : 2;
}

export function viewTextureType(dimension: string): number {
  switch (dimension) {
    case "1d": return 0;
    case "2d-array": return 3;
    case "cube": return 5;
    case "cube-array": return 6;
    case "3d": return 7;
    default: return 2;
  }
}

export function samplerFilter(f: string): number {
  return f === "linear" ? 1 : 0;
}

export function samplerMipFilter(f: string): number {
  return f === "linear" ? 2 : f === "nearest" ? 1 : 0;
}

export function addressMode(m: string): number {
  switch (m) {
    case "repeat": return 2;
    case "mirror-repeat": return 3;
    default: return 0;
  }
}

export function compareFunction(c: string): number {
  switch (c) {
    case "never": return 0;
    case "less": return 1;
    case "equal": return 2;
    case "less-equal": return 3;
    case "greater": return 4;
    case "not-equal": return 5;
    case "greater-equal": return 6;
    default: return 7;
  }
}

// GPUTextureUsage bits -> MTLTextureUsage.
export function textureUsage(usage: number): number {
  let out = 16; // PixelFormatView: texture views can reinterpret the format
  if ((usage & 4) !== 0) out = out | 1;
  if ((usage & 8) !== 0) out = out | 3;
  if ((usage & 16) !== 0) out = out | 4;
  if ((usage & 1) !== 0) out = out | 1;
  return out;
}
