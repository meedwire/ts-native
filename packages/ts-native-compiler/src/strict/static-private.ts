import ts from "typescript";
import { privateNameOwner } from "../parser/private-name.ts";

const extendedClasses = new WeakMap<ts.Program, ReadonlySet<ts.Symbol>>();

/** The classes that another one of the program extends. */
function classesExtended(program: ts.Program, checker: ts.TypeChecker): ReadonlySet<ts.Symbol> {
  const known = extendedClasses.get(program);
  if (known !== undefined) return known;
  const found = new Set<ts.Symbol>();
  const visit = (node: ts.Node): void => {
    if (ts.isClassLike(node)) {
      const base = node.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0];
      const symbol = base === undefined ? undefined : checker.getTypeAtLocation(base).getSymbol();
      if (symbol !== undefined) found.add(symbol);
    }
    ts.forEachChild(node, visit);
  };
  for (const source of program.getSourceFiles()) if (!source.isDeclarationFile) visit(source);
  extendedClasses.set(program, found);
  return found;
}

/**
 * A static `#x` is of its class alone: read through one that extends it, JavaScript throws a TypeError. Here the class below has the static members of
 * the one above in slots of its own, so the read would give a value. It is refused where the program can get there: some class extends the owner, and
 * the receiver is not written as the owner itself.
 */
export function staticPrivateThroughSubclass(name: ts.PrivateIdentifier, receiver: ts.Expression | null, program: ts.Program, checker: ts.TypeChecker): string | null {
  const owner = privateNameOwner(name);
  const member = owner?.members.find((one) => one.name !== undefined && ts.isPrivateIdentifier(one.name) && one.name.text === name.text);
  if (owner === null || member === undefined || !ts.canHaveModifiers(member) || ts.getModifiers(member)?.some((one) => one.kind === ts.SyntaxKind.StaticKeyword) !== true) return null;
  const symbol = checker.getTypeAtLocation(owner).getSymbol();
  if (symbol === undefined || !classesExtended(program, checker).has(symbol)) return null;
  if (receiver !== null && ts.isIdentifier(receiver) && owner.name !== undefined && receiver.text === owner.name.text) return null;
  const className = owner.name?.text ?? "a classe";
  return receiver === null
    ? `\`${name.text} in\` com um membro estático de uma classe que outra estende não é suportado no modo TS Native Strong; compare com \`=== ${className}\``
    : `\`${name.text}\` é estático de ${className}, que outra classe estende: por \`${receiver.getText()}\` ele pode ser lido a partir da classe filha, e o JavaScript lança TypeError; escreva \`${className}.${name.text}\``;
}
