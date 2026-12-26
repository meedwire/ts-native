/** c: the functions of C that the system has as modules of TypeScript, written from its headers. */
import type { TopLevelStmt } from "../../ir/nodes.ts";
import type { FeatureModule, SystemModulesParams } from "../contracts.ts";
import { generateC } from "./generate.ts";
import { readHeader } from "./sdk.ts";

export const cFeature: FeatureModule<null, null> = {
  id: "c",
  systemModules: {
    scheme: "c",
    platforms: ["darwin", "ios", "ios-simulator", "android"],
    generate({ names, arch, words, imported, platform, path }: SystemModulesParams) {
      return { files: new Map(names.map((name) => [path(name), generateC({ index: readHeader(platform, arch, name), words, imported, platform, arch })])) };
    },
  },
  collectBindings: () => null,
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest: () => null,
  runtimeModules: () => [],
  transformStatements: (params): TopLevelStmt[] => params.statements,
  extendSkipNames(): void {},
};
