/** apple: the frameworks of macOS and iOS as modules of TypeScript, written from the headers of the SDK. */
import type { TopLevelStmt } from "../../ir/nodes.ts";
import type { FeatureModule, SystemModulesParams } from "../contracts.ts";
import { generateApple } from "./generate.ts";
import { readSwift } from "./swift.ts";
import { appleSdk, joinIndexes, readFramework, type AppleIndex } from "./sdk.ts";

export { OLDEST_MACOS } from "./swift.ts";
export { appleSdk } from "./sdk.ts";

function indexOf(platform: string, names: readonly string[]): AppleIndex {
  const sdk = appleSdk(platform);
  return joinIndexes(names.map((name) => {
    const index = readFramework(sdk, name);
    if (index === null) throw new Error(`apple:${name}: the ${sdk.name} ${sdk.version} SDK has no framework of this name`);
    return index;
  }));
}

export const appleFeature: FeatureModule<null, null> = {
  id: "apple",
  systemModules: {
    scheme: "apple",
    platforms: ["darwin", "ios", "ios-simulator"],
    extension: ".swift",
    generate({ names, code, arch, iosDeploymentTarget, words, imported, platform, path }: SystemModulesParams) {
      const classesPath = path("all/classes"), blocksPath = path("all/blocks"), swift = code.length === 0 ? undefined : readSwift({ sdk: appleSdk(platform), files: code, arch, iosDeploymentTarget });
      const system = indexOf(platform, [...new Set([...names, ...swift?.frameworks ?? []])]);
      const { modules, classes, blocks } = generateApple({ index: swift === undefined ? system : joinIndexes([system, swift.index]), frameworks: names, words, imported, classesPath, blocksPath, arch, code: { files: code, link: swift?.link ?? [] } });
      return { declaring: [classesPath, ...[...modules.keys()].map((name) => path(name))], files: new Map([...[...modules].map(([name, source]): [string, string] => [path(name), source]), [classesPath, classes], ...blocks === undefined ? [] : [[blocksPath, blocks]] satisfies [string, string][]]) };
    },
  },
  collectBindings: () => null,
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest: () => null,
  runtimeModules: () => [],
  transformStatements: (params): TopLevelStmt[] => params.statements,
  extendSkipNames(): void {},
};
