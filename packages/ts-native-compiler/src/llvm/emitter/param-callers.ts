// See `./README.md` for maintenance contracts and parity rules.
/**
 * Who calls each function, to know when the shape of an argument is the shape of the parameter.
 *
 * The first calls of a function may pass a literal whose fields have known places, and another call, emitted after the function or by
 * a value, something else. The parameter has the shape only when every call was already emitted and showed it.
 */
import type { IRFunctionDeclaration, IRNode, TopLevelStmt } from "../../ir/nodes.ts";

export interface ParamCallers {
  /** The calls of each function that were not emitted yet. */
  readonly waiting: ReadonlyMap<string, Set<object>>;
  /** Functions taken as a value: anything may call them. */
  readonly values: ReadonlySet<string>;
  /** By function, the parameters that some call gives a value of no known shape. */
  readonly unshaped: Map<string, Set<number>>;
}

export function collectParamCallers(main: readonly TopLevelStmt[], functions: readonly IRFunctionDeclaration[]): ParamCallers {
  const waiting = new Map<string, Set<object>>(functions.map((fn) => [fn.name, new Set()])), values = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry);
      return;
    }
    if (typeof value !== "object" || value === null) return;
    const kind = "kind" in value ? value.kind : undefined;
    const callee = kind === "Call" && "callee" in value ? calledName(value.callee) : null;
    const calls = callee === null ? undefined : waiting.get(callee);
    calls?.add(value);
    if (kind === "Identifier" && "name" in value && typeof value.name === "string") values.add(value.name);
    if (kind === "Closure" && "functionName" in value && typeof value.functionName === "string") values.add(value.functionName);
    for (const [key, child] of Object.entries(value)) if (key !== "loc" && (key !== "callee" || calls === undefined)) visit(child);
  };
  visit(main);
  for (const fn of functions) visit(fn.body);
  return { waiting, values, unshaped: new Map() };
}

function calledName(callee: unknown): string | null {
  return typeof callee === "object" && callee !== null && "kind" in callee && callee.kind === "Identifier" && "name" in callee &&
    typeof callee.name === "string" ? callee.name : null;
}

/** Nothing is read by name from one of these: it says nothing of the shape. */
export function hasNoFields(node: IRNode): boolean {
  return node.kind === "NullLiteral" || node.kind === "UndefinedLiteral" || node.kind === "Literal" || node.kind === "BooleanLiteral" ||
    node.kind === "StringLiteral" || node.kind === "TemplateLiteral" || (node.kind === "Identifier" && node.name === "undefined");
}

export function keepsParamShape(callers: ParamCallers, functionName: string, index: number): boolean {
  return callers.waiting.get(functionName)?.size === 0 && !callers.values.has(functionName) && callers.unshaped.get(functionName)?.has(index) !== true;
}
