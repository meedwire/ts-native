// Process setup and the few process services tools need before touching the GPU: command line
// arguments and an exit status. On macOS they come from `native:process`.
import process from "native:process";

export const PLATFORM_INIT_DONE = true;

// The n-th command line argument after the program name (empty when absent).
export function toolArgument(index: number): string {
  const value = process.argv[2 + index];
  return value === undefined ? "" : value;
}

// Makes the process exit with status 1 when it finishes.
export function toolFail(): void {
  process.exitCode = 1;
}
