// Diagnostics shared by every WGSL stage. Positions are 1-based (line, column).

export interface Pos {
  line: number;
  col: number;
}

export interface Diagnostic {
  severity: "error" | "warning";
  message: string;
  line: number;
  col: number;
}

// Thrown by the lexer and parser, which stop at the first error. The checker
// accumulates diagnostics instead.
export interface WgslSyntaxError {
  wgslSyntaxError: true;
  message: string;
  line: number;
  col: number;
}

export function syntaxError(pos: Pos, message: string): WgslSyntaxError {
  return { wgslSyntaxError: true, message, line: pos.line, col: pos.col };
}

export function isSyntaxError(value: unknown): value is WgslSyntaxError {
  return typeof value === "object" && value !== null && "wgslSyntaxError" in value && value.wgslSyntaxError === true;
}

export function formatDiagnostic(d: Diagnostic): string {
  return `${d.line}:${d.col}: ${d.severity}: ${d.message}`;
}
