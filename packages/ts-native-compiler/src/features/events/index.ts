/**
 * native:events feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeEventsRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { TopLevelStmt } from "../../ir/nodes.ts";
import type { FeatureModule } from "../contracts.ts";

export interface EventsBindings {
  hasNativeEvents: boolean;
  importedNames: Set<string>;
  /** The program names a global of the EventTarget runtime (EventTarget, AbortController...). */
  usesEventTarget: boolean;
}

/**
 * The EventTarget runtime's globals (KNOWN_ISSUES §201) and their runtime
 * classes; ts-native-types declares them, the lowering maps the free identifier.
 */
export const EVENT_TARGET_GLOBALS: Record<string, string> = {
  Event: "__ntsc_events_Event",
  CustomEvent: "__ntsc_events_CustomEvent",
  EventTarget: "__ntsc_events_EventTarget",
  DOMException: "__ntsc_events_DOMException",
  AbortSignal: "__ntsc_events_AbortSignal",
  AbortController: "__ntsc_events_AbortController",
};

/** An identifier naming one of those globals (declared by ts-native-types, not a binding of the program). */
export function isEventTargetGlobal(identifier: ts.Identifier, checker: ts.TypeChecker | undefined): boolean {
  if (!Object.prototype.hasOwnProperty.call(EVENT_TARGET_GLOBALS, identifier.text)) return false;
  const declaration = checker?.getSymbolAtLocation(identifier)?.declarations?.[0];
  return declaration !== undefined && declaration.getSourceFile().isDeclarationFile &&
    !declaration.getSourceFile().hasNoDefaultLib;
}

function sourceUsesEventTarget(source: ts.SourceFile, checker: ts.TypeChecker): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    // A type position does not need the runtime; a value does (new, static call, instanceof, extends).
    const heritage = ts.isExpressionWithTypeArguments(node) && ts.isHeritageClause(node.parent) &&
      node.parent.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(node.parent.parent);
    if (ts.isTypeNode(node) && !heritage) return;
    if (ts.isIdentifier(node) && isEventTargetGlobal(node, checker)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function collectNativeEventsImports(program: ts.Program): EventsBindings {
  const bindings: EventsBindings = {
    hasNativeEvents: false,
    importedNames: new Set<string>(),
    usesEventTarget: false,
  };
  const checker = program.getTypeChecker();
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    if (!bindings.usesEventTarget && sourceUsesEventTarget(sourceFile, checker)) bindings.usesEventTarget = true;
    for (const stmt of sourceFile.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
      if (stmt.moduleSpecifier.text !== "native:events") continue;
      bindings.hasNativeEvents = true;
      const named = stmt.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) continue;
      for (const entry of named.elements) {
        bindings.importedNames.add(entry.propertyName?.text ?? entry.name.text);
      }
    }
  }
  return bindings;
}

export const nativeEventsFeature: FeatureModule<
  EventsBindings,
  NativeEventsRuntimeCapabilities
> = {
  id: "native:events",
  collectBindings(program: ts.Program): EventsBindings {
    return collectNativeEventsImports(program);
  },
  collectRuntimeCapabilities(params): void {
    params.manifest.nativeEvents.enabled = params.bindings.hasNativeEvents;
    if (params.bindings.usesEventTarget) params.manifest.nativeEvents.eventTarget = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeEvents.enabled = true;
  },
  runtimeCapabilitiesFromManifest(params) {
    return params.manifest.nativeEvents;
  },
  runtimeModules(params) {
    const modules: { entryPath: string }[] = [];
    if (params.bindings.hasNativeEvents || params.capabilities.enabled) modules.push({ entryPath: resolve(import.meta.dir, "runtime/index.ts") });
    if (params.bindings.usesEventTarget || params.capabilities.eventTarget) modules.push({ entryPath: resolve(import.meta.dir, "runtime/event-target.ts") });
    return modules;
  },
  transformStatements(params) {
    return fillEventTargetHook(params.statements);
  },
  extendSkipNames(): void {},
};

/**
 * The weak hooks of other runtimes that reach the EventTarget runtime, and what
 * they call there: events.getEventListeners on a target, and what native:stream
 * asks of an AbortSignal (its `signal` options).
 */
const EVENT_TARGET_HOOKS: Array<[hook: string, target: string]> = [
  ["__ntsc_events_hook_target_listeners", "__ntsc_events_target_listeners"],
  ["__ntsc_stream_hook_signal_state", "__ntsc_events_signal_state"],
  ["__ntsc_stream_hook_signal_reason", "__ntsc_events_signal_reason"],
  ["__ntsc_stream_hook_on_abort", "__ntsc_events_on_abort"],
  // The network API's: what fetch asks of a signal (features/web).
  ["__ntsc_web_hook_signal_state", "__ntsc_events_signal_state"],
  ["__ntsc_web_hook_signal_reason", "__ntsc_events_signal_reason"],
  ["__ntsc_web_hook_on_abort", "__ntsc_events_on_abort"],
  ["__ntsc_web_hook_new_signal", "__ntsc_events_new_signal"],
  // What native:threads asks of the signal that cancels a task.
  ["__ntsc_threads_hook_signal_state", "__ntsc_events_signal_state"],
  ["__ntsc_threads_hook_signal_reason", "__ntsc_events_signal_reason"],
  ["__ntsc_threads_hook_on_abort", "__ntsc_events_on_abort"],
];

/** Each hook gets a body only when the EventTarget runtime was woven. */
function fillEventTargetHook(statements: TopLevelStmt[]): TopLevelStmt[] {
  const functions = new Set<string>();
  for (const stmt of statements) if (stmt.kind === "function") functions.add(stmt.name);
  const bodies = new Map<string, string>();
  for (const [hook, target] of EVENT_TARGET_HOOKS) if (functions.has(hook) && functions.has(target)) bodies.set(hook, target);
  if (bodies.size === 0) return statements;
  return statements.map((stmt) => {
    const target = stmt.kind === "function" ? bodies.get(stmt.name) : undefined;
    if (stmt.kind !== "function" || target === undefined) return stmt;
    return {
      ...stmt,
      body: [{
        kind: "return",
        value: { kind: "Call", callee: { kind: "Identifier", name: target }, args: stmt.params.map((name) => ({ kind: "Identifier", name })) },
      }],
    };
  });
}
