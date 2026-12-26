/**
 * Class members whose environment is the receiver itself.
 *
 * A bound class member gets a record `{ this, super, outer }`, allocated for each call because a nested closure may keep
 * it. A member that only takes `this` from it needs no record: here `_env.this` becomes the name of the environment
 * parameter, its function object says so (`FunctionHeapFlags.ReceiverEnvironment`), and whoever binds a call passes the
 * receiver in place of the record.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import type { IRFunctionDeclaration, IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { mapNodeChildren, mapStmtChildren } from "./f64-abi.ts";

/** What the body of such a member calls its receiver. */
export const RECEIVER_NAME = "__ntsc_receiver";
const ENVIRONMENT = "_env";

function receiverBody(fn: IRFunctionDeclaration): TopLevelStmt[] | null {
  let needsRecord = false;
  const isReceiver = (node: IRNode): boolean =>
    ((node.kind === "MemberAccess" && !node.computed && node.property === "this") || (node.kind === "LoadField" && node.field === "this")) &&
    node.object.kind === "Identifier" && node.object.name === ENVIRONMENT;
  const expression = (node: IRNode): IRNode => {
    if (isReceiver(node)) return { kind: "Identifier", name: RECEIVER_NAME, loc: node.loc };
    if (node.kind === "Identifier" && node.name === ENVIRONMENT) needsRecord = true;
    return mapNodeChildren(node, expression);
  };
  const statement = (stmt: TopLevelStmt): TopLevelStmt => {
    if (stmt.kind === "function") needsRecord = true;
    return mapStmtChildren(stmt, expression, list);
  };
  const list = (statements: TopLevelStmt[]): TopLevelStmt[] => statements.map(statement);
  const body = list(fn.body);
  return needsRecord ? null : body;
}

/**
 * A constructor that only gives its parameters to `super`, in their order: `new` calls the one of the base in its place,
 * and makes no record for the two ends of `super`. The answer is how many it takes, or `null` for any number of them.
 */
function passesOn(fn: IRFunctionDeclaration): number | null | undefined {
  const [first, ...rest] = fn.body, call = first?.kind === "expr" ? first.ir : undefined;
  if (rest.length > 0 || call?.kind !== "Call" || call.isNew === true) return undefined;
  const target = call.callee;
  if (target.kind !== "MemberAccess" || target.computed || target.property !== "super" || target.object.kind !== "Identifier" || target.object.name !== ENVIRONMENT) return undefined;
  const inOrder = call.args.length === fn.params.length && call.args.every((arg, at) => arg.kind === "Identifier" && arg.name === fn.params[at]);
  if (!inOrder) return undefined;
  if (call.spreadArgs === true) return fn.restIndex === 0 && fn.params.length === 1 ? null : undefined;
  return fn.restIndex === undefined ? fn.params.length : undefined;
}

/** The program with those members rewritten, their names, and the constructors that only pass on what they get. */
export function useReceiverEnvironments(statements: TopLevelStmt[]): { statements: TopLevelStmt[]; members: ReadonlySet<string>; passing: ReadonlyMap<string, number | null> } {
  const members = new Set<string>(), passing = new Map<string, number | null>();
  const rewritten = statements.map((stmt) => {
    if (stmt.kind !== "function" || !(stmt.name.startsWith("__class_method_") || stmt.name.startsWith("__class_ctor_"))) return stmt;
    if (stmt.rawAbi !== undefined || stmt.rawLane === true || stmt.ffi !== undefined || stmt.isAsync === true) return stmt;
    const passed = stmt.name.startsWith("__class_ctor_") ? passesOn(stmt) : undefined;
    if (passed !== undefined) passing.set(stmt.name, passed);
    const body = receiverBody(stmt);
    if (body === null) return stmt;
    members.add(stmt.name);
    return { ...stmt, body };
  });
  return { statements: rewritten, members, passing };
}
