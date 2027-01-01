/**
 * `whenExtended(Base, needs)`: what the app around the program needs because a class of the program extends `Base`. A library says it beside the
 * base class, and an app that uses another part of the library, or none, does not get it.
 */
import ts from "typescript";

export interface AppNeeds { androidPermissions?: string[]; androidServices?: Record<string, Record<string, string>>; infoPlist?: Record<string, string[]> }

export class NeedsError extends Error { constructor(readonly node: ts.Node, message: string) { super(message); } }

/** `{ a: "b", c: ["d"] }`, as it is written. */
type Written = string | Written[] | { [name: string]: Written };
function written(node: ts.Node): Written {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(written);
  if (ts.isObjectLiteralExpression(node)) return Object.fromEntries(node.properties.map((property) => {
    if (!ts.isPropertyAssignment(property) || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) throw new NeedsError(property, "`whenExtended` só lê `nome: valor`");
    return [property.name.text, written(property.initializer)];
  }));
  throw new NeedsError(node, "`whenExtended` é lido quando o programa é compilado: escreva aqui os textos, as listas e os objetos");
}
const isGroup = (value: Written | undefined): value is { [name: string]: Written } => typeof value === "object" && !Array.isArray(value);
const texts = (value: Written | undefined): string[] => Array.isArray(value) ? value.filter((one) => typeof one === "string") : [];
const joined = (...lists: readonly (readonly string[])[]): string[] => [...new Set(lists.flat())];

/** `calls` have the types of the declaration of `native:link`: what is not of them is an error of TypeScript, and is not looked at here. */
export function needsOf(program: ts.Program, calls: readonly ts.CallExpression[]): AppNeeds {
  if (calls.length === 0) return {};
  const checker = program.getTypeChecker(), needs: AppNeeds = {};
  const classOf = (name: ts.Expression): ts.Symbol | undefined => {
    const symbol = checker.getSymbolAtLocation(name);
    return symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol;
  };
  /** Each class that extends another, with the one that it extends. */
  const above = new Map<ts.Symbol, ts.Symbol>();
  const visit = (node: ts.Node): void => {
    if (ts.isClassLike(node)) {
      const base = node.heritageClauses?.find((one) => one.token === ts.SyntaxKind.ExtendsKeyword)?.types[0], from = base === undefined ? undefined : classOf(base.expression);
      const own = checker.getTypeAtLocation(node).getSymbol();
      if (from !== undefined && own !== undefined) above.set(own, from);
    }
    ts.forEachChild(node, visit);
  };
  for (const source of program.getSourceFiles()) if (!source.isDeclarationFile) visit(source);
  const isBelow = (one: ts.Symbol, base: ts.Symbol): boolean => {
    for (let next = above.get(one); next !== undefined; next = above.get(next)) if (next === base) return true;
    return false;
  };

  for (const call of calls) {
    const [name, first, second] = call.arguments, base = name === undefined ? undefined : classOf(name);
    if (base === undefined || first === undefined) continue;
    const having = second === undefined ? {} : written(first), asked = written(second ?? first);
    if (!isGroup(having) || !isGroup(asked)) continue;
    const has = (one: ts.Symbol): boolean => Object.entries(having).every(([property, value]) => {
      const found = checker.getTypeOfSymbolAtLocation(one, call).getProperty(property), type = found === undefined ? undefined : checker.getTypeOfSymbolAtLocation(found, call);
      return type !== undefined && type.isStringLiteral() && type.value === value;
    });
    if (![...above.keys()].some((one) => isBelow(one, base) && has(one))) continue;
    const { androidPermissions, androidServices, infoPlist } = asked;
    if (androidPermissions !== undefined) needs.androidPermissions = joined(needs.androidPermissions ?? [], texts(androidPermissions));
    if (isGroup(androidServices)) for (const [service, values] of Object.entries(androidServices)) {
      const all = needs.androidServices ??= {}, own = all[service] ??= {};
      if (isGroup(values)) for (const [key, value] of Object.entries(values)) if (typeof value === "string") own[key] = joined(own[key]?.split("|") ?? [], value.split("|")).join("|");
    }
    if (isGroup(infoPlist)) for (const [key, values] of Object.entries(infoPlist)) (needs.infoPlist ??= {})[key] = joined(needs.infoPlist[key] ?? [], texts(values));
  }
  return needs;
}
