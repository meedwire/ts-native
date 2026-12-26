// process.emitWarning as Node's lib/internal/process/warning.js: an Error named
// after the type, with code and detail, emitted as 'warning' on the next tick
// (after the synchronous code), from a string, an options object or an Error;
// the type errors. The default listener's stderr line is not compared (it has
// the pid). Compared with Node.
import process from "native:process";
import { console } from "native:console";

const lines: string[] = [];
process.on("warning", (warning: Error): void => {
  const code = (warning as Error & { code?: string }).code;
  const detail = (warning as Error & { detail?: string }).detail;
  lines.push("warning " + warning.name + " " + code + " " + warning.message + " " + detail + " " + (warning instanceof Error));
});

process.emitWarning("plain");
process.emitWarning("typed", "CustomWarning", "CODE1");
process.emitWarning("with options", { type: "OptionsWarning", code: "CODE2", detail: "more" });
process.emitWarning(new Error("from an error"));
process.emitWarning("deprecated", "DeprecationWarning", "DEP0001");
lines.push("after the synchronous calls");

function failure(run: () => void): string {
  try {
    run();
    return "no error";
  } catch (error) {
    if (error instanceof Error) return (error as Error & { code?: string }).code + " " + error.message;
    return "not an Error";
  }
}
// @ts-expect-error: invalid on purpose.
lines.push("bad warning: " + failure((): void => { process.emitWarning(42); }));
// @ts-expect-error: invalid on purpose.
lines.push("bad type: " + failure((): void => { process.emitWarning("x", 42); }));

process.on("exit", (): void => {
  let index = 0;
  while (index < lines.length) {
    console.log(lines[index]!);
    index += 1;
  }
});
