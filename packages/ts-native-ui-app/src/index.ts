// What the compiler asks this package for (`nativeCompiler.virtualModuleProvider` in its package.json): the modules an app is compiled with.
// The compiler knows no framework; the contract is in documentation/reference/ARCHITECTURE.md.
import { createProgram } from "./program.ts";

export interface VirtualModuleContext {
  entryPath: string;
  compilerOptions: Record<string, unknown>;
  projectRoot: string;
  artifactMode?: "executable" | "shared";
  platform?: string;
  format?: string;
  env?: Record<string, string | undefined>;
  // Only while the app is being developed (`live/server.ts`): "port:key:key".
  live?: { readonly channel: string };
}

export interface VirtualModule {
  virtualPath: string;
  source: string;
  // It makes its own JNI functions: they are not looked for in it, and it does not live with others written in the app.
  excludeFromJniMetadata?: boolean;
  providesSyntheticJniHost?: boolean;
}

export function createVirtualModules(context: VirtualModuleContext): VirtualModule[] { return createProgram(context); }

export default { createVirtualModules };
