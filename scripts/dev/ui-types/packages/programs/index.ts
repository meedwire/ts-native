// What the compiler reads besides `entry.ts`: for each app the program that `ts-native build` makes of it (its pages are only there), and the
// other files as they are. The list comes from `scripts/dev/ui-types.ts`.
import { resolve } from "node:path";
import { createVirtualModules as programOf, type VirtualModule, type VirtualModuleContext } from "../../../../../packages/ts-native-ui-app/src/index.ts";
import { FILES_VARIABLE } from "./files.ts";

export function createVirtualModules(context: VirtualModuleContext): VirtualModule[] {
  const files = (process.env[FILES_VARIABLE] ?? "").split("\n").filter((file) => file !== "");
  if (context.artifactMode === "shared") return files.flatMap((entryPath) => programOf({ ...context, entryPath }));
  return [{ virtualPath: resolve(context.projectRoot, "files.ts"), source: files.map((file) => `import ${JSON.stringify(file)};\n`).join("") }];
}
