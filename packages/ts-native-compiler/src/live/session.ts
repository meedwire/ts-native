/**
 * A program that is changed while it runs (`documentation/reference/HOT_RELOAD.md`).
 *
 * `start` compiles it whole, once, and keeps what the compiler knew at the end. `update` reads again the files that changed and
 * compiles those, and the few that their change reaches, against what is running: the result is the `.s` of a small library that,
 * once loaded, takes the place of the functions that changed. When that is not safe it says so, with the reason, and the program
 * has to start again.
 *
 * It must not load anything nor know where the program runs, and it knows no framework: the program has a function named
 * `__ntsc_live_applied`, which it calls after it loads each library, and that is how the variables that changed get their values.
 */
import ts from "typescript";
import type { FeatureState } from "../features/contracts.ts";
import { type CompileOptions, type CompileToAssemblyResult, type CompilerSession, createCompilerSession } from "../index.ts";
import type { IRNode, TopLevelStmt } from "../ir/nodes.ts";
import { RunningThreads, type ThreadImage, type ThreadIsolationOptions } from "@meedwire/ts-native-asm/thread-instance";
import { threadProgram } from "../features/threads/index.ts";
import { planThreads, type ThreadPlan } from "../features/threads/plan.ts";
import { emitProgram, type EmitOptions } from "../llvm/emit.ts";
import type { LiveEmission, RunningProgram } from "../llvm/emit.ts";
import { distinctLocalsPass } from "../optimizer/distinct-locals-pass.ts";
import { rawModuleNamesPass } from "../optimizer/raw-module-names-pass.ts";
import { resolveTypedLayoutPass } from "../optimizer/resolve-typed-layout-pass.ts";
import { findAccessorFieldDivergences } from "../parser/accessor-field-divergence.ts";
import { lowerStatement, type LoweringContext } from "../parser/lower.ts";
import { moduleLexicalState, takeTemporaries } from "../parser/lexical-scopes.ts";
import { parseGeneratedSource } from "../ir/source-node.ts";
import { createImplicitImporter } from "../pipeline/workspace-modules.ts";
import { collectSemanticErrors, collectSyntacticErrors, formatTsDiagnostic } from "../pipeline/diagnostics.ts";
import { awaitsOutsideFunctions, lateNames } from "../pipeline/module-await.ts";
import { collectFeatureExportNamesById, collectNativeImportAliasSourceByFile, collectTypedLayoutPassCheckers, selectTypedLayoutPassSources, transformStatementsByFeatures } from "../pipeline/features.ts";
import { collectCapturedVars } from "../pipeline/lowering.ts";
import { automaticJsxRuntime } from "../pipeline/tsx.ts";
import { planNativeObjects } from "../features/native-object/index.ts";
import { buildImportAliasPreludes, checkExports, orderedProgramSources } from "../runtime/module-p1.ts";
import { namesOnlyInTypes } from "../runtime/erased-names.ts";
import type { RuntimeCapabilityManifest } from "../runtime/capability-types.ts";
import { collectTsNativeStrongDiagnostics } from "../strict/native-strong.ts";
import { cutPatch, definedNames, neededNames, openDoors, type LiveTarget } from "./assembly.ts";
import { bindingKey, isAsBefore, needsStart, readParts, renewed, topLevelTarget, toRunAgain, type BindingKey, type FileChange, type Part } from "./bindings.ts";
import { FunctionNumbers } from "./functions.ts";

/** The function of the program that is called after each patch. */
export const APPLIED = "__ntsc_live_applied";

/** What a compile gives to the session that asked for it, just before the emission. */
export interface CompiledParts {
  readonly program: ts.Program;
  readonly host: ts.CompilerHost;
  readonly rootNames: readonly string[];
  readonly compilerOptions: ts.CompilerOptions;
  readonly orderedSources: readonly ts.SourceFile[];
  readonly featureStates: FeatureState[];
  readonly ctx: LoweringContext;
  readonly renamedDeclarations: ReadonlyMap<ts.Node, string>;
  readonly checkerByFile: Map<string, ts.TypeChecker>;
  readonly manifest: RuntimeCapabilityManifest;
  /** Before the passes that need the whole program. */
  readonly lowered: readonly TopLevelStmt[];
  readonly emitOptions: EmitOptions;
  readonly arch: CompileOptions["arch"];
  readonly artifactMode: "executable" | "shared";
}

export interface LiveCompile {
  readonly numberOf: NonNullable<LoweringContext["state"]["numberOf"]>;
  readonly compiled: (parts: CompiledParts) => LiveEmission;
}

export type LiveUpdate =
  | { readonly kind: "same" }
  | { readonly kind: "patch"; readonly id: number; readonly assembly: string; readonly files: readonly string[] }
  | { readonly kind: "errors"; readonly errors: readonly string[] }
  | { readonly kind: "restart"; readonly reason: string };

/** Why the program starts again, thrown from any depth. */
class NeedsStart extends Error {}

const refuse = (reason: string): never => { throw new NeedsStart(reason); };

/** What a file says of other files: while it is the same, so is the order in which the program starts. */
const modulesOf = (source: ts.SourceFile): string =>
  [...source.statements.flatMap((one) => ts.isImportDeclaration(one) || ts.isExportDeclaration(one) ? [one.getText(source)] : []), ...namesOnlyInTypes(source)].join("\n");

/** Statements of variables that something writes lose what they are written with: nothing reads them as a constant. */
function outline(statements: readonly TopLevelStmt[]): TopLevelStmt[] {
  const written = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (typeof value !== "object" || value === null) return;
    if ("target" in value && typeof value.target === "object" && value.target !== null && "kind" in value.target && value.target.kind === "Identifier" &&
      "name" in value.target && typeof value.target.name === "string") written.add(value.target.name);
    for (const [key, child] of Object.entries(value)) if (key !== "loc") visit(child);
  };
  visit(statements);
  return statements.flatMap((stmt): TopLevelStmt[] => {
    if (stmt.kind === "function") return [{ ...stmt, body: [] }];
    if (stmt.kind !== "decl") return [];
    return [written.has(stmt.name) ? { ...stmt, initializer: { kind: "UndefinedLiteral" } } : stmt];
  });
}

/** The functions that a pass made for a patch (the steps of an async one, a reader of JSON) get names that the program does not have. */
function renameFunctions(statements: readonly TopLevelStmt[], names: ReadonlyMap<string, string>): TopLevelStmt[] {
  if (names.size === 0) return [...statements];
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (typeof value !== "object" || value === null) return value;
    const entries = Object.entries(value).map(([key, child]): [string, unknown] => [key, key === "loc" ? child : visit(child)]);
    const made: Record<string, unknown> = Object.fromEntries(entries);
    if (made.kind === "Identifier" || made.kind === "function") { if (typeof made.name === "string") made.name = names.get(made.name) ?? made.name; }
    if (made.kind === "Closure" && typeof made.functionName === "string") made.functionName = names.get(made.functionName) ?? made.functionName;
    return made;
  };
  return statements.map((stmt) => visit(stmt) as TopLevelStmt);
}

const assigned = (name: string, value: IRNode): TopLevelStmt => ({ kind: "expr", ir: { kind: "Assignment", op: "assign", target: { kind: "Identifier", name }, value } });

type SentFunctions = ReadonlyMap<string, { readonly file: string; readonly keeps: boolean }>;

const NO_THREADS: ThreadPlan = { captures: new Map(), sent: new Set(), workers: new Set(), names: new Map(), refused: new Map(), errors: [] };

/** A statement that gives a variable its value, or that makes one that such a statement reads. */
const givesValue = (stmt: TopLevelStmt): boolean => stmt.kind === "decl" || (stmt.kind === "expr" && stmt.ir.kind === "Assignment" && stmt.ir.target.kind === "Identifier");

/** The program does not have the variables that only the entry of a patch has. */
function withoutVariables(program: RunningProgram, statements: readonly TopLevelStmt[]): RunningProgram {
  const names = new Set(statements.flatMap((stmt) => stmt.kind === "decl" ? [stmt.name] : []));
  return names.size === 0 ? program : { ...program, variables: new Map([...program.variables].filter(([name]) => !names.has(name))) };
}

export interface LiveOptions {
  readonly compile: CompileOptions;
  /** The files that may change. Of any other the program has to start again. */
  readonly isOpen: (file: string) => boolean;
  readonly target: LiveTarget;
  readonly readFile?: (file: string) => string | undefined;
}

export class LiveSession {
  private readonly numbers = new FunctionNumbers();
  private readonly session: CompilerSession = createCompilerSession();
  private parts: CompiledParts | undefined;
  private running: RunningProgram | undefined;
  private outlined: TopLevelStmt[] = [];
  private open: { functions: Set<string>; variables: Set<string> } = { functions: new Set(), variables: new Set() };
  private bindings = new Map<string, ReadonlyMap<string, Part>>();
  private closedReads = new Set<BindingKey>();
  private names = new Map<ts.Node, string>();
  private preludes = new Map<string, readonly string[]>();
  private defined = new Set<string>();
  private needed = new Set<string>();
  private doors = new Set<string>();
  /** Changed and not in the program yet: the last text of them had errors. */
  private readonly pending = new Set<string>();
  private pool: ReadonlyMap<string, number> = new Map();
  private poolUsed = 0;
  private threads: RunningThreads | undefined;
  /** The functions that go to threads, by name: of the running program and of every one before it. */
  private sent: SentFunctions = new Map();
  private hasBindings = false;
  private count = 0;
  private readonly withImports = createImplicitImporter(ts.sys.readFile);

  constructor(private readonly options: LiveOptions) {}

  /** Whether some of the program can change. */
  get opened(): boolean { return this.doors.size > 0; }

  /** The whole program, with its doors. */
  start(): CompileToAssemblyResult {
    const made = this.session.compileToAssembly({ ...this.options.compile, optLevel: "O0", live: { numberOf: this.numbers.numberOf, compiled: (parts) => this.compiled(parts) } });
    if (!made.success || this.running === undefined) return made;
    const running = this.running, opened = openDoors(made.assembly, new Set([...this.labelsOf(this.open.functions, running), ...this.threads === undefined ? [] : [this.threads.symbol]]), this.options.target);
    this.doors = opened.doors;
    this.numbers.settle([]);
    this.defined = definedNames(opened.asm);
    this.needed = neededNames(opened.asm);
    return { ...made, assembly: opened.asm, ir: opened.asm };
  }

  private labelsOf(names: Iterable<string>, running: RunningProgram): Set<string> {
    return new Set([...names].flatMap((name) => running.labels.get(name) ?? []));
  }

  private isOpen(file: string): boolean { return this.options.isOpen(file); }

  private compiled(parts: CompiledParts): LiveEmission {
    this.parts = parts;
    this.sent = parts.emitOptions.threads?.sentFrom ?? this.sent;
    this.names = new Map(parts.renamedDeclarations);
    const isOpenPart = (stmt: TopLevelStmt): boolean => {
      const file = "loc" in stmt ? stmt.loc?.file : undefined;
      return file !== undefined && this.isOpen(file.replace(/\.__ntsc_.*$/, ""));
    };
    for (const stmt of parts.lowered) {
      if (stmt.kind === "function" && (isOpenPart(stmt) || stmt.name === APPLIED)) this.open.functions.add(stmt.name);
      if (stmt.kind === "decl" && isOpenPart(stmt)) this.open.variables.add(stmt.name);
    }
    this.outlined = outline(parts.lowered);
    return {
      open: this.open,
      emitted: (program) => { this.running = program; },
      threads: (assembly, isolation) => {
        this.threads = new RunningThreads(assembly, isolation);
        return this.threads.start();
      },
    };
  }

  /** Does ahead what the first change would wait for, once the program is on its way. */
  warm(): void {
    if (this.parts === undefined) return;
    this.readBindings(this.parts);
    this.threads?.warm();
  }

  /** What each open file declares and reads. Made at the first change, or before it by `warm`: a start does not wait for it. */
  private readBindings(parts: CompiledParts): void {
    if (this.hasBindings) return;
    const checker = parts.program.getTypeChecker();
    for (const source of parts.orderedSources) {
      if (this.isOpen(source.fileName)) { this.bindings.set(source.fileName, readParts(source, checker)); continue; }
      if (!source.statements.some((one) => ts.isImportDeclaration(one) && this.importsOpen(one, checker))) continue;
      for (const part of readParts(source, checker).values()) for (const key of part.reads) this.closedReads.add(key);
    }
    for (const [file, lines] of this.preludesOf(parts, parts.orderedSources.filter((source) => this.isOpen(source.fileName)), this.names)) this.preludes.set(file, lines);
    this.hasBindings = true;
  }

  private importsOpen(node: ts.ImportDeclaration, checker: ts.TypeChecker): boolean {
    const file = checker.getSymbolAtLocation(node.moduleSpecifier)?.valueDeclaration;
    return file !== undefined && ts.isSourceFile(file) && this.isOpen(file.fileName);
  }

  /** The `const`s that the imports of each file make, one by line. */
  private preludesOf(parts: CompiledParts, sources: readonly ts.SourceFile[], names: Map<ts.Node, string>): Map<string, readonly string[]> {
    const own = buildImportAliasPreludes(parts.program, sources, names, parts.orderedSources, true).importAliasSourceByFile;
    const native = collectNativeImportAliasSourceByFile({ featureStates: parts.featureStates, orderedSources: sources, renamedDeclarations: names });
    return new Map(sources.map(({ fileName }) => [fileName, `${native.get(fileName) ?? ""}\n${own.get(fileName) ?? ""}`.split("\n").filter((line) => line.trim() !== "")]));
  }

  /** `files`: the ones that may have changed since the last update. */
  update(files: readonly string[]): LiveUpdate {
    const { parts, running } = this;
    if (parts === undefined || running === undefined) throw new Error("[live] the program did not start");
    for (const file of files) this.pending.add(file);
    try {
      const made = this.patch(parts, running, this.pending);
      if (made.kind !== "errors") this.pending.clear();
      return made;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof NeedsStart || error instanceof TypeError || message.startsWith("[live]")) return { kind: "restart", reason: message };
      // A `TypeError` is a defect of here. A limit of the language that the compiler has: it is said as any other error, and the program goes on.
      if (process.env.NTSC_LIVE_KEEP === "1" && error instanceof Error) console.error(error.stack);
      return { kind: "errors", errors: [`[compile] ${message}`] };
    }
  }

  private patch(old: CompiledParts, running: RunningProgram, files: ReadonlySet<string>): LiveUpdate {
    const read = this.options.readFile ?? ts.sys.readFile;
    // By file, as the compiler reads them: with the runtime of the JSX.
    const texts = new Map<string, ts.SourceFile>();
    for (const file of files) {
      const source = old.program.getSourceFile(file), text = read(file);
      if (source === undefined) continue;
      if (text === undefined) return refuse(`${file} is gone`);
      // The runtime of the JSX makes another one, and this one goes away: only what stays needs its parents.
      const parse = (parents: boolean): ts.SourceFile => ts.createSourceFile(file, text, source.languageVersion, parents);
      const first = parse(!automaticJsxRuntime(source)), given = this.withImports(first), made = given === first && automaticJsxRuntime(source) ? parse(true) : given;
      if (made.text === source.text) continue;
      if (!this.isOpen(file)) return refuse(`${file} is not of the project`);
      texts.set(file, made);
    }
    if (texts.size === 0) return { kind: "same" };
    this.readBindings(old);

    const host: ts.CompilerHost = { ...old.host };
    host.getSourceFile = (file, options, onError, again) => texts.get(file) ?? old.program.getSourceFile(file) ?? old.host.getSourceFile(file, options, onError, again);
    const program = ts.createProgram({ rootNames: old.rootNames, options: old.compilerOptions, host, oldProgram: old.program }), checker = program.getTypeChecker();
    const sameModules = [...texts].every(([file, source]) => { const before = old.program.getSourceFile(file); return before !== undefined && modulesOf(before) === modulesOf(source); });
    const ordered = sameModules ? old.orderedSources.map((source) => program.getSourceFile(source.fileName) ?? source)
      : orderedProgramSources(program, old.orderedSources.filter((source) => old.rootNames.includes(source.fileName)).map((source) => source.fileName));
    const known = new Set(old.orderedSources.map((source) => source.fileName));
    const parts: CompiledParts = { ...old, program, host, orderedSources: ordered };

    // The files that go in the patch, and what of them has to run.
    const changes = new Map<string, FileChange>(), chosen = new Set<string>(), renewedNames = new Map<ts.Identifier, BindingKey>();
    const bindings = new Map(this.bindings), waiting = [...texts.keys(), ...ordered.flatMap((source) => known.has(source.fileName) ? [] : [source.fileName])];
    let again = new Set<Part>();
    const errors: string[] = [];
    const take = (file: string): void => {
      const source = program.getSourceFile(file);
      if (source === undefined || chosen.has(file)) return;
      chosen.add(file);
      if (!this.isOpen(file)) refuse(`${file} is new in the program and is not of the project`);
      const problems = [
        ...collectSyntacticErrors(program, [source]).map((one) => formatTsDiagnostic(one)),
        ...collectTsNativeStrongDiagnostics({ program, sources: [source], all: ordered }).map((message) => `[compile] ${message}`),
        ...collectSemanticErrors(program, [source]).map((one) => formatTsDiagnostic(one)),
      ];
      errors.push(...problems);
      if (problems.length > 0) return;
      checkExports([source]);
      const now = readParts(source, checker), before = this.bindings.get(file);
      bindings.set(file, now);
      const change: FileChange = { before: before ?? new Map(), now, checkerBefore: old.program.getTypeChecker(), checker };
      changes.set(file, change);
      if (before === undefined) return;
      const reason = needsStart(change);
      if (reason !== undefined) refuse(`${file}: ${reason}`);
      for (const name of renewed(change)) {
        const key = bindingKey(file, name.text);
        if (this.closedReads.has(key)) refuse(`${file}: ${name.text} has another type, and who uses it is not of the project`);
        renewedNames.set(name, key);
        for (const [other, its] of bindings) if (other !== file && [...its.values()].some((part) => part.reads.has(key))) waiting.push(other);
      }
    };
    const isNew = (part: Part): boolean => changes.has(part.file.fileName) && this.before(part) === undefined;
    for (;;) {
      for (let file = waiting.pop(); file !== undefined; file = waiting.pop()) take(file);
      if (errors.length > 0) return { kind: "errors", errors };
      again = toRunAgain([...bindings.values()].flatMap((one) => [...one.values()]), (part) => changes.has(part.file.fileName) ? this.before(part) : part, isNew, new Set(renewedNames.values()));
      for (const part of again) {
        if (!chosen.has(part.file.fileName)) waiting.push(part.file.fileName);
        for (const name of part.names) if (this.closedReads.has(bindingKey(part.file.fileName, name.text))) refuse(`${name.text} was read when the program started`);
      }
      if (waiting.length === 0) break;
    }
    const sources = ordered.filter((source) => chosen.has(source.fileName)), id = this.count + 1;
    const divergence = findAccessorFieldDivergences(sources, checker)[0];
    if (divergence !== undefined) return { kind: "errors", errors: [divergence.message] };
    const threads = planThreads(program, ordered);
    if (threads !== undefined && threads.errors.length > 0) return { kind: "errors", errors: threads.errors.map((message) => `[compile] ${message}`) };
    if (threads !== undefined && this.threads === undefined) return refuse("the program that runs has no threads");
    parts.ctx.threads = threads;
    return this.compilePatch(parts, old, running, { id, sources, changes, again, renewed: renewedNames, bindings });
  }

  private before(part: Part): Part | undefined {
    const parts = this.bindings.get(part.file.fileName);
    if (parts === undefined) return undefined;
    const name = part.names[0]?.text;
    if (name === undefined) return [...parts.values()].find((one) => one.text === part.text);
    return [...parts.values()].find((one) => one.kind === part.kind && one.names[0]?.text === name);
  }

  private compilePatch(parts: CompiledParts, old: CompiledParts, running: RunningProgram, what: {
    id: number; sources: readonly ts.SourceFile[]; changes: ReadonlyMap<string, FileChange>; again: ReadonlySet<Part>; renewed: ReadonlyMap<ts.Identifier, BindingKey>; bindings: Map<string, ReadonlyMap<string, Part>>;
  }): LiveUpdate {
    const { id, sources, changes, again } = what, { ctx, program } = parts, checker = program.getTypeChecker(), files = new Set(sources.map((source) => source.fileName));
    const taken = new Set([...running.functions.keys(), ...running.variables.keys(), ...this.outlined.flatMap((stmt) => stmt.kind === "decl" ? [stmt.name] : [])]);

    // The names of the program for what is in these files.
    const names = new Map([...this.names].filter(([node]) => !files.has(node.getSourceFile().fileName)));
    const finalName = (node: ts.Identifier): string => names.get(node) ?? node.text;
    for (const { before, now } of changes.values()) {
      const was = new Map([...before.values()].flatMap((part) => part.names.map((name) => [name.text, this.names.get(name) ?? name.text] as const)));
      for (const part of now.values()) for (const name of part.names) {
        const one = was.get(name.text);
        const final = one === undefined ? taken.has(name.text) ? `${name.text}__v${id}` : name.text : what.renewed.has(name) ? `${one.replace(/__v\d+$/, "")}__v${id}` : one;
        if (final !== name.text) names.set(name, final);
      }
    }
    for (const source of sources) for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.importClause === undefined) continue;
      if (statement.moduleSpecifier.text.startsWith("native:")) {
        // They are as they were: their names too.
        const before = old.program.getSourceFile(source.fileName)?.statements.find((one) => one.getText() === statement.getText());
        const bound = (node: ts.Node | undefined): ts.Identifier[] => {
          const clause = node !== undefined && ts.isImportDeclaration(node) ? node.importClause : undefined, inside = clause?.namedBindings;
          return [...clause?.name ? [clause.name] : [], ...inside === undefined ? [] : ts.isNamespaceImport(inside) ? [inside.name] : inside.elements.map((one) => one.name)];
        };
        const its = bound(before);
        bound(statement).forEach((name, i) => { const one = its[i], final = one && this.names.get(one); if (final !== undefined) names.set(name, final); });
        continue;
      }
      // An import of a declaration is that declaration, whatever it is called here.
      const bind = (name: ts.Identifier): void => { const target = topLevelTarget(checker, name); if (target !== undefined) names.set(name, finalName(target.name)); };
      const { name, namedBindings } = statement.importClause;
      if (name) bind(name);
      if (namedBindings && ts.isNamedImports(namedBindings)) for (const one of namedBindings.elements) bind(one.name);
      if (namedBindings && ts.isNamespaceImport(namedBindings)) names.set(namedBindings.name, `${namedBindings.name.text}__v${id}`);
    }
    const renames = new Map([...ctx.topLevelRenames ?? []].filter(([key]) => !files.has(key.slice(0, key.lastIndexOf(":")))));
    for (const source of sources) {
      const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node)) {
          const symbol = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
          const binding = symbol?.declarations?.map((one) => ts.isImportSpecifier(one) || ts.isNamespaceImport(one) || ts.isImportClause(one) ? one.name : undefined).find((one) => one !== undefined);
          const target = binding ?? topLevelTarget(checker, node)?.name, final = target && names.get(target);
          if (final !== undefined) renames.set(`${source.fileName}:${node.getStart(source)}`, final);
        }
        ts.forEachChild(node, visit);
      };
      ts.forEachChild(source, visit);
    }
    ctx.topLevelRenames = renames;

    for (const key of [...ctx.state.capturedVars]) if (files.has(key.replace(/:\d+(?:#this)?$/, ""))) ctx.state.capturedVars.delete(key);
    collectCapturedVars({ ctx, orderedSources: sources, checker });
    if (ctx.ownership !== undefined) ctx.ownership = planNativeObjects(program, sources, true, parts.orderedSources);
    ctx.nativeExports = collectFeatureExportNamesById(parts.featureStates);
    this.numbers.begin();
    for (const source of sources) {
      parts.checkerByFile.set(source.fileName, checker);
      const before = old.program.getSourceFile(source.fileName);
      if (before !== undefined) this.numbers.match(before, old.program.getTypeChecker(), source, checker);
    }

    // The variables that are new have a place; every value is given in the function that the program calls.
    const run: TopLevelStmt[] = [], places: TopLevelStmt[] = [], functions: TopLevelStmt[] = [], aliases: TopLevelStmt[] = [], touched = new Set<string>(), renewedKeys = new Set(what.renewed.values()), preludes = this.preludesOf(parts, sources, names);
    const lower = (node: ts.Statement): TopLevelStmt[] => { const made = lowerStatement(node, ctx); return [...takeTemporaries(ctx.lexical), ...made]; };
    const give = (statements: readonly TopLevelStmt[], own: ReadonlySet<string>): void => {
      for (const stmt of statements) {
        if (stmt.kind !== "decl" || !own.has(stmt.name)) { run.push(stmt); continue; }
        if (!running.variables.has(stmt.name)) places.push({ kind: "decl", name: stmt.name, initializer: { kind: "UndefinedLiteral" } });
        run.push(assigned(stmt.name, stmt.initializer));
      }
    };
    const outlined = new Map(this.outlined.flatMap((stmt) => stmt.kind === "decl" ? [[stmt.name, stmt] as const] : []));
    ctx.hoistedFunctions = [];
    ctx.lexical = moduleLexicalState();
    for (const source of sources) {
      const before = new Set(this.preludes.get(source.fileName) ?? []), lines = (preludes.get(source.fileName) ?? []).filter((line) => !before.has(line));
      const prelude = parseGeneratedSource(`${source.fileName}.__ntsc_import_alias.ts`, lines.join("\n"));
      ctx.sourceFile = prelude;
      for (const stmt of prelude.statements.flatMap(lower)) {
        if (stmt.kind === "function") { functions.push(stmt); continue; }
        if (stmt.kind !== "decl") continue;
        const one = outlined.get(stmt.name);
        if (one !== undefined && one.initializer.kind === "Identifier" && stmt.initializer.kind === "Identifier" && one.initializer.name === stmt.initializer.name) continue;
        // What the pass of the locals reads: the runtime of JSX by the name of its function.
        if (stmt.initializer.kind === "Identifier" && running.functions.has(stmt.initializer.name) && !taken.has(stmt.name)) aliases.push(stmt);
        give([stmt], new Set([stmt.name]));
      }
    }
    for (const source of sources) {
      ctx.sourceFile = source;
      const its = new Map([...what.bindings.get(source.fileName)?.values() ?? []].map((part) => [part.statement, part] as const)), fresh = this.bindings.get(source.fileName) === undefined;
      for (const node of source.statements) {
        const part = its.get(node), hoisted = ctx.hoistedFunctions.length, lowered = lower(node).filter((stmt) => !(stmt.kind === "function" && stmt.name === APPLIED));
        const values = lowered.filter((stmt) => stmt.kind !== "function");
        functions.push(...lowered.filter((stmt) => stmt.kind === "function"));
        if (part === undefined || !isAsBefore(part, this.before(part), renewedKeys)) {
          for (const stmt of [...lowered, ...ctx.hoistedFunctions.slice(hoisted)]) if (stmt.kind === "function") touched.add(stmt.name);
        }
        if (part === undefined || !(again.has(part) || (fresh && (part.kind === "class" || part.kind === "effect")))) continue;
        if (awaitsOutsideFunctions(node)) refuse(`${source.fileName}: an \`await\` outside of a function changed, and the module that waits for it runs once`);
        give(values, new Set([...part.names.map(finalName), ...fresh ? values.flatMap((stmt) => stmt.kind === "decl" ? [stmt.name] : []) : []]));
      }
    }
    functions.push(...ctx.hoistedFunctions);
    const own = new Set([...functions, ...places].flatMap((stmt) => stmt.kind === "function" || stmt.kind === "decl" ? [stmt.name] : []));
    own.add(APPLIED);
    const lowered: TopLevelStmt[] = [...aliases.filter((stmt) => stmt.kind === "decl" && !own.has(stmt.name)), ...places, ...functions, { kind: "function", name: APPLIED, params: [], body: run }];

    const outside = this.outlined.filter((stmt) => (stmt.kind === "decl" || stmt.kind === "function") && !own.has(stmt.name));
    const statements = rawModuleNamesPass(distinctLocalsPass([...outside, ...lowered], [
      ...parts.orderedSources, ...parts.featureStates.flatMap((state) => state.runtimeModules.flatMap((one) => one.orderedSources)),
    ])).filter((stmt) => (stmt.kind === "decl" || stmt.kind === "function") && own.has(stmt.name));
    const transformed = transformStatementsByFeatures({
      featureStates: parts.featureStates, statements, checker, orderedSources: sources, artifactMode: parts.artifactMode, topLevelRenames: renames,
    });
    const typed = resolveTypedLayoutPass({
      statements: transformed, checker, checkerByFile: collectTypedLayoutPassCheckers({ featureStates: parts.featureStates }),
      orderedSources: selectTypedLayoutPassSources({ featureStates: parts.featureStates, orderedSources: sources }), arch: parts.arch,
    });
    const made = typed.flatMap((stmt) => stmt.kind === "function" && !own.has(stmt.name) ? [stmt.name] : []);
    const complete = renameFunctions(typed, new Map(made.map((name) => [name, `${name}__v${id}`])));
    this.checkCalls(complete, running);
    const threads = this.threads && this.threadsOf(ctx, renames, files);
    // The threads make again, each one for itself, what the program is given: the same statements, at the entry of the patch.
    const values = threads === undefined ? [] : complete.flatMap((stmt) => stmt.kind === "function" && stmt.name === APPLIED ? stmt.body : []).filter(givesValue);

    const open = { functions: new Set([...this.open.functions, ...own]), variables: new Set([...this.open.variables, ...places.flatMap((stmt) => stmt.kind === "decl" ? [stmt.name] : [])]) };
    let next: RunningProgram | undefined;
    let isolation: ThreadIsolationOptions | undefined;
    const assembly = emitProgram([...complete, ...values], {
      ...parts.emitOptions, threads: threads?.program, runtimeCapabilities: parts.manifest,
      live: { open, running, emitted: (after) => { next = after; }, threads: (text, options) => { isolation = options; return text; } },
    });
    if (next === undefined) throw new Error("[live] the emitter gave no program");
    next = withoutVariables(next, values);
    const replaced = new Set([...own].filter((name) => running.functions.has(name))), added = new Set([...own].filter((name) => !replaced.has(name)));
    const change = isolation && this.threads?.change({
      id, assembly, options: isolation, brings: new Set([...this.labelsOf(replaced, next), ...this.labelsOf(added, next)]), touched: this.labelsOf(touched, next),
      formerTasks: [...this.labelsOf(threads?.former ?? [], next)], keeps: [...this.labelsOf(threads?.keeps ?? [], next)],
    });
    const image: ThreadImage | undefined = change?.image;
    const cut = cutPatch(assembly + (image?.assembly ?? ""), {
      target: this.options.target, defined: this.defined, doors: this.doors, needed: this.needed, pool: this.pool, poolUsed: this.poolUsed, id,
      changed: new Set([...this.labelsOf(replaced, next), ...image === undefined ? [] : [image.symbol]]), fresh: this.labelsOf(added, next),
    });

    change?.commit();
    if (threads !== undefined) this.sent = threads.sent;
    this.parts = parts;
    this.names = names;
    this.running = next;
    this.open = open;
    this.count = id;
    this.bindings = what.bindings;
    for (const [file, lines] of preludes) this.preludes.set(file, lines);
    this.numbers.settle(sources.flatMap((source) => { const before = old.program.getSourceFile(source.fileName); return before === undefined || before === source ? [] : [before]; }));
    this.outlined = [...outside, ...outline(lowered.filter((stmt) => !(stmt.kind === "function" && stmt.name === APPLIED))), ...this.outlined.filter((stmt) => stmt.kind === "function" && stmt.name === APPLIED)];
    this.defined = new Set([...this.defined, ...cut.added]);
    this.doors = new Set([...this.doors, ...cut.doors]);
    this.pool = cut.pool;
    this.poolUsed = cut.poolUsed;
    return { kind: "patch", id, assembly: cut.asm, files: [...files] };
  }

  /** What goes to threads after a patch that has `files`. The other files are as they were, and so are their functions. */
  private threadsOf(ctx: LoweringContext, renames: ReadonlyMap<string, string>, files: ReadonlySet<string>) {
    const now = threadProgram(ctx.threads ?? NO_THREADS, renames, lateNames(ctx.waitingModules), true);
    const sent = new Map([...this.sent, ...now.sentFrom]), stays = (name: string): boolean => now.sentFrom.has(name) || !files.has(sent.get(name)?.file ?? "");
    const names = [...sent.keys()], keeps = [...this.sent].flatMap(([name, { keeps: does }]) => does ? [name] : []);
    // It may be alive, and the new text does not say what became of it.
    if (!keeps.every((name) => stays(name) && sent.get(name)?.keeps === true)) refuse("a worker keeps what its code made, and its code is another");
    return { program: { ...now, tasks: names.filter(stays) }, former: names.filter((name) => !stays(name)), keeps, sent };
  }

  /** How a function is called is the same in the whole program: the calls that are already there do not change. */
  private checkCalls(statements: readonly TopLevelStmt[], running: RunningProgram): void {
    const most = [...running.functions.values()].reduce((count, fn) => Math.max(count, fn.params.length), 0);
    for (const stmt of statements) {
      if (stmt.kind !== "function") continue;
      if (stmt.rawLane === true || stmt.rawAbi !== undefined || stmt.ffi !== undefined) refuse(`${stmt.name} is a function of the system`);
      const before = running.functions.get(stmt.name);
      if (stmt.params.length > most) refuse(`${stmt.name} has more parameters than any function of the program that runs`);
      if (before !== undefined && ((before.bindsThis === true) !== (stmt.bindsThis === true) || before.restIndex !== stmt.restIndex)) refuse(`${stmt.name} is called in another way now`);
    }
  }
}
