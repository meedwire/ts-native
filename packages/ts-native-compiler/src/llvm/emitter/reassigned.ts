/**
 * What is given a value again after its declaration: variables, by function, and property names, in the whole program.
 *
 * What an initializer or an assignment shows about a value (its type, the shape of its literal, the length of its text) is only true
 * until the next assignment, and the code that reads the variable may run before or after it: another function, the next turn of a
 * loop, the other side of an `if`. So these facts are kept only for what is given a value once.
 * See `./README.md` for maintenance contracts and parity rules.
 */
import type { IRFunctionDeclaration, IRNode, TopLevelStmt } from "../../ir/nodes.ts";

export interface Reassigned {
  /** By function: the parameters and locals given a value again. A name is one entry, whatever its block. */
  byFunction: ReadonlyMap<string, ReadonlySet<string>>;
  topLevel: ReadonlySet<string>;
  /** Property names written anywhere outside the literal that brings them. */
  properties: ReadonlySet<string>;
  /** A key that is not known here, and may be a name, is written somewhere. */
  anyProperty: boolean;
}

interface Found {
  declared: Set<string>;
  assigned: Set<string>;
  /** The variables of the function that only hold numbers: a key read from one is an index. */
  numbers: Set<string>;
  keys: IRNode[];
}
const NOTHING: ReadonlySet<string> = new Set();

function isNode(value: unknown): value is IRNode {
  return typeof value === "object" && value !== null && "kind" in value && typeof value.kind === "string";
}
/** One brought by a loop or a `catch` is not in `declared`, and counts as one of the top level too: that only forgets more. */
function collect(value: unknown, found: Found, properties: Set<string>): void {
  if (Array.isArray(value)) {
    for (const entry of value) collect(entry, found, properties);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  if ("kind" in value) {
    if (value.kind === "function") return;
    if (value.kind === "decl" && "name" in value && typeof value.name === "string") {
      found.declared.add(value.name);
      if ("numberTyped" in value && value.numberTyped === true) found.numbers.add(value.name);
    }
    if (value.kind === "forIn" && "reuseVariable" in value && value.reuseVariable === true && "variable" in value &&
      typeof value.variable === "string") found.assigned.add(value.variable);
    if (value.kind === "StoreField" && "field" in value && typeof value.field === "string") properties.add(value.field);
    if ((value.kind === "Assignment" || value.kind === "PrefixIncDec" || value.kind === "PostfixIncDec") && "target" in value && isNode(value.target)) {
      const target = value.target;
      if (target.kind === "Identifier") found.assigned.add(target.name);
      else if (target.kind === "MemberAccess") {
        if (typeof target.property === "string") properties.add(target.property);
        else found.keys.push(target.property);
      }
    }
  }
  for (const [key, child] of Object.entries(value)) if (key !== "loc") collect(child, found, properties);
}
function isIndex(key: IRNode, numbers: ReadonlySet<string>): boolean {
  switch (key.kind) {
    case "Literal": case "PrefixIncDec": case "PostfixIncDec": return true;
    case "Unary": return key.op !== "typeof";
    case "Identifier": return numbers.has(key.name);
    case "MemberAccess": case "LoadField": return key.numberField === true;
    case "Binary": return key.op !== "and" && key.op !== "or" && isIndex(key.left, numbers) && isIndex(key.right, numbers);
    default: return false;
  }
}

export function collectReassigned(main: readonly TopLevelStmt[], functions: readonly IRFunctionDeclaration[]): Reassigned {
  const byFunction = new Map<string, ReadonlySet<string>>(), topLevel = new Set<string>(), properties = new Set<string>();
  const scan = (body: readonly TopLevelStmt[], params: readonly string[], numbers: Set<string>): Found => {
    const found: Found = { declared: new Set(params), assigned: new Set(), numbers, keys: [] };
    collect(body, found, properties);
    for (const key of found.keys) {
      if (key.kind === "StringLiteral") properties.add(key.value);
      else if (key.kind === "Literal") properties.add(String(key.value));
      else if (!isIndex(key, found.numbers)) anyProperty = true;
    }
    return found;
  };
  let anyProperty = false;
  for (const name of scan(main, [], new Set()).assigned) topLevel.add(name);
  for (const fn of functions) {
    const numbers = new Set(fn.params.filter((_, index) => fn.paramTypes?.[index] === "number"));
    const { declared, assigned } = scan(fn.body, fn.params, numbers);
    // One that is not of the function is of the top level.
    for (const name of assigned) if (!declared.has(name)) topLevel.add(name);
    byFunction.set(fn.name, assigned.size > 0 ? assigned : NOTHING);
  }
  return { byFunction, topLevel, properties, anyProperty };
}
/** Whether what a literal gives a property is what it holds from then on. */
export function keepsProperty(reassigned: Reassigned, name: string): boolean {
  return !reassigned.anyProperty && !reassigned.properties.has(name);
}
