import { expect, test } from "bun:test";
import { resolve } from "node:path";
import ts from "typescript";
import { lowerStatement } from "../parser/lower.ts";
import { createNativeTsCompilerOptions } from "../pipeline/compiler-options.ts";
import { collectCapturedVars, createLoweringContext, lowerProgramSourceStatements } from "../pipeline/lowering.ts";
import { createWorkspaceAwareCompilerHost } from "../pipeline/workspace-modules.ts";
import { textAppendPass } from "./text-append-pass.ts";

/** The marks the pass leaves in the body of a function, in the order of the source: `append` and `seal`. */
function marks(body: string): string {
  const entry = resolve("packages/ts-native-compiler/src/optimizer/__text_append__.ts");
  const text = `export function f(list: string[], n: number, give: (text: string) => boolean): string {\n${body}\n}\n`;
  const compilerOptions = createNativeTsCompilerOptions();
  const host = createWorkspaceAwareCompilerHost({ compilerOptions, projectRoot: process.cwd() });
  const read = host.readFile, has = host.fileExists;
  host.readFile = (file) => (file === entry ? text : read(file));
  host.fileExists = (file) => file === entry || has(file);
  const program = ts.createProgram([entry, resolve("packages/ts-native-types/index.d.ts")], compilerOptions, host);
  const source = program.getSourceFile(entry);
  if (!source) throw new Error("no source");
  const ctx = createLoweringContext(source), checker = program.getTypeChecker();
  ctx.checkerByFile = new Map([[entry, checker]]);
  collectCapturedVars({ ctx, orderedSources: [source], checker });
  const statements = lowerProgramSourceStatements({ ctx, orderedSources: [source], importAliasSourceByFile: new Map(), lowerStatement });
  const found: string[] = [];
  JSON.stringify(textAppendPass(statements), (key, value) => {
    if (key === "text" && (value === "append" || value === "seal")) found.push(value);
    return typeof value === "bigint" ? String(value) : value;
  });
  return found.join(" ");
}

const LOOP = "for (let i = 0; i < n; i++)";

test("a text put together in a loop is added to in place, and closed when it is given away", () => {
  expect(marks(`let t = ""; ${LOOP} t += "a"; return t;`)).toBe("append seal");
  expect(marks(`let t = ""; ${LOOP} { t += "a"; list.push(t); } return t;`)).toBe("append seal seal");
  expect(marks(`let t = ""; ${LOOP} { const old = t; t += old; } return t;`)).toBe("seal append seal");
  expect(marks(`let t = ""; ${LOOP} t = t + "a" + i; return t;`)).toBe("append seal");
  expect(marks(`let t = ""; ${LOOP} t = \`\${t}a\${i}\`; return t;`)).toBe("append seal");
});

test("its length, a comparison and whether it is empty do not give it away", () => {
  expect(marks(`let t = ""; while (t.length < n) t += "a"; return "";`)).toBe("append");
  expect(marks(`let t = ""; ${LOOP} { if (t) t += ","; if (t === "x") n++; t += "a"; } return "";`)).toBe("append append");
});

test("what cannot be followed stays as it was", () => {
  // Added to once: nothing to win.
  expect(marks(`let t = "a"; t += "b"; return t;`)).toBe("");
  // Given away at each turn, where a seal has no place.
  expect(marks(`let t = ""; while (give(t)) t += "a"; return t;`)).toBe("");
  // Another one of the same name.
  expect(marks(`let t = ""; ${LOOP} { t += "a"; { const t = "b"; list.push(t); } } return t;`)).not.toContain("append append");
  // Captured: anybody may look at any time.
  expect(marks(`let t = ""; const look = (): string => t; ${LOOP} { t += "a"; list.push(look()); } return t;`)).toBe("");
  // Not at the end of the text.
  expect(marks(`let t = ""; ${LOOP} t = i + t; return t;`)).toBe("");
});
