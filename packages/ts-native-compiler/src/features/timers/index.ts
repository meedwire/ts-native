/**
 * native:timers feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import type { NativeTimersRuntimeCapabilities } from "../../runtime/capability-types.ts";
import {
  collectGlobalNativeTimersBindings,
  type NativeTimersBindings,
} from "./bindings.ts";
import { collectNativeFfiBindingsFromSources } from "../ffi/bindings.ts";
import { resolveNativeFfiPass } from "../ffi/transform.ts";
import { resolveForeignAddressPass } from "../ffi/foreign-address-pass.ts";
import { resolveNativeMemPass } from "../mem/resolve-pass.ts";
import type { FeatureModule } from "../contracts.ts";

export type { NativeTimersBindings } from "./bindings.ts";

const TIMER_DRAIN_TURN = "__ntsc_timers_drain_turn";
const TIMER_HOOK_FAILED = "__ntsc_timers_hook_failed";
const TIMER_RUN_UNTIL_IDLE = "__ntsc_timers_run_until_idle";
const TEST_FINALIZE = "__ntsc_test_finalize";

// ---------------------------------------------------------------------------
// GANCHO DE TIQUE DO HOST.
//
// Um host que roda um laco de quadros precisa DRENAR os timers a cada quadro e
// avisar a propria camada de apresentacao quando algo drenou. O nome dessas duas
// funcoes e do host, nao do compilador: os nomes de um framework de UI especifico
// estavam escritos aqui dentro, e com isso o ts-native sabia da existencia dele.
//
// Quem gera o host registra o par antes da compilacao. Sem registro, nada e
// costurado — que e o comportamento de qualquer programa que nao tem laco de
// quadros.
// ---------------------------------------------------------------------------
let hostTickFunctionName = "", hostTickFailedFunctionName = "";
let hostTickInvalidateFunctionName = "";

/**
 * Declara que `tickFunction` e o tique do laco de quadros do host: os timers sao
 * drenados no inicio dele e, quando algo drena, `invalidateFunction` e chamada
 * com a revisao de conteudo corrente.
 */
export function registerHostTickFunction(tickFunction: string, invalidateFunction: string, failedFunction = ""): void {
  hostTickFunctionName = tickFunction;
  hostTickFailedFunctionName = failedFunction;
  hostTickInvalidateFunctionName = invalidateFunction;
}

function markTimerCapabilityByImport(
  caps: NativeTimersRuntimeCapabilities,
  importedName: string,
): void {
  switch (importedName) {
    case "NativeTimeout":
      caps.enabled = true;
      caps.handle = true;
      return;
    case "setTimeout":
    case "clearTimeout":
      caps.enabled = true;
      caps.timeout = true;
      caps.handle = true;
      return;
    case "setInterval":
    case "clearInterval":
      caps.enabled = true;
      caps.interval = true;
      caps.handle = true;
      return;
    case "setImmediate":
    case "clearImmediate":
      caps.enabled = true;
      caps.immediate = true;
      return;
    default:
      return;
  }
}

function callStmt(name: string): TopLevelStmt {
  return {
    kind: "expr",
    ir: {
      kind: "Call",
      callee: { kind: "Identifier", name },
      args: [],
    },
  };
}

function isCallTo(stmt: TopLevelStmt, name: string): boolean {
  return (
    stmt.kind === "expr" &&
    stmt.ir.kind === "Call" &&
    stmt.ir.callee.kind === "Identifier" &&
    stmt.ir.callee.name === name
  );
}

function insertRunUntilIdleBeforeTestFinalize(
  statements: TopLevelStmt[],
): TopLevelStmt[] {
  const drain = callStmt(TIMER_RUN_UNTIL_IDLE);
  const finalizeIndex = statements.findIndex((stmt) => isCallTo(stmt, TEST_FINALIZE));
  if (finalizeIndex < 0) return [...statements, drain];
  return [
    ...statements.slice(0, finalizeIndex),
    drain,
    ...statements.slice(finalizeIndex),
  ];
}

function id(name: string): IRNode {
  return { kind: "Identifier", name };
}

function int(value: number): IRNode {
  return { kind: "Literal", value };
}

function timerDrainUiStatements(): TopLevelStmt[] {
  const drainedName = "__ntsc_timers_tick_drained";
  const revisionName = "__ntsc_timers_tick_revision";
  return [
    {
      kind: "decl",
      name: drainedName,
      initializer: {
        kind: "Call",
        callee: { kind: "Identifier", name: TIMER_DRAIN_TURN },
        args: [],
      },
    },
    {
      kind: "if",
      condition: {
        kind: "Binary",
        op: "gt",
        left: id(drainedName),
        right: int(0),
      },
      then: [
        {
          kind: "decl",
          name: revisionName,
          initializer: {
            kind: "Call",
            callee: { kind: "Identifier", name: "getContentRevision" },
            args: [],
          },
        },
        {
          kind: "expr",
          ir: {
            kind: "Call",
            callee: {
              kind: "Identifier",
              name: hostTickInvalidateFunctionName,
            },
            args: [id(revisionName)],
          },
        },
      ],
    },
  ];
}

function addTimerCountToReturn(stmt: TopLevelStmt): TopLevelStmt {
  if (stmt.kind !== "return" || !stmt.value) return stmt;
  return {
    ...stmt,
    value: {
      kind: "Binary",
      op: "bor",
      left: {
        kind: "Binary",
        op: "add",
        left: stmt.value,
        right: id("__ntsc_timers_tick_drained"),
      },
      right: int(0),
    },
  };
}

function patchHostTick(statements: TopLevelStmt[]): TopLevelStmt[] {
  if (hostTickFunctionName.length === 0) return statements;
  return statements.map((stmt) => {
    if (stmt.kind !== "function" || stmt.name !== hostTickFunctionName) return stmt;
    if (
      stmt.body.some(
        (child) => child.kind === "decl" && child.name === "__ntsc_timers_tick_drained",
      )
    ) {
      return stmt;
    }
    return {
      ...stmt,
      body: [
        ...timerDrainUiStatements(),
        ...stmt.body.map(addTimerCountToReturn),
      ],
    };
  });
}

/**
 * The runtime's weak hook `__ntsc_timers_hook_microtasks` drains the async
 * scheduler after each timer callback, when that scheduler was woven.
 */
function fillMicrotaskHook(statements: TopLevelStmt[]): TopLevelStmt[] {
  const hasAsync = statements.some((stmt) => stmt.kind === "function" && stmt.name === "__ntsc_async_drain");
  if (!hasAsync) return statements;
  return statements.map((stmt) =>
    stmt.kind === "function" && stmt.name === "__ntsc_timers_hook_microtasks"
      ? { ...stmt, body: [{ kind: "expr", ir: { kind: "Call", callee: { kind: "Identifier", name: "__ntsc_async_drain" }, args: [] } }] }
      : stmt);
}

/** What a callback throws in the turn of a host goes to the function that the host registered for it, instead of ending the program. */
function fillFailedHook(statements: TopLevelStmt[]): TopLevelStmt[] {
  const isNamed = (stmt: TopLevelStmt, name: string): boolean => name !== "" && stmt.kind === "function" && stmt.name === name;
  if (!statements.some((stmt) => isNamed(stmt, hostTickFailedFunctionName))) return statements;
  return statements.map((stmt) => {
    if (stmt.kind !== "function" || stmt.name !== TIMER_HOOK_FAILED) return stmt;
    return { ...stmt, body: [{ kind: "expr", ir: { kind: "Call", callee: id(hostTickFailedFunctionName), args: stmt.params.slice(0, 1).map(id) } }] };
  });
}

export const nativeTimersFeature: FeatureModule<
  NativeTimersBindings,
  NativeTimersRuntimeCapabilities
> = {
  id: "native:timers",
  collectBindings(program: ts.Program): NativeTimersBindings {
    return collectGlobalNativeTimersBindings(program);
  },
  collectRuntimeCapabilities(params): void {
    if (!params.bindings.hasNativeTimers) return;
    const caps = params.manifest.nativeTimers;
    caps.enabled = true;
    caps.handle = params.bindings.nativeTimeoutNames.size > 0;
    caps.timeout =
      params.bindings.setTimeoutNames.size > 0 ||
      params.bindings.clearTimeoutNames.size > 0;
    caps.interval =
      params.bindings.setIntervalNames.size > 0 ||
      params.bindings.clearIntervalNames.size > 0;
    if (caps.timeout || caps.interval) caps.handle = true;
    caps.immediate =
      params.bindings.setImmediateNames.size > 0 ||
      params.bindings.clearImmediateNames.size > 0;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    const caps = params.manifest.nativeTimers;
    for (const importedName of params.importedNames) {
      markTimerCapabilityByImport(caps, importedName);
    }
  },
  runtimeCapabilitiesFromManifest(params): NativeTimersRuntimeCapabilities {
    return params.manifest.nativeTimers;
  },
  runtimeModules(params) {
    // The self-hosted TS timer kernel is the only timer runtime now (the C file
    // ntsc_timer_runtime.c is gone). The kernel (runtime/kernel.ts) defines every
    // ntsc_timer_* symbol and has NO module-level heap allocations; the user-
    // facing API (runtime/index.ts: setTimeout/setInterval + the callback
    // registry arrays) allocates at module init.
    //
    // - enabled: the program uses timers → weave the API module + the kernel.
    // - hostWaiter only: the Android web host must expose the JNI waiter bridge
    //   even for a program that never touches timers. That bridge only calls the
    //   kernel's raw abi.c waiters, so weave the kernel ONLY — never the API
    //   module. This keeps `main` (module init) allocation-free for timer-less
    //   apps, which matters on Android where `main` runs from `.init_array`.
    // - immediate: setImmediate/clearImmediate live in runtime/immediate.ts, on
    //   the native:process check phase; the timer modules above stay unchanged.
    if (params.capabilities.enabled) {
      const modules = [
        { entryPath: resolve(import.meta.dir, "runtime/index.ts") },
        { entryPath: resolve(import.meta.dir, "runtime/kernel.ts") },
      ];
      if (params.capabilities.immediate) {
        modules.push({ entryPath: resolve(import.meta.dir, "runtime/immediate.ts") });
      }
      return modules;
    }
    if (params.capabilities.hostWaiter) {
      return [{ entryPath: resolve(import.meta.dir, "runtime/kernel.ts") }];
    }
    return [];
  },
  transformStatements(params): TopLevelStmt[] {
    let statements = params.statements;

    // Self-host: the woven kernel.ts uses native:ffi + native:mem, but the FFI
    // and mem features seed their bindings from the user program only — not from
    // another feature's runtime module. Since this feature's transform receives
    // the kernel source in orderedSources, run the FFI/foreign/mem resolve passes
    // here so the kernel's foreign.lib(...).fn(...), foreign.addressOf(...) and
    // mem.*(...) calls lower correctly. This must run whenever the kernel is
    // woven — including the Android host-waiter case, where the program itself
    // uses no timers but the kernel is woven for the always-present JNI waiter.
    const selfHosting = params.orderedSources.some((src) =>
      src.fileName.endsWith("runtime/kernel.ts"),
    );
    if (selfHosting) {
      statements = resolveForeignAddressPass({
        statements,
        orderedSources: params.orderedSources,
      });
      const ffiBindings = collectNativeFfiBindingsFromSources(
        params.orderedSources,
        params.checker,
      );
      if (ffiBindings.hasNativeFfi) {
        statements = resolveNativeFfiPass({
        statements,
        bindings: ffiBindings,
        topLevelRenames: params.topLevelRenames,
      });
      }
      statements = resolveNativeMemPass({
        statements,
        checker: params.checker,
        orderedSources: params.orderedSources,
      });
    }

    // No user-facing timers (setTimeout/setInterval): the woven kernel just backs
    // the idle Android host waiter. Nothing to drain from the host tick and no
    // run-until-idle to insert — return with only the self-hosting lowering.
    // Unless a runtime has threads that wake the program through a timer.
    const wakes = params.orderedSources.some((source) => source.fileName.endsWith("timers/runtime/signal.ts"));
    if (!params.bindings.hasNativeTimers && !wakes) return statements.filter((stmt) => stmt.kind !== "function" || hostTickFailedFunctionName === "" || stmt.name !== hostTickFailedFunctionName);

    const withUiDrain = fillFailedHook(fillMicrotaskHook(patchHostTick(statements)));
    if (params.artifactMode === "shared") return withUiDrain;
    return insertRunUntilIdleBeforeTestFinalize(withUiDrain);
  },
  extendSkipNames(namesToSkip, bindings): void {
    const allSets: ReadonlyArray<Set<string>> = [
      bindings.nativeTimeoutNames,
      bindings.setTimeoutNames,
      bindings.clearTimeoutNames,
      bindings.setIntervalNames,
      bindings.clearIntervalNames,
      bindings.setImmediateNames,
      bindings.clearImmediateNames,
    ];
    for (const set of allSets) {
      for (const name of set) namesToSkip.add(name);
    }
  },
};
