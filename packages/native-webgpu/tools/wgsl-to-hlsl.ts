// Development tool: the HLSL writer compiled by ntsc. Takes the WGSL source (argv[2]) and an entry point name
// (argv[3]) and prints the HLSL (or the diagnostics). Used to check that the writer produces the same text
// compiled by ntsc as it does under Bun.
import process from "native:process";
import { console } from "native:console";
import "native:string";
import { analyzeWgsl, formatDiagnostic } from "../src/wgsl/index.ts";
import { writeHlsl } from "../src/wgsl/hlsl.ts";

const analysis = analyzeWgsl(process.argv[2] ?? "");
const checked = analysis.checked;
if (!analysis.ok || checked === null) {
  for (let i = 0; i < analysis.diagnostics.length; i++) {
    const d = analysis.diagnostics[i];
    if (d !== undefined) console.log("WGSL_ERROR " + formatDiagnostic(d));
  }
  process.exitCode = 1;
} else {
  const result = writeHlsl(checked, process.argv[3] ?? "");
  if (!result.ok) {
    for (let i = 0; i < result.diagnostics.length; i++) {
      const d = result.diagnostics[i];
      if (d !== undefined) console.log("HLSL_WRITE_ERROR " + formatDiagnostic(d));
    }
    process.exitCode = 1;
  } else {
    console.log(result.code);
  }
}
