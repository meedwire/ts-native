// What a package that brings virtual modules (`nativeCompiler.virtualModuleProvider`) may ask of the compiler: how a module is found, what a
// CSS module is, the pages of `app/`, and the three things a host needs registered before the program is written.
export { registerExportedSymbolPrefix } from "@meedwire/ts-native-asm";
export { registerHostJobsFunction } from "./features/async/index.ts";
export { registerHostTickFunction } from "./features/timers/index.ts";
export { collectRouterRouteFiles, locateRouterAppDirFromSeed } from "./features/router/routeDiscovery.ts";
export { isCssModulePath } from "./pipeline/css-modules.ts";
export { resolveCompilerModule } from "./pipeline/workspace-modules.ts";
