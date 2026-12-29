/**
 * native:process feature orchestrator.
 *
 * Weaves the `process` object and the event loop (`runtime/index.ts`) when a
 * source imports native:process or a runtime needs the loop. In an executable,
 * `main` ends the way Node's process does: the loop runs until nothing keeps the
 * process alive (it takes the place of the timers' run-until-idle), then 'exit'
 * runs and the process ends with process.exitCode. In a library `main` comes back
 * to a host: with descriptors to watch, runtime/host-loop.ts runs the turns.
 */
import ts from "typescript";
import { resolve } from "path";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import type { NativeProcessRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { lowerSelfHostedRuntimeSystemCalls } from "../ffi/self-hosted-runtime.ts";
import { isNativeModuleType } from "../../optimizer/native-typed-receiver.ts";
import type { FeatureModule } from "../contracts.ts";

interface ProcessBindings {
  imported: boolean;
  /** A source reads process.stdin (runtime/stdin.ts). */
  usesStdin: boolean;
}

const RUN_LOOP = "__ntsc_process_run_loop";
const FINISH = "__ntsc_process_finish";
const TIMERS_RUN_UNTIL_IDLE = "__ntsc_timers_run_until_idle";
const ASYNC_FINISH = "__ntsc_async_finish";
const ASYNC_DRAIN = "__ntsc_async_drain";
const TEST_FINALIZE = "__ntsc_test_finalize";

function call(name: string): IRNode {
  return { kind: "Call", callee: { kind: "Identifier", name }, args: [] };
}

function callStmt(name: string): TopLevelStmt {
  return { kind: "expr", ir: call(name) };
}

function isCallTo(stmt: TopLevelStmt, name: string): boolean {
  return stmt.kind === "expr" && stmt.ir.kind === "Call" &&
    stmt.ir.callee.kind === "Identifier" && stmt.ir.callee.name === name;
}

function sourceImportsProcess(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:process" &&
    !stmt.importClause?.isTypeOnly);
}

/** A `.stdin` read on native:process's Process (the default export or a value of its type). */
function sourceReadsStdin(source: ts.SourceFile, checker: ts.TypeChecker): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isPropertyAccessExpression(node) && node.name.text === "stdin" &&
      isNativeModuleType(checker.getTypeAtLocation(node.expression), ["Process"], "native:process")) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Hooks whose arguments go to a function of process as they are. */
const PASSED_ON: [hook: string, target: string][] = [
  ["__ntsc_timers_hook_warning", "__ntsc_process_emit_warning"],
  ["__ntsc_events_hook_warning", "__ntsc_process_emit_warning"],
  ["__ntsc_events_hook_tick", "__ntsc_process_queue_tick"],
];

/**
 * The runtime's weak hooks reach the runtimes the program has: a hook gets a
 * body only when the function it calls was woven.
 */
function fillWeakHooks(statements: TopLevelStmt[], artifactMode: "executable" | "shared"): TopLevelStmt[] {
  const functions = new Set<string>();
  for (const stmt of statements) if (stmt.kind === "function") functions.add(stmt.name);
  const hasAsync = functions.has(ASYNC_DRAIN);
  const hasTimers = functions.has("__ntsc_timers_phase_next");
  const hasForkChild = functions.has("__ntsc_cp_fork_child");
  const bodies = new Map<string, TopLevelStmt[]>();
  if (functions.has("__ntsc_process_stdin_open")) bodies.set("__ntsc_process_hook_stdin", [{ kind: "return", value: call("__ntsc_process_stdin_open") }]);
  // A forked child's IPC (native:child_process) needs the process object, made after that runtime's top level.
  if (hasForkChild) bodies.set("__ntsc_process_hook_ready", [callStmt("__ntsc_cp_fork_child")]);
  if (hasAsync) {
    // The rejections nobody handled are told once the nextTick jobs ran too: one of them may still handle it.
    bodies.set("__ntsc_process_hook_microtasks", [callStmt("__ntsc_async_run_queue")]);
    bodies.set("__ntsc_process_hook_rejections", [{ kind: "return", value: call("__ntsc_async_tell_rejected") }]);
  }
  if (hasTimers) {
    bodies.set("__ntsc_process_hook_timers_phase_begin", [callStmt("__ntsc_timers_phase_begin")]);
    bodies.set("__ntsc_process_hook_timers_phase_next", [{ kind: "return", value: call("__ntsc_timers_phase_next") }]);
    bodies.set("__ntsc_process_hook_timers_active", [{ kind: "return", value: call("__ntsc_timers_phase_active") }]);
    bodies.set("__ntsc_process_hook_timers_pending", [{ kind: "return", value: call("__ntsc_timers_phase_pending") }]);
    bodies.set("__ntsc_process_hook_timers_wait", [callStmt("__ntsc_timers_phase_wait")]);
    bodies.set("__ntsc_process_hook_timers_shutdown", [callStmt("__ntsc_timer_shutdown_native")]);
  }
  // What the timers and the EventTarget runtime ask of process: they work without it.
  const passed = new Map(PASSED_ON.filter(([hook, target]) => functions.has(hook) && functions.has(target)));
  if (bodies.size === 0 && passed.size === 0) return statements;
  return statements.map((stmt) => {
    if (stmt.kind !== "function") return stmt;
    const target = passed.get(stmt.name);
    if (target !== undefined) {
      const args: IRNode[] = stmt.params.map((name) => ({ kind: "Identifier", name }));
      return { ...stmt, body: [{ kind: "expr", ir: { kind: "Call", callee: { kind: "Identifier", name: target }, args } }] };
    }
    // A library's host may have its own function for them (features/async).
    if (hasAsync && artifactMode === "executable" && stmt.name === "__ntsc_async_unhandled") {
      const args = stmt.params.map((name): IRNode => ({ kind: "Identifier", name }));
      return { ...stmt, body: [{ kind: "expr", ir: { kind: "Call", callee: { kind: "Identifier", name: "__ntsc_process_unhandled_rejection" }, args } }] };
    }
    const body = bodies.get(stmt.name);
    return body ? { ...stmt, body } : stmt;
  });
}

/** What queues work for a turn of the loop, and what runtime/host-loop.ts has to hear of it. */
const HOST_LOOP_HEARS: ReadonlyMap<string, string> = new Map([
  ["__ntsc_process_queue_tick", "__ntsc_host_loop_ask"],
  ["__ntsc_process_set_immediate", "__ntsc_host_loop_ask"],
  ["__ntsc_process_on_close", "__ntsc_host_loop_ask"],
  ["__ntsc_loop_watch", "__ntsc_host_loop_watch"],
  ["__ntsc_loop_unwatch", "__ntsc_host_loop_unwatch"],
]);

/** Where that file was woven, each of those functions starts by calling it with the first of its own arguments; other programs keep them as they are. */
function askHostLoop(statements: TopLevelStmt[]): TopLevelStmt[] {
  const arity = new Map<string, number>();
  for (const stmt of statements) if (stmt.kind === "function") arity.set(stmt.name, stmt.params.length);
  return statements.map((stmt) => {
    const name = stmt.kind === "function" ? HOST_LOOP_HEARS.get(stmt.name) : undefined, takes = name === undefined ? undefined : arity.get(name);
    if (stmt.kind !== "function" || name === undefined || takes === undefined) return stmt;
    const args = stmt.params.slice(0, takes).map((param): IRNode => ({ kind: "Identifier", name: param }));
    return { ...stmt, body: [{ kind: "expr", ir: { kind: "Call", callee: { kind: "Identifier", name }, args } }, ...stmt.body] };
  });
}

/**
 * `main` ends with the loop and then 'exit': the loop replaces the timers'
 * run-until-idle (it serves the timers itself) and runs before the
 * unhandled-rejection check and the test summary.
 */
function insertProcessEnd(statements: TopLevelStmt[]): TopLevelStmt[] {
  // The loop starts by running the queue itself, with the nextTick jobs.
  const out = statements.filter((stmt) => !isCallTo(stmt, ASYNC_DRAIN));
  const timers = out.findIndex((stmt) => isCallTo(stmt, TIMERS_RUN_UNTIL_IDLE));
  if (timers >= 0) {
    out[timers] = callStmt(RUN_LOOP);
  } else {
    const ends = [ASYNC_FINISH, TEST_FINALIZE]
      .map((name) => out.findIndex((stmt) => isCallTo(stmt, name)))
      .filter((index) => index >= 0)
      .sort((a, b) => a - b);
    if (ends.length > 0) out.splice(ends[0]!, 0, callStmt(RUN_LOOP));
    else out.push(callStmt(RUN_LOOP));
  }
  out.push(callStmt(FINISH));
  return out;
}

export const nativeProcessFeature: FeatureModule<ProcessBindings, NativeProcessRuntimeCapabilities> = {
  id: "native:process",
  collectBindings(program: ts.Program): ProcessBindings {
    const checker = program.getTypeChecker();
    const sources = program.getSourceFiles().filter((source) => !source.isDeclarationFile);
    return {
      imported: sources.some(sourceImportsProcess),
      usesStdin: sources.some((source) => sourceReadsStdin(source, checker)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeProcess.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size === 0) return;
    params.manifest.nativeProcess.used = true;
    // The TCP layer (runtime/tcp.ts) is woven for the runtimes that use it.
    for (const name of params.importedNames) {
      if (name.startsWith("__ntsc_tcp_") || name.startsWith("__NTSC_TCP_")) params.manifest.nativeProcess.tcp = true;
      if (name === "__ntsc_loop_watch") params.manifest.nativeProcess.watches = true;
    }
  },
  runtimeCapabilitiesFromManifest(params): NativeProcessRuntimeCapabilities {
    return params.manifest.nativeProcess;
  },
  validatePrerequisites(params): string[] {
    // The console, a pipe and a file are not sockets there: reading one takes another wait (KNOWN_ISSUES §530).
    if (params.platform !== "windows" || !params.bindings.usesStdin) return [];
    return ["process.stdin: ainda não existe no Windows (documentation/reference/KNOWN_ISSUES.md §530)"];
  },
  runtimeModules(params) {
    if (!params.capabilities.used) return [];
    const modules = [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
    if (params.capabilities.tcp || params.bindings.usesStdin) modules.push({ entryPath: resolve(import.meta.dir, "runtime/tcp.ts") });
    if (params.bindings.usesStdin) modules.push({ entryPath: resolve(import.meta.dir, "runtime/stdin.ts") });
    if (params.capabilities.hosted && params.capabilities.watches) modules.push({ entryPath: resolve(import.meta.dir, "runtime/host-loop.ts") });
    return modules;
  },
  transformStatements(params): TopLevelStmt[] {
    if (params.runtimeModules.length === 0) return params.statements;
    // The runtime calls libc through native:ffi/native:mem.
    let statements = lowerSelfHostedRuntimeSystemCalls({
      statements: params.statements,
      orderedSources: params.orderedSources,
      checker: params.checker,
      topLevelRenames: params.topLevelRenames,
    });
    statements = fillWeakHooks(statements, params.artifactMode);
    if (params.artifactMode === "shared") return askHostLoop(statements);
    return insertProcessEnd(statements);
  },
  extendSkipNames(): void {},
};
