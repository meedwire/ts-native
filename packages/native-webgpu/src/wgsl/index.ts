import { isSyntaxError } from "./diagnostic.ts";
import type { Diagnostic } from "./diagnostic.ts";
import { checkModule } from "./check.ts";
import type { CheckedModule } from "./check.ts";
import { parseWgsl } from "./parser.ts";

export type { Diagnostic } from "./diagnostic.ts";
export { formatDiagnostic } from "./diagnostic.ts";
export type { CheckedModule } from "./check.ts";
export { parseWgsl } from "./parser.ts";
export { checkModule } from "./check.ts";

export interface Analysis {
  // null when the source did not parse.
  checked: CheckedModule | null;
  diagnostics: Diagnostic[];
  ok: boolean;
}

export function analyzeWgsl(source: string): Analysis {
  try {
    const ast = parseWgsl(source);
    const checked = checkModule(ast);
    let ok = true;
    for (let i = 0; i < checked.diagnostics.length; i++) {
      if (checked.diagnostics[i]!.severity === "error") ok = false;
    }
    return { checked, diagnostics: checked.diagnostics, ok };
  } catch (e) {
    if (isSyntaxError(e)) {
      return {
        checked: null,
        diagnostics: [{ severity: "error", message: e.message, line: e.line, col: e.col }],
        ok: false,
      };
    }
    throw e;
  }
}
