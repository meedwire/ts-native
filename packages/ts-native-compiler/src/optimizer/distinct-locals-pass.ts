/**
 * A local never has the name of something of the top level.
 *
 * The passes after this one know what an `import { mem } from "native:mem"`, a `const abs = libc.fn(...)` or a function of
 * any module is by its NAME, and the names of every module are together in the IR. In the source a local may hide one of them
 * (`const selector = parse(text)` in one module, a native function `selector` in another): matched by name, the local would be
 * taken for it, with nothing said. Here that local gets another name, following the scopes of the language, so from now on a
 * name of the top level means one thing wherever it is.
 */
import ts from "typescript";
import { mapChildren } from "../ir/map-children.ts";
import type { IRNode, TopLevelStmt } from "../ir/nodes.ts";
import { JSX_RUNTIME_PREFIX } from "../pipeline/tsx.ts";

/** What the source names in scope became. A local that hides nothing is not here. */
type Names = ReadonlyMap<string, string>;

/** The names of the top level: what the program and the runtimes declare, and what they import from `native:` modules. */
function topLevelNames(statements: readonly TopLevelStmt[], sources: Iterable<ts.SourceFile>): Set<string> {
  const names = new Set<string>();
  for (const stmt of statements) if (stmt.kind === "decl" || stmt.kind === "function") names.add(stmt.name);
  for (const source of sources) {
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const clause = statement.importClause, bound = clause?.namedBindings;
      if (!clause || clause.isTypeOnly || !statement.moduleSpecifier.text.startsWith("native:")) continue;
      if (clause.name) names.add(clause.name.text);
      if (bound && ts.isNamespaceImport(bound)) names.add(bound.name.text);
      if (bound && ts.isNamedImports(bound)) for (const one of bound.elements) if (!one.isTypeOnly) names.add(one.name.text);
    }
  }
  return names;
}

/** What a list of statements declares for all of itself, as `let`, `const` and the functions of a block do. */
function declaredIn(statements: readonly TopLevelStmt[]): string[] {
  return statements.flatMap((stmt) => (stmt.kind === "decl" || stmt.kind === "function" ? [stmt.name] : []));
}

class Renamer {
  constructor(readonly top: ReadonlySet<string>) {}

  /** The names inside a scope that declares `own`. */
  enter(outside: Names, own: readonly string[]): Names {
    let inside: Map<string, string> | undefined;
    for (const name of own) {
      if (!this.top.has(name)) continue;
      inside ??= new Map(outside);
      let other = `${name}__local`;
      while (this.top.has(other)) other += "_";
      inside.set(name, other);
    }
    return inside ?? outside;
  }

  node(names: Names, node: IRNode): IRNode {
    if (names.size === 0) return node;
    if (node.kind !== "Identifier") return mapChildren(node, (child) => this.node(names, child));
    const other = names.get(node.name);
    return other === undefined ? node : { ...node, name: other };
  }

  /** A scope of its own. `own` is what it has besides its declarations: the variable of a loop or of a `catch`. */
  block(outside: Names, statements: TopLevelStmt[], own: readonly string[] = []): TopLevelStmt[] {
    const names = this.enter(outside, [...own, ...declaredIn(statements)]);
    return statements.map((child) => this.statement(names, child));
  }

  statement(names: Names, stmt: TopLevelStmt): TopLevelStmt {
    const named = (name: string): string => names.get(name) ?? name;
    switch (stmt.kind) {
      case "function": {
        const inside = this.enter(names, [...stmt.params, ...declaredIn(stmt.body)]);
        return {
          ...stmt,
          name: named(stmt.name),
          params: stmt.params.map((name) => inside.get(name) ?? name),
          body: stmt.body.map((child) => this.statement(inside, child)),
        };
      }
      case "decl":
        return { ...stmt, name: named(stmt.name), initializer: this.node(names, stmt.initializer) };
      case "expr":
        return { ...stmt, ir: this.node(names, stmt.ir) };
      case "return":
        return { ...stmt, value: stmt.value && this.node(names, stmt.value) };
      case "throw":
        return { ...stmt, expression: this.node(names, stmt.expression) };
      case "if":
        return {
          ...stmt,
          condition: this.node(names, stmt.condition),
          then: this.block(names, stmt.then),
          else: stmt.else && this.block(names, stmt.else),
        };
      case "for": {
        const inside = this.enter(names, declaredIn(stmt.init));
        return {
          ...stmt,
          init: stmt.init.map((child) => this.statement(inside, child)),
          condition: this.node(inside, stmt.condition),
          update: stmt.update && this.node(inside, stmt.update),
          body: this.block(inside, stmt.body),
        };
      }
      case "forIn":
      case "forOf": {
        // `for (key in object)` with a `key` of outside uses that one.
        const own = stmt.kind === "forIn" && stmt.reuseVariable === true ? [] : [stmt.variable], inside = this.enter(names, own);
        const variable = inside.get(stmt.variable) ?? stmt.variable, body = this.block(inside, stmt.body);
        return stmt.kind === "forIn"
          ? { ...stmt, variable, object: this.node(names, stmt.object), body }
          : { ...stmt, variable, iterable: this.node(names, stmt.iterable), body };
      }
      case "while":
      case "doWhile":
        return { ...stmt, condition: this.node(names, stmt.condition), body: this.block(names, stmt.body) };
      case "switch": {
        // The clauses of a `switch` are one scope.
        const inside = this.enter(names, stmt.clauses.flatMap((clause) => declaredIn(clause.body)));
        return {
          ...stmt,
          discriminant: this.node(names, stmt.discriminant),
          clauses: stmt.clauses.map((clause) => {
            const body = clause.body.map((child) => this.statement(inside, child));
            return clause.type === "case" ? { ...clause, value: this.node(inside, clause.value), body } : { ...clause, body };
          }),
        };
      }
      case "try": {
        const caught = stmt.catchClause, own = caught?.variable === undefined ? [] : [caught.variable], inside = this.enter(names, own);
        return {
          ...stmt,
          tryBody: this.block(names, stmt.tryBody),
          catchClause: caught && {
            ...caught,
            variable: caught.variable === undefined ? undefined : inside.get(caught.variable) ?? caught.variable,
            body: this.block(inside, caught.body),
          },
          finallyBlock: stmt.finallyBlock && this.block(names, stmt.finallyBlock),
        };
      }
      case "break":
      case "continue":
        return stmt;
    }
  }
}

/**
 * What an import under a name of its own is lowered to: the name of what it imports, or (`import * as path`) an object of
 * the names the module exports.
 */
function sameImported(first: IRNode, second: IRNode): boolean {
  if (first.kind === "Identifier") return second.kind === "Identifier" && first.name === second.name;
  if (first.kind !== "ObjectLiteral" || second.kind !== "ObjectLiteral" || first.properties.length !== second.properties.length) return false;
  return first.properties.every((property, index) => {
    const other = second.properties[index];
    return other !== undefined && property.key === other.key && property.value.kind === "Identifier" && sameImported(property.value, other.value);
  });
}

/**
 * Two declarations of the top level with one name would be one binding: the second one, for both. Modules that import
 * the same thing under the same name each declare the same alias of it, and one is enough.
 */
function oneOfEach(statements: readonly TopLevelStmt[]): TopLevelStmt[] {
  const seen = new Map<string, TopLevelStmt>();
  return statements.filter((stmt) => {
    if (stmt.kind !== "function" && stmt.kind !== "decl") return true;
    const first = seen.get(stmt.name);
    if (first === undefined) {
      seen.set(stmt.name, stmt);
      return true;
    }
    if (first.kind === "decl" && stmt.kind === "decl" && sameImported(first.initializer, stmt.initializer)) return false;
    throw new Error(`[lower] duas declarações de topo com o mesmo nome: ${stmt.name}`);
  });
}

/**
 * What JSX becomes calls the runtime by names of the compiler, each a `const` of a function. Calling the function itself is a direct call,
 * and its name is free of what a local may hide.
 */
function jsxRuntimeFunctions(statements: readonly TopLevelStmt[]): Names {
  const functions = new Set(statements.flatMap((stmt) => (stmt.kind === "function" ? [stmt.name] : []))), found = new Map<string, string>();
  for (const stmt of statements) {
    if (stmt.kind !== "decl" || !stmt.name.startsWith(JSX_RUNTIME_PREFIX) || stmt.initializer.kind !== "Identifier") continue;
    if (functions.has(stmt.initializer.name)) found.set(stmt.name, stmt.initializer.name);
  }
  return found;
}

export function distinctLocalsPass(declared: TopLevelStmt[], sources: Iterable<ts.SourceFile>): TopLevelStmt[] {
  const all = oneOfEach(declared), own = jsxRuntimeFunctions(all), statements = all.filter((stmt) => stmt.kind !== "decl" || !own.has(stmt.name));
  const renamer = new Renamer(topLevelNames(statements, sources));
  // The declarations of the module itself keep their names; what is in a block or in a function is a local.
  return statements.map((stmt) => renamer.statement(own, stmt));
}
