// A string method or .length on a value typed as string that is undefined at
// run time throws Node's TypeError ("Cannot read properties of undefined
// (reading ...)"); the runtime read it as a string before and crashed (SIGSEGV).
// console.log evaluates every argument before it writes: the label of a call
// that throws is not printed. Checked against Node.
import { console } from "native:console";
import "native:string";
function pick(flag: boolean): string | undefined { return flag ? "abc" : undefined; }
function attempt(label: string, run: () => unknown): void {
  try { console.log(label, run()); } catch (error) { console.log(label, error instanceof TypeError ? "TypeError " + (error as Error).message : "other"); }
}
const s = pick(false);
attempt("length", () => s!.length);
attempt("charCodeAt", () => s!.charCodeAt(0));
attempt("charAt", () => s!.charAt(0));
attempt("slice", () => s!.slice(1));
attempt("indexOf", () => s!.indexOf("a"));
attempt("split", () => s!.split(","));
attempt("toUpperCase", () => s!.toUpperCase());
attempt("startsWith", () => s!.startsWith("a"));
attempt("trim", () => s!.trim());
