/** The module of Swift of a program: the functions that `bridge.ts` left in C, with the types of Swift. */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isPlain, swiftSymbol } from "./bridge.ts";
import type { Crossing, ExportedFunction, ProgramExports } from "./read.ts";

const NUMBER = { f64: "Double", f32: "Float", i32: "Int32", u32: "UInt32" };
/** What each word of `native:ffi` is in C and in Swift. */
const WORDS: Record<string, [c: string, swift: string]> = {
  i32: ["int32_t", "Int32"], u32: ["uint32_t", "UInt32"], isize: ["intptr_t", "Int"], usize: ["uintptr_t", "UInt"], ptr: ["void * _Nullable", "UnsafeMutableRawPointer?"],
  f64: ["double", "Double"], f32: ["float", "Float"], void: ["void", "Void"],
};
const KEYWORDS = new Set("associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private precedencegroup protocol public rethrows static struct subscript typealias var break case catch continue default defer do else fallthrough for guard if in repeat return throw switch where while Any as await false is nil self Self super throws true try".split(" "));
const named = (name: string): string => KEYWORDS.has(name) ? `\`${name}\`` : name;
const typeOf = ({ shape, nothing }: Crossing): string => `${shape.kind === "number" ? NUMBER[shape.as] : { boolean: "Bool", text: "String", bytes: "[UInt8]", numbers: "[Double]", texts: "[String]" }[shape.kind]}${nothing === undefined ? "" : "?"}`;
/** From the `Double` that comes to the type that the program wrote. */
const numberOf = (shape: Crossing["shape"], from: string, what: string): string => shape.kind === "boolean" ? `${from} != 0` : shape.kind !== "number" || shape.as === "f64" ? from : shape.as === "f32" ? `Float(${from})` : `nativeWhole(${from}, "${what}")`;

const SUPPORT = `
/// What a function of the program that says \`@throws\` threw.
public struct ProgramError: Error, CustomStringConvertible {
  public let message: String
  public var description: String { message }
}

// The first call runs the program, and the program belongs to the thread of that call.
private let nativeHome: pthread_t = {
  if CODE_start() != 0 { Swift.fatalError("MODULE: the program ended with an error before it was ready") }
  return Darwin.pthread_self()
}()
@inline(__always) private func nativeEnter() {
  let owner = nativeHome
  if Darwin.pthread_equal(owner, Darwin.pthread_self()) == 0 { Swift.fatalError("MODULE: a program belongs to the thread that first called it, and this is another one") }
}
private func nativeWhole<T: FixedWidthInteger>(_ number: Double, _ what: String) -> T {
  guard let value = T(exactly: number) else { Swift.fatalError("MODULE.\\(what) answered \\(number), which is not one of \\(T.self)") }
  return value
}

private func nativeLend<R>(_ text: String?, _ use: (UnsafePointer<CChar>?, Int) -> R) -> R {
  guard let text else { return use(nil, -1) }
  let length = text.utf8.count
  return text.withCString { use($0, length) }
}
private func nativeLend<R>(_ bytes: [UInt8]?, _ use: (UnsafePointer<UInt8>?, Int) -> R) -> R {
  guard let bytes else { return use(nil, -1) }
  return bytes.withUnsafeBufferPointer { use($0.baseAddress, $0.count) }
}
private func nativeLend<R>(_ numbers: [Double]?, _ use: (UnsafePointer<Double>?, Int) -> R) -> R {
  guard let numbers else { return use(nil, -1) }
  return numbers.withUnsafeBufferPointer { use($0.baseAddress, $0.count) }
}
private func nativeLend<R>(_ texts: [String]?, _ use: (UnsafePointer<UInt8>?, Int) -> R) -> R {
  guard let texts else { return use(nil, -1) }
  var bytes: [UInt8] = []
  for text in texts {
    withUnsafeBytes(of: UInt32(text.utf8.count).littleEndian) { bytes.append(contentsOf: $0) }
    bytes.append(contentsOf: text.utf8)
    bytes.append(0)
  }
  return bytes.withUnsafeBufferPointer { use($0.baseAddress, texts.count) }
}

private typealias NativeAnswer = CODE_answer
private func nativeText(_ at: UnsafeMutableRawPointer?, _ length: Int32) -> String { String(decoding: UnsafeRawBufferPointer(start: at, count: Int(length)), as: UTF8.self) }
extension CODE_answer {
  fileprivate func check() throws {
    guard let error else { return }
    defer { Darwin.free(error) }
    throw ProgramError(message: nativeText(error, errorLength))
  }
  fileprivate func text() -> String? {
    if length < 0 { return nil }
    defer { Darwin.free(at) }
    return nativeText(at, length)
  }
  fileprivate func bytes() -> [UInt8]? {
    if length < 0 { return nil }
    defer { Darwin.free(at) }
    return [UInt8](UnsafeRawBufferPointer(start: at, count: Int(length)))
  }
  fileprivate func numbers() -> [Double]? {
    if length < 0 { return nil }
    defer { Darwin.free(at) }
    return [Double](UnsafeRawBufferPointer(start: at, count: Int(length) * 8).bindMemory(to: Double.self))
  }
  fileprivate func texts() -> [String]? {
    if length < 0 { return nil }
    defer { Darwin.free(at) }
    var from = 0
    return (0..<length).map { _ in
      let size = at!.loadUnaligned(fromByteOffset: from, as: UInt32.self)
      defer { from += Int(size) + 4 }
      return nativeText(at! + from + 4, Int32(size))
    }
  }
}
`;

function swiftFunction({ name, params, answer, throws, doc }: ExportedFunction): string {
  const isRegister = answer !== undefined && isPlain(answer), hasPlace = throws || answer !== undefined && !isRegister;
  const given: string[] = [], lent: number[] = [];
  params.forEach(({ type }, at) => {
    const { shape } = type, from = `a${at}`;
    if (shape.kind !== "number" && shape.kind !== "boolean") { lent.push(at); given.push(`at${at}`, `length${at}`); return; }
    if (type.nothing !== undefined) given.push(`${from} == nil ? 0 : 1`);
    const value = type.nothing === undefined ? from : `(${from} ?? ${shape.kind === "number" ? "0" : "false"})`;
    given.push(shape.kind === "boolean" ? `${value} ? 1 : 0` : shape.as === "f64" ? value : `Double(${value})`);
  });
  let call = `${swiftSymbol(name)}(${[...given, ...hasPlace ? ["&answer"] : []].join(", ")})`;
  for (const at of lent.reverse()) call = `nativeLend(a${at}) { at${at}, length${at} in ${call} }`;
  const lines = ["nativeEnter()"];
  if (hasPlace) lines.push("var answer = NativeAnswer()");
  lines.push(isRegister ? `let value = ${call}` : call);
  if (throws) lines.push("try answer.check()");
  if (answer !== undefined && isRegister) lines.push(`return ${numberOf(answer.shape, "value", name)}`);
  else if (answer !== undefined) {
    const { shape, nothing } = answer, end = nothing === undefined ? "!" : "";
    lines.push(shape.kind === "number" || shape.kind === "boolean" ? `return answer.numbers().map { ${numberOf(shape, "$0[0]", name)} }` : `return answer.${shape.kind}()${end}`);
  }
  const shown = params.map(({ name, type, isOptional }, at) => `_ ${named(name) === `a${at}` ? "" : `${named(name)} `}a${at}: ${typeOf(type)}${isOptional ? " = nil" : ""}`.replace(/^_ (\S+) (a\d+):/, "_ $2:"));
  const about = [...doc.split("\n").filter((line) => line !== ""), ...params.length === 0 ? [] : [`(${params.map((one) => one.name).join(", ")})`]].map((line) => `/// ${line}\n`).join("");
  return `${about}public func ${named(name)}(${shown.join(", ")})${throws ? " throws" : ""}${answer === undefined ? "" : ` -> ${typeOf(answer)}`} {\n  ${lines.join("\n  ")}\n}\n`;
}

/** The C that Swift reads to call the program, and the Swift that everybody else reads. */
export function writeSwift(module: string, exports: ProgramExports, hasTimers: boolean): { header: string; code: string } {
  const code = `${module}Code`, c = exports.c.filter((one) => [one.answer, ...one.params.map((param) => param.type)].every((word) => WORDS[word] !== undefined));
  const word = (name: string): [c: string, swift: string] => WORDS[name] ?? ["void", "Void"];
  const raw = exports.functions.map(({ name, params, answer, throws }) => {
    const taken = params.flatMap(({ type: { shape, nothing } }) => shape.kind === "number" || shape.kind === "boolean" ? [...nothing === undefined ? [] : ["intptr_t"], shape.kind === "number" ? "double" : "intptr_t"] : ["const void * _Nullable", "intptr_t"]);
    const isRegister = answer !== undefined && isPlain(answer);
    if (throws || answer !== undefined && !isRegister) taken.push(`${code}_answer * _Nonnull`);
    return `${!isRegister ? "void" : answer.shape.kind === "number" ? "double" : "intptr_t"} ${swiftSymbol(name)}(${taken.join(", ") || "void"});`;
  });
  const header = [
    "#include <stdint.h>", `typedef struct { void * _Nullable at; int32_t length; void * _Nullable error; int32_t errorLength; } ${code}_answer;`, `int ${code}_start(void);`,
    ...hasTimers ? ["int32_t ntsc_timer_wait_ready_host(void);"] : [], ...raw,
    ...c.map((one) => `${word(one.answer)[0]} ${one.name}(${one.params.map((param) => word(param.type)[0]).join(", ") || "void"});`), "",
  ].join("\n");
  const shown = c.map(({ name, params, answer }) => `public func ${named(name)}(${params.map((param, at) => `_ a${at}: ${word(param.type)[1]}`).join(", ")})${answer === "void" ? "" : ` -> ${word(answer)[1]}`} {\n  nativeEnter()\n  ${answer === "void" ? "" : "return "}${code}.${name}(${params.map((_, at) => `a${at}`).join(", ")})\n}\n`);
  const missing = exports.missing.map(({ name, why, isFunction }) => `@available(*, unavailable, message: ${JSON.stringify(why)})\npublic ${isFunction ? `func ${named(name)}(_ values: Any...) -> Never { Swift.fatalError() }` : `var ${named(name)}: Never { Swift.fatalError() }`}\n`);
  // The only call that another thread makes: it sleeps until a timer of the program is due.
  const timers = `/// Sleeps until a timer of the program is due, in a thread of whoever calls it. \`nil\` for a program without timers.\npublic let waitForTimer: (@Sendable () -> Int32)? = ${hasTimers ? "{ ntsc_timer_wait_ready_host() }" : "nil"}\n`;
  return { header, code: [`// Written by ts-native from what the program exports.`, "import Darwin", `@_implementationOnly import ${code}`, SUPPORT.replaceAll("MODULE", module).replaceAll("CODE", code), timers, ...exports.functions.map(swiftFunction), ...shown, ...missing].join("\n") };
}

/**
 * What goes beside the library, for `import <module>`, and what the library is linked with. The compiler of Swift works while whoever asked does
 * something else: `made` ends with what is wrong, or with nothing.
 */
export function buildSwift(params: { module: string; exports: ProgramExports; hasTimers: boolean; folder: string; library: string; sdk: string; target: string }): { link: string[]; made: Promise<string | undefined> } {
  const { module, folder, sdk, target } = params, { header, code } = writeSwift(module, params.exports, params.hasTimers);
  const place = join(folder, `${module}.build`), object = join(place, `${module}.o`), source = join(place, `${module}.swift`), shown = join(folder, `${module}.swiftmodule`);
  const find = (name: string): string => spawnSync("xcrun", ["--sdk", sdk, name === "" ? "--show-sdk-path" : "--find", ...name === "" ? [] : [name]], { encoding: "utf8" }).stdout.trim();
  const swiftc = find("swiftc"), sdkPath = find("");
  const files: [string, string][] = [[source, code], [join(place, `${module}Code.h`), header], [join(place, "module.modulemap"), `module ${module}Code { header "${module}Code.h" export * }\n`], [join(place, "made-by"), `${swiftc}\n${sdkPath}\n${target}\n`]];
  let made: Promise<string | undefined> = Promise.resolve(undefined);
  // A module that says the same is not written again: whoever is built with it need not be either.
  if (!existsSync(object) || !existsSync(shown) || files.some(([path, text]) => !existsSync(path) || readFileSync(path, "utf8") !== text)) {
    rmSync(place, { recursive: true, force: true });
    mkdirSync(place, { recursive: true });
    for (const [path, text] of files) writeFileSync(path, text);
    made = run(swiftc, ["-parse-as-library", "-O", "-wmo", "-enable-library-evolution", "-swift-version", "5", "-module-name", module, "-target", target, "-sdk", sdkPath, "-I", place, "-emit-object", "-o", object, "-emit-module", "-emit-module-path", shown, source]).then((said) => {
      if (said === undefined) return undefined;
      rmSync(object, { force: true });
      return `the module of Swift does not compile\n${said}`.trimEnd();
    });
  }
  return { made, link: [object, `-L${join(sdkPath, "usr/lib/swift")}`, `-L${join(swiftc, "../../lib/swift", sdk)}`, `-Wl,-alias,_main,_${module}Code_start`, `-Wl,-install_name,@rpath/${params.library}`] };
}

/** What the tool said when it did not work. */
function run(tool: string, args: readonly string[]): Promise<string | undefined> {
  return new Promise((done) => {
    const running = spawn(tool, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", errors = "";
    running.stdout.on("data", (text) => { out += String(text); });
    running.stderr.on("data", (text) => { errors += String(text); });
    running.once("error", (error) => { done(error.message); });
    running.once("close", (status) => { done(status === 0 ? undefined : errors || out); });
  });
}
