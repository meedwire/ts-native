/** The object of Kotlin of a program: the functions that `bridge.ts` left for Java, with the types of Kotlin. */
import { compileKotlin } from "../android/index.ts";
import { isPlain } from "./bridge.ts";
import type { Crossing, ExportedFunction, ProgramExports } from "./read.ts";

const KEYWORDS = new Set("as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while".split(" "));
const named = (name: string): string => KEYWORDS.has(name) || name.includes("$") ? `\`${name}\`` : name;
const NUMBER = { f64: "Double", f32: "Float", i32: "Int", u32: "UInt" };
const typeOf = ({ shape, nothing }: Crossing): string => `${shape.kind === "number" ? NUMBER[shape.as] : { boolean: "Boolean", text: "String", bytes: "ByteArray", numbers: "DoubleArray", texts: "List<String>" }[shape.kind]}${nothing === undefined ? "" : "?"}`;
/** What goes through JNI. */
const rawOf = ({ shape, nothing }: Crossing): string => `${{ number: "DoubleArray", boolean: "DoubleArray", text: "String", bytes: "ByteArray", numbers: "DoubleArray", texts: "Array<String>" }[shape.kind]}${nothing === undefined ? "" : "?"}`;
const numberOf = (shape: Crossing["shape"], from: string, what: string): string => shape.kind === "boolean" ? `${from} != 0.0` : shape.kind !== "number" || shape.as === "f64" ? from : shape.as === "f32" ? `${from}.toFloat()` : `whole${NUMBER[shape.as]}(${from}, "${what}")`;

function kotlinFunction({ name, params, answer, doc }: ExportedFunction): string {
  const taken: string[] = [], given: string[] = [];
  params.forEach(({ type }, at) => {
    const { shape, nothing } = type, from = `a${at}`;
    if (shape.kind !== "number" && shape.kind !== "boolean") {
      taken.push(`${from}: ${rawOf(type)}`);
      given.push(shape.kind === "texts" ? `${from}${nothing === undefined ? "" : "?"}.toTypedArray()` : from);
      return;
    }
    if (nothing !== undefined) { taken.push(`is${at}: Long`); given.push(`if (${from} == null) 0L else 1L`); }
    taken.push(`${from}: ${shape.kind === "number" ? "Double" : "Long"}`);
    const value = nothing === undefined ? from : `(${from} ?: ${shape.kind === "boolean" ? "false" : { f64: "0.0", f32: "0f", i32: "0", u32: "0u" }[shape.as]})`;
    given.push(shape.kind === "boolean" ? `if (${value}) 1L else 0L` : shape.as === "f64" ? value : `${value}.toDouble()`);
  });
  const isRegister = answer !== undefined && isPlain(answer), call = `${name}0(${given.join(", ")})`;
  const raw = answer === undefined ? "" : `: ${isRegister ? answer.shape.kind === "boolean" ? "Long" : "Double" : rawOf(answer)}`;
  let body = `return ${call}`;
  if (answer === undefined) body = call;
  else if (isRegister) body = answer.shape.kind === "boolean" ? `return ${call} != 0L` : `return ${numberOf(answer.shape, call, name)}`;
  else if (answer.shape.kind === "number" || answer.shape.kind === "boolean") body = `return ${call}?.let { ${numberOf(answer.shape, "it[0]", name)} }`;
  else if (answer.shape.kind === "texts") body = `return ${call}${answer.nothing === undefined ? "" : "?"}.asList()`;
  const shown = params.map(({ name: param, type, isOptional }) => `${named(param)}: ${typeOf(type)}${isOptional ? " = null" : ""}`);
  const about = doc === "" ? "" : `  /** ${doc.replaceAll("*/", "* /").split("\n").join("\n   * ")} */\n`;
  const names = params.map(({ name: param }, at) => named(param) === `a${at}` ? "" : `val a${at} = ${named(param)}; `).join("");
  return `${about}  fun ${named(name)}(${shown.join(", ")})${answer === undefined ? "" : `: ${typeOf(answer)}`} { enter(); ${names}${body} }\n  @JvmStatic private external fun ${name}0(${taken.join(", ")})${raw}\n`;
}

/** `library` is the name that `System.loadLibrary` takes. */
export function writeKotlin(module: string, exports: ProgramExports, library: string): string {
  const at = module.lastIndexOf("."), name = module.slice(at + 1);
  const missing = exports.missing.map(({ name, why, isFunction }) => `  @Deprecated(${JSON.stringify(why).replaceAll("$", "\\$")}, level = DeprecationLevel.ERROR)\n  ${isFunction ? `fun ${named(name)}(vararg values: Any?): Nothing = error("")` : `val ${named(name)}: Nothing get() = error("")`}\n`);
  return `// Written by ts-native from what the program exports.
${at < 0 ? "" : `package ${module.slice(0, at)}\n`}
/** The first use runs the program, and the program belongs to the thread of that use. */
object ${name} {
  private val home: Thread = Thread.currentThread()
  init { System.loadLibrary(${JSON.stringify(library)}) }
  private fun enter() { check(Thread.currentThread() === home) { "${name}: a program belongs to the thread that first called it, and this is another one" } }
  private fun wholeInt(number: Double, what: String): Int { check(number == number.toInt().toDouble()) { "${name}.$what answered $number, which is not an Int" }; return number.toInt() }
  private fun wholeUInt(number: Double, what: String): UInt { check(number == number.toUInt().toDouble()) { "${name}.$what answered $number, which is not an UInt" }; return number.toUInt() }

${[...exports.functions.map(kotlinFunction), ...missing].join("")}}
`;
}

/** The `.jar` with the object, to go in the app beside the library. */
export function buildKotlin(params: { module: string; exports: ProgramExports; library: string }): string {
  const name = params.module.slice(params.module.lastIndexOf(".") + 1);
  return compileKotlin(`${name}.kt`, writeKotlin(params.module, params.exports, params.library));
}
