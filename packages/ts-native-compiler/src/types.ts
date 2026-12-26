// What `ts-native types` and `ntsc types` write: the modules of the system that a project imports, for the editor.
import { featureRegistry } from "./features/registry.ts";
import { systemTypes } from "./pipeline/system-types.ts";

/** `undefined` when no file of PLACES, folders or files, imports a module of the system. */
export function typesOfSystem(places: readonly string[]): string | undefined {
  return systemTypes(places, featureRegistry.flatMap((one) => one.systemModules ?? []));
}
