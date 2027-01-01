/**
 * The classes of Java that a program uses, written in TypeScript: `android:android.content` is a module like any other for the
 * checker, the strong mode and the emitter. Only what the program names is written.
 */
import { resolve } from "node:path";
import { NATIVE_OBJECT_SOURCE } from "../native-object/index.ts";
import { ACCESS, answerOf, parameters, type JavaClass, type JavaField, type JavaMethod } from "./class-file.ts";
import type { JavaLibrary } from "./sdk.ts";
import { EXTENDED_PACKAGE } from "./extends.ts";
import { nothingIn, OBJECT, typeIn, typeOut, type JavaIn, type JavaNames, type JavaOut } from "./types.ts";

const RUNTIME = resolve(import.meta.dir, "runtime/android.ts"), LISTENER = resolve(import.meta.dir, "runtime/listener.ts"), APPLICATION = resolve(import.meta.dir, "runtime/application.ts");
/** A class with one of these names would take the place of what the generated file itself uses. */
const TAKEN = new Set(["Object", "String", "Number", "Boolean", "Symbol", "Function", "Array", "Error", "TypeError", "RangeError", "Math", "Date", "Map", "Set", "Promise", "Iterator", "Iterable", "Record", "Float", "Double", "Uint8Array", "NativeObject", "Void", "Proxy", "Buffer"]);

/** One method of Java as a class shows it. `T` is a type parameter that the program chooses with a class: `getSystemService`. */
interface Overload { owner: string; method: JavaMethod; given: JavaIn[]; answer: JavaOut; chooses: boolean }
interface Group { overloads: Overload[]; isNew: boolean }
/** A method that Java calls: what comes in, and what the program answers. `given` says which it is, for `Listener.kt`. */
interface Called { name: string; given: string; params: JavaOut[]; descriptors: string[]; answer: JavaIn | null; isNeeded: boolean }
interface Shape { known: JavaClass; members: Map<string, Group>; brands: Set<string> }

export interface AndroidModules { modules: Map<string, string>; classes: string; /** The program gives functions to Java: the app needs `Listener.kt`. */ listens?: boolean }

/** `android/content/ClipData$Item` is `ClipData_Item` in the module `android.content`. */
export function simpleName(name: string): string { return name.slice(name.lastIndexOf("/") + 1).replaceAll("$", "_"); }
const packageOf = (name: string): string => name.slice(0, Math.max(0, name.lastIndexOf("/"))).replaceAll("/", ".");

/** One name for each class in the file of all: the simple one, or the whole one where two have the same. */
export function javaNames(library: JavaLibrary): JavaNames {
  const count = new Map<string, number>();
  for (const name of library.names) count.set(simpleName(name), (count.get(simpleName(name)) ?? 0) + 1);
  return {
    exists: (name) => library.names.has(name),
    shown: (name) => (count.get(simpleName(name)) ?? 0) > 1 || TAKEN.has(simpleName(name)) ? name.replaceAll("/", "_").replaceAll("$", "_") : simpleName(name),
  };
}

/** The parts of a union, but not of one that is the item of a list. */
const arms = (type: string): string[] => type.match(/(?:\([^)]*\)|[^ |(])+/g) ?? [];

/** The words of a type of Java in the name of a method: `putExtraInt`, `putExtraStringArray`. */
function spoken(descriptor: string): string {
  if (descriptor.startsWith("[")) return `${spoken(descriptor.slice(1))}Array`;
  const simple: Record<string, string> = { Z: "Boolean", B: "Byte", S: "Short", C: "Char", I: "Int", J: "Long", F: "Float", D: "Double" };
  return simple[descriptor] ?? simpleName(descriptor.slice(1, -1));
}

/**
 * `packages` are the modules that the program imports and `words` every name that is written in it. An editor has no `words`:
 * it reads every member, without bodies, of what `imported` names and of what those members mention.
 */
export function generateAndroid(params: { library: JavaLibrary; packages: readonly string[]; /** The classes of each file of Kotlin. */ code?: ReadonlyMap<string, readonly string[]>; words?: ReadonlySet<string>; imported?: ReadonlySet<string>; classesPath: string; roots?: readonly string[] }): AndroidModules {
  const { library, packages, words } = params, names = javaNames(library);
  const used = (name: string): boolean => words === undefined || words.has(name);
  const shapes = new Map<string, Shape>(), depths = new Map<string, number>(), written = new Map<string, string>(), queue: string[] = [], places: string[] = [], needsClass = new Set<string>();

  const isBelow = (name: string, above: string): boolean => {
    if (name === above || above === OBJECT) return true;
    const known = library.read(name);
    return known !== undefined && ((known.base !== undefined && isBelow(known.base, above)) || known.interfaces.some((one) => isBelow(one, above)));
  };
  const depthOf = (name: string): number => {
    const before = depths.get(name);
    if (before !== undefined) return before;
    const known = library.read(name);
    const depth = known === undefined || name === OBJECT ? 1 : 1 + Math.max(known.base === undefined ? 0 : depthOf(known.base), ...known.interfaces.map(depthOf));
    depths.set(name, depth);
    return depth;
  };

  const called = new Map<string, Called[] | null>(), calling = new Set<string>();
  /** The methods of an interface that the program can be for Java; null for a class, and when one that it would need has no form here. */
  const calledOf = (name: string): Called[] | null => {
    const before = called.get(name);
    if (before !== undefined) return before;
    const all: Called[] = [], seen = new Set(["equals(Ljava/lang/Object;)", "hashCode()", "toString()"]);
    let isWhole = ((library.read(name)?.access ?? 0) & ACCESS.interface) !== 0;
    const add = (from: string): void => {
      const known = library.read(from);
      for (const method of known?.methods ?? []) {
        const key = method.name + method.descriptor.slice(0, method.descriptor.indexOf(")") + 1);
        if ((method.access & ACCESS.static) !== 0 || seen.has(key)) continue;
        seen.add(key);
        const isNeeded = (method.access & ACCESS.abstract) !== 0, descriptors = parameters(method.descriptor), answer = answerOf(method.descriptor);
        const params = descriptors.flatMap((one, index) => typeOut(names, one, method.params[index] ?? "unknown") ?? []), out = answer === "V" ? null : typeIn(names, answer, method.answer);
        if (params.length === descriptors.length && (answer === "V" || out !== null)) all.push({ name: method.name, given: `${method.name}/${params.length}`, params, descriptors, answer: out, isNeeded });
        else if (isNeeded) isWhole = false;
      }
      known?.interfaces.forEach(add);
    };
    if (isWhole) add(name);
    // The program says a method by its name alone: one that it does not need gives way to one that it does.
    const mine = all.filter((one) => one.isNeeded || !all.some((other) => other !== one && other.name === one.name));
    const answer = isWhole && mine.some((one) => one.isNeeded) && new Set(mine.map((one) => one.name)).size === mine.length && mine.length > 0 && !all.some((one) => !mine.includes(one) && mine.some((other) => other.given === one.given)) ? mine : null;
    called.set(name, answer);
    return answer;
  };
  /** The function that the program gives in the place of an object, when the interface needs only one. */
  const onlyOf = (name: string | undefined): Called | undefined => {
    const needed = name === undefined ? undefined : calledOf(name)?.filter((one) => one.isNeeded);
    return needed?.length === 1 ? needed[0] : undefined;
  };
  const functionOf = (one: Called): string => `(${one.params.map((param, index) => `v${index}: ${param.ts}`).join(", ")}) => ${one.answer?.ts ?? "void"}`;
  const orFunction = (param: JavaIn): JavaIn => {
    const { owner } = param, only = param.sort === "object" ? onlyOf(owner) : undefined;
    if (owner === undefined || only === undefined) return param;
    const shown = names.shown(owner), call = `${shown}_Call`;
    return {
      ...param, ts: `${shown} | ${call}${param.nullable ? " | null" : ""}`, isLocal: true, calls: owner,
      make: (from) => `typeof ${from} === "function" ? androidCalls_${shown}(env_, { ${only.name}: ${from} }) : androidObjectIn(${from})`,
    };
  };
  /** What the program does not name it does not give. */
  const givenOf = (name: string): Called[] => (calledOf(name) ?? []).filter((one) => one.isNeeded || used(one.name));
  const askCalls = (name: string): void => {
    calling.add(name);
    for (const one of givenOf(name)) queue.push(...one.params.flatMap((param) => param.mentions), ...one.answer?.mentions ?? []);
  };

  const read = (owner: string, method: JavaMethod): Overload | null => {
    const kinds = /^<(\w+):[^>]*>\(/.exec(method.generic ?? ""), type = kinds?.[1];
    // `<T> T find(Class<T>)`: the class that goes in says what comes out.
    const chooses = type !== undefined && (method.generic ?? "").includes(`Ljava/lang/Class<T${type};>;`) && (method.generic ?? "").endsWith(`)T${type};`);
    const given: JavaIn[] = [];
    for (const [index, descriptor] of parameters(method.descriptor).entries()) {
      const nullness = method.params[index] ?? "unknown";
      const isChoice = chooses && descriptor === "Ljava/lang/Class;";
      const one = typeIn(names, descriptor, isChoice ? "present" : nullness, chooses ? "T" : names.shown(OBJECT)) ?? (nullness === "unknown" ? nothingIn() : null);
      if (one === null) return null;
      given.push(orFunction(one));
    }
    const isText = method.name === "toString" && method.descriptor === "()Ljava/lang/String;";
    const answer = typeOut(names, answerOf(method.descriptor), isText || method.name === "<init>" ? "present" : method.answer);
    if (answer === null) return null;
    return { owner, method, given, answer: chooses ? { ...answer, ts: answer.nullable ? "T | null" : "T" } : answer, chooses };
  };

  /** Whether the program could not tell the two apart by what it gives. */
  const collide = (a: Overload, b: Overload): boolean => {
    if (a.given.length !== b.given.length) return false;
    let isSame = true;
    for (const [index, one] of a.given.entries()) {
      const other = b.given[index];
      if (other === undefined) return false;
      if (one.sort === other.sort && one.owner === other.owner && one.ts.replace(" | null", "") === other.ts.replace(" | null", "")) continue;
      const isObject = (sort: string): boolean => sort === "object" || sort === "any";
      const related = one.sort === "nothing" || other.sort === "nothing" ? one.nullable && other.nullable
        : one.sort === "list" && other.sort === "list" ? true
        : one.sort === "any" && other.sort === "text" || one.sort === "text" && other.sort === "any" ? true
        : one.calls !== undefined && other.calls !== undefined ? true
        : isObject(one.sort) && isObject(other.sort) && (one.sort === "any" || other.sort === "any" || isBelow(one.owner ?? OBJECT, other.owner ?? OBJECT) || isBelow(other.owner ?? OBJECT, one.owner ?? OBJECT));
      if (!related) return false;
      // Lists of different things are the same thing while the program runs, and so are functions.
      if (one.calls !== undefined && other.calls !== undefined) continue;
      if (one.sort !== "list" && one.sort !== "nothing" && other.sort !== "nothing") isSame = false;
    }
    return isSame || a.answer.ts !== b.answer.ts;
  };
  // The program writes the same for a `String` and for a `CharSequence`: where both are, Java would take the one of `String`.
  const asText = (method: JavaMethod): string => parameters(method.descriptor).join().replaceAll("Ljava/lang/CharSequence;", "Ljava/lang/String;");
  const sameParameters = (a: JavaMethod, b: JavaMethod): boolean => a.name === b.name && asText(a) === asText(b);
  /** TypeScript takes a member again only when it still serves whoever knows the one of the base. */
  const serves = (mine: JavaOut, base: JavaOut): boolean => mine.ts === base.ts ||
    ((!mine.nullable || base.nullable) && (mine.owner !== undefined && base.owner !== undefined ? isBelow(mine.owner, base.owner) : mine.ts.replace(" | null", "") === base.ts.replace(" | null", "")));

  const shapeOf = (name: string): Shape | undefined => {
    const before = shapes.get(name);
    if (before !== undefined) return before;
    const known = library.read(name);
    if (known === undefined) return undefined;
    const isInterface = (known.access & ACCESS.interface) !== 0, base = isInterface ? OBJECT : known.base;
    const members = new Map<string, Group>(), brands = new Set([names.shown(name)]);
    const above = base === undefined ? undefined : shapeOf(base);
    for (const [key, group] of above?.members ?? []) if (key !== "<init>") members.set(key, { overloads: [...group.overloads], isNew: false });
    for (const one of known.interfaces) {
      const from = shapeOf(one);
      for (const brand of from?.brands ?? []) brands.add(brand);
      for (const [key, group] of from?.members ?? []) {
        if (key.startsWith("static ")) continue;
        const mine = members.get(key) ?? { overloads: [], isNew: false };
        for (const overload of group.overloads) {
          if (mine.overloads.some((other) => sameParameters(other.method, overload.method) || collide(other, overload))) continue;
          mine.overloads.push(overload);
          mine.isNew = true;
        }
        members.set(key, mine);
      }
    }
    const fresh = new Map<string, Overload[]>();
    for (const method of known.methods) {
      if (method.name === "<init>" && (known.access & ACCESS.abstract) !== 0) continue;
      const overload = read(name, method);
      if (overload === null) continue;
      const place = (method.access & ACCESS.static) !== 0 ? "static " : "";
      const isStatic = (method.access & ACCESS.static) !== 0, alike = known.methods.filter((other) => other !== method && other.name === method.name && ((other.access & ACCESS.static) !== 0) === isStatic);
      if (method.descriptor.includes("Ljava/lang/CharSequence;") && alike.some((other) => asText(method) === asText(other) && parameters(other.descriptor).join() === asText(other))) continue;
      // What only takes null would do nothing but dispute the name with the others.
      if (overload.given.some((param) => param.sort === "nothing") && alike.some((other) => parameters(other.descriptor).length === overload.given.length)) continue;
      let isKnown = false;
      if (method.name !== "<init>") for (const [key, group] of members) {
        if (key.startsWith("static ") !== (place !== "")) continue;
        const at = group.overloads.findIndex((other) => sameParameters(other.method, method));
        const other = group.overloads[at];
        if (other === undefined) continue;
        isKnown = true;
        // The same method again says something new only when its answer is narrower. A static one is another method.
        if (serves(overload.answer, other.answer) && (place !== "" || overload.answer.ts !== other.answer.ts)) { group.overloads[at] = overload; group.isNew = true; }
      }
      if (!isKnown) fresh.set(place + method.name, [...fresh.get(place + method.name) ?? [], overload]);
    }
    for (const [key, all] of fresh) {
      const before = members.get(key)?.overloads ?? [];
      const mixed = all.filter((one) => [...before, ...all].some((other) => other !== one && collide(one, other)));
      for (const one of all) {
        let shown = key;
        if (mixed.includes(one)) {
          // The types that tell them apart go in the name: `putExtraInt`, `putExtraLong`.
          const mine = parameters(one.method.descriptor), others = [...before, ...all].filter((other) => other !== one && collide(one, other)).map((other) => parameters(other.method.descriptor));
          const apart = mine.filter((descriptor, index) => others.some((other) => other[index] !== descriptor)).map(spoken).join("");
          if (key === "<init>") shown = `static new${apart}`;
          else shown = key + apart;
        }
        const there = members.get(shown) ?? { overloads: [], isNew: false };
        // One that makes the class of the base is not one that makes this.
        const isMade = one.method.name === "<init>" && there.overloads.some((other) => other.owner !== name);
        if (isMade && there.overloads.some((other) => other.given.map((param) => param.ts).join() !== one.given.map((param) => param.ts).join())) continue;
        const group = isMade ? { overloads: [], isNew: false } : there;
        if (group.overloads.some((other) => collide(other, one))) continue;
        group.overloads.push(one);
        group.isNew = true;
        members.set(shown, group);
      }
    }
    // The one that asks for more comes first, as Java chooses.
    const rank = (one: Overload): number => one.given.reduce((sum, param) => sum + (param.sort === "object" ? depthOf(param.owner ?? OBJECT) : param.sort === "any" ? 0 : 100), 0);
    for (const group of members.values()) if (group.isNew) group.overloads.sort((a, b) => a.given.length - b.given.length || rank(b) - rank(a));
    const shape = { known, members, brands };
    shapes.set(name, shape);
    return shape;
  };

  const classCode = (name: string): string => { needsClass.add(name); return `androidClass_${name.replaceAll("/", "_").replaceAll("$", "_")}(env_)`; };
  const memberIds = new Map<string, string>();
  const memberCode = (owner: string, look: string, name: string, descriptor: string): string => {
    const key = `${look} ${owner} ${name} ${descriptor}`;
    let id = memberIds.get(key);
    if (id === undefined) {
      id = `androidId_${memberIds.size}`;
      memberIds.set(key, id);
      places.push(`let ${id}: ptr = 0;`, `function ${id}_of(env_: ptr): ptr {`, `  if (androidIsNothing(${id})) ${id} = ${look}(env_, ${classCode(owner)}, "${name}", "${descriptor}");`, `  return ${id};`, "}");
    }
    return `${id}_of(env_)`;
  };
  const what = (one: Overload): string => `${one.owner.replaceAll("/", ".").replaceAll("$", ".")}.${one.method.name === "<init>" ? "new" : one.method.name}`;

  /** What runs for one method, between the arguments and the answer. */
  const body = (one: Overload, isStatic: boolean, indent: string): string => {
    const isNew = one.method.name === "<init>", needsFrame = one.answer.isLocal || one.given.some((param) => param.isLocal);
    const lines = one.given.map((param, index) => param.sort === "nothing" ? "" : `const a${index}_ = ${param.make(`v${index}`)};`).filter((line) => line !== "");
    one.given.forEach((param, index) => lines.push(param.put(index, `a${index}_`)));
    // Looking a member up may run code of Java, and so may an argument: the values are put when all is there.
    const member = memberCode(one.owner, isNew ? "androidMethod" : isStatic ? "androidStaticMethod" : "androidMethod", one.method.name, one.method.descriptor);
    lines.splice(lines.length - one.given.length, 0, `const method_ = ${member};`);
    const call = isNew ? `androidNew(env_, ${classCode(one.owner)}, method_, androidValues)`
      : `androidCall${isStatic ? "Static" : ""}${one.answer.call}(env_, ${isStatic ? classCode(one.owner) : "this.nativeReference"}, method_, androidValues)`;
    lines.push(one.answer.call === "Void" && !isNew ? `${call};` : `const answer_ = ${call};`, `androidPassed(env_, "${what(one)}");`);
    one.given.forEach((param, index) => { if (param.back !== undefined) lines.push(param.back(`a${index}_`, `v${index}`)); });
    if (isNew) lines.push(`return new AndroidHeld(androidOwn(env_, answer_, "${what(one)}"));`);
    else if (one.answer.call !== "Void") {
      if (one.chooses) {
        const kind = one.given.findIndex((param) => param.sort === "kind");
        lines.push(`return ${one.answer.nullable ? "androidIsNothing(answer_) ? null : " : ""}androidOfKind(env_, androidPresent(answer_, "${what(one)}"), v${kind}, "${what(one)}");`);
      } else lines.push(`return ${one.answer.code("answer_", what(one))};`);
    } else if (one.answer.call === "Void") lines.push("return;");
    const inner = needsFrame ? ["androidEnter(env_);", "try {", ...lines.map((line) => `  ${line}`), "} finally { androidLeave(env_); }"] : lines;
    return ["const env_ = androidEnv();", ...inner].map((line) => indent + line).join("\n");
  };
  const list = (one: Overload): string => one.given.map((param, index) => `v${index}: ${param.ts}`).join(", ");
  /** What any of the overloads takes at each place. */
  const taken = (all: readonly Overload[]): string[][] => Array.from({ length: Math.max(0, ...all.map((one) => one.given.length)) }, (_, index) =>
    [...new Set(all.flatMap((one) => arms(one.given[index]?.ts ?? "")).map((type) => type.replace("AndroidKind<T>", `AndroidKind<${names.shown(OBJECT)}>`)))]);
  /** Whether what the program gave is for this one. */
  const isFor = (one: Overload, most: number): string => {
    const tests = one.given.map((param, index) => {
      const value = `v${index}`;
      const test = param.sort === "number" ? `typeof ${value} === "number"` : param.sort === "boolean" ? `typeof ${value} === "boolean"` : param.sort === "text" ? `typeof ${value} === "string"`
        : param.sort === "bytes" ? `${value} instanceof Uint8Array` : param.sort === "list" ? `androidIsList<${param.ts.replace(" | null", "")}>(${value})` : param.sort === "nothing" ? `${value} === null`
        : param.sort === "kind" ? `androidIsKind(${value})` : param.sort === "any" ? `(typeof ${value} === "string" || ${value} instanceof ${names.shown(OBJECT)})`
        : param.calls !== undefined ? `(typeof ${value} === "function" || androidFits_${names.shown(param.calls)}(${value}))` : `androidFits_${names.shown(param.owner ?? OBJECT)}(${value})`;
      if (param.sort === "object") fits.add(param.owner ?? OBJECT);
      return param.nullable && param.sort !== "nothing" ? `(${value} === null || ${test})` : test;
    });
    if (one.given.length < most) tests.push(`v${one.given.length} === undefined`);
    return tests.join(" && ");
  };
  const fits = new Set<string>();
  const dispatch = (all: readonly Overload[], isStatic: boolean): string => {
    const most = Math.max(...all.map((one) => one.given.length)), [only] = all;
    if (only !== undefined && most === 0) return body(only, isStatic, "    ");
    return [...all.map((one) => `    if (${isFor(one, most)}) {\n${body(one, isStatic, "      ")}\n    }`), `    throw new TypeError("android: no ${what(all[0] ?? { owner: "", method: { name: "", descriptor: "", access: 0, answer: "unknown", params: [], generic: undefined }, given: [], answer: { ts: "", call: "", code: () => "", isLocal: false, owner: undefined, nullable: false, mentions: [] }, chooses: false })} takes these arguments");`].join("\n");
  };
  const ask = (one: Overload): void => {
    queue.push(...one.answer.mentions, ...one.given.flatMap((param) => param.mentions));
    for (const { calls } of one.given) if (calls !== undefined) askCalls(calls);
  };

  const fieldCode = (owner: string, field: JavaField, shown: string): string | null => {
    const isStatic = (field.access & ACCESS.static) !== 0, out = typeOut(names, field.descriptor, field.answer);
    if (out === null) return null;
    if (isStatic && field.constant !== undefined) {
      const value = field.descriptor === "Z" ? String(field.constant !== 0) : JSON.stringify(field.constant), type = field.descriptor === "Z" ? "boolean" : typeof field.constant;
      return words === undefined ? `  static readonly ${shown}: ${type};` : `  static readonly ${shown}: ${type} = ${Number.isNaN(field.constant) ? "NaN" : value === "null" ? (Number(field.constant) > 0 ? "Infinity" : "-Infinity") : value};`;
    }
    queue.push(...out.mentions);
    const isFinal = (field.access & 0x10) !== 0, head = `${isStatic ? "static " : ""}get ${shown}(): ${out.ts}`, place = isStatic ? "Static" : "", on = isStatic ? classCode(owner) : "this.nativeReference";
    if (words === undefined) return `  ${isStatic ? "static " : ""}${isFinal || isStatic ? "readonly " : ""}${shown}: ${out.ts};`;
    const id = memberCode(owner, `android${place}Field`, field.name, field.descriptor), where = `${owner.replaceAll("/", ".")}.${field.name}`;
    const lines = ["    const env_ = androidEnv();", ...out.isLocal ? ["    androidEnter(env_);", "    try {"] : [], `    const answer_ = androidGet${place}${out.call}(env_, ${on}, ${id});`, `    androidPassed(env_, "${where}");`, `    return ${out.code("answer_", where)};`, ...out.isLocal ? ["    } finally { androidLeave(env_); }"] : []];
    const into = isFinal || isStatic ? null : typeIn(names, field.descriptor, field.answer);
    const write = into === null || into.ts !== out.ts || into.isLocal ? "" : `\n  set ${shown}(value: ${out.ts}) {\n    const env_ = androidEnv();\n    androidSet${out.call}(env_, this.nativeReference, ${id}, ${field.descriptor === "Z" ? "value ? 1 : 0" : into.make("value")});\n    androidPassed(env_, "${where}");\n  }`;
    return `  ${head} {\n${lines.join("\n")}\n  }${write}`;
  };

  const writeClass = (name: string): void => {
    if (written.has(name)) return;
    const shape = shapeOf(name);
    if (shape === undefined) return;
    const { known, members, brands } = shape, shown = names.shown(name), isObject = name === OBJECT;
    const base = isObject ? undefined : (known.access & ACCESS.interface) !== 0 ? OBJECT : known.base ?? OBJECT;
    // A class comes after the one it extends, and says it is written before the ones it mentions ask for it.
    if (base !== undefined) writeClass(base);
    written.set(name, "");
    const isBare = words === undefined, lines = [`export ${isBare ? "declare " : ""}class ${shown} extends ${base === undefined ? "NativeObject" : names.shown(base)} {`, ...[...brands].map((brand) => `  declare readonly "~${brand}": true;`)];
    const news = used(simpleName(name)) || used(shown) || isBare ? members.get("<init>")?.overloads ?? [] : [];
    news.forEach(ask);
    if (isBare) lines.push(...news.map((one) => `  constructor(${list(one)});`), ...news.length === 0 ? ["  protected constructor(held: AndroidHeld);"] : [], `  static cast(object: ${names.shown(OBJECT)}): ${shown} | null;`);
    else {
      if (news.length === 0) lines.push(`  constructor(held: AndroidHeld) { super(${isObject ? "held.reference" : "held"}); }`);
      else {
        const types = taken(news), each = types.length === 0 ? [[]] : types;
        lines.push(...news.map((one) => `  constructor(${list(one)});`), "  constructor(held: AndroidHeld);");
        const params = each.map((one, index) => `v${index}: ${[...index === 0 ? ["AndroidHeld"] : [], ...one, "undefined"].join(" | ")} = undefined`).join(", "), made = `androidNew_${shown}(${types.map((_, index) => `v${index}`).join(", ")})`;
        lines.push(`  constructor(${params}) { super(${isObject ? `(v0 instanceof AndroidHeld ? v0 : ${made}).reference` : `v0 instanceof AndroidHeld ? v0 : ${made}`}); }`);
        places.push(`function androidNew_${shown}(${types.map((one, index) => `v${index}: ${[...one, "undefined"].join(" | ")}`).join(", ")}): AndroidHeld {\n${dispatch(news, false)}\n}`);
      }
      lines.push(`  static nativeKind(env_: ptr): ptr { return ${classCode(name)}; }`, `  static nativeWrap(reference: ptr): ${shown} { return new ${shown}(new AndroidHeld(reference)); }`);
      if (used("cast")) lines.push(`  static cast(object: ${names.shown(OBJECT)}): ${shown} | null {\n    const env_ = androidEnv();\n    return androidIs(env_, object.nativeReference, ${classCode(name)}) ? new ${shown}(new AndroidHeld(androidAgain(object.nativeReference))) : null;\n  }`);
    }
    if ((isBare || (used("implement") && used(simpleName(name)))) && calledOf(name) !== null) {
      askCalls(name);
      const head = `  static implement(does: ${shown}_Does): ${shown}`;
      lines.push(isBare ? `${head};` : `${head} {\n    const env_ = androidEnv();\n    androidEnter(env_);\n    try { return ${shown}.nativeWrap(androidOwn(env_, androidCalls_${shown}(env_, does), "${shown}")); } finally { androidLeave(env_); }\n  }`);
    }
    for (const [key, group] of members) {
      if (key === "<init>" || !group.isNew) continue;
      const isStatic = key.startsWith("static "), plain = isStatic ? key.slice(7) : key;
      if (!used(plain)) continue;
      group.overloads.forEach(ask);
      const head = isStatic ? "static " : "", isMade = (one: Overload): boolean => one.method.name === "<init>";
      const signature = (one: Overload): string => `  ${head}${plain}${one.chooses ? `<T extends ${names.shown(OBJECT)}>` : ""}(${list(one)}): ${isMade(one) ? names.shown(one.owner) : one.answer.ts}`;
      const [first] = group.overloads;
      if (first === undefined) continue;
      if (isBare) lines.push(...group.overloads.map((one) => `${signature(one)};`));
      else if (isMade(first)) {
        places.push(`function androidNew_${shown}_${plain}(${list(first)}): AndroidHeld {\n${body(first, false, "  ")}\n}`);
        lines.push(`${signature(first)} { return new ${shown}(androidNew_${shown}_${plain}(${first.given.map((_, index) => `v${index}`).join(", ")})); }`);
      } else if (group.overloads.length === 1) lines.push(`${signature(first)} {\n${body(first, isStatic, "    ")}\n  }`);
      else {
        const answers = [...new Set(group.overloads.flatMap((one) => arms(one.chooses ? `${names.shown(OBJECT)}${one.answer.nullable ? " | null" : ""}` : one.answer.ts)))].join(" | ");
        lines.push(...group.overloads.map((one) => `${signature(one)};`), `  ${head}${plain}(${taken(group.overloads).map((one, index) => `v${index}${group.overloads.some((overload) => overload.given.length <= index) ? "?" : ""}: ${one.join(" | ")}`).join(", ")}): ${answers} {\n${dispatch(group.overloads, isStatic)}\n  }`);
      }
    }
    for (const field of known.fields) {
      const place = (field.access & ACCESS.static) !== 0 ? "static " : "";
      const own = members.has(place + field.name) ? `${field.name}Field` : field.name;
      if (!used(own) || hidesField(known, field)) continue;
      const code = fieldCode(name, field, own);
      if (code !== null) lines.push(code);
    }
    written.set(name, [...lines, "}"].join("\n"));
  };
  /** A field that one above also has, with another type, cannot be shown again. */
  const hidesField = (known: JavaClass, field: JavaField): boolean => {
    for (let above = known.base === undefined ? undefined : library.read(known.base); above !== undefined; above = above.base === undefined ? undefined : library.read(above.base)) {
      const same = above.fields.find((one) => one.name === field.name);
      if (same !== undefined) return same.descriptor !== field.descriptor || (same.access & ACCESS.static) !== (field.access & ACCESS.static);
    }
    return false;
  };

  const modules = new Map<string, string>();
  const sources = [...packages.map((one) => [one, [...library.names].filter((name) => packageOf(name) === one)] as const), ...params.code ?? []];
  for (const [one, all] of sources) {
    const shown = all.filter((name) => used(simpleName(name)) && (params.imported === undefined || params.imported.has(simpleName(name))) && ((library.read(name)?.access ?? 0) & ACCESS.public) !== 0);
    queue.push(...shown);
    modules.set(one, shown.length === 0 ? "export {};\n" : `export { ${shown.map((name) => names.shown(name) === simpleName(name) ? names.shown(name) : `${names.shown(name)} as ${simpleName(name)}`).join(", ")} } from "${params.classesPath}";\n`);
  }
  queue.push(OBJECT, ...params.roots ?? []);
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) writeClass(next);

  const callLines = [...calling].flatMap((name) => {
    const shown = names.shown(name), mine = givenOf(name), only = onlyOf(name);
    const types = [`type ${shown}_Does = { ${mine.map((one) => `${one.name}${one.isNeeded ? "" : "?"}: ${functionOf(one)}`).join("; ")} };`, ...only === undefined ? [] : [`type ${shown}_Call = ${functionOf(only)};`]];
    if (words === undefined) return types;
    const given = mine.map((one, index) => one.isNeeded ? `"${index === 0 ? "" : " "}${one.given}"` : `(does.${one.name} === undefined ? "${index === 0 ? "" : " "}-" : "${index === 0 ? "" : " "}${one.given}")`).join(" + ");
    const cases = mine.map((one, which) => {
      const values = one.params.map((param, index) => {
        const descriptor = one.descriptors[index] ?? "", what = `${name.replaceAll("/", ".").replaceAll("$", ".")}.${one.name}`;
        const value = param.call === "Object" ? param.code(`given${index}_`, what) : descriptor === "Z" ? `androidGivenNumber(env_, values_, ${index}) !== 0` : `androidGiven${descriptor === "J" ? "Long" : "Number"}(env_, values_, ${index})`;
        return `${param.call === "Object" ? `const given${index}_ = androidGivenAt(env_, values_, ${index}); ` : ""}const v${index} = ${value};`;
      });
      const call = `${one.isNeeded ? "does." : ""}${one.name}(${one.params.map((_, index) => `v${index}`).join(", ")})`, { answer } = one;
      const back = answer === null ? `${call}; return 0;` : `const answer_ = ${call}; return ${answer.sort === "number" ? `androidAnswerNumber(env_, ${answer.make("answer_")})` : answer.sort === "boolean" ? `androidAnswerNumber(env_, answer_ ? 1 : 0)`
        : `androidAnswerObject(env_, ${answer.make("answer_")})`};`;
      return `    if (which_ === ${which}) { ${values.join(" ")} ${one.isNeeded ? back : `const { ${one.name} } = does; if (${one.name} !== undefined) { ${back} }`} }`;
    });
    return [...types, `function androidCalls_${shown}(env_: ptr, does: ${shown}_Does): ptr {`, ...isWritten(name) ? ["  androidListenerOfTheApp(env_);"] : [], `  return androidListen(env_, ${shown}.nativeKind(env_), ${given}, (which_: number, values_: ptr): ptr => {`, "    const env_ = androidEnv();", ...cases, "    return 0;", "  });", "}"];
  });

  if (words === undefined) {
    const head = ["export declare class NativeObject {", "  protected constructor(reference: number);", "  get nativeReference(): number;", "  nativeRelease(): void;", "}", "export declare class AndroidHeld { private readonly reference: number; }", "export interface AndroidKind<T extends NativeObject> { nativeKind(env: number): number; nativeWrap(reference: number): T }"];
    const classes = [...written.values()].map((code) => code.replace(/^  static cast/m, "  static nativeKind(env: number): number;\n  static nativeWrap(reference: number): NAME;\n  static cast").replace("NAME", /class (\w+)/.exec(code)?.[1] ?? ""));
    return { modules, classes: [...head, ...callLines, ...classes].join("\n") + "\n" };
  }
  const classLines = [...needsClass].flatMap((name) => {
    const id = `androidClass_${name.replaceAll("/", "_").replaceAll("$", "_")}`;
    return [`let ${id}_: ptr = 0;`, `function ${id}(env_: ptr): ptr {`, `  if (androidIsNothing(${id}_)) ${id}_ = ${isWritten(name) ? "androidClassOfTheApp" : "androidClass"}(env_, "${name}");`, `  return ${id}_;`, "}"];
  });
  const fitLines = [...fits].map((name) => {
    const shown = names.shown(name);
    return `function androidFits_${shown}(value: AndroidGiven): value is ${shown} { const env_ = androidEnv(); return value instanceof ${names.shown(OBJECT)} && androidIs(env_, value.nativeReference, ${shown}.nativeKind(env_)); }`;
  });
  const object = names.shown(OBJECT);
  if (fits.size > 0) fitLines.unshift(`type AndroidGiven = ${object} | string | number | boolean | Uint8Array | number[] | string[] | ${object}[] | AndroidKind<${object}>${[...calling].flatMap((name) => onlyOf(name) === undefined ? [] : ` | ${names.shown(name)}_Call`).join("")} | null | undefined;`);
  const code = [...written.values(), ...classLines, ...places, ...fitLines, ...callLines].join("\n");
  const needed = [...new Set(code.match(/\bandroid[A-Z]\w*|\bAndroid(?:Held|Kind)\b/g) ?? [])].filter((name) => RUNTIME_NAMES.has(name)).sort();
  const head = ['import "native:string";', 'import type { ptr } from "native:ffi";', `import { NativeObject } from "${NATIVE_OBJECT_SOURCE}";`, `import { ${needed.map((name) => name === "AndroidKind" ? `type ${name}` : name).join(", ")} } from "${RUNTIME}";`,
    ...calling.size === 0 ? [] : [`import { ${[...new Set(callLines.join("\n").match(LISTENER_NAMES) ?? [])].sort().join(", ")} } from "${LISTENER}";`], ...APPLICATION_NAMES.some((name) => code.includes(name)) ? [`import { ${APPLICATION_NAMES.filter((name) => code.includes(name)).join(", ")} } from "${APPLICATION}";`] : []];
  return { modules, classes: [...head, code].join("\n") + "\n", listens: calling.size > 0 };
}

/** The classes that `extends.ts` writes are used while the modules of the program run, when Java does not find a class of the app by its name yet. */
function isWritten(name: string): boolean { return name.startsWith(`${EXTENDED_PACKAGE.replaceAll(".", "/")}/`); }
const APPLICATION_NAMES = ["androidClassOfTheApp", "androidListenerOfTheApp"];
const LISTENER_NAMES = /\bandroid(?:Listen|GivenAt|GivenNumber|GivenLong|AnswerNumber|AnswerObject)\b/g;
const RUNTIME_NAMES: ReadonlySet<string> = new Set([
  "AndroidHeld", "AndroidKind", "androidAgain", "androidAnyIn", "androidBytesBack", "androidBytesOrNothingIn", "androidBytesOut", "androidClass", "androidEnter", "androidEnv", "androidField", "androidIs", "androidIsKind", "androidIsList", "androidIsNothing", "androidLeave", "androidListIn",
  "androidListOut", "androidLongIn", "androidLongOut", "androidMethod", "androidNew", "androidNumbersBack", "androidNumbersIn", "androidNumbersOut", "androidObjectIn", "androidOfKind", "androidOwn", "androidPassed", "androidPresent", "androidPutDouble",
  "androidPutFloat", "androidPutLong", "androidPutObject", "androidPutWhole", "androidSequenceOut", "androidStaticField", "androidStaticMethod", "androidTextIn", "androidTextOrNothingIn", "androidTextOut", "androidValues", "androidWholeIn",
  ...["Object", "Boolean", "Byte", "Char", "Short", "Int", "Long", "Float", "Double"].flatMap((type) => [`androidCall${type}`, `androidCallStatic${type}`, `androidGet${type}`, `androidGetStatic${type}`, `androidSet${type}`]), "androidCallVoid", "androidCallStaticVoid",
]);
