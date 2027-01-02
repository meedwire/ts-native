/**
 * Methods of a Date, a Map, a Set, a list, a text, a number or a promise, called through a type that says only part of them: `{ getDate(): number }`,
 * `Date | Account`, `T extends { slice(from: number): T }`. The pass of each type rewrites a call when the checker says that the receiver is one of them; here
 * it does not say, and the value keeps no method to find. The call stays as it is, which is what an object of the program needs, and carries what to do
 * when it finds no function (`IRCall.builtin`). Reading the method with no call, and asking for it with `in`, answer as if it were there.
 */
import ts from "typescript";
import type { IRCall, IRIdentifier, IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { sourceNodeOf } from "../../ir/source-node.ts";
import { memberSourceOf, sourceExpressionOf } from "../../optimizer/member-source.ts";
import type { StringUnicodeRuntime } from "../../runtime/capability-types.ts";
import type { FeatureModule, FeatureState } from "../contracts.ts";
import { CASE_METHODS } from "../string/unicode.ts";
import { askedAt, type Asked, type Choice } from "./asked.ts";
import { BUILTINS, ITERATOR_MAKERS, type Builtin, type BuiltinId } from "./builtins.ts";

export interface BuiltinMethodsBindings {
  /** The methods of each type that the program may call. */
  asked: ReadonlyMap<BuiltinId, ReadonlySet<string>>;
  states: readonly FeatureState[];
}

/** The values that only a program that imports them has: without their runtime there is none to find. */
const OWN_FEATURE: Partial<Record<BuiltinId, string>> = {
  date: "native:date", map: "native:map", mapiter: "native:map", set: "native:set", setiter: "native:set", promise: "native:async",
};

function collectAsked(program: ts.Program): ReadonlyMap<BuiltinId, ReadonlySet<string>> {
  const calls = new Map<BuiltinId, Set<string>>(), checker = program.getTypeChecker();
  const visit = (node: ts.Node): void => {
    const asked = ts.isCallExpression(node) ? askedAt(node.expression, checker) : null;
    if (asked !== null) for (const { method, builtins } of asked.choices) for (const id of builtins) calls.set(id, (calls.get(id) ?? new Set()).add(method));
    ts.forEachChild(node, visit);
  };
  for (const source of program.getSourceFiles()) if (!source.isDeclarationFile) visit(source);
  return calls;
}

const isNodeOf = <K extends IRNode["kind"]>(value: object, kind: K): value is Extract<IRNode, { kind: K }> => "kind" in value && value.kind === kind;

/** What a pattern takes: `name` in `const { name } = value` and in `({ name } = value)`. */
const isTaken = (node: ts.Node): boolean => ts.isBindingElement(node) || ts.isShorthandPropertyAssignment(node) || ts.isPropertyAssignment(node);

/** What changes at each place: a call, a property that is read and not called, and `in`. */
interface Changes {
  call(call: IRCall): IRCall;
  read(member: Extract<IRNode, { kind: "MemberAccess" }>): IRNode;
  within(test: Extract<IRNode, { kind: "Binary" }>): IRNode;
}

/** `value` with what `changes` makes of it, and the same object where nothing changed. `place`: it is called or written, not read. */
function rewritten(value: object, changes: Changes, place = false): object {
  if (Array.isArray(value)) {
    const made = value.map((item: unknown) => typeof item === "object" && item !== null ? rewritten(item, changes) : item);
    return made.some((item, index) => item !== value[index]) ? made : value;
  }
  let made: object | undefined;
  for (const [key, child] of Object.entries(value)) {
    if (key === "loc" || typeof child !== "object" || child === null) continue;
    const next = rewritten(child, changes, key === "callee" || key === "target");
    if (next !== child) made = { ...(made ?? value), [key]: next };
  }
  const out = made ?? value;
  if (isNodeOf(out, "Call")) return changes.call(out);
  if (isNodeOf(out, "MemberAccess")) return place ? out : changes.read(out);
  return isNodeOf(out, "Binary") && out.op === "in" ? changes.within(out) : out;
}

const name = (text: string): IRIdentifier => ({ kind: "Identifier", name: text });
const and = (left: IRNode, right: IRNode): IRNode => ({ kind: "Binary", op: "and", left, right });
const or = (left: IRNode, right: IRNode): IRNode => ({ kind: "Binary", op: "or", left, right });
interface Helpers { names: NonNullable<IRCall["builtin"]>; functions: TopLevelStmt[] }
/** No checker sees these functions: what is not said here would be guessed from the body, and a wrong guess reads a value as another. */
const made = (named: string, params: string[], returnType: "boolean" | "unknown", body: TopLevelStmt[]): TopLevelStmt =>
  ({ kind: "function", name: named, params, paramTypes: params.map(() => "unknown"), returnType, returnTypeSource: "checker", body });
const gives = (named: string, params: string[], returnType: "boolean" | "unknown", value: IRNode): TopLevelStmt => made(named, params, returnType, [{ kind: "return", value }]);

const VALUE = name("value");
const calls = (callee: IRIdentifier, args: IRNode[], loc: IRNode["loc"]): IRNode => ({ kind: "Call", callee, args, loc });

/** The entries of `BUILTINS` that a choice names, in their order. */
const builtinsOf = (choice: Choice): readonly Builtin[] => BUILTINS.filter((builtin) => choice.builtins.includes(builtin.id));
/** The name of what answers for these choices. */
const idOf = (choices: readonly Choice[]): string => choices.flatMap(({ method, builtins }) => [method, ...builtins]).join("_");

/** A function that fails when called, as a method without its value does. */
function loose(method: string): { name: string; function: TopLevelStmt } {
  const named = `__ntsc_builtin_loose_${method}`;
  return { name: named, function: made(named, [], "unknown", [{ kind: "decl", name: method, initializer: { kind: "UndefinedLiteral" } }, { kind: "return", value: calls(name(method), [], undefined) }]) };
}

/** The functions of `IRCall.builtin` for the calls of a method with so many arguments, or with one list of them. */
function helpersOfCall({ choices, byKey, listed }: Asked, count: number | "list"): Helpers | null {
  // The call does not say which method the key names, and a value of these has to be told from one that lacks it.
  if (byKey) {
    const fails = loose("method"), test = `__ntsc_builtin_has_${idOf(choices)}`;
    return {
      names: { test: name(test), call: name(fails.name) },
      functions: [fails.function, gives(test, ["value"], "boolean", choices.flatMap(builtinsOf).map((builtin) => builtin.test(VALUE)).reduce(or))],
    };
  }
  const [{ method }] = choices, builtins = builtinsOf(choices[0]);
  const params = count === "list" ? ["list"] : Array.from({ length: count }, (_, index) => `a${index}`);
  const element = (index: number): IRNode => ({ kind: "MemberAccess", object: name("list"), property: { kind: "Literal", value: index }, computed: true });
  const answers = builtins.flatMap((builtin) => {
    const call = count !== "list" ? builtin.call(method, VALUE, params.map(name))
      : builtin.callList?.(method, VALUE, name("list")) ?? (builtin.spread === 0 ? null : builtin.call(method, VALUE, Array.from({ length: builtin.spread }, (_, index) => element(index))));
    return call === null ? [] : [{ builtin, call: listed && ITERATOR_MAKERS.has(method) ? builtin.listed?.(call) ?? call : call }];
  });
  const last = answers.at(-1);
  if (last === undefined) return null;
  const id = [method, count, ...listed ? ["listed"] : [], ...answers.map(({ builtin }) => builtin.id)].join("_"), test = `__ntsc_builtin_has_${id}`, call = `__ntsc_builtin_call_${id}`;
  // The last one needs no question: the call is made only for a value that passed the test.
  const chosen = answers.slice(0, -1).reduceRight<IRNode>((otherwise, answer) =>
    ({ kind: "Conditional", condition: answer.builtin.test(VALUE), consequent: answer.call, alternate: otherwise }), last.call);
  return {
    names: { test: name(test), call: name(call) },
    functions: [gives(test, ["value"], "boolean", answers.map(({ builtin }) => builtin.test(VALUE)).reduce(or)), gives(call, ["value", ...params], "unknown", chosen)],
  };
}

/** The function that answers `value.method` and the one that answers `"method" in value`, which get the key too when only the program knows it. */
function helpersOfUse({ choices, byKey, use }: Asked): Helpers {
  const KEY = name("key"), params = !byKey ? ["value"] : use === "in" ? ["key", "value"] : ["value", "key"], written: IRNode = { kind: "StringLiteral", value: choices[0].method };
  const test = choices.map((choice) => {
    const has = builtinsOf(choice).map((builtin) => builtin.test(VALUE)).reduce(or);
    return byKey ? and({ kind: "Binary", op: "strictEq", left: KEY, right: { kind: "StringLiteral", value: choice.method } }, has) : has;
  }).reduce(or);
  const named = name(`__ntsc_builtin_${use}_${byKey ? "key_" : ""}${idOf(choices)}`), names = { test: named, call: named };
  if (use === "in") {
    return { names, functions: [gives(named.name, params, "boolean", { kind: "Conditional", condition: test, consequent: { kind: "BooleanLiteral", value: true }, alternate: { kind: "Binary", op: "in", left: byKey ? KEY : written, right: VALUE } })] };
  }
  const found = name("found"), fails = loose(byKey ? "method" : choices[0].method);
  return {
    names,
    functions: [
      fails.function,
      made(named.name, params, "unknown", [
        { kind: "decl", name: "found", initializer: byKey ? { kind: "MemberAccess", object: VALUE, property: KEY, computed: true } : { kind: "MemberAccess", object: VALUE, property: choices[0].method, computed: false } },
        { kind: "return", value: { kind: "Conditional", condition: and({ kind: "Binary", op: "strictEq", left: found, right: { kind: "UndefinedLiteral" } }, test), consequent: name(fails.name), alternate: found } },
      ]),
    ],
  };
}

export const nativeBuiltinMethodsFeature: FeatureModule<BuiltinMethodsBindings, {}> = {
  id: "native:builtin-methods",
  collectBindings: (program) => ({ asked: collectAsked(program), states: [] }),
  collectRuntimeCapabilities(params): void {
    params.bindings.states = params.featureStates;
    const { asked } = params.bindings, { nativeArray, nativeString, nativeGlobals } = params.manifest;
    if (asked.has("array")) nativeArray.runtime = true;
    const text = asked.get("string");
    if (text !== undefined) {
      nativeString.enabled = true;
      const needed: StringUnicodeRuntime[] = [];
      if ([...text].some((method) => CASE_METHODS.has(method))) needed.push("case");
      nativeString.unicode = [...new Set([...nativeString.unicode, ...needed])].sort();
    }
    if (asked.has("number")) nativeGlobals.numberMethods = true;
    if (asked.has("any")) nativeGlobals.valueText = true;
  },
  runtimeCapabilitiesFromManifest: () => ({}),
  runtimeModules: () => [],
  transformStatements(params) {
    const { bindings, checkerByFile, checker } = params;
    const woven = new Set(bindings.states.filter((state) => state.runtimeModules.length > 0).map((state) => state.feature.id));
    const isHere = (id: BuiltinId): boolean => { const feature = OWN_FEATURE[id]; return feature === undefined || woven.has(feature); };
    const known = new Map<string, Helpers | null>();
    /** Nothing is asked of a runtime: it says the type of what it is given. */
    const askedOf = (source: ts.Node | null | undefined): Asked | null => {
      if (source === null || source === undefined || checkerByFile?.has(source.getSourceFile().fileName) === true) return null;
      const asked = askedAt(source, checker);
      const [first, ...others] = (asked?.choices ?? []).map((choice) => ({ ...choice, builtins: choice.builtins.filter(isHere) })).filter((choice) => choice.builtins.length > 0);
      return asked === null || first === undefined ? null : { ...asked, choices: [first, ...others] };
    };
    const helpersOf = (asked: Asked, count: number | "list"): Helpers | null => {
      const key = [asked.use, asked.byKey, count, asked.listed, idOf(asked.choices)].join(" "), found = known.get(key);
      if (found !== undefined) return found;
      const helpers = asked.use === "call" ? helpersOfCall(asked, count) : helpersOfUse(asked);
      known.set(key, helpers);
      return helpers;
    };
    const answered = (asked: Asked | null, value: IRNode, key: IRNode | string, otherwise: IRNode): IRNode => {
      const helpers = asked === null ? null : helpersOf(asked, 0);
      return helpers === null ? otherwise : calls(helpers.names.call, asked?.byKey !== true || typeof key === "string" ? [value] : asked.use === "in" ? [key, value] : [value, key], otherwise.loc);
    };
    const changes: Changes = {
      call(call) {
        if (call.thisArg === undefined || call.isNew === true || call.explicitThis === true || call.callee.kind !== "MemberAccess") return call;
        const asked = askedOf(memberSourceOf(call.callee)), helpers = asked?.use === "call" ? helpersOf(asked, call.spreadArgs === true ? "list" : call.args.length) : null;
        return helpers === null ? call : { ...call, builtin: helpers.names };
      },
      read(member) {
        const taken = sourceNodeOf(member.loc), asked = askedOf(taken !== undefined && isTaken(taken) ? taken : memberSourceOf(member));
        return asked?.use === "read" ? answered(asked, member.object, member.property, member) : member;
      },
      within: (test) => answered(askedOf(sourceExpressionOf(test)), test.right, test.left, test),
    };
    const statements = params.statements.map((stmt) => rewritten(stmt, changes) as TopLevelStmt);
    return [...new Map([...known.values()].flatMap((one) => one?.functions ?? []).map((stmt) => [stmt.kind === "function" ? stmt.name : "", stmt])).values(), ...statements];
  },
  extendSkipNames(): void {},
};
