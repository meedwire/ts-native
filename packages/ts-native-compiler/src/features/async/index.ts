/**
 * native:async feature orchestrator.
 *
 * Async/await is a language-level feature — no import required. The coroutine
 * transform lives in `optimizer/lower-async-pass.ts`; the microtask queue it
 * schedules continuations on is this feature's runtime module, woven only when
 * the program declares an async function.
 */
import { resolve } from "node:path";
import ts from "typescript";
import {
  declaresAsyncFunction,
  lowerAsyncPass,
  NATIVE_ASYNC_SCHEDULER,
} from "../../optimizer/lower-async-pass.ts";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { typeIsLibPromise } from "../../parser/lower.ts";
import { writesAsyncGenerator, writesAwaitWalk, writesGenerator } from "../../parser/own-iterator.ts";
import { awaitsOutsideFunctions, MODULES_END } from "../../pipeline/module-await.ts";
import type { NativeAsyncRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { lowerSelfHostedRuntimeSystemCalls } from "../ffi/self-hosted-runtime.ts";
import type { FeatureModule } from "../contracts.ts";

interface AsyncBindings {
  /** The program uses the Promise object API (`new Promise`, `Promise.*`, `then`/`catch`/`finally`). */
  usesPromiseApi: boolean;
  /** The program calls the queueMicrotask global. */
  usesMicrotask: boolean;
  /** The program writes an `async function*`, or a `for await` over what may not be async. */
  asksForValues: boolean;
  /** The program writes a member called `then`: an object of its own may be waited for. */
  writesThen: boolean;
}

/** A call of the queueMicrotask global (declared by ts-native-types, not a binding of the program). */
export function isQueueMicrotaskGlobal(callee: ts.Expression, checker: ts.TypeChecker | undefined): boolean {
  if (!ts.isIdentifier(callee) || callee.text !== "queueMicrotask") return false;
  const declaration = checker?.getSymbolAtLocation(callee)?.declarations?.[0];
  return declaration !== undefined && declaration.getSourceFile().isDeclarationFile;
}

function sourceUsesMicrotask(source: ts.SourceFile, checker: ts.TypeChecker | undefined): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node) && isQueueMicrotaskGlobal(node.expression, checker)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

// The host loop and the test runner end `main`; continuations queued by the
// program must run before either of them.
const TIMERS_RUN_UNTIL_IDLE = "__ntsc_timers_run_until_idle";
const TEST_FINALIZE = "__ntsc_test_finalize";
/** native:process ends the program here, with nothing after. */
const PROCESS_FINISH = "__ntsc_process_finish";

function sourceDeclaresAsync(source: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isFunctionLike(node) &&
      ts.getModifiers(node as ts.HasModifiers)?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const PROMISE_STATICS = new Set(["resolve", "reject", "all", "allSettled", "race", "any", "withResolvers"]);
const PROMISE_METHODS = new Set(["then", "catch", "finally"]);

/** Whether a source calls `Promise.<name>`. */
function callsPromiseStatic(source: ts.SourceFile, name: string): boolean {
  if (!source.text.includes(name)) return false;
  const visit = (node: ts.Node): boolean => ts.isPropertyAccessExpression(node) && node.name.text === name && ts.isIdentifier(node.expression) && node.expression.text === "Promise" ||
    ts.forEachChild(node, (child) => visit(child) || undefined) === true;
  return visit(source);
}

/** `new Promise`, `Promise.resolve(...)`... or `then`/`catch`/`finally` on a Promise of the standard library. */
function sourceUsesPromiseApi(source: ts.SourceFile, checker: ts.TypeChecker | undefined): boolean {
  let found = false;
  const isPromiseGlobal = (node: ts.Expression): boolean => ts.isIdentifier(node) && node.text === "Promise";
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isNewExpression(node) && isPromiseGlobal(node.expression)) {
      found = true;
      return;
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const callee = node.expression;
      if (isPromiseGlobal(callee.expression) && PROMISE_STATICS.has(callee.name.text)) found = true;
      else if (PROMISE_METHODS.has(callee.name.text) && checker && typeIsLibPromise(checker.getTypeAtLocation(callee.expression))) found = true;
      if (found) return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function sourceWritesThen(node: ts.Node): boolean {
  const named = (ts.isClassElement(node) || ts.isObjectLiteralElement(node)) && node.name !== undefined && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && node.name.text === "then";
  return named || ts.forEachChild(node, (child) => sourceWritesThen(child) || undefined) === true;
}

/** Gives the weak hook `__ntsc_async_has_then` its body, in a program where the answer can be yes. */
function fillThenHook(statements: TopLevelStmt[]): TopLevelStmt[] {
  return statements.map((stmt) => stmt.kind === "function" && stmt.name === "__ntsc_async_has_then"
    ? { ...stmt, body: [{ kind: "return", value: { kind: "Call", callee: { kind: "Identifier", name: "__ntsc_async_ask_then" }, args: stmt.params.map((name): IRNode => ({ kind: "Identifier", name })) } }] }
    : stmt);
}

/**
 * The events runtime's weak hook `__ntsc_events_hook_rejection` reaches
 * `__ntsc_async_capture_rejection` when both runtimes are woven.
 */
function fillEventsRejectionHook(statements: TopLevelStmt[]): TopLevelStmt[] {
  const hasCapture = statements.some((stmt) => stmt.kind === "function" && stmt.name === "__ntsc_async_capture_rejection");
  if (!hasCapture) return statements;
  const ident = (name: string): IRNode => ({ kind: "Identifier", name });
  return statements.map((stmt) =>
    stmt.kind === "function" && stmt.name === "__ntsc_events_hook_rejection"
      ? { ...stmt, body: [{ kind: "expr", ir: { kind: "Call", callee: ident("__ntsc_async_capture_rejection"), args: stmt.params.map(ident) } }] }
      : stmt);
}

function callStmt(name: string): TopLevelStmt {
  return { kind: "expr", ir: { kind: "Call", callee: { kind: "Identifier", name }, args: [] } };
}

function isCallTo(stmt: TopLevelStmt, name: string): boolean {
  return stmt.kind === "expr" && stmt.ir.kind === "Call" &&
    stmt.ir.callee.kind === "Identifier" && stmt.ir.callee.name === name;
}

/**
 * `main` drains the queue before the timer loop and the test summary, and ends
 * with the unhandled-rejection check (which drains whatever the timers queued).
 */
function insertSchedulerCalls(statements: TopLevelStmt[]): TopLevelStmt[] {
  const out = [...statements];
  const timers = out.findIndex((stmt) => isCallTo(stmt, TIMERS_RUN_UNTIL_IDLE));
  const finalize = out.findIndex((stmt) => isCallTo(stmt, TEST_FINALIZE));
  const firstEnd = [timers, finalize].filter((index) => index >= 0).sort((a, b) => a - b)[0];
  if (firstEnd === undefined) {
    out.push(callStmt(NATIVE_ASYNC_SCHEDULER.drain), callStmt(NATIVE_ASYNC_SCHEDULER.finish));
    return out;
  }
  out.splice(firstEnd, 0, callStmt(NATIVE_ASYNC_SCHEDULER.drain));
  const finalizeIndex = out.findIndex((stmt) => isCallTo(stmt, TEST_FINALIZE));
  if (finalizeIndex >= 0) out.splice(finalizeIndex, 0, callStmt(NATIVE_ASYNC_SCHEDULER.finish));
  else out.push(callStmt(NATIVE_ASYNC_SCHEDULER.finish));
  return out;
}

let hostJobsFunctionName = "", hostRejectedFunctionName = "";

/**
 * A host calls into a shared library and nothing of the program is running when the call returns: what is after an `await` runs there, as in a
 * browser after each event. The program calls JOBSFUNCTION, which it declares empty, at the end of what the host calls. An empty name undoes it.
 *
 * A promise that fails and that nobody handles goes to REJECTEDFUNCTION, `(error: unknown, place: string) => void`, and the program goes on: the
 * host is not the program's to end. A program with no promises has no such function. Without the name, it ends the process, as in an executable.
 */
export function registerHostJobsFunction(jobsFunction: string, rejectedFunction = ""): void {
  hostJobsFunctionName = jobsFunction;
  hostRejectedFunctionName = rejectedFunction;
}

function fillHostJobs(statements: TopLevelStmt[]): TopLevelStmt[] {
  if (hostJobsFunctionName === "") return statements;
  const isNamed = (stmt: TopLevelStmt, name: string): boolean => name !== "" && stmt.kind === "function" && stmt.name === name;
  if (!statements.some((stmt) => isNamed(stmt, NATIVE_ASYNC_SCHEDULER.drain))) return statements.filter((stmt) => !isNamed(stmt, hostRejectedFunctionName));
  const tells = statements.some((stmt) => isNamed(stmt, hostRejectedFunctionName));
  return statements.map((stmt) => {
    if (stmt.kind !== "function") return stmt;
    if (stmt.name === hostJobsFunctionName) return { ...stmt, body: [callStmt(NATIVE_ASYNC_SCHEDULER.drain)] };
    if (tells && stmt.name === NATIVE_ASYNC_SCHEDULER.unhandled) {
      const args = stmt.params.slice(0, 2).map((name): IRNode => ({ kind: "Identifier", name }));
      return { ...stmt, body: [{ kind: "expr", ir: { kind: "Call", callee: { kind: "Identifier", name: hostRejectedFunctionName }, args } }] };
    }
    return stmt;
  });
}

export const nativeAsyncFeature: FeatureModule<
  AsyncBindings,
  NativeAsyncRuntimeCapabilities
> = {
  id: "native:async",
  collectBindings(program: ts.Program): AsyncBindings {
    const checker = program.getTypeChecker();
    const sources = program.getSourceFiles().filter((source) => !source.isDeclarationFile);
    const usesPromiseApi = sources.some((source) => sourceUsesPromiseApi(source, checker));
    const usesMicrotask = sources.some((source) => sourceUsesMicrotask(source, checker));
    const asksForValues = sources.some((source) => writesAsyncGenerator(source) || writesAwaitWalk(source, checker));
    return { usesPromiseApi, usesMicrotask, asksForValues, writesThen: sources.some(sourceWritesThen) };
  },
  collectRuntimeCapabilities(params): void {
    params.manifest.nativeAsync.generators = params.orderedSources.some(writesGenerator);
    params.manifest.nativeAsync.asyncGenerators = params.bindings.asksForValues;
    const calls = (name: string): boolean => params.bindings.usesPromiseApi && params.orderedSources.some((source) => !source.isDeclarationFile && callsPromiseStatic(source, name));
    params.manifest.nativeAsync.any = calls("any");
    params.manifest.nativeAsync.withResolvers = calls("withResolvers");
    if (params.orderedSources.some(awaitsOutsideFunctions)) {
      params.manifest.nativeAsync.hasAsync = true;
      params.manifest.nativeAsync.moduleAwait = true;
    }
    if (params.bindings.usesPromiseApi || params.orderedSources.some(sourceDeclaresAsync)) params.manifest.nativeAsync.hasAsync = true;
    if (params.bindings.usesMicrotask) {
      params.manifest.nativeAsync.hasAsync = true;
      params.manifest.nativeAsync.microtask = true;
    }
  },
  collectRuntimeCapabilitiesFromRuntimeSources(params): void {
    if (params.orderedSources.some((source) => sourceDeclaresAsync(source) || sourceUsesPromiseApi(source, params.checkerByFile.get(source.fileName)))) {
      params.manifest.nativeAsync.hasAsync = true;
    }
  },
  runtimeCapabilitiesFromManifest(params): NativeAsyncRuntimeCapabilities {
    return params.manifest.nativeAsync;
  },
  runtimeModules(params) {
    const generators = params.capabilities.generators ? [{ entryPath: resolve(import.meta.dir, "runtime/generator.ts") }] : [];
    // microtask.ts imports index.ts: one entry weaves both.
    if (!params.capabilities.hasAsync && !params.capabilities.microtask) return generators;
    return [
      ...generators,
      ...(params.capabilities.asyncGenerators ? [{ entryPath: resolve(import.meta.dir, "runtime/async-generator.ts") }] : []),
      { entryPath: resolve(import.meta.dir, params.capabilities.microtask ? "runtime/microtask.ts" : "runtime/index.ts") },
      ...(params.capabilities.any ? [{ entryPath: resolve(import.meta.dir, "runtime/any.ts") }] : []),
      ...(params.capabilities.withResolvers ? [{ entryPath: resolve(import.meta.dir, "runtime/with-resolvers.ts") }] : []),
      ...(params.capabilities.moduleAwait ? [{ entryPath: resolve(import.meta.dir, "runtime/unsettled.ts") }] : []),
    ];
  },
  transformStatements(params) {
    // A program that only builds promises (no async function) still needs the queue drained.
    const hasAsync = declaresAsyncFunction(params.statements) || params.bindings.usesPromiseApi || params.bindings.usesMicrotask;
    const lowered = fillHostJobs(fillEventsRejectionHook(lowerAsyncPass(params.bindings.writesThen ? fillThenHook(params.statements) : params.statements)));
    if (!params.statements.some((stmt) => stmt.kind === "function" && stmt.name === MODULES_END)) return hasAsync ? insertSchedulerCalls(lowered) : lowered;
    const withEnd = insertSchedulerCalls(lowerSelfHostedRuntimeSystemCalls({
      statements: lowered, orderedSources: params.orderedSources, checker: params.checker, topLevelRenames: params.topLevelRenames,
    }));
    // The code of a library ends while its host goes on.
    if (params.artifactMode === "shared") return withEnd;
    const exits = withEnd.findIndex((stmt) => isCallTo(stmt, PROCESS_FINISH));
    const end = exits >= 0 ? exits : withEnd.findIndex((stmt) => isCallTo(stmt, NATIVE_ASYNC_SCHEDULER.finish)) + 1;
    return [...withEnd.slice(0, end), callStmt(MODULES_END), ...withEnd.slice(end)];
  },
  extendSkipNames(): void {},
};
