/** `\p{…}` in a regular expression: whether a program can have one, which decides if it carries the table, and the ones that do not compile. */
import ts from "typescript";
import { __NTSC_RE_CATEGORY_NAMES } from "./runtime/property-names.ts";

const CATEGORIES = new Set(__NTSC_RE_CATEGORY_NAMES.split(/\s/));

/** What is written in each `\p{…}` and `\P{…}` of a pattern. */
function propertiesOf(pattern: string): string[] {
  return [...pattern.matchAll(/\\(?:[pP](?:\{([^}]*)\}?)?|[^])/g)].flatMap((match) => /^\\p/i.test(match[0]) ? [match[1] ?? ""] : []);
}

function isSupported(property: string): boolean {
  return property === "Extended_Pictographic" || property === "ExtPict" || CATEGORIES.has(property.replace(/^(?:gc|General_Category)=/, ""));
}

interface Written {
  /** Undefined when they are only known when the program runs. */
  pattern: string | undefined;
  flags: string | undefined;
}

/** The pattern and the flags of a literal, or of a call of the `RegExp` of the standard library. */
function writtenIn(node: ts.Node, checker: ts.TypeChecker | undefined): Written | null {
  if (ts.isRegularExpressionLiteral(node)) {
    const end = node.text.lastIndexOf("/");
    return { pattern: node.text.slice(1, end), flags: node.text.slice(end + 1) };
  }
  if (!ts.isIdentifier(node) || node.text !== "RegExp" || ts.isTypeNode(node.parent)) return null;
  const declaration = checker?.getSymbolAtLocation(node)?.declarations?.[0];
  if (declaration !== undefined && !declaration.getSourceFile().hasNoDefaultLib) return null;
  const { parent } = node;
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword) return null;
  if ((!ts.isNewExpression(parent) && !ts.isCallExpression(parent)) || parent.expression !== node) return { pattern: undefined, flags: undefined };
  // Without flags of its own it has none, or the ones of another regular expression, which is seen where it is made.
  const [first, second] = parent.arguments ?? [];
  if (second === undefined && !parent.arguments?.some(ts.isSpreadElement)) return { pattern: "", flags: "" };
  const pattern = first === undefined ? undefined : ts.isRegularExpressionLiteral(first) ? first.text : ts.isStringLiteralLike(first) ? first.text : undefined;
  return { pattern, flags: second !== undefined && ts.isStringLiteralLike(second) ? second.text : undefined };
}

/** Whether a regular expression of `source` has a `\p{…}`, or is made of a text that can have one. */
export function sourceUsesProperties(source: ts.SourceFile, checker: ts.TypeChecker | undefined): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    const written = writtenIn(node, checker);
    if (written !== null && written.flags?.includes("u") !== false && (written.pattern === undefined || propertiesOf(written.pattern).length > 0)) found = true;
    else ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** What is wrong with a regular expression that has a `\p{…}`, or null. */
export function propertyProblem(node: ts.Node, checker: ts.TypeChecker): string | null {
  const written = writtenIn(node, checker);
  if (written?.pattern === undefined || written.flags === undefined || !/[uv]/.test(written.flags)) return null;
  const properties = propertiesOf(written.pattern), unknown = properties.find((property) => !isSupported(property));
  if (unknown !== undefined) {
    return `\`\\p{${unknown}}\` em expressão regular ainda não é suportado; há as categorias gerais (\`\\p{L}\`, \`\\p{Nd}\`, \`\\p{Letter}\`…) e \`\\p{Extended_Pictographic}\``;
  }
  return properties.length > 0 && written.flags.includes("v") ? "`\\p{…}` com a flag `v` ainda não é suportado; use a flag `u`" : null;
}
