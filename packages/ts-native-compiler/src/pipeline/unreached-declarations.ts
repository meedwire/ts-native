/**
 * What the program, and the runtime woven in it, declare at the top of their modules and nobody names: a class, a function, a constant that only
 * holds a value. Making a class writes the address of each of its methods, so one that nobody uses would hold all of them, and what they call, in
 * the binary (KNOWN_ISSUES §673). A program that imports one name of a library has all the modules that its entry names, and pays only for what it
 * reaches. The cut in the assembly runs only where the compiler links: for Windows and Android this is the one there is (§721).
 */
import { isExportedSharedSymbol } from "@meedwire/ts-native-asm/exported-symbols";
import { NATIVE_POW_RUNTIME } from "../features/ts/catalog.ts";
import type { IRNode, TopLevelStmt } from "../ir/nodes.ts";

/** What no statement names and the emitter calls: a failed `expect`, the loop of a task in the place of the host's (features/threads), and each turn of a loop with an observer. */
const CALLED_BY_EMITTER: ReadonlySet<string> = new Set(["__ntsc_test_mark_failure", "__ntsc_host_loop_out", "__ntsc_performance_tick"]);
/** What the emitter calls for an operation that a statement writes by another name: `x **= 2`, `bytes[i] += 1`, `bytes[i]++`. */
const CALLED_FOR: ReadonlyMap<string, readonly string[]> = new Map([
  ["powAssign", [NATIVE_POW_RUNTIME]],
  ["__ntsc_typed_update", ["__ntsc_typed_get", "__ntsc_typed_set", NATIVE_POW_RUNTIME]],
  ["__ntsc_typed_incdec", ["__ntsc_typed_get", "__ntsc_typed_set"]],
]);

/** `JSON.parse<T>`: the text of the schema `T` begins with its id, and the emitter calls the two functions made for it. */
const JSON_SCHEMA = /^JTP1\|([^|]+)\|/;
const ofSchema = (id: string): readonly string[] => [`__ntsc_json_parse_schema_cold_${id}`, `__ntsc_json_clone_schema_${id}`];

/** Whether making this value does nothing else and reads nothing that may not be there yet. */
function isQuiet(value: IRNode): boolean {
  switch (value.kind) {
    case "Literal": case "StringLiteral": case "BooleanLiteral": case "NullLiteral": case "UndefinedLiteral": return true;
    case "Closure": return value.selfSlot !== true && isQuiet(value.environment);
    case "ArrayLiteral": return value.elements.every(isQuiet);
    case "ObjectLiteral": return isClass(value) ? isQuietClass(value) : value.properties.every((one) => isQuiet(one.value) || one.value.kind === "Identifier");
    default: return false;
  }
}
type ObjectNode = Extract<IRNode, { kind: "ObjectLiteral" }>;
const slot = (value: ObjectNode, key: string): IRNode | undefined => value.properties.find((one) => one.key === key)?.value;
const isClass = (value: ObjectNode): boolean => slot(value, "__classKind") !== undefined;
/** A static field, a static block and the class that reads its own name run something when the class is made. */
function isQuietClass(value: ObjectNode): boolean {
  const own = slot(value, "__staticMembers"), base = slot(value, "__extends");
  return slot(value, "__self") === undefined && (base?.kind === "NullLiteral" || base?.kind === "Identifier") && own?.kind === "ArrayLiteral" &&
    own.elements.every((one) => { const kind = one.kind === "ObjectLiteral" ? slot(one, "kind") : undefined; return kind?.kind === "StringLiteral" && kind.value === "method"; });
}

/** The name of a declaration that may go, or nothing for a statement that stays. */
function nameOf(stmt: TopLevelStmt): string | undefined {
  if (stmt.kind === "decl") return isQuiet(stmt.initializer) ? stmt.name : undefined;
  return stmt.kind === "function" && stmt.rawAbi === undefined && stmt.ffi === undefined && stmt.rawLane !== true ? stmt.name : undefined;
}
/** Every text written in `value`, but for the names of members and of properties: what an unknown node calls its field does not matter. */
function eachName(value: unknown, tell: (name: string) => void): void {
  if (typeof value === "string") { tell(value); return; }
  if (value === null || typeof value !== "object") return;
  if (Array.isArray(value)) { for (const item of value) eachName(item, tell); return; }
  const node = value as Record<string, unknown>, isMember = node["kind"] === "MemberAccess" && node["computed"] === false, isProperty = typeof node["key"] === "string" && "value" in node;
  for (const key in node) if (key !== "loc" && !(isMember && key === "property") && !(isProperty && key === "key")) eachName(node[key], tell);
}

/** What every line of a function means by these names is its own: its parameters, and what it declares outside of any block. */
function ownNamesOf(stmt: TopLevelStmt): ReadonlySet<string> {
  return new Set(stmt.kind === "function" ? [...stmt.params, ...stmt.body.flatMap((one) => one.kind === "decl" ? [one.name] : [])] : []);
}

/** What `statements` declare, at the top. */
export function topLevelNamesOf(statements: readonly TopLevelStmt[]): ReadonlySet<string> {
  return new Set(statements.flatMap((stmt) => stmt.kind === "decl" || stmt.kind === "function" ? [stmt.name] : []));
}
/** `statements` without the declarations that nothing that stays names. `calledByHost`: what each feature says that a host looks up by name. */
export function stripUnreachedDeclarations(statements: TopLevelStmt[], calledByHost: ReadonlySet<string>): TopLevelStmt[] {
  const waiting = new Map<string, TopLevelStmt[]>(), next: TopLevelStmt[] = [], stays = new Set<TopLevelStmt>();
  for (const stmt of statements) {
    const name = nameOf(stmt);
    // What a library shows is called from outside, by its name.
    if (name === undefined || CALLED_BY_EMITTER.has(name) || calledByHost.has(name) || isExportedSharedSymbol(name, true)) next.push(stmt);
    else waiting.set(name, [...waiting.get(name) ?? [], stmt]);
  }
  for (let stmt = next.pop(); stmt !== undefined; stmt = next.pop()) {
    stays.add(stmt);
    const local = ownNamesOf(stmt);
    const reach = (name: string): void => {
      const found = waiting.get(name);
      if (found === undefined || local.has(name)) return;
      waiting.delete(name);
      next.push(...found);
    };
    eachName(stmt, (name) => {
      reach(name);
      CALLED_FOR.get(name)?.forEach(reach);
      const schema = JSON_SCHEMA.exec(name)?.[1];
      if (schema !== undefined) ofSchema(schema).forEach(reach);
    });
  }
  return statements.filter((stmt) => stays.has(stmt));
}
