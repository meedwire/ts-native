/**
 * The classes of the system that a program uses, written in TypeScript: `apple:AppKit` is a module like any other for the
 * checker, the strong mode and the emitter. Only what the program names is written, so AppKit costs what is used of it.
 */
import { resolve } from "node:path";
import { NATIVE_OBJECT_SOURCE } from "../native-object/index.ts";
import type { AppleClass, AppleIndex, AppleMember, AppleType } from "./sdk.ts";
import { answered, encodingOf, fitsCall, layoutOf, readAs, referenceOf, shownName, typeIn, typeOut, writeBlock, writeStruct, writtenAs, type Answer, type Giving } from "./types.ts";

const RUNTIME = resolve(import.meta.dir, "runtime/apple.ts"), LISTENER = resolve(import.meta.dir, "runtime/listener.ts"), CALLED = resolve(import.meta.dir, "runtime/called.ts");
const LISTENER_NAMES = ["appleAct", "appleAnswerObject", "appleAnswerWith", "appleBlock", "appleBlockKept", "appleGivenAt", "appleHold", "appleListen", "appleOver", "appleTold", "appleToldBy", "appleToldName", "appleUnder", "appleUnderAnswer"];
const RUNTIME_NAMES = ["appleAnswer", "appleAnyIn", "appleAt", "appleBytesIn", "appleBytesOrNothingIn", "appleBytesOrNothingOut", "appleBytesOut", "appleCheck", "appleClass", "appleConforms", "appleConstant", "appleEnd", "appleErrorPlace", "appleGive", "appleGivenBack", "appleHeld",
  "appleIsKind", "appleIsNothing", "appleKept", "appleLettersIn", "appleLettersOrNothingIn", "appleLettersOrNothingOut", "appleLettersOut", "appleListIn", "appleListOut", "appleName", "appleObjectIn", "applePool", "applePresent", "appleProtocol", "appleSelectorOut", "appleRequest", "appleRetain", "appleRoom", "appleTextConstant", "appleTextIn", "appleTextOrNothingIn", "appleTextOrNothingOut",
  "appleTextOut", "appleWholeIn", "appleWholeOut"];
/** What the compiler does for the program, or what makes no sense outside the language. */
const HIDDEN = /^(alloc|allocWithZone:|retain|release|autorelease|retainCount|dealloc|finalize|copyWithZone:|mutableCopyWithZone:|load|initialize|zone|self|class|superclass)$|^performSelector/;
const RESERVED = new Set(["break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do", "else", "enum", "export", "extends", "false", "finally", "for", "function", "if", "import", "in", "instanceof", "new", "null", "return", "super",
  "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while", "with", "let", "static", "yield", "await", "implements", "interface", "package", "private", "protected", "public", "arguments", "eval"]);

/** The two classes that cross as values also exist as objects, inside a list for example: this is the value of one. */
const VALUES: Record<string, [type: string, code: string]> = { NSString: ["string", "appleTextOut"], NSData: ["Uint8Array", "appleBytesOut"] };

/** The object and the name of the method that the system tells: one function of the program. */
const TOLD: Giving = { ts: "() => void", names: [], calls: ["ptr", "ptr"], codes: (value) => [`${value}_told`, "appleToldName()"], stored: ["ptr", (value) => value], pooled: true };
const isSelector = (type: AppleType | undefined): boolean => type !== undefined && /^SEL\b/.test(type.written);
const isAny = (type: AppleType | undefined): boolean => type !== undefined && /^id\b(?!\s*<)/.test(type.written);
/** The place of an `NSError`, which a call takes last. */
const ERROR_PLACE: Giving = { ts: "ptr", names: [], calls: ["ptr"], codes: (value) => [value], stored: ["ptr", (value) => value], pooled: false };

/** A member as the program sees it: `signature` is the text that a subclass compares with its own. */
interface Written { signature: string; answer: string; code: string; names: string[]; isProperty: boolean }
interface WrittenClass { name: string; key: string; base: string | undefined; members: Map<string, Written>; open: string }

export interface AppleModules { modules: Map<string, string>; classes: string; /** What the system calls for the blocks of the program, in a file of its own: it makes no value. */ blocks?: string }
/** A method that the system calls. */
interface Called { shown: string; selector: string; types: string; params: { out: Answer }[]; answer: Giving | null; isNeeded: boolean; /** What the one of the system answers, of a method that a class of the system has already. */ under?: Answer }

/** `setString:forType:` is `setStringForType`. */
export function memberName(selector: string): string {
  return selector.split(":").filter((part) => part !== "").map((part, at) => at === 0 ? part : part.slice(0, 1).toUpperCase() + part.slice(1)).join("");
}

/**
 * `frameworks` are the modules that the program imports and `words` every name that is written in it. An editor has no
 * `words`: it reads every member, without bodies, of what `imported` names and of what those members mention.
 */
export function generateApple(params: { index: AppleIndex; frameworks: readonly string[]; words?: ReadonlySet<string>; imported?: ReadonlySet<string>; classesPath: string; /** Where `blocks` goes. */ blocksPath?: string; arch?: string; code?: { files: readonly string[]; link: readonly string[] } }): AppleModules {
  const { index, frameworks, words, arch = "arm64" } = params;
  const used = (name: string): boolean => words === undefined || words.has(name);
  const shows = (name: string): boolean => used(name) && (params.imported === undefined || params.imported.has(name));
  const calls = new Map<string, string>(), names = new Map<string, string>(), written = new Map<string, WrittenClass>(), queue: string[] = [];
  /** The structures, each with how many of it one call has in memory. */
  const structs = new Map<string, number>(), structCode = new Map<string, string>(), cells = new Map<string, string>();

  const send = (args: readonly string[], answer: string): string => {
    const letters = (type: string): string => type.replace("isize", "l").replace("usize", "L").replace("ptr", "p").replace("void", "v");
    const name = `appleSend_${args.map(letters).join("_")}__${letters(answer)}`;
    calls.set(name, `const ${name} = appleCalls.fn<(to: ptr, what: ptr${args.map((type, at) => `, v${at}: ${type}`).join("")}) => ${answer}>("objc_msgSend");`);
    return name;
  };
  const selector = (text: string): string => {
    const name = `appleName_${text.replaceAll(":", "_")}`;
    names.set(name, `const ${name} = appleName("${text}");`);
    return name;
  };
  /** Where a call that goes by memory finds a value. */
  const cell = (type: string): string => {
    cells.set(type, `const appleCell_${type} = (value: ${type}): ptr => { mem.${writtenAs(type)}(appleCell, 0, value); return appleCell; };`);
    return `appleCell_${type}`;
  };
  const noteStructs = (mentioned: readonly string[], seen: ReadonlyMap<string, number>): void => {
    for (const name of mentioned) if (name.startsWith("#")) structs.set(name.slice(1), Math.max(structs.get(name.slice(1)) ?? 1, seen.get(name.slice(1)) ?? 1));
  };
  const isError = (type: AppleType): boolean => /^NSError \*\s*\w*\s*\*/.test(type.written.replace(/__autoreleasing/g, ""));

  /**
   * What is between the two ends of a call. `target` is who answers a message, and what it is called; a function of C has none.
   * A message with a structure that no register takes, or that answers one, is written in memory and sent from there.
   * With nothing between the two ends of the pool that can throw, the call has no `try`.
   */
  const crossing = (what: string, given: readonly { name: string; type: AppleType }[], answer: AppleType, retained: boolean, owner: string, call: (types: string[], answer: string) => string, target: string): { list: string; answer: Answer; body: string; names: string[] } | null => {
    const throws = given.length > 0 && isError(given[given.length - 1]?.type ?? answer);
    const taken = new Set<string>(), list: string[] = [], all: { name: string; giving: Giving }[] = [];
    const told: string[] = [];
    for (const [at, one] of (throws ? given.slice(0, -1) : given).entries()) {
      // An object and the name of one of its methods are what the system tells: a function of the program.
      if (isSelector(one.type) && at > 0 && isAny(given[at - 1]?.type)) continue;
      const giving = isAny(one.type) && isSelector(given[at + 1]?.type) ? TOLD : typeIn(index, one.type, arch);
      if (giving === null) return null;
      let name = RESERVED.has(one.name) ? `${one.name}_` : one.name;
      while (taken.has(name)) name += "_";
      taken.add(name);
      list.push(`${name}: ${giving.ts}`);
      if (giving === TOLD) told.push(name);
      all.push({ name, giving });
    }
    // An answer that is nothing is the error itself.
    const out = typeOut(index, throws ? { ...answer, written: `${answer.written.replace(/_Null\w+\s*$/, "")} _Nonnull` } : answer, owner, retained, arch);
    if (out === null) return null;
    const lines = ["const pool_ = appleHeld === 0 ? applePool() : 0;", "try {"], names = [...all.flatMap((one) => one.giving.names), ...out.names], seen = new Map<string, number>();
    if (throws) lines.push("  const place_ = appleErrorPlace();");
    for (const name of told) lines.push(`  const ${name}_told = appleTold(${name});`);
    if (told.length > 0 && !fitsCall(arch, 2, all.map((one) => one.giving))) return null;
    if (out.call !== "struct" && fitsCall(arch, target === "" ? 0 : 2, throws ? [...all.map((one) => one.giving), ERROR_PLACE] : all.map((one) => one.giving))) {
      const cut = target.lastIndexOf(", "), values = target === "" ? [] : [target.slice(0, cut), target.slice(cut + 2)], types: string[] = [];
      for (const { name, giving } of all) {
        const place = seen.get(giving.ts) ?? 0;
        seen.set(giving.ts, place + 1);
        types.push(...giving.calls ?? []);
        values.push(...giving.codes(name, place));
      }
      if (!throws && out.after !== undefined && all.every((one) => !one.giving.pooled)) {
        const before: string[] = [], ready = values.map((value) => {
          if (!value.includes("(") && !value.includes("?")) return value;
          before.push(`const value${before.length}_ = ${value};`);
          return `value${before.length - 1}_`;
        });
        const run = `${call(types, out.call)}(${ready.join(", ")})`;
        noteStructs(names, seen);
        const body = [...before, "const pool_ = appleHeld === 0 ? applePool() : 0;", out.call === "void" ? `${run};` : `const answer_ = ${run};`, ...out.after.kept ? ["appleRetain(answer_);"] : [], "if (pool_ !== 0) appleEnd(pool_);", ...out.call === "void" ? [] : [`return ${out.after.code("answer_", what)};`]];
        return { list: list.join(", "), answer: out, body: body.map((line) => `    ${line}`).join("\n"), names };
      }
      if (throws) { types.push("ptr"); values.push("place_"); }
      const run = `${call(types, out.call)}(${values.join(", ")})`;
      lines.push(out.call === "void" ? `  ${run};` : `  const answer_ = ${run};`);
    } else {
      if (target === "") return null;
      lines.push(`  const request_ = appleRequest(${target});`);
      all.forEach(({ name, giving: { stored: [type, code] } }, at) => lines.push(`  appleGive(request_, ${at + 2}, ${type === "struct" ? code(name) : `${cell(type)}(${code(name)})`});`));
      if (throws) lines.push(`  appleGive(request_, ${all.length + 2}, ${cell("ptr")}(place_));`);
      const run = "appleAnswer(request_)";
      lines.push(out.call === "void" ? `  ${run};` : `  const answer_ = ${out.call === "struct" ? run : `mem.${readAs(out.call)}(${run}, 0)`};`);
    }
    noteStructs(names, seen);
    // Who the program made for it, or who was asked, holds what it tells.
    const holder = out.call === "ptr" ? "answer_" : /^appleClass_\w+,/.test(target) ? "" : target.slice(0, target.lastIndexOf(", "));
    if (holder !== "") for (const name of told) lines.push(`  appleToldBy(${holder}, ${name}_told);`);
    if (throws) lines.push(`  appleCheck(${out.call === "u8" ? "answer_ !== 0" : out.call === "ptr" && out.ts !== "number" ? "!appleIsNothing(answer_)" : "true"}, place_, "${what}");`);
    const isTruth = throws && out.ts === "boolean";
    if (out.call !== "void" && !isTruth) lines.push(`  return ${out.code("answer_", what)};`);
    lines.push("} finally { if (pool_ !== 0) appleEnd(pool_); }");
    return { list: list.join(", "), answer: isTruth ? { ...out, ts: "void" } : out, body: lines.map((line) => `    ${line}`).join("\n"), names };
  };

  const writeMember = (owner: string, target: string, member: AppleMember): Written | null => {
    const parts = member.name.split(":"), last = member.params[member.params.length - 1];
    const shown = memberName(last !== undefined && isError(last.type) && parts[parts.length - 2] === "error" ? parts.slice(0, -2).join(":") : member.name);
    const made = !member.isStatic && member.kind === "method" && /^init(?![a-z])/.test(member.name), what = `${owner}.${shown}`;
    const isStatic = member.isStatic || made, prefix = isStatic ? "static " : "";
    const to = made ? `${send([], "ptr")}(${target}, ${selector("alloc")})` : isStatic ? target : referenceOf("this");
    if (member.kind === "property") {
      const read = crossing(what, [], member.type, member.retained, owner, send, `${to}, ${selector(member.getter ?? member.name)}`);
      if (read === null) return null;
      const lines = [words === undefined ? `  ${prefix}get ${member.name}(): ${read.answer.ts};` : `  ${prefix}get ${member.name}(): ${read.answer.ts} {\n${read.body}\n  }`];
      const mentioned = [...read.names];
      const write = member.setter === undefined ? null : crossing(what, [{ name: "value", type: member.type }], { written: "void", plain: "void" }, false, owner, send, `${to}, ${selector(member.setter)}`);
      if (write !== null) {
        const [held = "0"] = member.loose === true && !member.isStatic && words?.has("implement") === true ? typeIn(index, member.type, arch)?.codes("value", 0) ?? [] : [];
        const hold = held.includes("nativeReferenceOf") ? `\n    appleHold(${to}, ${selector(member.setter ?? "")}, ${held});` : "";
        lines.push(words === undefined ? `  ${prefix}set ${member.name}(${write.list});` : `  ${prefix}set ${member.name}(${write.list}) {\n${write.body}${hold}\n  }`);
        mentioned.push(...write.names);
      }
      return { signature: `${read.answer.ts}/${write?.list ?? ""}`, answer: read.answer.ts, code: lines.join("\n"), names: mentioned, isProperty: true };
    }
    const cross = crossing(what, member.params, made ? { written: `instancetype ${member.type.written.includes("_Nullable") ? "_Nullable" : "_Nonnull"}`, plain: "id" } : member.type, member.retained, owner, send, `${to}, ${selector(member.name)}`);
    if (cross === null) return null;
    const head = `  ${prefix}${shown}(${cross.list}): ${cross.answer.ts}`;
    return { signature: `(${cross.list})`, answer: cross.answer.ts, code: words === undefined ? `${head};` : `${head} {\n${cross.body}\n  }`, names: cross.names, isProperty: false };
  };

  const descends = (name: string, from: string): boolean => {
    for (let at: AppleClass | undefined = index.classes[name]; at !== undefined; at = at.base === undefined ? undefined : index.classes[at.base]) if (at.name === from) return true;
    return false;
  };
  /** TypeScript takes a member again only when it still serves whoever knows the one of the base. */
  const serves = (mine: Written, base: Written): boolean => {
    if (mine.isProperty !== base.isProperty || !mine.isProperty && mine.signature !== base.signature || mine.isProperty && !base.signature.endsWith("/")) return false;
    const bare = (text: string): string => text.replace(/ \| null$/, "");
    return (mine.answer === base.answer || descends(bare(mine.answer), bare(base.answer))) && (!mine.answer.endsWith("| null") || base.answer.endsWith("| null"));
  };
  const table = (key: string): AppleClass | undefined => key.startsWith("@") ? index.protocols[key.slice(1)] : index.classes[key];
  const protocolsOf = (known: AppleClass, out: Set<string> = new Set()): Set<string> => {
    for (const one of known.protocols) {
      const protocol = index.protocols[one];
      // What every object answers to is in the class NSObject.
      if (one === "NSObject" && known.name !== "NSObject" || protocol === undefined || out.has(one)) continue;
      out.add(one);
      protocolsOf(protocol, out);
    }
    return out;
  };
  const baseOf = (key: string, known: AppleClass): string | undefined => known.isProtocol ? "NSObject" : known.base;

  const called = new Map<string, Called[] | null>();
  /**
   * What the program answers for a protocol; null when it cannot be one, because it would need what has no form here. Of a class, the
   * methods that the program may have in place of the ones of the system: none is needed.
   */
  const calledOf = (known: AppleClass): Called[] | null => {
    const before = called.get(known.name);
    if (before !== undefined) return before;
    const all: Called[] = [], has = new Set<string>();
    let isWhole = true;
    const add = (selector: string, type: AppleType, given: readonly AppleType[], isNeeded: boolean, isOptional: boolean): void => {
      const shown = memberName(selector);
      if (has.has(selector) || !known.isProtocol && (HIDDEN.test(selector) || all.some((one) => one.shown === shown))) return;
      has.add(selector);
      const params = given.map((one) => ({ out: typeOut(index, one, "NSObject", false, arch), types: encodingOf(index, one) }));
      const shape = encodingOf(index, type), answer = shape === "v" ? null : typeIn(index, type, arch), whole = params.flatMap(({ out }) => out === null ? [] : [{ out }]);
      const under = known.isProtocol || isOptional ? undefined : typeOut(index, type, "NSObject", false, arch);
      if (shape === null || shape !== "v" && answer === null || whole.length !== params.length || under === null) { if (isNeeded) isWhole = false; return; }
      // Of an Intel Mac: what answers a structure that no register takes is sent on in another way.
      const far = arch === "x86_64" && (layoutOf(index, shape.slice(1, shape.indexOf("=")))?.bytes ?? 0) > 16 ? "&" : "";
      all.push({ shown, selector, types: `${far}${shape}@:${params.map((param) => param.types ?? "").join("")}`, params: whole, answer, isNeeded, under });
    };
    const from = new Set<AppleClass>();
    for (let at: AppleClass | undefined = known; at !== undefined && at.name !== "NSObject"; at = at.isProtocol || at.base === undefined ? undefined : index.classes[at.base]) {
      from.add(at);
      for (const one of protocolsOf(at)) { const protocol = index.protocols[one]; if (protocol !== undefined && one !== "NSObject") from.add(protocol); }
    }
    for (const { members } of from) for (const member of members) {
      if (member.isStatic || !known.isProtocol && /^init(?![a-z])/.test(member.name)) continue;
      const isOptional = member.optional === true, isNeeded = known.isProtocol && !isOptional;
      if (member.retained) { if (isNeeded) isWhole = false; continue; }
      if (member.kind === "method") { add(member.name, member.type, member.params.map((param) => param.type), isNeeded, isOptional); continue; }
      add(member.getter ?? member.name, member.type, [], isNeeded, isOptional);
      if (member.setter !== undefined) add(member.setter, { written: "void", plain: "void" }, [member.type], isNeeded, isOptional);
    }
    const answer = isWhole && all.length > 0 && new Set(all.map((one) => one.shown)).size === all.length ? all : null;
    called.set(known.name, answer);
    return answer;
  };
  const doesLines: string[] = [];
  /** `implement` makes an object that answers for a protocol, or one of a class of the system with methods of the program; `conform` is what a protocol adds to the second. */
  const writeImplement = (name: string, known: AppleClass): string[] => {
    const all = calledOf(known) ?? [], named = all.filter((one) => one.isNeeded || used(one.shown));
    // With no name that is right, the error says which ones are. A class has too many for that.
    const mine = named.length === 0 && known.isProtocol ? all : named, conforms = known.isProtocol && (words === undefined || words.has(`${name}.conform`));
    if (mine.length === 0 && known.isProtocol) return [];
    for (const one of mine) queue.push(...one.params.flatMap(({ out }) => out.names), ...one.answer?.names ?? [], ...one.under?.names ?? []);
    const taken = (one: Called): string => [...one.params.map(({ out }, at) => `v${at}: ${out.ts}`), ...one.under === undefined ? [] : [`base: () => ${one.under.ts}`]].join(", ");
    doesLines.push(`${words === undefined ? "" : "export "}interface ${name}_Does { ${mine.map((one) => `${one.shown}${one.isNeeded ? "" : "?"}: (${taken(one)}) => ${one.answer?.ts ?? "void"}`).join("; ") || "noneOfThese?: never"} }`);
    const head = `  static implement(does: ${name}_Does${known.isProtocol ? "" : ", ...also: AppleConforms[]"}): ${name}`, conform = `  static conform(does: ${name}_Does): AppleConforms`;
    if (words === undefined) return [`${head};`, ...conforms ? [`${conform};`] : []];
    const given = mine.map((one, at) => { const text = `"${at === 0 ? "" : " "}${one.selector} ${one.types}"`; return one.isNeeded ? text : `(does.${one.shown} === undefined ? "${at === 0 ? "" : " "}- v@:" : ${text})`; }).join(" + ") || '""';
    const cases = mine.map((one, which) => {
      const what = `${name}.${one.shown}`, { answer, under } = one;
      noteStructs([...one.params.flatMap(({ out }) => out.names), ...answer?.names ?? [], ...under?.names ?? []], new Map());
      const valueAt = (out: Answer, place: string): string => out.code(out.call === "struct" ? place : `mem.${readAs(out.call)}(${place}, 0)`, what);
      const reads = one.params.map(({ out }, at) => `const v${at} = ${valueAt(out, `appleGivenAt(call_, ${at})`)};`);
      if (under !== undefined) reads.push(`const base_ = (): ${under.ts} => { appleUnder(call_, "${one.selector}");${under.call === "void" ? "" : ` return ${valueAt(under, "appleUnderAnswer(call_)")};`} };`);
      const call = `${one.isNeeded ? `does.${one.shown}` : "does_"}(${[...one.params.map((_, at) => `v${at}`), ...under === undefined ? [] : ["base_"]].join(", ")})`;
      const run = answer === null ? `${call};` : `const answer_ = ${call}; appleAnswerWith(call_, ${answer.stored[0] === "struct" ? answer.stored[1]("answer_") : `${cell(answer.stored[0])}(${answered(answer, "answer_")})`});`;
      return `      if (which_ === ${which}) { ${reads.join(" ")} ${one.isNeeded ? run : `const { ${one.shown}: does_ } = does; if (does_ !== undefined) { ${run} }`} }`;
    });
    const body = [`(${mine.length === 0 ? "" : "which_: number, call_: ptr"}): void => {`, ...cases, "    }"].join("\n"), called = known.runtimeName ?? known.name;
    if (!known.isProtocol) return [`${head} {`, `    return ${name}.nativeWrap(appleOver("${called}", ${given}, ${body}, also));`, "  }"];
    if (!conforms) return [`${head} {`, `    return ${name}.nativeWrap(appleListen("${called}", ${given}, ${body}));`, "  }"];
    return [`${conform} {`, `    return { protocol: "${called}", given: ${given}, does: ${body} };`, "  }", `${head} { const { given, does: answers } = ${name}.conform(does); return ${name}.nativeWrap(appleListen("${called}", given, answers)); }`];
  };

  const writeClass = (key: string): WrittenClass | undefined => {
    const before = written.get(key);
    if (before !== undefined) return before;
    const known = table(key);
    if (known === undefined) return undefined;
    const name = shownName(index, key), baseKey = baseOf(key, known), base = baseKey === undefined ? undefined : writeClass(baseKey);
    const target = `appleClass_${name}`, mine = new Map<string, Written>();
    names.set(target, `const ${target} = ${known.isProtocol ? "appleProtocol" : "appleClass"}("${known.runtimeName ?? known.name}");`);
    const self: WrittenClass = { name, key, base: base?.key, members: mine, open: `export ${words === undefined ? "declare " : ""}class ${name} extends ${base?.name ?? "NativeObject"} {` };
    written.set(key, self);
    const add = (member: AppleMember, inherited: boolean): void => {
      if (HIDDEN.test(member.name) || known.isProtocol && (member.isStatic || member.name.startsWith("init"))) return;
      const last = member.params[member.params.length - 1];
      const shown = memberName(last !== undefined && isError(last.type) ? member.name.replace(/:error:$/, ":") : member.name);
      if (!used(shown)) return;
      const made = !member.isStatic && /^init(?![a-z])/.test(member.name) && member.kind === "method";
      if (inherited && !made && !/\binstancetype\b/.test(member.type.written)) return;
      const slot = `${member.isStatic || made ? "static " : ""}${shown}`;
      if (mine.has(slot)) return;
      const one = writeMember(name, target, member);
      if (one === null) return;
      for (let at = base; at !== undefined; at = at.base === undefined ? undefined : written.get(at.base)) {
        const above = at.members.get(slot);
        if (above === undefined) continue;
        if (above.signature === one.signature && above.answer === one.answer || !serves(one, above)) return;
        break;
      }
      mine.set(slot, one);
      queue.push(...one.names);
    };
    for (const member of known.members) if (member.kind === "property") add(member, false);
    for (const member of known.members) if (member.kind === "method") add(member, false);
    for (const one of protocolsOf(known)) for (const member of index.protocols[one]?.members ?? []) add(member, false);
    const acts = known.members.some((one) => one.kind === "property" && one.name === "action" && one.setter !== undefined && /^SEL\b/.test(one.type.written));
    const isTold = (at: WrittenClass | undefined): boolean => at !== undefined && (at.members.has("onAction") || isTold(at.base === undefined ? undefined : written.get(at.base)));
    if (acts && !known.isProtocol && used("onAction") && !isTold(base)) {
      const head = "  onAction(does: () => void): void";
      mine.set("onAction", { signature: "(does: () => void)", answer: "void", names: [], isProperty: false, code: words === undefined ? `${head};` : `${head} { appleAct(${referenceOf("this")}, does); }` });
    }
    for (let at = baseKey === undefined ? undefined : table(baseKey); at !== undefined && !known.isProtocol; at = at.base === undefined ? undefined : index.classes[at.base]) for (const member of at.members) add(member, true);
    return self;
  };

  const modules = new Map<string, string>(), loose: string[] = [], functions: string[] = [];
  for (const framework of [...frameworks, ...params.code?.files ?? []]) {
    const shown: string[] = [];
    for (const [prefix, all] of [["", index.classes], ["@", index.protocols]] as const) {
      for (const one of Object.values(all)) {
        const key = `${prefix}${one.name}`, name = shownName(index, key);
        if (one.framework === framework && shows(name) && writeClass(key) !== undefined) shown.push(name);
      }
    }
    for (const [name, constant] of Object.entries(index.constants)) {
      if (constant.framework !== framework || !shows(name)) continue;
      if (constant.value !== undefined) loose.push(words === undefined ? `export declare const ${name}: ${JSON.stringify(constant.value)};` : `export const ${name} = ${JSON.stringify(constant.value)};`);
      else {
        const out = constant.type === undefined ? null : typeOut(index, { ...constant.type, written: `${constant.type.written.replace(/\bconst\s*$/, "").replace(/_N\w+\s*$/, "")} _Nonnull` }, "NSObject", false);
        if (out === null || out.ts !== "string") continue;
        loose.push(words === undefined ? `export declare const ${name}: string;` : `export const ${name} = appleTextConstant("${name}");`);
      }
      shown.push(name);
    }
    for (const [name, one] of Object.entries(index.functions)) {
      if (one.framework !== framework || !shows(name)) continue;
      const cross = crossing(name, one.params, one.type, one.retained, "NSObject", (types, answer) => {
        functions.push(`const appleC_${name} = appleCalls.fn<(${types.map((type, at) => `v${at}: ${type}`).join(", ")}) => ${answer}>("${name}");`);
        return `appleC_${name}`;
      }, "");
      if (cross === null) continue;
      queue.push(...cross.names);
      loose.push(`export ${words === undefined ? "declare " : ""}function ${name}(${cross.list}): ${cross.answer.ts}${words === undefined ? ";" : ` {\n${cross.body}\n}`}`);
      shown.push(name);
    }
    // `CGRect` and the like are of CoreFoundation, which every framework shows as its own.
    if (framework === "Foundation" && shows("autoreleasepool")) {
      loose.push(words === undefined ? "export declare function autoreleasepool<T>(work: () => T): T;" : `export { autoreleasepool } from "${RUNTIME}";`);
      shown.push("autoreleasepool");
    }
    const types = Object.entries(index.structs).filter(([name, one]) => (one.framework === framework || one.framework === "CoreFoundation") && !name.startsWith("_") && shows(name) && index.classes[name] === undefined && layoutOf(index, name) !== null).map(([name]) => name);
    for (const name of types) queue.push(`#${name}`);
    modules.set(framework, `export { ${shown.join(", ")} } from "${params.classesPath}";\n${types.length === 0 ? "" : `export type { ${types.join(", ")} } from "${params.classesPath}";\n`}`);
  }
  const shapes = new Map<string, string>(), implemented = new Map<string, string[]>(), blockLines = new Map<string, string>(), rawLines = new Map<string, string>();
  const isImplemented = (one: WrittenClass): boolean => one.name !== "NSObject" && (words === undefined ? one.key.startsWith("@") || shows(one.name) : (one.key.startsWith("@") ? words.has("implement") && words.has(one.name) || words.has(`${one.name}.conform`) : words.has(`${one.name}.implement`)));
  const next = (): string | undefined => {
    const one = queue.pop();
    if (one !== undefined) return one;
    // What a protocol asks of the program names more classes.
    for (const known of written.values()) {
      const protocol = isImplemented(known) && !implemented.has(known.name) ? table(known.key) : undefined;
      if (protocol === undefined) continue;
      implemented.set(known.name, writeImplement(known.name, protocol));
      return next();
    }
    return undefined;
  };
  for (let one = next(); one !== undefined; one = next()) {
    if (one.startsWith("^")) {
      if (blockLines.has(one)) continue;
      const form = writeBlock(index, one, arch);
      if (form === null) continue;
      blockLines.set(one, form.code());
      if (form.raw !== null) rawLines.set(form.raw.name, form.raw.code);
      noteStructs(form.names, new Map());
      queue.push(...form.names);
      continue;
    }
    if (!one.startsWith("#")) { writeClass(one); continue; }
    const name = one.slice(1);
    if (shapes.has(name)) continue;
    const { type, code, names: inside } = writeStruct(index, name, structs.get(name) ?? 1);
    shapes.set(name, `export ${type}`);
    structCode.set(name, code);
    queue.push(...inside);
  }

  // A structure may come to a block after its type was written.
  for (const [name, type] of shapes) if (words !== undefined && structs.has(name)) shapes.set(name, `${type}\n${structCode.get(name) ?? ""}`);

  const classes = [...written.values()].map((one) => {
    const known = table(one.key), brands = new Set([one.name]);
    if (known !== undefined) for (const protocol of protocolsOf(known)) if (written.has(`@${protocol}`)) brands.add(shownName(index, `@${protocol}`));
    const target = `appleClass_${one.name}`, asked = known?.isProtocol === true ? "appleConforms" : "appleIsKind";
    const lines = [one.open, ...[...brands].map((brand) => `  declare readonly "~${brand}": true;`)];
    if (words === undefined) lines.push("  protected constructor();", `  static nativeWrap(reference: ptr): ${one.name};`, `  static fromPointer(pointer: ptr): ${one.name};`, `  static cast(object: NSObject): ${one.name} | null;`);
    else {
      lines.push("  protected constructor(reference: ptr) { super(reference); }", `  static nativeWrap(reference: ptr): ${one.name} { return new ${one.name}(reference); }`);
      if (used("fromPointer")) lines.push(`  static fromPointer(pointer: ptr): ${one.name} { return new ${one.name}(appleAt(pointer, ${target}, ${known?.isProtocol === true}, "${one.name}")); }`);
      if (used("cast")) lines.push(`  static cast(object: NSObject): ${one.name} | null { return ${asked}(object, ${target}) ? new ${one.name}(appleKept(nativeReferenceOf(object), "cast")) : null; }`);
    }
    lines.push(...implemented.get(one.name) ?? []);
    const value = VALUES[one.key];
    if (value !== undefined && words === undefined) lines.push(`  get nativeValue(): ${value[0]};`);
    else if (value !== undefined && used("nativeValue")) lines.push(`  get nativeValue(): ${value[0]} {`, "    const pool_ = appleHeld === 0 ? applePool() : 0;", `    try { return ${value[1]}(nativeReferenceOf(this)); } finally { if (pool_ !== 0) appleEnd(pool_); }`, "  }");
    return [...lines, ...[...one.members.values()].map((member) => member.code), "}"].join("\n");
  });
  const head = words === undefined ? [`import type { ptr } from "native:ffi";`, `export declare class NativeObject {`, "  protected constructor(reference: ptr);", "  get nativeReference(): ptr;", "  nativeRelease(): void;", "}", "export interface AppleConforms { protocol: string; given: string; does: (which: number, call: ptr) => void }"] : [
    `import "native:string";`, `import { foreign } from "native:ffi";`, `import type { f32, f64, i16, i32, i8, isize, ptr, u16, u32, u8, usize } from "native:ffi";`, `import { framework, linkFlag } from "native:link";`, `import { mem } from "native:mem";`,
    `import { NativeObject, nativeReferenceOf } from "${NATIVE_OBJECT_SOURCE}";`, "", ...new Set(frameworks.map((one) => `framework("${one.split("/")[0]}");`)), ...(params.code?.link ?? []).map((one) => `linkFlag(${JSON.stringify(one)});`), `const appleCalls = foreign.lib("c");`, ...calls.values(), ...functions, ...names.values(), ...cells.size === 0 ? [] : ["const appleCell = appleRoom(8);"], ...cells.values(),
  ];
  const body = [...head, ...shapes.values(), ...doesLines, ...classes, ...words === undefined ? [] : blockLines.values(), ...loose].join("\n");
  const from = (names: readonly string[], file: string): string => { const seen = names.filter((name) => new RegExp(`\\b${name}\\b`).test(body)); return seen.length === 0 ? "" : `import { ${seen.join(", ")} } from "${file}";\n`; };
  if (words === undefined) return { modules, classes: body };
  const conforms = body.includes("AppleConforms") ? `import type { AppleConforms } from "${LISTENER}";\n` : "";
  const raw = [...rawLines.keys()], blocks = raw.length === 0 ? undefined : [
    'import { abi } from "native:ffi";', 'import type { f32, f64, i16, i32, i8, isize, u16, u32, u8, usize } from "native:ffi";', 'import { mem } from "native:mem";', `import { calledBlock, calledRoomBack, calledRoomOf } from "${CALLED}";`, "", '"use raw";', "", ...rawLines.values(), ""].join("\n");
  return { modules, blocks, classes: `${conforms}${from(RUNTIME_NAMES, RUNTIME)}${from(LISTENER_NAMES, LISTENER)}${blocks === undefined ? "" : from(raw, params.blocksPath ?? "")}${body}\n` };
}
