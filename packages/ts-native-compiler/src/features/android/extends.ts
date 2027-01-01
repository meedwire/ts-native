/**
 * `android:extends/<class>`: a class of the program below a class of Java that only the system makes, as `android.app.job.JobService`. Java wants a
 * class of its own, by name, in the manifest, so this writes one, whose methods are what the program gives. The abstract ones are always there, and
 * any other is asked for in the import: `android:extends/android.app.Service+onStartCommand+onTimeout/2`, with the count of what it takes where the
 * name alone does not say which.
 *
 *   import { JobServiceCalls, JobServiceOfProgram } from "android:extends/android.app.job.JobService";
 *   JobServiceOfProgram.answer(JobServiceCalls.implement({ onStartJob: (service, job) => true, onStopJob: () => false }));
 *
 * Its name in the manifest is `dev.nativets.extended.JobServiceOfProgram`. `answer` is called while the modules of the program run.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { kept } from "../../pipeline/cache-root.ts";
import { ACCESS, answerOf, parameters, type JavaMethod } from "./class-file.ts";
import type { JavaLibrary } from "./sdk.ts";

export const EXTENDS = "extends/", EXTENDED_PACKAGE = "dev.nativets.extended";
const FINAL = 0x10;
const SIMPLE: Record<string, string> = { Z: "Boolean", B: "Byte", S: "Short", C: "Char", I: "Int", J: "Long", F: "Float", D: "Double" };
const TEXTS: Record<string, string> = { "java/lang/String": "String", "java/lang/CharSequence": "CharSequence", "java/lang/Object": "Any" };

/** A type of Java in Kotlin; null for one of a class with parameters, which would have to be written too. */
function kotlinType(descriptor: string, isPresent: boolean): string | null {
  const simple = SIMPLE[descriptor], may = isPresent ? "" : "?";
  if (simple !== undefined) return simple;
  if (/^\[[ZBSCIJFD]$/.test(descriptor)) return `${SIMPLE[descriptor[1] ?? ""]}Array${may}`;
  if (!descriptor.startsWith("L")) return null;
  const name = descriptor.slice(1, -1);
  return (TEXTS[name] ?? (name.startsWith("java/") ? null : name.replaceAll("/", ".").replaceAll("$", ".")))?.concat(may) ?? null;
}

/** `asked` is what goes after `extends/`, and `library` is what loads the program (`libapp.so` is `app`). */
export function kotlinBelow(sdk: JavaLibrary, asked: string, library: string): string {
  const [name = "", ...more] = asked.split("+");
  const path = name.replaceAll(".", "/"), simple = name.slice(name.lastIndexOf(".") + 1), found = sdk.read(path);
  if (found === undefined) throw new Error(`android:${EXTENDS}${name}: the Android SDK has no class of this name`);
  if ((found.access & (FINAL | ACCESS.interface)) !== 0) throw new Error(`android:${EXTENDS}${name}: it cannot be extended`);
  const methods = new Map<string, JavaMethod | null>();
  for (let one: typeof found | undefined = found; one !== undefined && one.name !== "java/lang/Object"; one = one.base === undefined ? undefined : sdk.read(one.base)) {
    for (const method of one.methods) {
      const key = method.name + method.descriptor.slice(0, method.descriptor.indexOf(")"));
      if (method.name !== "<init>" && !methods.has(key)) methods.set(key, (method.access & (FINAL | ACCESS.static)) === 0 ? method : null);
    }
  }
  const needed = (method: JavaMethod): boolean => (method.access & ACCESS.abstract) !== 0;
  const named = more.map((one): JavaMethod => {
    const [word, count] = one.split("/"), alike = [...methods.values()].filter((method) => method !== null && method.name === word && (count === undefined || parameters(method.descriptor).length === Number(count))).flatMap((method) => method ?? []);
    if (alike[0] === undefined) throw new Error(`android:${EXTENDS}${name}: it has no ${one} that can be written again`);
    if (alike.length > 1) throw new Error(`android:${EXTENDS}${name}: there is more than one ${one}; say how many values it takes, as in ${word}/${parameters(alike[0].descriptor).length}`);
    return alike[0];
  });
  const mine = [...new Set([...[...methods.values()].flatMap((one) => one !== null && needed(one) ? [one] : []), ...named])].map((method) => {
    const given = parameters(method.descriptor).map((one, index) => kotlinType(one, method.params[index] === "present")), answer = answerOf(method.descriptor), back = answer === "V" ? "Unit" : kotlinType(answer, method.answer === "present");
    if (back === null || given.includes(null)) throw new Error(`android:${EXTENDS}${name}: ${method.name} has a type that the program cannot give`);
    return { name: method.name, given, back, needed: needed(method) };
  });
  const list = (first: string[], given: readonly (string | null)[]): string => [...first, ...given.map((type, index) => `v${index}: ${type}`)].join(", "), names = (first: string[], given: readonly unknown[]): string => [...first, ...given.map((_, index) => `v${index}`)].join(", ");
  const does = (one: (typeof mine)[number]): string => {
    const call = `${one.name}(${names(["this"], one.given)})`;
    return one.needed ? `program()!!.${call}` : `program().let { if (it == null) super.${one.name}(${names([], one.given)}) else it.${call} }`;
  };
  return `package ${EXTENDED_PACKAGE}

interface ${simple}Calls {
${mine.map((one) => `  fun ${one.name}(${list([`self: ${name}`], one.given)}): ${one.back}`).join("\n")}
}
class ${simple}OfProgram : ${name}() {
  // Another thread may still be running the modules of the program: whoever asks for the library waits for the end of them.
  private fun program(): ${simple}Calls? { System.loadLibrary("${library}"); return calls }
${mine.map((one) => `  override fun ${one.name}(${list([], one.given)}): ${one.back} = ${does(one)}`).join("\n")}
  companion object {
    private var calls: ${simple}Calls? = null
    @JvmStatic fun answer(calls: ${simple}Calls) { this.calls = calls }
  }
}
`;
}

/** The file with that class. The library of a program is what is being made: `app.so` and `libapp.so` are both `app`. */
export function extendedFile(sdk: JavaLibrary, asked: string, output = "app"): string {
  const text = kotlinBelow(sdk, asked, basename(output).replace(/^lib/, "").replace(/(\.so)?(\.s)?$/, "")), folder = kept("kotlin", `${createHash("sha256").update(text).digest("hex").slice(0, 16)}-extends`);
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${/class (\w+)/.exec(text)?.[1]}.kt`);
  writeFileSync(file, text);
  return file;
}
