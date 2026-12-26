/**
 * See `./README.md` for maintenance contracts and parity rules.
 *
 * The classes that are not at the top of a module, by the key the lowering gives them (`localClassKey`).
 *
 * A name of a class says statically which one it is. Reading it from what is known of the environment records depends on the order in which
 * functions are emitted: a closure is emitted before the function that makes it, and knew nothing of the class it builds.
 */
import type { IRNode, IRObjectLiteral, TopLevelStmt } from "../../ir/nodes.ts";
import { mapNodeChildren, mapStmtChildren } from "./f64-abi.ts";

export function collectLocalClasses(statements: readonly TopLevelStmt[], known: ReadonlyMap<string, IRObjectLiteral> = new Map()): ReadonlyMap<string, IRObjectLiteral> {
  const found = new Map(known);
  const expression = (node: IRNode): IRNode => {
    if (node.kind === "ObjectLiteral" && node.localClass !== undefined) found.set(node.localClass, node);
    mapNodeChildren(node, expression);
    return node;
  };
  const statement = (stmt: TopLevelStmt): TopLevelStmt => { mapStmtChildren(stmt, expression, list); return stmt; };
  const list = (all: TopLevelStmt[]): TopLevelStmt[] => { all.forEach(statement); return all; };
  statements.forEach(statement);
  return found;
}
