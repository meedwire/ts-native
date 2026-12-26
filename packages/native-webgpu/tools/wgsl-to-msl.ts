// Development tool: the WGSL translator compiled by ntsc. Takes the WGSL source
// text as argv[2] and prints the MSL (or the diagnostics). Used to check that the
// translator behaves the same compiled by ntsc as it does under Bun.
import process from "native:process";
import { console } from "native:console";
import "native:string";
import { analyzeWgsl, formatDiagnostic } from "../src/wgsl/index.ts";
import { writeMsl } from "../src/wgsl/msl.ts";

const source = process.argv[2];
const analysis = analyzeWgsl(source);
if (!analysis.ok) {
  for (let i = 0; i < analysis.diagnostics.length; i++) console.log("WGSL_ERROR " + formatDiagnostic(analysis.diagnostics[i]!));
  process.exitCode = 1;
} else {
  const result = writeMsl(analysis.checked!);
  if (!result.ok) {
    for (let i = 0; i < result.diagnostics.length; i++) console.log("MSL_WRITE_ERROR " + formatDiagnostic(result.diagnostics[i]!));
    process.exitCode = 1;
  } else {
    console.log(result.code);
  }
}
