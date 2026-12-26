// Development tool: the SPIR-V writer compiled by ntsc. Takes the WGSL source (argv[2]) and an entry point name
// (argv[3]) and prints the module as one hex word per line (or the diagnostics). Used to check that the writer
// produces the same words compiled by ntsc as it does under Bun.
import process from "native:process";
import { console } from "native:console";
import "native:string";
import { analyzeWgsl, formatDiagnostic } from "../src/wgsl/index.ts";
import { writeSpirv } from "../src/wgsl/spirv.ts";

const HEX = "0123456789abcdef";

function hex8(v: number): string {
  let s = "";
  let rest = v;
  for (let i = 0; i < 8; i++) {
    s = HEX.charAt(rest % 16) + s;
    rest = Math.floor(rest / 16);
  }
  return s;
}

const analysis = analyzeWgsl(process.argv[2]);
if (!analysis.ok) {
  for (let i = 0; i < analysis.diagnostics.length; i++) console.log("WGSL_ERROR " + formatDiagnostic(analysis.diagnostics[i]!));
  process.exitCode = 1;
} else {
  const result = writeSpirv(analysis.checked!, process.argv[3]);
  if (!result.ok) {
    for (let i = 0; i < result.diagnostics.length; i++) console.log("SPIRV_WRITE_ERROR " + formatDiagnostic(result.diagnostics[i]!));
    process.exitCode = 1;
  } else {
    for (let i = 0; i < result.words.length; i++) console.log(hex8(result.words[i]!));
  }
}
