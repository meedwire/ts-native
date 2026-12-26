/**
 * The side of the program of each exported function: a function of C that takes whole registers, calls the one of the
 * program and leaves the answer. It is a module of TypeScript like any other, for the checker and for the emitter.
 */
import { resolve } from "node:path";
import type { Crossing, ExportedFunction } from "./read.ts";

const MEMORY = resolve(import.meta.dir, "runtime/memory.ts"), JAVA = resolve(import.meta.dir, "../android/runtime/android.ts");
const NAMES: Record<Exclude<Crossing["shape"]["kind"], "number" | "boolean">, string> = { text: "Text", bytes: "Bytes", numbers: "Numbers", texts: "Texts" };

/** Whether the answer comes in a register, and not in memory. */
export const isPlain = (type: Crossing): boolean => (type.shape.kind === "number" || type.shape.kind === "boolean") && type.nothing === undefined;
const plainIn = (type: Crossing, from: string): string => type.shape.kind === "boolean" ? `${from} !== 0` : from;
const orNothing = (type: Crossing, isNothing: string, value: string): string => type.nothing === undefined ? value : `${isNothing} ? ${type.nothing} : ${value}`;

/** The name in C of the function that calls `name`. */
export const swiftSymbol = (name: string): string => `ntsc_export_${name}`;
export const javaSymbol = (owner: string, name: string): string => `Java_${`${owner}.${name}`.replaceAll("_", "_1").replaceAll(".", "_").replaceAll("$", "_00024")}0`;

/** What each function says to the one that is written for it. */
function swiftFunction({ name, params, answer, throws }: ExportedFunction): string {
  const taken: string[] = [], given: string[] = [];
  params.forEach(({ type }, at) => {
    const { shape } = type;
    if (shape.kind === "number" || shape.kind === "boolean") {
      if (type.nothing !== undefined) taken.push(`is${at}: isize`);
      taken.push(`a${at}: ${shape.kind === "number" ? "f64" : "isize"}`);
      given.push(orNothing(type, `is${at} === 0`, plainIn(type, `a${at}`)));
    } else {
      taken.push(`a${at}: ptr`, `length${at}: isize`);
      given.push(orNothing(type, `length${at} < 0`, `lent${NAMES[shape.kind]}In(a${at}, length${at})`));
    }
  });
  const call = `program_${name}(${given.join(", ")})`, isRegister = answer !== undefined && isPlain(answer);
  let body = `${call};`;
  if (answer !== undefined && isRegister) body = `return ${call}${answer.shape.kind === "boolean" ? " ? 1 : 0" : ""};`;
  else if (answer !== undefined) {
    const { shape } = answer, value = shape.kind === "number" ? "lentNumbersOut(answer, [value]);" : shape.kind === "boolean" ? "lentNumbersOut(answer, [value ? 1 : 0]);" : `lent${NAMES[shape.kind]}Out(answer, value);`;
    body = `const value = ${call}; ${answer.nothing === undefined ? value : `if (value === ${answer.nothing}) lentNothingOut(answer); else ${value}`}`;
  }
  if (throws) body = `try { ${body} } catch (error) { lentErrorOut(answer, error instanceof Error ? error.message : String(error)); ${isRegister ? "return 0; " : ""}}`;
  if (throws || answer !== undefined && !isRegister) taken.push("answer: ptr");
  const symbol = swiftSymbol(name);
  return `function ${symbol}(${taken.join(", ")}): ${!isRegister ? "void" : answer?.shape.kind === "number" ? "f64" : "isize"} { ${body} }\nabi.c(${symbol});\n`;
}

function javaFunction(owner: string, { name, params, answer }: ExportedFunction): string {
  const taken = ["env: ptr", "_self: ptr"], given: string[] = [];
  params.forEach(({ type }, at) => {
    const { shape } = type;
    if (shape.kind === "number" || shape.kind === "boolean") {
      if (type.nothing !== undefined) taken.push(`is${at}: isize`);
      taken.push(`a${at}: ${shape.kind === "number" ? "f64" : "isize"}`);
      given.push(orNothing(type, `is${at} === 0`, plainIn(type, `a${at}`)));
      return;
    }
    taken.push(`a${at}: ptr`);
    const more = shape.kind === "numbers" ? `, "D"` : "";
    given.push(orNothing(type, `androidIsNothing(a${at})`, `android${NAMES[shape.kind]}Out(env, a${at}${more})`));
  });
  const call = `program_${name}(${given.join(", ")})`, isRegister = answer !== undefined && isPlain(answer);
  let body = `${call};`;
  if (answer !== undefined && isRegister) body = `return ${call}${answer.shape.kind === "boolean" ? " ? 1 : 0" : ""};`;
  else if (answer !== undefined) {
    const { shape } = answer, write = (one: string): string => `androidNumbersIn(env, [${one}], "D")`;
    const value = shape.kind === "number" ? write("value") : shape.kind === "boolean" ? write("value ? 1 : 0") : shape.kind === "numbers" ? `androidNumbersIn(env, value, "D")`
      : `android${NAMES[shape.kind]}In(env, value)`;
    body = `const value = ${call}; return ${orNothing(answer, `value === ${answer.nothing}`, value).replace(`? ${answer.nothing} :`, "? 0 :")};`;
  }
  const symbol = javaSymbol(owner, name);
  return `function ${symbol}(${taken.join(", ")}): ${answer === undefined ? "void" : !isRegister ? "ptr" : answer.shape.kind === "number" ? "f64" : "isize"} {
  try { ${body} } catch (error) { androidThrow(env, error instanceof Error ? error.message : String(error));${answer === undefined ? "" : " return 0;"} }
}
abi.c(${symbol});
`;
}

/** `owner` is the object of Kotlin, with its package; without one the module is for Swift. */
export function writeBridge(entry: string, functions: readonly ExportedFunction[], owner: string | undefined): string {
  const body = functions.map((one) => owner === undefined ? swiftFunction(one) : javaFunction(owner, one)).join("");
  const helpers = [...new Set(body.match(owner === undefined ? /\blent\w+/g : /\bandroid[A-Z]\w*/g) ?? [])].sort();
  return [
    `import "native:string";`, `import { abi } from "native:ffi";`, `import type { f64, isize, ptr } from "native:ffi";`,
    helpers.length === 0 ? "" : `import { ${helpers.join(", ")} } from ${JSON.stringify(owner === undefined ? MEMORY : JAVA)};`,
    `import { ${functions.map(({ name }) => `${name} as program_${name}`).join(", ")} } from ${JSON.stringify(entry)};`, body,
  ].join("\n");
}
