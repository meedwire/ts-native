/**
 * native:threads feature orchestrator.
 *
 * background(), parallel() and worker() run functions of the program in other
 * threads. plan.ts finds those functions and refuses what cannot go with them;
 * the emitter adds the copy of the program that threads run
 * (ts-native-asm/thread-instance), and runtime/ moves values and threads.
 */
import ts from "typescript";
import { resolve } from "path";
import type { ThreadProgram } from "../../llvm/emit.ts";
import type { NativeThreadsRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { lowerSelfHostedRuntimeSystemCalls } from "../ffi/self-hosted-runtime.ts";
import type { FeatureModule } from "../contracts.ts";
import type { ThreadPlan, WhyRefused } from "./plan.ts";

interface ThreadsBindings {
  used: boolean;
}

/** Functions over the C ABI that a thread calls in the program itself: they lock what they touch. */
const SHARED_FUNCTIONS: ReadonlySet<string> = new Set(["ntsc_timer_signal"]);

/** The program's loop: a thread's copy of it would arm timers that nobody runs. */
const LOOP_FUNCTION = /^_*(ntsc_timer_|ntsc_timers_|ntsc_threads_(send|pool|take|drop|answers)$)/;

/** In a program that a host runs, what queues work wakes the program's loop. A task cannot, and says so (process/runtime/host-loop.ts). */
const TASK_FUNCTIONS: ReadonlyMap<string, string> = new Map([["__ntsc_host_loop_ask", "__ntsc_host_loop_out"]]);

/** In a program that is changed while it runs a thread takes its messages with this one (runtime/image.live.ts). */
const LIVE_FUNCTIONS: ReadonlyMap<string, string> = new Map([["poolNext", "imageNext"]]);

/** What the emitter copies for the threads, with the names that the lowering and the renames gave. */
/** `late`: the module variables without a value where the thread starts (`pipeline/module-await.ts`). */
/** `cut`: the functions that left the program because nobody names them (`pipeline/unreached-declarations.ts`): the plan read the source, and nobody sends them. */
export function threadProgram(plan: ThreadPlan, renames: ReadonlyMap<string, string>, late: Iterable<string>, live = false, cut?: ReadonlySet<string>): ThreadProgram {
  const nameOf = (name: ts.Identifier): string => {
    const source = name.getSourceFile();
    return renames.get(`${source.fileName}:${name.getStart(source)}`) ?? name.text;
  };
  const refusedVariables = new Map<string, WhyRefused>();
  for (const name of late) {
    refusedVariables.set(name, () => `[threads] a task reaches \`${name}\`, which its module computes as it runs, and a thread does not run a module with an \`await\` outside of a function: put that \`await\` in an \`async function main()\``);
  }
  for (const [node, reason] of plan.refused) {
    const name = nameOf(node), before = refusedVariables.get(name);
    refusedVariables.set(name, before === undefined ? reason : () => reason() ?? before());
  }
  const tasks = new Map(plan.names);
  for (const task of plan.sent) if (ts.isFunctionDeclaration(task) && task.name !== undefined) tasks.set(nameOf(task.name), task);
  for (const name of cut ?? []) tasks.delete(name);
  return {
    tasks: [...tasks.keys()],
    sentFrom: new Map([...tasks].map(([name, task]) => [name, { file: task.getSourceFile().fileName, keeps: plan.workers.has(task) }])),
    instead: live ? new Map([...TASK_FUNCTIONS, ...LIVE_FUNCTIONS]) : TASK_FUNCTIONS,
    refusedVariables,
    shared: SHARED_FUNCTIONS,
    refusedFunction: (symbol) => LOOP_FUNCTION.test(symbol)
      ? `[threads] a task reaches the program's loop (${symbol}): timers and promises belong to the program's thread`
      : null,
  };
}

function importsThreads(source: ts.SourceFile): boolean {
  return source.statements.some((statement) =>
    ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) &&
    statement.moduleSpecifier.text === "native:threads" && statement.importClause !== undefined && !statement.importClause.isTypeOnly);
}

export const nativeThreadsFeature: FeatureModule<ThreadsBindings, NativeThreadsRuntimeCapabilities> = {
  id: "native:threads",
  collectBindings(program: ts.Program): ThreadsBindings {
    return { used: program.getSourceFiles().some((source) => !source.isDeclarationFile && importsThreads(source)) };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.used) params.manifest.nativeThreads.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeThreadsRuntimeCapabilities {
    return params.manifest.nativeThreads;
  },
  runtimeModules(params) {
    return params.capabilities.used ? [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }] : [];
  },
  transformStatements(params) {
    if (params.runtimeModules.length === 0) return params.statements;
    // The runtime calls the system through native:ffi/native:mem.
    return lowerSelfHostedRuntimeSystemCalls({
      statements: params.statements,
      orderedSources: params.orderedSources,
      checker: params.checker,
      topLevelRenames: params.topLevelRenames,
    });
  },
  extendSkipNames(): void {},
};
