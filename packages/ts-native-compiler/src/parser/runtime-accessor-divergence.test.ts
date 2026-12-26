import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

/**
 * The woven runtimes' classes against `packages/ts-native-types/index.d.ts`. A runtime class that implements `x` as a
 * getter (`get x()`) while the declaration of the same class (or a base it extends) says `x: T` / `readonly x: T`
 * makes a read through the declared type a slot read of a slot the class does not have (garbage, SIGSEGV;
 * `parser/lower.ts` `propertyAccessor`). `accessor-field-divergence.ts` checks the user's program per compilation;
 * this scan checks the shipped runtimes once, by name, without costing every compilation.
 */
const FEATURES = join(import.meta.dir, "..", "features");
const DECLARATIONS = join(import.meta.dir, "..", "..", "..", "ts-native-types", "index.d.ts");

interface ClassFacts {
  bases: string[];
  /** Property name -> where it is declared. */
  members: Map<string, string>;
}

function headNames(node: ts.ClassDeclaration | ts.InterfaceDeclaration): string[] {
  return (node.heritageClauses ?? [])
    .filter((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)
    .flatMap((clause) => clause.types.map((type) => ts.isIdentifier(type.expression) ? type.expression.text : ts.isPropertyAccessExpression(type.expression) ? type.expression.name.text : ""))
    .filter((name) => name !== "");
}

function isStatic(member: ts.ClassElement | ts.TypeElement): boolean {
  return ts.canHaveModifiers(member) && (ts.getModifiers(member) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword);
}

/** The classes (and, when `plain`, interfaces) of a file with their getters (`plain` false) or plain properties (`plain` true). */
function collect(file: string, plain: boolean, into: Map<string, ClassFacts[]>): void {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node): void => {
    if ((ts.isClassDeclaration(node) && node.name !== undefined) || (plain && ts.isInterfaceDeclaration(node))) {
      const name = node.name!.text;
      const members = new Map<string, string>();
      for (const member of node.members) {
        if (isStatic(member) || member.name === undefined || !ts.isIdentifier(member.name)) continue;
        const wanted = plain ? ts.isPropertySignature(member) || ts.isPropertyDeclaration(member) : ts.isGetAccessorDeclaration(member);
        if (!wanted) continue;
        const line = source.getLineAndCharacterOfPosition(member.getStart(source)).line + 1;
        members.set(member.name.text, `${file}:${line}`);
      }
      const known = into.get(name) ?? [];
      known.push({ bases: headNames(node), members });
      into.set(name, known);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

function runtimeFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return entry === "node_modules" ? [] : runtimeFiles(path);
    return path.endsWith(".ts") && !path.endsWith(".test.ts") && !path.endsWith(".d.ts") && path.includes("/runtime/") ? [path] : [];
  });
}

/** `name` and every base it extends, by name (a cycle or an unknown base ends the walk). */
function lineage(name: string, table: Map<string, ClassFacts[]>, seen = new Set<string>()): ClassFacts[] {
  if (seen.has(name)) return [];
  seen.add(name);
  const own = table.get(name) ?? [];
  return [...own, ...own.flatMap((facts) => facts.bases.flatMap((base) => lineage(base, table, seen)))];
}

function divergencesOf(getters: Map<string, ClassFacts[]>, declared: Map<string, ClassFacts[]>): string[] {
  const divergences: string[] = [];
  for (const name of getters.keys()) {
    const declaredByName = lineage(name, declared);
    if (declaredByName.length === 0) continue;
    for (const facts of lineage(name, getters)) {
      for (const [property, where] of facts.members) {
        const field = declaredByName.find((candidate) => candidate.members.has(property));
        if (field !== undefined) divergences.push(`${name}.${property}: getter em ${where}, campo em ${field.members.get(property)}`);
      }
    }
  }
  return [...new Set(divergences)].sort();
}

test("the scan finds a getter declared as a field, through a base too", () => {
  const directory = mkdtempSync(join(tmpdir(), "accessor-scan-"));
  const runtime = join(directory, "runtime.ts");
  const declarations = join(directory, "types.d.ts");
  writeFileSync(runtime, "class Base { get size(): number { return 1; } }\nclass Impl extends Base { get rules(): string[] { return []; } }\nclass Ok { get fine(): number { return 1; } }\n");
  writeFileSync(declarations, "declare class Impl { readonly rules: string[]; readonly size: number; }\ndeclare class Ok { get fine(): number; }\n");
  const getters = new Map<string, ClassFacts[]>();
  collect(runtime, false, getters);
  const declared = new Map<string, ClassFacts[]>();
  collect(declarations, true, declared);
  const found = divergencesOf(getters, declared).map((line) => line.split(":")[0]);
  expect(found).toEqual(["Impl.rules", "Impl.size"]);
});

test("a runtime getter is never declared as a plain property in ts-native-types", () => {
  const getters = new Map<string, ClassFacts[]>();
  for (const file of runtimeFiles(FEATURES)) collect(file, false, getters);
  const declared = new Map<string, ClassFacts[]>();
  collect(DECLARATIONS, true, declared);
  // The scan must see the runtimes and the declarations at all (a moved directory would make it vacuous).
  expect(getters.size).toBeGreaterThan(20);
  expect(declared.size).toBeGreaterThan(100);
  expect(divergencesOf(getters, declared)).toEqual([]);
});
