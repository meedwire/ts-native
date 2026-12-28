// The stages of the two modules of the renderer as the compiler of Direct3D leaves them, in base64, without the names it keeps for debugging.
// Windows only: run by `scripts/generate/gen-quad-dxbc.ts`, which writes them into the library.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import "native:string";
import { d3CompileHlsl } from "@meedwire/native-webgpu/d3d12/device";
import { win32PagesAlloc } from "@meedwire/native-win32/memory";
import { analyzeWgsl } from "@meedwire/native-webgpu/wgsl";
import { writeHlsl } from "@meedwire/native-webgpu/wgsl/hlsl";
import { FILTER_WGSL, QUAD_WGSL } from "../src/quad-shader.ts";

const stripShader = foreign.lib("d3dcompiler_47").fn<(from: ptr, bytes: usize, what: u32, out: ptr) => i32>("D3DStripShader");
const blobCall = foreign.table("vtable", { receiver: 0 });
const blobAddress = blobCall.fn<(self: ptr) => ptr>(3);
const blobBytes = blobCall.fn<(self: ptr) => usize>(4);
// Reflection, debugging and tests.
const STRIP = 7, LINE = 3000;
const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function printStage(module: string, entry: string, address: number, bytes: number): void {
  for (let from = 0; from < bytes; from += LINE) {
    const parts: string[] = [];
    for (let i = from; i < Math.min(from + LINE, bytes); i += 3) {
      const left = bytes - i, group = mem.readU8(address, i) << 16 | (left > 1 ? mem.readU8(address, i + 1) << 8 : 0) | (left > 2 ? mem.readU8(address, i + 2) : 0);
      parts.push(DIGITS.charAt(group >> 18) + DIGITS.charAt(group >> 12 & 63) + (left > 1 ? DIGITS.charAt(group >> 6 & 63) : "") + (left > 2 ? DIGITS.charAt(group & 63) : ""));
    }
    console.log("PART " + module + " " + entry + " " + parts.join(""));
  }
}
const out = win32PagesAlloc(4096);
function compileModule(module: string, source: string): void {
  const { checked } = analyzeWgsl(source);
  if (checked === null) return;
  for (const one of checked.entryPoints) {
    const { code, profile } = writeHlsl(checked, one.name), whole = d3CompileHlsl(code, one.name, profile, module);
    if (stripShader(blobAddress(whole), blobBytes(whole), STRIP, out) < 0) return;
    const blob = mem.readUsize(out, 0);
    console.log("STAGE " + module + " " + one.name + " " + code.length);
    printStage(module, one.name, mem.addr(blobAddress(blob)), blobBytes(blob));
  }
}
compileModule("quad", QUAD_WGSL);
compileModule("filter", FILTER_WGSL);
console.log("DONE");
