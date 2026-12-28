/**
 * `process.on("exti", f)`: the program would run and `f` would never be called. A name is refused when nothing emits it: not the runtime
 * (`features/process`, `features/child_process`), and not the program itself with `process.emit`.
 */
import ts from "typescript";

const EMITTED = ["exit", "beforeExit", "uncaughtException", "unhandledRejection", "warning", "message", "disconnect"];
/** Emitted in a forked child too, and not what a program is told to listen to. */
const ALSO_EMITTED = ["internalMessage", "error"];
/** The signals that a program can take (`Signal` of `native:process`). */
const SIGNALS = ["SIGHUP", "SIGINT", "SIGQUIT", "SIGTERM", "SIGUSR1", "SIGUSR2", "SIGPIPE", "SIGALRM", "SIGCHLD", "SIGCONT", "SIGTSTP", "SIGTTIN", "SIGTTOU",
  "SIGURG", "SIGXCPU", "SIGXFSZ", "SIGVTALRM", "SIGPROF", "SIGWINCH", "SIGIO"];
const KNOWN: ReadonlySet<string> = new Set([...EMITTED, ...ALSO_EMITTED, ...SIGNALS]);
/** The system hands them to nobody. */
const NOBODY_TAKES: ReadonlySet<string> = new Set(["SIGKILL", "SIGSTOP"]);
/** A failure of the program itself: the instruction would run again after the listener, forever. */
const FAILURES: ReadonlySet<string> = new Set(["SIGSEGV", "SIGBUS", "SIGILL", "SIGFPE", "SIGTRAP", "SIGABRT", "SIGSYS"]);
const LISTENS: ReadonlySet<string> = new Set(["on", "once", "addListener", "prependListener", "off", "removeListener"]);

/** The name of the method when `node` calls one of `process`. */
function processMethod(node: ts.Node, checker: ts.TypeChecker): string | null {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.arguments.length === 0) return null;
  const { name } = node.expression;
  if (name.text !== "emit" && !LISTENS.has(name.text)) return null;
  const owner = checker.getSymbolAtLocation(name)?.declarations?.[0]?.parent;
  if (owner === undefined || !ts.isInterfaceDeclaration(owner) || owner.name.text !== "Process") return null;
  const place = owner.parent.parent;
  return place !== undefined && ts.isModuleDeclaration(place) && place.name.text === "native:process" ? name.text : null;
}

/** The names an argument can have, or null when its type is just `string`. */
function eventNames(argument: ts.Expression, checker: ts.TypeChecker): string[] | null {
  const type = checker.getTypeAtLocation(argument), names: string[] = [];
  for (const part of type.isUnion() ? type.types : [type]) {
    if (!part.isStringLiteral()) return null;
    names.push(part.value);
  }
  return names;
}

/** The names the program emits by itself; null when one of them is only known at run time. */
function emittedByProgram(program: ts.Program, checker: ts.TypeChecker): Set<string> | null {
  const names = new Set<string>();
  const visit = (node: ts.Node): boolean => {
    if (processMethod(node, checker) === "emit") {
      const found = eventNames((node as ts.CallExpression).arguments[0]!, checker);
      if (found === null) return true;
      for (const name of found) names.add(name);
    }
    return ts.forEachChild(node, visit) === true;
  };
  for (const file of program.getSourceFiles()) if (!file.isDeclarationFile && visit(file)) return null;
  return names;
}

/** What is wrong with a listener of `process`, or null. */
export function unknownProcessEvent(node: ts.Node, program: ts.Program, checker: ts.TypeChecker): string | null {
  const method = processMethod(node, checker);
  if (method === null || method === "emit") return null;
  const unknown = eventNames((node as ts.CallExpression).arguments[0]!, checker)?.filter((name) => !KNOWN.has(name)) ?? [];
  if (unknown.length === 0) return null;
  const emitted = emittedByProgram(program, checker);
  const wrong = emitted === null ? undefined : unknown.find((name) => !emitted.has(name));
  if (wrong === undefined) return null;
  const why = NOBODY_TAKES.has(wrong) ? `o sistema não entrega \`${wrong}\` a programa nenhum`
    : FAILURES.has(wrong) ? `\`${wrong}\` é uma falha do próprio programa, que não tem como continuar` : `nada emite \`${wrong}\``;
  return `\`process.${method}("${wrong}", …)\`: ${why}, e quem escuta nunca seria chamado. Eventos de \`process\`: ${EMITTED.map((name) => `\`${name}\``).join(", ")} e os sinais do sistema, como \`SIGTERM\``;
}
