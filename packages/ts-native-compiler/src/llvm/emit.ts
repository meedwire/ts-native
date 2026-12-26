/**
 * Public emitter API facade.
 */
export type { EmitOptions } from "./emitter/program.ts";
export type { ThreadProgram } from "./emitter/program.ts";
export type { LiveEmission, OpenNames, RunningProgram } from "./emitter/live.ts";
export { emitProgram, emitAssembly, emitLlvmIr } from "./emitter/program.ts";
