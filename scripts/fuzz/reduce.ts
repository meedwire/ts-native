/**
 * `bun scripts/fuzz/reduce.ts <file.ts> [--at-once=N] [--minutes=N]`: the smallest program found that still shows the same defect
 * (delta debugging over the syntax tree: Zeller and Hildebrandt 2002; Regehr et al., PLDI 2012). Each step takes a
 * statement or an element out, or puts one of its parts or a literal of the same type in the place of an expression (up to 16 of these at
 * a time, half as many when that shows nothing), and stays
 * when the program still types and `judge` still gives the same verdict at the same level. The result goes to `<file>.small.ts`, which
 * has the smallest so far when `--minutes` (20) end first; give it again to go on.
 */
import { rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { createNativeTsCompilerOptions } from "../../packages/ts-native-compiler/src/pipeline/compiler-options.ts";
import { judge, type Level, OUT, ROOT, shapeOf, type Verdict } from "./oracle.ts";

const input = process.argv[2];
if (input === undefined) throw new Error("give the program to reduce");
const atOnce = Number(process.argv.find((one) => one.startsWith("--at-once="))?.split("=")[1] ?? 2), minutes = Number(process.argv.find((one) => one.startsWith("--minutes="))?.split("=")[1] ?? 20);
const NAME = resolve(OUT, "reducing.ts");
const options: ts.CompilerOptions = { ...createNativeTsCompilerOptions(), noUnusedLocals: false, noUnusedParameters: false };
const plain = ts.createCompilerHost(options), files = new Map<string, ts.SourceFile | undefined>();
let previous: ts.Program | undefined;

function typed(text: string): { program: ts.Program; source: ts.SourceFile } | null {
  const host: ts.CompilerHost = {
    ...plain,
    fileExists: (file) => file === NAME || plain.fileExists(file),
    getSourceFile: (file, version) => {
      if (file === NAME) return ts.createSourceFile(NAME, text, version, true);
      if (!files.has(file)) files.set(file, plain.getSourceFile(file, version));
      return files.get(file);
    },
  };
  const program = ts.createProgram([NAME, resolve(ROOT, "packages/ts-native-types/index.d.ts")], options, host, previous);
  const source = program.getSourceFile(NAME);
  if (source === undefined || program.getSyntacticDiagnostics(source).length > 0 || program.getSemanticDiagnostics(source).length > 0) return null;
  previous = program;
  return { program, source };
}

interface Cut { readonly from: number; readonly to: number; readonly put: string }

function cutsOf(text: string): Cut[] {
  const known = typed(text);
  if (known === null) return [];
  const checker = known.program.getTypeChecker(), cuts: Cut[] = [];
  const nameOf = (node: ts.Expression): string => checker.typeToString(checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(node)));
  const visit = (node: ts.Node): void => {
    if (ts.isStatement(node) && !ts.isImportDeclaration(node) && !(ts.isBlock(node) && !ts.isBlock(node.parent))) {
      cuts.push({ from: node.getStart(), to: node.end, put: "" });
      const inner = ts.isIfStatement(node) ? [node.thenStatement, node.elseStatement] : ts.isTryStatement(node) ? [node.tryBlock]
        : ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isWhileStatement(node) ? [node.statement] : [];
      for (const body of inner) if (body !== undefined) cuts.push({ from: node.getStart(), to: node.end, put: ts.isBlock(body) ? body.statements.map((one) => one.getText()).join("\n") : body.getText() });
      if (ts.isIfStatement(node) && node.elseStatement !== undefined) cuts.push({ from: node.thenStatement.end, to: node.end, put: "" });
    }
    if (ts.isClassElement(node) || ts.isCaseOrDefaultClause(node)) cuts.push({ from: node.getStart(), to: node.end, put: "" });
    if ((ts.isArrayLiteralExpression(node) || ts.isCallExpression(node)) && node.parent !== undefined) {
      const list = ts.isCallExpression(node) ? node.arguments : node.elements;
      list.forEach((one, index) => { const after = list[index + 1]; cuts.push({ from: one.getStart(), to: after === undefined ? one.end : after.getStart(), put: "" }); });
    }
    const simple = ts.isIdentifier(node) || ts.isNumericLiteral(node) || ts.isStringLiteral(node) || node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword;
    if (ts.isExpression(node) && !simple && !ts.isParenthesizedExpression(node.parent) && !(ts.isCallExpression(node.parent) && node.parent.expression === node)) {
      const wanted = nameOf(node);
      const parts: ts.Expression[] = [];
      const collect = (part: ts.Node, depth: number): void => {
        if (part !== node && ts.isExpression(part) && !ts.isFunctionLike(part) && nameOf(part) === wanted) { parts.push(part); return; }
        if (depth < 6 && !(part !== node && ts.isFunctionLike(part))) ts.forEachChild(part, (child) => collect(child, depth + 1));
      };
      collect(node, 0);
      const literal = wanted === "string" ? ["\"a\""] : wanted === "number" ? ["1"] : wanted === "boolean" ? ["true", "false"] : wanted.endsWith("| null") ? ["null"] : [];
      for (const put of [...literal, ...parts.map((part) => part.getText())]) cuts.push({ from: node.getStart(), to: node.end, put });
    }
    ts.forEachChild(node, visit);
  };
  visit(known.source);
  return cuts.filter((cut) => cut.to - cut.from > cut.put.length).sort((a, b) => (b.to - b.from - b.put.length) - (a.to - a.from - a.put.length));
}

let text = await Bun.file(input).text();
const ALL: readonly Level[] = process.arch === "arm64" ? ["O0", "O2", "O2+gc"] : ["O0", "O2"];
const first = await judge(resolve(input), ALL);
if (first.what === "ok" || first.what === "skipped" || first.what === "untyped" || first.level === "Bun") throw new Error(`nothing to reduce: ${first.what} ${first.detail}`);
console.log(`${first.what} ${first.level}: ${first.detail}`);
const levels: readonly Level[] = [first.level];
// What a function threw instead of answering tells one difference from another; names and numbers change as the program shrinks.
const threw = (verdict: Verdict): string => / threw (.*)$/.exec(verdict.detail.split("  <>  ")[1] ?? "")?.[1] ?? "", wanted = `${shapeOf(first)} ${threw(first)}`, until = performance.now() + minutes * 60_000;
const small = input.replace(/\.ts$/, ".small.ts");
const same = async (candidate: string, slot: number): Promise<boolean> => {
  const file = resolve(OUT, `reducing${String(slot)}.ts`);
  writeFileSync(file, candidate);
  const verdict = await judge(file, levels);
  rmSync(file, { force: true });
  return `${shapeOf(verdict)} ${threw(verdict)}` === wanted;
};

interface Group { readonly candidate: string; readonly at: number; readonly next: number }
/** From the cut `at` on, up to `size` of them that still type together. */
function groupAt(cuts: readonly Cut[], at: number, size: number): Group | undefined {
  const taken: Cut[] = [];
  let candidate = "", next = at, first = at;
  for (; next < cuts.length && taken.length < size; next++) {
    const cut = cuts[next];
    if (cut === undefined || taken.some((one) => cut.from < one.to && one.from < cut.to)) continue;
    let tried = text;
    for (const { from, to, put } of [...taken, cut].sort((a, b) => b.from - a.from)) tried = tried.slice(0, from) + put + tried.slice(to);
    if (typed(tried) === null) continue;
    if (taken.length === 0) first = next;
    taken.push(cut); candidate = tried;
  }
  return taken.length === 0 ? undefined : { candidate, at: first, next };
}

// Many cuts at a time while they work, half as many when they do not.
for (let skipped = 0, size = 16, tries = 0; ;) {
  const cuts = cutsOf(text);
  let taken = false;
  for (let index = skipped; index < cuts.length && !taken && performance.now() < until;) {
    const batch: Group[] = [];
    for (let at = index; batch.length < atOnce;) { const group = groupAt(cuts, at, size); if (group === undefined) break; batch.push(group); at = group.next; }
    const last = batch[batch.length - 1];
    if (last === undefined) break;
    const kept = await Promise.all(batch.map((one, slot) => same(one.candidate, slot)));
    tries += batch.length;
    const winner = batch.find((_one, slot) => kept[slot]);
    if (winner !== undefined) { text = winner.candidate; skipped = winner.at; size = Math.min(16, size * 2); taken = true; writeFileSync(small, text); }
    else if (size > 1) size >>= 1;
    else index = last.next;
  }
  if (taken) continue;
  if (skipped === 0 || performance.now() >= until) { console.log(`${String(text.length)} characters after ${String(tries)} programs: ${small}`); break; }
  skipped = 0;
}
