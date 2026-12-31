/** What a use of `Intl` becomes: a call of its runtime. The languages and the options are read when compiling, and go to it as a text. */
import ts from "typescript";

/** An argument of the call: what the program wrote, a value of the compiler, `undefined`, or another call. */
export type IntlArgument = ts.Expression | string | number | undefined | IntlPlan;
export interface IntlPlan {
  readonly runtime: string;
  readonly args: readonly IntlArgument[];
}

export const isPlan = (one: IntlArgument): one is IntlPlan => typeof one === "object" && "runtime" in one;

/** A form that is not taken: what it is and what to write. */
export class IntlProblem {
  constructor(readonly said: string) {}
}

/** A piece of text after a letter that says how many bytes it has, plus 32. */
export const named = (text: string): string => String.fromCharCode(Buffer.byteLength(text) + 32) + text;

export const listed = (values: readonly string[]): string => values.map((one) => `"${one}"`).join(", ");

/** The texts that the expression can have, or null when one of them is only known when the program runs. */
export function textsOf(node: ts.Expression, checker: ts.TypeChecker): string[] | null {
  const type = checker.getTypeAtLocation(node), parts = type.isUnion() ? type.types : [type], texts = parts.flatMap((part) => (part.isStringLiteral() ? [part.value] : []));
  return texts.length === parts.length ? texts : null;
}

/** The options written in the call, by name. */
export function optionsOf(options: ts.Expression | undefined, known: readonly string[], of: string, instead: Readonly<Record<string, string>> = {}): Map<string, ts.Expression> {
  const read = new Map<string, ts.Expression>();
  if (options === undefined || isUndefined(options)) return read;
  if (!ts.isObjectLiteralExpression(options)) throw new IntlProblem(`as opções de ${of} precisam estar escritas na chamada, e não vir de uma variável: é nela que o compilador vê o que levar para o programa`);
  for (const property of options.properties) {
    const name = property.name !== undefined && (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) ? property.name.text : "…";
    const value = ts.isPropertyAssignment(property) ? property.initializer : ts.isShorthandPropertyAssignment(property) ? property.name : undefined;
    if (value === undefined || !known.includes(name)) throw new IntlProblem(`a opção \`${name}\` de ${of} não é suportada no ts-native; ${instead[name] === undefined ? "" : `${instead[name]}. `}${instead[name] === undefined ? "há" : "Há"} ${known.map((one) => `\`${one}\``).join(", ")}`);
    read.set(name, value);
  }
  return read;
}

/** The value of an option that has to be written in the call as one of `values`; the first of them is the one of a call without it. */
export function choiceOf<T extends string>(options: ReadonlyMap<string, ts.Expression>, name: string, values: readonly [T, ...T[]], of: string): T {
  const written = options.get(name);
  if (written === undefined) return values[0];
  const text = ts.isStringLiteralLike(written) ? written.text : written.kind === ts.SyntaxKind.TrueKeyword ? "true" : written.kind === ts.SyntaxKind.FalseKeyword ? "false" : null;
  const found = values.find((one) => one === text);
  if (found === undefined) throw new IntlProblem(`a opção \`${name}\` de ${of} precisa ser ${values.filter((one) => one !== "").map((one) => (one === "true" || one === "false" ? one : `"${one}"`)).join(", ")}, na própria chamada; outro valor não é suportado no ts-native`);
  return found;
}

export function isUndefined(node: ts.Expression): boolean {
  return ts.isIdentifier(node) && node.text === "undefined";
}
